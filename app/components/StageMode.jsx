'use client';

// Mode scène : la grille en plein écran pour jouer en répét ou en concert.
// - gros texte, barre d'outils flottante en bas, écran maintenu allumé
// - ← / → (ou une pédale tourne-page) : morceau précédent / suivant
// - Espace : défilement auto · ↑/↓ : vitesse · +/- : taille · T : transposer
// Le mini-lecteur YouTube reste visible au-dessus (z-50) pour jouer par-dessus.

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X, Maximize2, Minimize2, Play, Keyboard, Music, StickyNote } from 'lucide-react';
import ChordSheet from '@/app/components/ChordSheet';
import { usePlayer } from '@/app/contexts/PlayerContext';
import { youtubeId } from '@/lib/youtube';
import { useCover, useTempo, statusOf } from '@/lib/repertoire';
import { cn } from '@/lib/utils';

function useWakeLock(active) {
    useEffect(() => {
        if (!active || typeof navigator === 'undefined' || !navigator.wakeLock) return undefined;
        let lock = null;
        let released = false;
        const request = async () => {
            try { lock = await navigator.wakeLock.request('screen'); } catch { /* refusé : sans gravité */ }
        };
        const onVisible = () => { if (document.visibilityState === 'visible' && !released) request(); };
        request();
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            released = true;
            document.removeEventListener('visibilitychange', onVisible);
            lock?.release?.().catch(() => {});
        };
    }, [active]);
}

