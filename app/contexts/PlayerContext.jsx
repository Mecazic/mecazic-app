'use client';

// Lecteur audio global : un seul morceau en cours, partagé par toute l'app.
// Le composant <MiniPlayer/> (monté dans le layout racine) lit `current` et
// pilote le vrai lecteur YouTube ; il survit donc à la navigation.

import { createContext, useContext, useState, useCallback, useRef } from 'react';

const PlayerContext = createContext(null);

export function PlayerProvider({ children }) {
    const [current, setCurrent] = useState(null); // { videoId, title, artist }
    const [isPlaying, setIsPlaying] = useState(false);
    // Le MiniPlayer y range { time(), duration() } quand YouTube est prêt :
    // lecture de la position sans re-rendu (grille calée sur la musique)
    const apiRef = useRef(null);

    const play = useCallback((track) => {
        if (!track?.videoId) return;
        setCurrent(track);
        setIsPlaying(true);
    }, []);

    const close = useCallback(() => {
        setCurrent(null);
        setIsPlaying(false);
    }, []);

    return (
        <PlayerContext.Provider value={{ current, isPlaying, play, close, setIsPlaying, apiRef }}>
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
