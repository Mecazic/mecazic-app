'use client';

// Mini-lecteur global façon Spotify : barre fixe en bas, lecture via l'API
// IFrame YouTube. Monté une seule fois dans le layout racine → la musique
// continue quand on navigue. La vignette vidéo reste visible (conforme aux CGU
// YouTube : pas de lecture audio « cachée »).

import { useEffect, useRef, useState } from 'react';
import { usePlayer } from '@/app/contexts/PlayerContext';
import { Play, Pause, X, Volume2 } from 'lucide-react';
import { cn } from '@/lib/utils';

let ytPromise = null;
function loadYT() {
    if (typeof window === 'undefined') return Promise.resolve(null);
    if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
    if (ytPromise) return ytPromise;
    ytPromise = new Promise((resolve) => {
        const prev = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => { if (prev) prev(); resolve(window.YT); };
        const s = document.createElement('script');
        s.src = 'https://www.youtube.com/iframe_api';
        document.head.appendChild(s);
    });
    return ytPromise;
}

function fmt(s) {
    if (!s || isNaN(s)) return '0:00';
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${String(sec).padStart(2, '0')}`;
}

export default function MiniPlayer() {
    const { current, isPlaying, close, pause, resume, stalled, onPlayerState, order, apiRef, docked } = usePlayer();
    const frameRef = useRef(null);
    const playerRef = useRef(null);
    const [time, setTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [volume, setVolume] = useState(80);
    const volumeRef = useRef(80);
    // iPhone : la première lecture peut exiger un doigt posé sur la vidéo elle-même
    const [blocked, setBlocked] = useState(false);

    // Crée le lecteur à la première vidéo, puis change de vidéo à la volée.
    useEffect(() => {
        if (!current?.videoId) return;
        let cancelled = false;
        loadYT().then((YT) => {
            if (cancelled || !YT) return;
            if (!playerRef.current && frameRef.current) {
                playerRef.current = new YT.Player(frameRef.current, {
                    videoId: current.videoId,
                    playerVars: { autoplay: 1, controls: 0, modestbranding: 1, rel: 0, playsinline: 1 },
                    events: {
                        onReady: (e) => {
                            const p = e.target;
                            // après un saut, YouTube donne encore l'ancienne position un
                            // instant : on annonce la nouvelle tant qu'il n'y est pas
                            let jump = null;
                            apiRef.current = {
                                time: () => {
                                    const t = p.getCurrentTime?.() || 0;
                                    if (jump && (Math.abs(t - jump.t) < 1 || performance.now() - jump.at > 2500)) jump = null;
                                    return jump ? jump.t : t;
                                },
                                duration: () => p.getDuration?.() || 0,
                                seek: (t) => { jump = { t, at: performance.now() }; p.seekTo?.(t, true); setTime(t); },
                                videoId: () => p.getVideoData?.()?.video_id || '',
                                state: () => p.getPlayerState?.(),
                                play: () => p.playVideo?.(),
                                pause: () => p.pauseVideo?.(),
                            };
                            e.target.setVolume(volumeRef.current);
                            if (order.current.want) e.target.playVideo();
                            setDuration(e.target.getDuration() || 0);
                        },
                        onAutoplayBlocked: () => { setBlocked(true); stalled(); },
                        onStateChange: (e) => {
                            if (e.data === 1) setBlocked(false);
                            if (e.data === 1) { onPlayerState(true); setDuration(e.target.getDuration() || 0); }
                            else if (e.data === 2 || e.data === 0) onPlayerState(false);
                        },
                    },
                });
            } else if (playerRef.current?.loadVideoById) {
                setBlocked(false);
                playerRef.current.loadVideoById(current.videoId);
                setTime(0);
                setDuration(0);
            }
        });
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [current?.videoId]);

    // Même chose quand le navigateur bloque sans prévenir : toujours pas démarrée après 4 s
    useEffect(() => {
        if (!isPlaying) return undefined;
        const t = setTimeout(() => {
            if ([-1, 5].includes(apiRef.current?.state())) { setBlocked(true); stalled(); }
        }, 4000);
        return () => clearTimeout(t);
    }, [isPlaying, current?.videoId, apiRef, stalled]);

    // Suivi de la position de lecture
    useEffect(() => {
        const t = setInterval(() => {
            const p = playerRef.current;
            if (p?.getCurrentTime) {
                setTime(p.getCurrentTime() || 0);
                const d = p.getDuration?.() || 0;
                if (d) setDuration(d);
            }
        }, 500);
        return () => clearInterval(t);
    }, []);

    if (!current) return null;

    const toggle = () => {
        if (isPlaying) pause();
        else resume();
    };
    const seek = (v) => { playerRef.current?.seekTo?.(Number(v), true); setTime(Number(v)); };
    const changeVol = (v) => { setVolume(Number(v)); volumeRef.current = Number(v); playerRef.current?.setVolume?.(Number(v)); };
    const stop = () => {
        try { playerRef.current?.destroy?.(); } catch { /* noop */ }
        playerRef.current = null;
        apiRef.current = null;
        setBlocked(false);
        close();
    };

    return (
        <div
            data-mini-player={docked ? 'dock' : 'bar'}
            // une fenêtre ouverte (Dialog) coupe les clics du reste de la page : pas ceux d'ici
            className={cn(
                'pointer-events-auto fixed z-[60] [&_svg]:pointer-events-none', // l'icône change au clic : c'est le bouton qui compte
                docked
                    // mode scène : seulement la vidéo, dans un coin (elle doit rester visible)
                    ? cn(
                        'group/dock right-3 top-[4.75rem] phone:right-[calc(0.5rem+env(safe-area-inset-right))] phone:top-[calc(4rem+env(safe-area-inset-top))] low:top-13',
                        !isPlaying && !blocked && 'phone:invisible' // en pause, elle ne cache plus les paroles
                    )
                    : 'surface-rail animate-in slide-in-from-bottom-2 bottom-[calc(3.75rem+env(safe-area-inset-bottom))] left-0 right-0 flex items-center gap-3 border-t border-white/10 px-3 py-2 duration-300 md:bottom-0 md:left-[240px] md:px-5 '
                        // grand écran : carte en bas à gauche, sous le menu ; toute la hauteur reste aux paroles
                        + (blocked ? 'max-sm:flex-wrap ' : '')
                        + 'corner:bottom-[4.75rem] corner:left-3 corner:right-auto corner:w-[216px] corner:flex-wrap corner:gap-x-2 corner:gap-y-2.5 corner:rounded-xl corner:border corner:p-2.5'
            )}
        >
            {/* Vignette vidéo (visible = conforme CGU YouTube) */}
            <div
                className={cn(
                    'relative shrink-0 overflow-hidden rounded-md bg-black',
                    docked ? 'h-14 w-24 ring-1 ring-white/15 md:h-[81px] md:w-36 phone:h-[50px] phone:w-[88px]' : 'h-12 w-20 corner:h-[110px] corner:w-full',
                    // sous 200 px de côté, YouTube ignore le doigt posé sur la vidéo
                    blocked && '[&_iframe]:pointer-events-auto',
                    blocked && (docked
                        ? 'h-[200px] w-60 md:h-[200px] md:w-60 phone:h-[200px] phone:w-60'
                        : 'h-[200px] w-60 max-sm:w-full corner:-mx-1.5 corner:h-[200px] corner:w-[calc(100%+0.75rem)]')
                )}
            >
                <div ref={frameRef} className="pointer-events-none h-full w-full" />
                {docked && !blocked && (
                    // téléphone : la vignette sert de bouton pause, sans rangée de boutons sur les paroles
                    <button type="button" onClick={pause} className="absolute inset-0 hidden items-end justify-end p-1 phone:flex" aria-label="Mettre la musique en pause">
                        <span className="rounded bg-black/65 p-1 text-cream"><Pause className="h-3 w-3" /></span>
                    </button>
                )}
            </div>
            {blocked && (
                <p role="status" className={cn('text-xs font-medium text-cream', docked ? 'mt-1 w-60 rounded-md bg-black/70 px-2 py-1' : 'min-w-0 flex-1')}>
                    Touche la vidéo pour lancer la musique
                </p>
            )}

            {docked ? (
                <div className={cn('mt-1 flex justify-end gap-1 transition-opacity duration-150', !blocked && 'opacity-0 focus-within:opacity-100 group-hover/dock:opacity-100 pointer-coarse:opacity-100 phone:hidden')}>
                    <button type="button" onClick={toggle} className="flex h-7 w-7 items-center justify-center rounded-md bg-white/10 text-cream hover:bg-white/20" aria-label={isPlaying ? 'Pause' : 'Lecture'}>
                        {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    </button>
                    <button type="button" onClick={stop} className="flex h-7 w-7 items-center justify-center rounded-md bg-white/10 text-cream hover:bg-white/20" aria-label="Arrêter la musique">
                        <X className="h-3.5 w-3.5" />
                    </button>
                </div>
            ) : <>
            {/* Titre / artiste */}
            <div className="hidden min-w-0 sm:flex sm:w-44 sm:flex-col corner:w-[calc(100%-2.5rem)]">
                <span className="truncate text-sm font-semibold text-cream">{current.title}</span>
                <span className="truncate font-mono text-[11px] text-muted-foreground">{current.artist}</span>
            </div>

            {/* Play / pause */}
            <button
                onClick={toggle}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-signal pointer-coarse:h-10 pointer-coarse:w-10 corner:order-2 corner:h-8 corner:w-8 text-console transition hover:brightness-110"
                aria-label={isPlaying ? 'Pause' : 'Lecture'}
            >
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            </button>

            {/* Progression */}
            <span className="hidden font-mono text-[11px] tabular-nums text-muted-foreground sm:inline corner:order-4">{fmt(time)}</span>
            <input
                type="range"
                min={0}
                max={duration || 0}
                value={time}
                onChange={(e) => seek(e.target.value)}
                className={cn('h-1 min-w-0 flex-1 cursor-pointer accent-signal pointer-coarse:h-9 corner:order-3', blocked && 'phone:hidden')}
                aria-label="Position de lecture"
            />
            <span className="hidden font-mono text-[11px] tabular-nums text-muted-foreground sm:inline corner:hidden">{fmt(duration)}</span>

            {/* Volume */}
            <div className="hidden items-center gap-1.5 md:flex corner:order-5 corner:w-full corner:gap-3 corner:px-2">
                <Volume2 className="h-4 w-4 text-muted-foreground" />
                <input
                    type="range"
                    min={0}
                    max={100}
                    value={volume}
                    onChange={(e) => changeVol(e.target.value)}
                    className="h-1 w-20 cursor-pointer corner:min-w-0 corner:flex-1 accent-signal"
                    aria-label="Volume"
                />
            </div>

            {/* Fermer */}
            <button
                onClick={stop}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition hover:text-vu pointer-coarse:h-10 pointer-coarse:w-10"
                aria-label="Fermer le lecteur"
            >
                <X className="h-4 w-4" />
            </button>
            </>}
        </div>
    );
}