export default function StageMode({ songs, index, onIndexChange, onClose, transposeFor, onSaveTranspose, onSaveBpm, saveLabel, accent = '#FFAA2B' }) {
    const song = songs[index];
    const [dir, setDir] = useState(0); // -1 précédent, 1 suivant : sens de l'animation
    const [isFull, setIsFull] = useState(false);
    const [showKeys, setShowKeys] = useState(false);
    const { play, current, setDocked } = usePlayer();
    const rootRef = useRef(null);
    const swipe = useRef(null); // départ du balayage horizontal (avant tout return : règle des hooks)
    const cover = useCover(song);
    const bpm = useTempo(song);
    useWakeLock(true);
    // la barre du lecteur se réduit à une vignette, la musique continue
    useEffect(() => {
        setDocked(true);
        return () => setDocked(false);
    }, [setDocked]);

    const go = useCallback((d) => {
        const next = index + d;
        if (next < 0 || next >= songs.length) return;
        setDir(d);
        onIndexChange(next);
    }, [index, songs.length, onIndexChange]);

    // Clavier : navigation entre morceaux + fermeture
    useEffect(() => {
        const onKey = (e) => {
            if (e.target.closest?.('input, textarea, select')) return;
            if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
            else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
            else if (e.key === 'Escape' && !document.fullscreenElement) onClose();
            else if (e.key === '?') setShowKeys((s) => !s);
            // pédale en mode « pages » sur un morceau sans grille : morceau d'à côté
            // (avec une grille, c'est la grille qui tourne ses pages, puis appelle go)
            else if ((e.key === 'PageDown' || e.key === 'PageUp') && !song?.lyrics?.trim()) {
                e.preventDefault();
                go(e.key === 'PageDown' ? 1 : -1);
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [go, onClose, song]);

    // Pas de défilement de la page derrière, et pas de « retour » du navigateur
    // quand on balaie vers la droite (geste tactile / pavé tactile de Chrome)
    useEffect(() => {
        const html = document.documentElement;
        const prev = [document.body.style.overflow, html.style.overscrollBehaviorX];
        document.body.style.overflow = 'hidden';
        html.style.overscrollBehaviorX = 'none';
        return () => {
            document.body.style.overflow = prev[0];
            html.style.overscrollBehaviorX = prev[1];
        };
    }, []);

    // Bouton retour du téléphone / du navigateur = quitter le mode scène, pas la page.
    // Une entrée d'historique (même URL) est ajoutée à l'ouverture et retirée à la
    // fermeture. Le timer évite le double montage du mode strict en dev.
    const onCloseRef = useRef(onClose);
    useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
    useEffect(() => {
        let pushed = false;
        let popped = false;
        const t = setTimeout(() => {
            window.history.pushState({ ...window.history.state, mzStage: true }, '', window.location.href);
            pushed = true;
        }, 0);
        const onPop = () => {
            if (!pushed || popped) return;
            popped = true;
            onCloseRef.current?.();
        };
        window.addEventListener('popstate', onPop);
        return () => {
            clearTimeout(t);
            window.removeEventListener('popstate', onPop);
            if (pushed && !popped && window.history.state?.mzStage) window.history.back();
        };
    }, []);

    useEffect(() => {
        const onFs = () => setIsFull(Boolean(document.fullscreenElement));
        document.addEventListener('fullscreenchange', onFs);
        return () => {
            document.removeEventListener('fullscreenchange', onFs);
            if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
        };
    }, []);

    const toggleFull = () => {
        if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
        else document.documentElement.requestFullscreen?.().catch(() => {}); // toute la page : la vignette vidéo reste visible
    };

    if (!song || typeof document === 'undefined') return null;

    const vid = youtubeId(song.youtube_url);
    const isCurrent = current?.videoId && current.videoId === vid;
    const status = song.status ? statusOf(song.status) : null;

    // balayage horizontal (téléphone, tablette) = morceau précédent / suivant
    const onSwipeStart = (e) => {
        const t = e.touches[0];
        swipe.current = { x: t.clientX, y: t.clientY, at: Date.now() };
    };
    const onSwipeEnd = (e) => {
        const s = swipe.current;
        swipe.current = null;
        if (!s) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - s.x;
        const dy = t.clientY - s.y;
        if (Date.now() - s.at < 700 && Math.abs(dx) > 70 && Math.abs(dy) < Math.abs(dx) * 0.5) go(dx < 0 ? 1 : -1);
    };

    const navBtn = 'flex h-9 w-9 shrink-0 sm:h-10 sm:w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-muted-foreground transition hover:bg-white/[0.08] hover:text-cream disabled:pointer-events-none disabled:opacity-30';

    return createPortal(
        <div
            ref={rootRef}
            role="dialog"
            aria-modal="true"
            aria-label={`Mode scène — ${song.title}`}
            className="fixed inset-0 z-[48] flex flex-col bg-console text-foreground animate-in fade-in duration-200"
        >
            <div className="console-fx pointer-events-none absolute inset-0 opacity-70" aria-hidden="true" />

            {/* En-tête */}
            <header className="relative z-10 flex items-center gap-2 border-b sm:gap-3 border-white/10 bg-white/[0.04] px-3 py-2.5 sm:px-5">
                <button type="button" onClick={onClose} className={navBtn} aria-label="Quitter le mode scène" title="Quitter (Échap)">
                    <X className="h-5 w-5" />
                </button>

                <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div
                        className="hidden h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/10 sm:flex"
                        style={{ backgroundColor: `${accent}22`, color: accent }}
                    >
                        {cover ? <img src={cover} alt="" className="h-full w-full object-cover" /> : <Music className="h-5 w-5" />}
                    </div>
                    <div key={song.id} className="min-w-0 animate-in fade-in slide-in-from-bottom-1 duration-300">
                        <div className="truncate font-caps text-xl uppercase leading-tight text-cream sm:text-2xl">{song.title}</div>
                        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                            <span className="truncate">{song.artist}</span>
                            {bpm ? <span className="shrink-0 font-mono">{song.artist ? '· ' : ''}{bpm} BPM</span> : null}
                            {status && (
                                <span className="hidden items-center gap-1 sm:inline-flex">
                                    · <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: status.color }} /> {status.short}
                                </span>
                            )}
                        </div>
                    </div>
                </div>

                {/* avec une grille, « Écouter » est dans la barre du bas */}
                {vid && !song.lyrics?.trim() && (
                    <button
                        type="button"
                        onClick={() => play({ videoId: vid, title: song.title, artist: song.artist })}
                        className={cn(navBtn, 'w-auto gap-2 px-3 sm:w-auto', isCurrent && 'border-signal/40 text-signal')}
                        title="Écouter en jouant (mini-lecteur)"
                    >
                        <Play className="h-4 w-4" />
                        <span className="hidden text-xs font-semibold md:inline">{isCurrent ? 'En lecture' : 'Écouter'}</span>
                    </button>
                )}

                <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
                    <button type="button" className={navBtn} onClick={() => go(-1)} disabled={index <= 0} aria-label="Morceau précédent" title="Précédent (←)">
                        <ChevronLeft className="h-5 w-5" />
                    </button>
                    <span className="min-w-[30px] text-center font-mono text-xs text-muted-foreground sm:min-w-[44px]">
                        {index + 1}/{songs.length}
                    </span>
                    <button type="button" className={navBtn} onClick={() => go(1)} disabled={index >= songs.length - 1} aria-label="Morceau suivant" title="Suivant (→)">
                        <ChevronRight className="h-5 w-5" />
                    </button>
                </div>

                <button type="button" className={cn(navBtn, 'hidden sm:flex')} onClick={() => setShowKeys((s) => !s)} aria-label="Raccourcis clavier" title="Raccourcis clavier (?)">
                    <Keyboard className="h-4 w-4" />
                </button>
                <button type="button" className={navBtn} onClick={toggleFull} aria-label={isFull ? 'Quitter le plein écran' : 'Plein écran'} title="Plein écran">
                    {isFull ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                </button>
            </header>

            {showKeys && (
                <div className="surface-pop absolute right-4 top-16 z-20 max-h-[calc(100dvh-5rem)] w-80 origin-top-right overflow-y-auto rounded-xl p-4 text-xs animate-in fade-in zoom-in-[0.97] duration-150">
                    <div className="mb-2 font-semibold text-cream">Raccourcis</div>
                    {[
                        ['Espace', 'Lancer / arrêter le défilement'],
                        ['↑ / ↓', 'Vitesse du défilement'],
                        ['← / →', 'Morceau précédent / suivant'],
                        ['Page ↑ / ↓', 'Tourner la page (au bout : morceau d\'à côté)'],
                        ['Clic sur une ligne', 'Musique en cours : aller à cette ligne'],
                        ['+ / −', 'Taille du texte'],
                        ['T', 'Transposer d\'un demi-ton'],
                        ['M', 'Métronome'],
                        ['R', 'Refrain suivant'],
                        ['Échap', 'Quitter'],
                    ].map(([k, v]) => (
                        <div key={k} className="flex items-center justify-between gap-4 py-1 text-muted-foreground">
                            <span>{v}</span>
                            <kbd className="shrink-0 whitespace-nowrap rounded border border-white/15 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-cream">{k}</kbd>
                        </div>
                    ))}
                    <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground/80">Une pédale tourne-page Bluetooth marche aussi, en mode flèches ou pages.</p>
                </div>
            )}

            {/* Grille : clé = morceau → état remis à zéro + animation à chaque changement */}
            <div
                key={song.id}
                onTouchStart={onSwipeStart}
                onTouchEnd={onSwipeEnd}
                className={cn(
                    // pan-y : le navigateur garde le défilement vertical et le zoom, le geste horizontal est pour nous
                    'relative z-10 flex min-h-0 flex-1 flex-col touch-pan-y touch-pinch-zoom animate-in fade-in duration-200',
                    dir > 0 && 'slide-in-from-right-4',
                    dir < 0 && 'slide-in-from-left-4'
                )}
            >
                {song.notes ? (
                    <div className="px-5 pt-4 sm:px-10 md:px-16">
                        <div className="mx-auto flex max-w-5xl items-start gap-2 text-sm text-muted-foreground">
                            <StickyNote className="mt-0.5 h-4 w-4 shrink-0 text-signal" />
                            <p className="whitespace-pre-wrap">{song.notes}</p>
                        </div>
                    </div>
                ) : null}
                {song.lyrics?.trim() ? (
                    <ChordSheet
                        stage
                        videoId={vid || ''}
                        title={song.title}
                        artist={song.artist}
                        source={song.lyrics}
                        songKey={song.song_key}
                        capo={song.capo}
                        duration={song.duration_seconds}
                        bpm={bpm}
                        transpose={transposeFor ? transposeFor(song) : song.transpose || 0}
                        onSaveTranspose={onSaveTranspose ? (steps) => onSaveTranspose(song, steps) : undefined}
                        onSaveBpm={onSaveBpm ? (value) => onSaveBpm(song, value) : undefined}
                        saveLabel={saveLabel}
                        onPageEnd={go}
                    />
                ) : (
                    <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center text-muted-foreground">
                        <Music className="h-10 w-10 opacity-40" />
                        <p>Pas encore de paroles ni d&apos;accords pour ce morceau.</p>
                        <p className="text-xs">Ajoute-les depuis la fiche du morceau.</p>
                    </div>
                )}
            </div>
        </div>,
        document.body
    );
}
