'use client';

// Lecteur audio global : un seul morceau en cours, partagé par toute l'app.
// Le composant <MiniPlayer/> (monté dans le layout racine) lit `current` et
// pilote le vrai lecteur YouTube ; il survit donc à la navigation.

import { createContext, useContext, useState, useCallback, useRef } from 'react';

const PlayerContext = createContext(null);

export function PlayerProvider({ children }) {
    const [current, setCurrent] = useState(null); // { videoId, title, artist }
    const [isPlaying, setIsPlaying] = useState(false);
    // Le MiniPlayer y range { time(), duration(), seek(), play(), pause() } quand
    // YouTube est prêt : position lue sans re-rendu (grille calée sur la musique)
    const apiRef = useRef(null);

    const [docked, setDocked] = useState(false); // mode scène : la barre devient une vignette
    const currentId = current?.videoId;

    // Le dernier bouton pressé fait foi. YouTube répond en retard (« en lecture »
    // juste après une pause…) : pendant 1,5 s ses réponses contraires sont
    // ignorées, puis on vérifie qu'il a bien obéi.
    const order = useRef({ want: false, at: 0, timer: null });
    const command = useCallback((want) => {
        const o = order.current;
        clearTimeout(o.timer);
        o.want = want;
        o.at = performance.now();
        const send = () => (want ? apiRef.current?.play() : apiRef.current?.pause());
        send();
        setIsPlaying(want);
        o.timer = setTimeout(() => {
            const state = apiRef.current?.state();
            if ((want && state === 2) || (!want && (state === 1 || state === 3))) send();
        }, 1500);
    }, []);
    const pause = useCallback(() => command(false), [command]);
    const resume = useCallback(() => command(true), [command]);
    // YouTube annonce lecture (true) ou pause / fin (false)
    const onPlayerState = useCallback((on) => {
        const o = order.current;
        if (on === o.want) { setIsPlaying(on); o.started = o.started || on; return; }
        const recent = performance.now() - o.at < 1500;
        if (on && (recent || !o.started)) apiRef.current?.pause(); // arrêtée avant même d'avoir démarré
        else if (!recent) { o.want = on; setIsPlaying(on); } // touche média du clavier, fin du morceau
    }, []);

    // Vidéo refusée par le navigateur (iPhone) : rien ne joue, mais on attend toujours
    // le doigt sur la vidéo, qui la lancera
    const stalled = useCallback(() => setIsPlaying(false), []);

    const play = useCallback((track) => {
        if (!track?.videoId) return;
        if (track.videoId === currentId) { resume(); return; } // déjà chargée : on reprend
        order.current.started = false;
        setCurrent(track);
        resume();
    }, [currentId, resume]);

    const close = useCallback(() => {
        clearTimeout(order.current.timer);
        order.current.want = false;
        setCurrent(null);
        setIsPlaying(false);
    }, []);

    return (
        <PlayerContext.Provider value={{ current, isPlaying, play, pause, resume, stalled, onPlayerState, order, close, apiRef, docked, setDocked }}>
            {children}
        </PlayerContext.Provider>
    );
}

// Variante sans erreur hors du PlayerProvider (composants réutilisables)
export function usePlayerOptional() {
    return useContext(PlayerContext);
}

export function usePlayer() {
    const ctx = useContext(PlayerContext);
    if (!ctx) throw new Error('usePlayer doit être utilisé dans un PlayerProvider');
    return ctx;
}
