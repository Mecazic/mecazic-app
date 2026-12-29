'use client';

// Grille paroles + accords. Accepte le ChordPro (« [Am]paroles ») et le
// copier-coller Ultimate Guitar (accords au-dessus des paroles) : tout passe
// par lib/chords.js.
//
// - les accords sont posés au-dessus de la bonne syllabe ET le texte revient à
//   la ligne normalement (un mot n'est jamais coupé par un accord)
// - transposition ±demi-ton avec la bonne orthographe (F → Bb, pas A#),
//   enregistrable pour tout le groupe
// - taille du texte, mode « paroles seules » (chanteurs), défilement auto
//   fluide calé sur la durée du morceau
// - `stage` : mode scène plein écran (gros texte, barre en bas, raccourcis)

import { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, RotateCcw, Play, Pause, Save, Check, Loader2, Grid3x3, Printer, AudioLines, Copy, X, SlidersHorizontal } from 'lucide-react';
import { usePlayerOptional } from '@/app/contexts/PlayerContext';
import { findSyncedLyrics } from '@/lib/music';
import { alignLyrics, usableAlignment, indexAt } from '@/lib/lyricsync';
import PrintPortal from '@/app/components/PrintPortal';
import SheetBody from '@/app/components/SheetBody';
import ChordDiagram, { PianoDiagram, BassDiagram, DiagramStrip } from '@/app/components/ChordDiagram';
import { cn } from '@/lib/utils';
import { smoothScroll } from '@/lib/motion';
import { parseSheet, transposeChord, preferFlats, spelling, capoSuggestion, simplifyChord, latinChord, sheetText, soundingKey } from '@/lib/chords';
import { useLocalState } from '@/lib/repertoire';
import { useMetronome } from '@/lib/metronome';

const SIZES = [13, 15, 17, 20, 24, 28, 34, 40];
const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5];

function Pill({ children, className }) {
    return (
        <div className={cn('flex h-9 shrink-0 items-center gap-0.5 pointer-coarse:h-11 rounded-lg border border-white/10 bg-white/[0.04] p-1', className)}>
            {children}
        </div>
    );
}

function IconBtn({ label, onClick, children, active, disabled }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label={label}
            title={label}
            disabled={disabled}
            className={cn(
                'flex h-7 min-w-7 pointer-coarse:h-9 pointer-coarse:min-w-9 items-center justify-center rounded-md px-1.5 text-muted-foreground transition-colors hover:bg-white/[0.07] hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-40',
                active && 'bg-signal/15 text-signal hover:bg-signal/20 hover:text-signal'
            )}
        >
            {children}
        </button>
    );
}

export default function ChordSheet({
    source,
    songKey = '',
    capo = 0,
    duration = null,
    bpm = null,
    title = '',
    artist = '',
    transpose = 0,
    onSaveTranspose,
    saveLabel = 'Pour le groupe',
    stage = false,
    onPageEnd = null, // mode scène : « page suivante » en bas de la grille → morceau suivant (d = 1 / -1)
    videoId = '', // vidéo YouTube du morceau : si c'est elle qui joue, le défilement peut la suivre
    compact = false,
    fill = false,
    className,
}) {
    const sheet = useMemo(() => parseSheet(source), [source]);
    // Lignes de paroles numérotées : repères pour les paroles synchronisées
    const lyricLines = useMemo(() => {
        const index = new Map();
        const texts = [];
        for (const sec of sheet.sections) {
            for (const ln of sec.lines) {
                if (ln.empty || ln.comment || ln.chordOnly) continue;
                index.set(ln, texts.length);
                texts.push(ln.segments.map((s) => s.text).join(''));
            }
        }
        return { index, texts };
    }, [sheet]);

    // métronome : tempo du morceau (100 par défaut), ajustable pour travailler plus lentement
    const [tempo, setTempo] = useState(bpm || 100);
    useEffect(() => { setTempo(bpm || 100); }, [bpm]);
    const metro = useMetronome(tempo);
    const [printing, setPrinting] = useState(false);
    const [steps, setSteps] = useState(transpose || 0);
    useEffect(() => { setSteps(transpose || 0); }, [transpose]);
    const [capoShift, setCapoShift] = useState(0);
    useEffect(() => { setCapoShift(0); }, [source, capo]);

    const [sizeIdx, setSizeIdx] = useLocalState(stage ? 'stage:size' : 'sheet:size', stage ? 4 : 1);
    const [lyricsOnly, setLyricsOnly] = useLocalState('sheet:lyricsOnly', false);
    const [simple, setSimple] = useLocalState('sheet:simple', false); // accords simplifiés (débutants)
    const [latinPref, setLatinPref] = useLocalState('sheet:latin', null); // Do Ré Mi ; null = comme la grille est écrite
    const [showTools, setShowTools] = useLocalState('sheet:tools', false); // réglages dépliés (écran bas, téléphone)
    const [showDiagrams, setShowDiagrams] = useLocalState('sheet:diagrams', false);
    const [instrument, setInstrument] = useLocalState('sheet:instrument', 'guitar'); // guitar | piano | bass | ukulele
    const [scrolling, setScrolling] = useState(false);
    const [rateIdx, setRateIdx] = useState(2);
    const [savingKey, setSavingKey] = useState('idle'); // idle | saving | saved
    const scrollRef = useRef(null);

    // Défilement calé sur la musique : la vidéo du morceau joue dans le mini-lecteur
    const player = usePlayerOptional();
    const musicMatch = Boolean(videoId && player?.current?.videoId === videoId);
    const [followPref, setFollowPref] = useLocalState('sheet:followMusic', true);
    const followMusic = musicMatch && followPref;
    const apiRef = player?.apiRef;

    // Paroles synchronisées (LRCLIB) : la grille avance ligne par ligne avec la
    // vidéo et la ligne chantée est surlignée ; sinon, proportion du morceau.
    const syncKey = followMusic && title && artist ? `${videoId}|${title}|${artist}` : '';
    const [synced, setSynced] = useState(null); // { key, lines | null }
    useEffect(() => {
        if (!syncKey || !scrolling) return undefined;
        let cancelled = false;
        const d = apiRef?.current?.duration() || duration || null;
        findSyncedLyrics({ title, artist, duration: d }).then((res) => {
            if (!cancelled) setSynced({ key: syncKey, lines: res?.lines || null });
        });
        return () => { cancelled = true; };
    }, [syncKey, scrolling, title, artist, duration, apiRef]);
    const syncMap = useMemo(() => {
        if (!synced || synced.key !== syncKey || !synced.lines) return null;
        const map = alignLyrics(lyricLines.texts, synced.lines);
        return usableAlignment(map, synced.lines) ? map : null;
    }, [synced, syncKey, lyricLines]);
    const syncRef = useRef(null);
    useEffect(() => { syncRef.current = syncMap; }, [syncMap]);
    // Décalage vidéo / paroles (clip avec une intro plus longue que la version
    // studio…) : réglé à la main par pas de 0,5 s, retenu pour chaque vidéo.
    const [syncOffset, setSyncOffset] = useLocalState(`sync:offset:${videoId || 'none'}`, 0);
    const offsetRef = useRef(0);
    useEffect(() => { offsetRef.current = Number(syncOffset) || 0; }, [syncOffset]);
    // jusqu'à ±90 s : certains clips ont une longue intro filmée
    const nudgeOffset = (delta) => setSyncOffset((o) => Math.max(-90, Math.min(90, Math.round(((Number(o) || 0) + delta) * 10) / 10)));
    // Recaler d'un geste : pendant le suivi, toucher la ligne qu'on entend
    // chanter → le décalage est réglé pour qu'elle commence maintenant (clip avec
    // une longue intro, version LRCLIB décalée…). Les ± affinent ensuite.
    const [resynced, setResynced] = useState(false);
    const resyncTimer = useRef(null);
    useEffect(() => () => clearTimeout(resyncTimer.current), []);
    const tapSync = Boolean(followMusic && syncMap && scrolling);
    const resyncAt = (e) => {
        if (!tapSync) return;
        const node = e.target.closest?.('[data-li]');
        const map = syncRef.current;
        const api = apiRef?.current;
        if (!node || !map || !api) return;
        const li = Number(node.getAttribute('data-li'));
        const hits = map.filter((m) => m.li === li);
        if (!hits.length) return;
        // la ligne écrite une fois peut être chantée plusieurs fois (refrain) :
        // on prend le passage le plus proche de l'endroit où on en est
        const now = api.time();
        const off = offsetRef.current;
        const best = hits.reduce((a, c) => (Math.abs(c.t + off - now) < Math.abs(a.t + off - now) ? c : a));
        // arrondi vers le bas : le temps corrigé tombe sur la ligne, jamais juste avant.
        // Plus de 90 s d'écart : un toucher par mégarde, on garde le réglage.
        const next = Math.floor((now - best.t) * 10) / 10;
        if (Math.abs(next) > 90) return;
        offsetRef.current = next;
        setSyncOffset(next);
        setResynced(true);
        clearTimeout(resyncTimer.current);
        resyncTimer.current = setTimeout(() => setResynced(false), 1600);
    };
    const tapClass = tapSync && '[&_[data-li]]:cursor-pointer [&_[data-li]]:rounded-md [&_[data-li]:hover]:bg-white/[0.05]';
    const offsetLabel = !syncOffset ? '±0 s' : `${syncOffset > 0 ? '+' : '−'}${Math.abs(syncOffset).toLocaleString('fr-FR', { minimumFractionDigits: 1 })} s`;

    const size = SIZES[Math.min(SIZES.length - 1, Math.max(0, sizeIdx))];
    const rate = RATES[rateIdx];
    const showChords = sheet.hasChords && !lyricsOnly;

    // Capodastre : la grille est écrite pour `capoValue` (0 = accords réels).
    // capoShift déplace le capo ; les accords affichés deviennent les formes à jouer
    // (formes = écrit + transposition − capoShift), le son reste celui de `steps`.
    const capoValue = Number(capo || sheet.meta.capo || 0);
    const totalCapo = capoValue + capoShift;
    const shapeSteps = steps - capoShift;
    // Tonalité de référence, celle qui sonne : saisie, sinon {key:} du ChordPro,
    // sinon déduite des accords (+ capo), sinon le 1er accord. shapeKey : celle
    // des formes écrites (orthographe des accords transposés).
    const keyInfo = useMemo(() => soundingKey(sheet, { songKey, capo: capoValue }), [sheet, songKey, capoValue]);
    const declaredKey = keyInfo.source === 'declared' ? keyInfo.key : '';
    const refKey = keyInfo.key;
    const shapeKey = keyInfo.shape;
    const keyFlats = preferFlats({ key: refKey, steps, chords: sheet.chords });
    const useFlats = spelling({ key: shapeKey, steps: shapeSteps, chords: sheet.chords });
    // Accords simplifiés : seulement s'ils changent quelque chose (Am7, G/B, Cadd9…)
    const canSimplify = useMemo(() => sheet.chords.some((c) => simplifyChord(c) !== c), [sheet]);
    const simpleOn = simple && canSimplify && showChords;
    const plain = (c) => (simpleOn ? simplifyChord(c) : c);
    const tx = (c) => plain(shapeSteps ? transposeChord(c, shapeSteps, useFlats) : c);
    // Accords qui sonnent (piano, basse) : pas de capo, seulement la transposition
    const soundSteps = steps + capoValue;
    const soundFlats = spelling({ key: shapeKey, steps: soundSteps, chords: sheet.chords });
    const sounding = (c) => plain(soundSteps ? transposeChord(c, soundSteps, soundFlats) : c);
    // Notation à l'écran (Do Ré Mi ou C D E) : seulement l'affichage, le calcul reste en C D E
    const latinOn = latinPref ?? sheet.latin;
    const show = (c) => (latinOn && c ? latinChord(c) : c);
    const txShown = (c) => show(tx(c));

    // ---- copier la grille en texte, telle qu'affichée (tonalité, capo, notation…)
    const [copied, setCopied] = useState(null); // 'ok' | 'error' | null
    const copySheet = async () => {
        const key = refKey ? show(steps ? transposeChord(refKey, steps, keyFlats) : refKey) : '';
        const info = showChords
            ? [key && `Tonalité ${key}`, capoValue + capoShift > 0 && `Capo ${capoValue + capoShift}`, bpm && `${bpm} BPM`].filter(Boolean).join(' · ')
            : '';
        const text = sheetText(sheet, { tx: txShown, showChords, title, artist, info });
        let ok = false;
        try {
            await navigator.clipboard.writeText(text);
            ok = true;
        } catch {
            ok = false; // presse-papiers refusé (page non sécurisée, permission)
        }
        setCopied(ok ? 'ok' : 'error');
        setTimeout(() => setCopied(null), 2200);
    };
    // accords du morceau tels qu'affichés, sans doublon (Am7 et Am → Am une seule fois)
    const shownChords = [...new Set(sheet.chords.slice(0, 24).map(tx))];
    const soundChords = [...new Set(sheet.chords.slice(0, 24).map(sounding))];
    const capoTip = useMemo(
        () => (showChords ? capoSuggestion(sheet.chords, { capo: capoValue, steps, key: shapeKey }) : null),
        [showChords, sheet, capoValue, steps, shapeKey]
    );

    // ---- défilement auto (rAF, position flottante → mouvement fluide)
    useEffect(() => {
        if (!scrolling) return undefined;
        const el = scrollRef.current;
        if (!el) return undefined;
        const max = el.scrollHeight - el.clientHeight;
        if (max <= 2) { setScrolling(false); return undefined; }
        const stop = () => setScrolling(false);
        if (followMusic) {
            // la partie « en cours » (proportion jouée du morceau) se place vers le
            // tiers haut de la zone ; mouvement lissé, immobile quand la vidéo est en pause
            let pos = el.scrollTop;
            let last = performance.now();
            let raf = 0;
            let marked = null; // ligne surlignée
            const lineNode = (li) => el.querySelector(`[data-li="${li}"]`);
            const topIn = (node) => node.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
            const mark = (node) => {
                if (node === marked) return;
                marked?.removeAttribute('data-current');
                node?.setAttribute('data-current', '');
                marked = node;
            };
            const tick = (now) => {
                const dt = Math.min(0.1, (now - last) / 1000);
                last = now;
                const api = apiRef?.current;
                const d = api?.duration() || duration || 0;
                const map = syncRef.current;
                const time = (api?.time() || 0) - (map ? offsetRef.current : 0);
                let target = null;
                if (map) {
                    // ligne par ligne, avec glissement vers la suivante pendant qu'elle approche
                    const i = indexAt(map, time);
                    const node = i >= 0 ? lineNode(map[i].li) : null;
                    if (i < 0) target = 0;
                    else if (node) {
                        let y = topIn(node);
                        const next = map[i + 1];
                        const nextNode = next && next.li > map[i].li ? lineNode(next.li) : null;
                        if (nextNode) y += (topIn(nextNode) - y) * Math.min(1, Math.max(0, (time - map[i].t) / (next.t - map[i].t)));
                        target = y - el.clientHeight * 0.35;
                    }
                    mark(node);
                } else if (d) {
                    target = Math.min(1, time / d) * el.scrollHeight - el.clientHeight * 0.35;
                }
                if (target !== null) {
                    target = Math.max(0, Math.min(el.scrollHeight - el.clientHeight, target));
                    pos += (target - pos) * Math.min(1, dt * 2.5);
                    el.scrollTop = pos;
                }
                raf = requestAnimationFrame(tick);
            };
            raf = requestAnimationFrame(tick);
            // le doigt qui glisse reprend la main ; un simple toucher sert à recaler
            el.addEventListener('wheel', stop, { passive: true });
            el.addEventListener('touchmove', stop, { passive: true });
            return () => {
                cancelAnimationFrame(raf);
                mark(null);
                el.removeEventListener('wheel', stop);
                el.removeEventListener('touchmove', stop);
            };
        }
        // vitesse ×1 : toute la grille défile en ~85 % de la durée du morceau
        const base = duration ? Math.max(2, max / (duration * 0.85)) : 24 + size; // px/s
        let pos = el.scrollTop;
        let last = performance.now();
        let raf = 0;
        const tick = (now) => {
            const dt = Math.min(0.1, (now - last) / 1000);
            last = now;
            if (Math.abs(el.scrollTop - pos) > 4) pos = el.scrollTop; // saut vers une section : on repart de là
            pos += base * rate * dt;
            el.scrollTop = pos;
            if (pos >= el.scrollHeight - el.clientHeight - 1) { setScrolling(false); return; }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        // l'utilisateur reprend la main → on s'arrête
        el.addEventListener('wheel', stop, { passive: true });
        el.addEventListener('touchstart', stop, { passive: true });
        return () => {
            cancelAnimationFrame(raf);
            el.removeEventListener('wheel', stop);
            el.removeEventListener('touchstart', stop);
        };
    }, [scrolling, rate, duration, size, followMusic, apiRef]);

    // ---- sections : « Couplet 1 · Refrain · Pont », un clic pour y aller, la
    // section en cours suit la lecture (défilement manuel, auto ou vidéo)
    const sectionNav = useMemo(() => sheet.sections
        .map((sec, i) => ({ i, label: sec.label, chorus: sec.chorus, shown: showChords || sec.lines.some((l) => l.comment || (!l.empty && !l.chordOnly)) }))
        .filter((s) => s.label && s.shown), [sheet, showChords]);
    const [activeSec, setActiveSec] = useState(-1);
    const navRef = useRef(null);
    useEffect(() => {
        const el = scrollRef.current;
        if (!el || sectionNav.length < 2) return undefined;
        let raf = 0;
        const update = () => {
            raf = 0;
            const line = el.getBoundingClientRect().top + Math.min(80, el.clientHeight * 0.25);
            // par défaut la première section (début de grille, intro courte, diagrammes au-dessus)
            let cur = sectionNav[0].i;
            for (const s of sectionNav) {
                const node = el.querySelector(`[data-sec="${s.i}"]`);
                if (node && node.getBoundingClientRect().top <= line) cur = s.i;
            }
            if (el.scrollTop <= 2) cur = sectionNav[0].i; // tout en haut : on commence au début
            // tout en bas : la dernière section, même courte, est celle qu'on lit
            if (el.scrollHeight > el.clientHeight && el.scrollTop >= el.scrollHeight - el.clientHeight - 2) cur = sectionNav[sectionNav.length - 1].i;
            setActiveSec(cur);
        };
        const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
        raf = requestAnimationFrame(update);
        el.addEventListener('scroll', onScroll, { passive: true });
        return () => { el.removeEventListener('scroll', onScroll); cancelAnimationFrame(raf); };
    }, [sectionNav]);
    useEffect(() => {
        // la puce active reste visible dans la rangée (sans faire défiler la page)
        const row = navRef.current;
        const chip = row?.querySelector(`[data-nav="${activeSec}"]`);
        if (!row || !chip || row.scrollWidth <= row.clientWidth) return;
        row.scrollTo({ left: Math.max(0, chip.offsetLeft - row.clientWidth / 2 + chip.offsetWidth / 2), behavior: smoothScroll() });
    }, [activeSec]);
    const jumpTo = (i) => {
        const el = scrollRef.current;
        const node = el?.querySelector(`[data-sec="${i}"]`);
        if (!node) return;
        const top = Math.max(0, node.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 8);
        if (scrolling && followMusic) setScrolling(false); // on quitte le suivi de la vidéo
        // pendant un défilement, saut net (le défilement auto repart de là) ; sinon, glissé
        if (scrolling) el.scrollTop = top;
        else el.scrollTo({ top, behavior: smoothScroll() });
    };
    const nextChorus = () => {
        const choruses = sectionNav.filter((s) => s.chorus);
        if (choruses.length) jumpTo((choruses.find((s) => s.i > activeSec) || choruses[0]).i);
    };

    const toggleScroll = () => {
        const el = scrollRef.current;
        if (!scrolling && el && el.scrollTop >= el.scrollHeight - el.clientHeight - 2) el.scrollTop = 0; // relancer depuis le début
        setScrolling((s) => !s);
    };

    // ---- raccourcis clavier (mode scène)
    useEffect(() => {
        if (!stage) return undefined;
        const onKey = (e) => {
            if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
            if (e.key === ' ') { e.preventDefault(); toggleScroll(); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setRateIdx((i) => Math.min(RATES.length - 1, i + 1)); }
            else if (e.key === 'ArrowDown') { e.preventDefault(); setRateIdx((i) => Math.max(0, i - 1)); }
            else if (e.key === '+' || e.key === '=') setSizeIdx((i) => Math.min(SIZES.length - 1, i + 1));
            else if (e.key === '-' || e.key === '_') setSizeIdx((i) => Math.max(0, i - 1));
            else if (e.key.toLowerCase() === 't') setSteps((s) => (s >= 11 ? 0 : s + 1));
            else if (e.key.toLowerCase() === 'm') metro.toggle();
            else if (e.key.toLowerCase() === 'r') nextChorus();
            else if (e.key === 'PageDown' || e.key === 'PageUp') {
                // pédale tourne-page : un écran plus loin ; au bout de la grille, le morceau d'à côté
                const el = scrollRef.current;
                if (!el) return;
                e.preventDefault();
                const down = e.key === 'PageDown';
                const atEdge = down ? el.scrollTop >= el.scrollHeight - el.clientHeight - 2 : el.scrollTop <= 2;
                if (atEdge) { onPageEnd?.(down ? 1 : -1); return; }
                if (scrolling && followMusic) setScrolling(false); // on reprend la main sur la vidéo
                const top = el.scrollTop + (down ? 1 : -1) * Math.round(el.clientHeight * 0.85);
                // pendant le défilement auto, saut net (il repart de là) ; sinon, glissé
                if (scrolling) el.scrollTop = top;
                else el.scrollTo({ top, behavior: smoothScroll() });
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }); // dépend de toggleScroll (état courant) : on ré-attache à chaque rendu

    const changeSteps = (d) => {
        setSavingKey('idle');
        setSteps((s) => {
            const n = s + d;
            return n > 11 ? n - 12 : n < -11 ? n + 12 : n;
        });
    };

    const saveTranspose = async () => {
        if (!onSaveTranspose) return;
        setSavingKey('saving');
        try {
            await onSaveTranspose(steps);
            setSavingKey('saved');
            setTimeout(() => setSavingKey('idle'), 1600);
        } catch {
            setSavingKey('idle');
        }
    };

    const stepLabel = steps === 0 ? '±0' : steps > 0 ? `+${steps}` : `${steps}`;
    const keyLabel = refKey
        ? (steps ? `${show(refKey)} → ${show(transposeChord(refKey, steps, keyFlats))}` : show(refKey))
        : stepLabel;

    // ------------------------------------------------------------------ barre d'outils
    // Écran bas ou téléphone : taille, métronome, capo et copie se replient
    // derrière « Réglages », pour laisser la place aux paroles.
    const folded = !stage && (showTools ? 'tight:animate-in tight:fade-in tight:duration-200' : 'tight:hidden');
    const foldedActive = totalCapo > 0 || metro.running;
    const toolbar = (
        <div
            className={cn(
                'flex flex-wrap items-center gap-2',
                stage && 'max-sm:flex-nowrap max-sm:overflow-x-auto sm:justify-center [scrollbar-width:none]'
            )}
        >
            {(sheet.hasChords || declaredKey) && (
                <Pill>
                    <IconBtn label="Transposer d'un demi-ton vers le bas" onClick={() => changeSteps(-1)}>
                        <Minus className="h-3.5 w-3.5" />
                    </IconBtn>
                    <span
                        className="min-w-[64px] px-1 text-center font-mono text-xs font-semibold text-cream"
                        title={declaredKey ? 'Tonalité' : keyInfo.source === 'guessed' ? `Tonalité déduite des accords${capoValue ? ` (capo ${capoValue} compris)` : ''}` : refKey ? 'Tonalité devinée d\'après le premier accord' : 'Transposition'}
                    >
                        {keyLabel}
                        {refKey && steps !== 0 && (
                            <span className="ml-1 text-[10px] text-muted-foreground">({stepLabel})</span>
                        )}
                    </span>
                    <IconBtn label="Transposer d'un demi-ton vers le haut" onClick={() => changeSteps(1)}>
                        <Plus className="h-3.5 w-3.5" />
                    </IconBtn>
                    {steps !== (transpose || 0) && (
                        <IconBtn label="Revenir à la tonalité du groupe" onClick={() => { setSteps(transpose || 0); setSavingKey('idle'); }}>
                            <RotateCcw className="h-3.5 w-3.5" />
                        </IconBtn>
                    )}
                    {onSaveTranspose && (steps !== (transpose || 0) || savingKey === 'saved') && (
                        <button
                            type="button"
                            onClick={saveTranspose}
                            disabled={savingKey === 'saving'}
                            className={cn(
                                'ml-0.5 flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-semibold transition-colors',
                                savingKey === 'saved' ? 'bg-chart-3/15 text-chart-3' : 'bg-signal/15 text-signal hover:bg-signal/25'
                            )}
                            title="Tout le groupe verra le morceau dans cette tonalité"
                        >
                            {savingKey === 'saving' ? <Loader2 className="h-3 w-3 animate-spin" /> : savingKey === 'saved' ? <Check className="h-3 w-3" /> : <Save className="h-3 w-3" />}
                            {savingKey === 'saved' ? 'Enregistré' : saveLabel}
                        </button>
                    )}
                </Pill>
            )}

            <Pill className={cn(folded)}>
                <IconBtn label="Texte plus petit" onClick={() => setSizeIdx((i) => Math.max(0, i - 1))} disabled={sizeIdx <= 0}>
                    <span className="text-[11px] font-bold">A</span>
                </IconBtn>
                <IconBtn label="Texte plus grand" onClick={() => setSizeIdx((i) => Math.min(SIZES.length - 1, i + 1))} disabled={sizeIdx >= SIZES.length - 1}>
                    <span className="text-[15px] font-bold leading-none">A</span>
                </IconBtn>
            </Pill>

            {sheet.hasChords && (
                <Pill>
                    <IconBtn label="Afficher les accords" active={!lyricsOnly} onClick={() => setLyricsOnly(false)}>
                        <span className="px-1 text-[11px] font-semibold">Accords</span>
                    </IconBtn>
                    <IconBtn label="Paroles seules (pour le chant)" active={lyricsOnly} onClick={() => setLyricsOnly(true)}>
                        <span className="px-1 text-[11px] font-semibold">Paroles</span>
                    </IconBtn>
                    {canSimplify && !lyricsOnly && (
                        <>
                            <span className="mx-0.5 h-4 w-px bg-white/10" aria-hidden="true" />
                            <IconBtn label={simple ? 'Revenir aux accords complets' : 'Accords simplifiés pour débuter (Am7 → Am, G/B → G, Cadd9 → C)'} active={simple} onClick={() => setSimple((v) => !v)}>
                                <span className="px-1 text-[11px] font-semibold">Simples</span>
                            </IconBtn>
                        </>
                    )}
                    {!lyricsOnly && (
                        <>
                            <span className="mx-0.5 h-4 w-px bg-white/10" aria-hidden="true" />
                            <IconBtn label={latinOn ? 'Notation anglaise (Am, C, G)' : 'Notation française (Lam, Do, Sol)'} active={latinOn} onClick={() => setLatinPref(!latinOn)}>
                                <span className="px-1 text-[11px] font-semibold">Do Ré</span>
                            </IconBtn>
                        </>
                    )}
                </Pill>
            )}

            {/* sur téléphone en mode scène, le défilement passe en tête (la barre défile horizontalement) */}
            <Pill className={cn(scrolling && 'border-signal/40', stage && 'max-sm:order-first')}>
                <IconBtn
                    label={scrolling ? 'Arrêter le défilement' : followMusic ? 'Défiler au rythme de la vidéo' : 'Défilement automatique'}
                    onClick={toggleScroll}
                    active={scrolling}
                >
                    {scrolling ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    <span className="ml-1 hidden text-[11px] font-semibold sm:inline">{followMusic ? 'Suivre' : 'Défiler'}</span>
                </IconBtn>
                {musicMatch && (
                    <IconBtn
                        label={followPref
                            ? (syncMap ? 'Calé sur la vidéo, ligne par ligne (paroles synchronisées) — cliquer pour une vitesse fixe' : 'Calé sur la vidéo — cliquer pour une vitesse fixe')
                            : 'Caler le défilement sur la vidéo qui joue'}
                        onClick={() => setFollowPref((f) => !f)}
                        active={followPref}
                    >
                        <AudioLines className="h-3.5 w-3.5" />
                        {followMusic && syncMap && <span className="ml-1 hidden text-[10px] font-semibold sm:inline animate-in fade-in duration-300">Synchro</span>}
                    </IconBtn>
                )}
                {followMusic && syncMap && (
                    <>
                        <IconBtn label="Paroles plus tôt (−0,5 s)" onClick={() => nudgeOffset(-0.5)}>
                            <Minus className="h-3 w-3" />
                        </IconBtn>
                        <button
                            type="button"
                            onClick={() => setSyncOffset(0)}
                            title="Décalage entre la vidéo et les paroles (cliquer pour remettre à zéro). Astuce : touche la ligne que tu entends chanter pour recaler d'un coup."
                            aria-label={`Décalage des paroles : ${offsetLabel}. Remettre à zéro`}
                            className={cn('min-w-[46px] rounded-md text-center font-mono text-[11px] transition-colors duration-300 hover:text-cream', resynced ? 'bg-signal/20 text-cream' : syncOffset ? 'text-signal' : 'text-muted-foreground')}
                        >
                            {offsetLabel}
                        </button>
                        <span className="sr-only" aria-live="polite">{resynced ? `Paroles recalées : ${offsetLabel}` : ''}</span>
                        <IconBtn label="Paroles plus tard (+0,5 s)" onClick={() => nudgeOffset(0.5)}>
                            <Plus className="h-3 w-3" />
                        </IconBtn>
                    </>
                )}
                {!followMusic && (
                    <>
                        <IconBtn label="Ralentir" onClick={() => setRateIdx((i) => Math.max(0, i - 1))} disabled={rateIdx <= 0}>
                            <Minus className="h-3 w-3" />
                        </IconBtn>
                        <span className="min-w-[34px] text-center font-mono text-[11px] text-muted-foreground">×{rate}</span>
                        <IconBtn label="Accélérer" onClick={() => setRateIdx((i) => Math.min(RATES.length - 1, i + 1))} disabled={rateIdx >= RATES.length - 1}>
                            <Plus className="h-3 w-3" />
                        </IconBtn>
                    </>
                )}
            </Pill>

            <Pill className={cn(metro.running && 'border-signal/40', folded)}>
                <IconBtn
                    label={metro.running ? 'Arrêter le métronome' : `Métronome (${tempo} BPM)${bpm ? '' : ' — tempo du morceau inconnu, 100 par défaut'}`}
                    onClick={metro.toggle}
                    active={metro.running}
                >
                    <span className="flex items-center gap-1.5">
                        {/* 4 points : le premier temps est accentué */}
                        <span className="flex items-center gap-0.5" aria-hidden="true">
                            {[0, 1, 2, 3].map((i) => (
                                <span
                                    key={i}
                                    className={cn(
                                        'h-1.5 w-1.5 rounded-full transition-[background-color,transform] duration-75',
                                        metro.beat === i ? (i === 0 ? 'scale-125 bg-signal' : 'bg-cream') : 'bg-white/20'
                                    )}
                                />
                            ))}
                        </span>
                        <span className={cn('font-mono text-[11px] font-semibold', !bpm && !metro.running && 'opacity-60')}>{tempo}</span>
                    </span>
                </IconBtn>
                <IconBtn label="Tempo −4" onClick={() => setTempo((t) => Math.max(30, t - 4))} disabled={tempo <= 30}>
                    <Minus className="h-3 w-3" />
                </IconBtn>
                <IconBtn label="Tempo +4" onClick={() => setTempo((t) => Math.min(300, t + 4))} disabled={tempo >= 300}>
                    <Plus className="h-3 w-3" />
                </IconBtn>
                {/* tempo ressenti deux fois plus lent ou plus rapide que celui trouvé */}
                <IconBtn label={tempo >= 120 ? 'Moitié du tempo' : 'Double du tempo'} onClick={() => setTempo((t) => (t >= 120 ? Math.round(t / 2) : t * 2))}>
                    <span className="font-mono text-[10px]">{tempo >= 120 ? '÷2' : '×2'}</span>
                </IconBtn>
                {bpm && tempo !== bpm ? (
                    <IconBtn label={`Revenir au tempo du morceau (${bpm})`} onClick={() => setTempo(bpm)}>
                        <span className="font-mono text-[10px]">{Math.round((tempo / bpm) * 100)}%</span>
                    </IconBtn>
                ) : null}
            </Pill>

            {showChords ? (
                <Pill className={cn(totalCapo > 0 && 'border-signal/30', folded)}>
                    <IconBtn label="Capo une case plus bas" onClick={() => setCapoShift((n) => n - 1)} disabled={totalCapo <= 0}>
                        <Minus className="h-3 w-3" />
                    </IconBtn>
                    <span
                        className={cn('min-w-[58px] px-0.5 text-center font-mono text-[11px] font-semibold', totalCapo > 0 ? 'text-signal' : 'text-muted-foreground')}
                        title="Les accords affichés sont les formes à jouer avec ce capodastre"
                    >
                        {totalCapo > 0 ? `Capo ${totalCapo}` : 'Sans capo'}
                    </span>
                    <IconBtn label="Capo une case plus haut" onClick={() => setCapoShift((n) => n + 1)} disabled={totalCapo >= 9}>
                        <Plus className="h-3 w-3" />
                    </IconBtn>
                    {capoTip && capoTip.capo !== totalCapo && (
                        <button
                            type="button"
                            onClick={() => setCapoShift(capoTip.capo - capoValue)}
                            className="ml-0.5 flex h-7 items-center rounded-md bg-signal/15 px-2 text-[11px] font-semibold text-signal transition-colors hover:bg-signal/25 animate-in fade-in duration-300"
                            title={`Formes plus faciles : ${capoTip.shapes.map(show).join(' ')}`}
                        >
                            {capoTip.capo > 0 ? `Capo ${capoTip.capo} ?` : 'Sans capo ?'}
                        </button>
                    )}
                    {capoShift !== 0 && (
                        <IconBtn label={capoValue ? `Revenir au capo de la grille (${capoValue})` : 'Revenir sans capo'} onClick={() => setCapoShift(0)}>
                            <RotateCcw className="h-3.5 w-3.5" />
                        </IconBtn>
                    )}
                </Pill>
            ) : capoValue > 0 ? (
                <span className="rounded-md border border-signal/30 bg-signal/10 px-2 py-1 font-mono text-[11px] font-semibold text-signal">
                    Capo {capoValue}
                </span>
            ) : null}

            {!stage && (
                <button
                    type="button"
                    onClick={() => setShowTools((v) => !v)}
                    aria-expanded={showTools}
                    title="Taille du texte, métronome, capo, copie et impression"
                    className={cn(
                        'relative hidden h-9 shrink-0 items-center gap-1.5 rounded-lg border border-white/10 px-2.5 text-[11px] font-semibold transition-colors tight:flex pointer-coarse:h-11',
                        showTools ? 'bg-white/[0.1] text-cream' : 'bg-white/[0.04] text-muted-foreground hover:text-cream'
                    )}
                >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    Réglages
                    {foldedActive && !showTools && (
                        <span className="h-1.5 w-1.5 rounded-full bg-signal" title={totalCapo > 0 ? `Capo ${totalCapo}` : 'Métronome en marche'} />
                    )}
                </button>
            )}

            {!stage && (
                <Pill className={cn('ml-auto', folded)}>
                    <IconBtn
                        label={copied === 'ok' ? 'Grille copiée' : copied === 'error' ? 'Copie impossible ici' : 'Copier la grille en texte, telle qu\'affichée (WhatsApp, Discord, notes)'}
                        onClick={copySheet}
                    >
                        {copied === 'ok' ? (
                            <Check className="h-3.5 w-3.5 text-chart-3 animate-in zoom-in-50 duration-200" />
                        ) : copied === 'error' ? (
                            <X className="h-3.5 w-3.5 text-destructive" />
                        ) : (
                            <Copy className="h-3.5 w-3.5" />
                        )}
                    </IconBtn>
                    <IconBtn label="Imprimer la grille telle qu'affichée (tonalité, accords ou paroles seules)" onClick={() => setPrinting(true)}>
                        <Printer className="h-3.5 w-3.5" />
                    </IconBtn>
                </Pill>
            )}
        </div>
    );

    // ------------------------------------------------------------------ grille
    const renderGrid = (fontSize) => (
        <SheetBody sheet={sheet} tx={txShown} showChords={showChords} lineIndex={lyricLines.index} fontSize={fontSize} />
    );
    const grid = renderGrid(`${size}px`);

    // Impression : exactement ce qui est affiché (tonalité choisie, accords ou paroles seules)
    const lineCount = sheet.sections.reduce((t, sec) => t + sec.lines.length + 1, 0);
    const shownKey = refKey ? show(steps ? transposeChord(refKey, steps, keyFlats) : refKey) : '';
    const printView = printing && (
        <PrintPortal onDone={() => setPrinting(false)}>
            <div className="print-sheet">
                <header className="print-head">
                    <div>
                        <div className="print-group">{title || 'Grille'}</div>
                        {artist && <div className="print-meta" style={{ textAlign: 'left' }}>{artist}</div>}
                    </div>
                    <div className="print-meta">
                        {[shownKey && `Tonalité ${shownKey}`, totalCapo > 0 && `Capo ${totalCapo}`, bpm && `${bpm} BPM`].filter(Boolean).join('  ·  ')}
                    </div>
                </header>
                {/* diagrammes affichés à l'écran : imprimés aussi, pour le même instrument */}
                {showChords && showDiagrams && sheet.chords.length > 0 && (
                    <div className="print-diagrams">
                        <DiagramStrip
                            items={(instrument === 'guitar' ? shownChords : soundChords).map((c) => ({ name: c, label: show(c) }))}
                            instrument={instrument}
                            noteName={show}
                        />
                    </div>
                )}
                <div className={cn('print-chords', lineCount > 46 && 'print-cols-2')}>
                    {renderGrid(lineCount > 46 ? '10.5pt' : '12.5pt')}
                </div>
            </div>
        </PrintPortal>
    );

    const sectionBar = sectionNav.length >= 2 && (
        <nav
            ref={navRef}
            aria-label="Sections du morceau"
            className={cn('relative flex shrink-0 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', stage && 'px-5 pt-3 sm:px-10 md:px-16')}
        >
            {sectionNav.map((s) => (
                <button
                    key={s.i}
                    type="button"
                    data-nav={s.i}
                    onClick={() => jumpTo(s.i)}
                    aria-current={activeSec === s.i ? 'location' : undefined}
                    title={`Aller à : ${s.label}`}
                    className={cn(
                        'flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 font-medium transition-[color,background-color,border-color] duration-200',
                        stage ? 'h-8 text-xs' : 'h-7 text-[11px]',
                        activeSec === s.i
                            ? 'border-signal/50 bg-signal/15 text-cream'
                            : 'border-white/10 bg-white/[0.03] text-muted-foreground hover:border-white/20 hover:text-cream'
                    )}
                >
                    <span className={cn('h-1.5 w-1.5 rounded-full', s.chorus ? 'bg-signal' : 'bg-muted-foreground/50')} aria-hidden="true" />
                    {s.label}
                </button>
            ))}
        </nav>
    );

    if (stage) {
        return (
            <div className={cn('relative flex min-h-0 flex-1 flex-col', className)}>
                {sectionBar}
                <div ref={scrollRef} onClick={resyncAt} className={cn('min-h-0 flex-1 overflow-y-auto px-5 pb-24 pt-6 sm:px-10 md:px-16', tapClass)}>
                    <div className="mx-auto max-w-5xl">{grid}</div>
                </div>
                {/* commandes posées sous les paroles : elles n'en cachent aucune */}
                <div className="shrink-0 border-t border-white/10 bg-white/[0.04] px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
                    {toolbar}
                </div>
            </div>
        );
    }

    if (compact) return <div className={className}>{grid}</div>;

    return (
        <div className={cn('flex flex-col gap-3', fill && 'min-h-0 flex-1', className)}>
            {toolbar}
            {printView}
            {showChords && sheet.chords.length > 0 && (
            <div className="flex shrink-0 flex-col gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                    <>
                        <span className="mr-1 text-xs font-medium text-muted-foreground">Accords</span>
                        {shownChords.map((c) => (
                            <span key={c} className="rounded-md border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-signal">
                                {show(c)}
                            </span>
                        ))}
                        <button
                            type="button"
                            onClick={() => setShowDiagrams((v) => !v)}
                            aria-expanded={showDiagrams}
                            className={cn(
                                'ml-1 flex h-6 pointer-coarse:h-9 items-center gap-1 rounded-md px-2 text-[11px] font-semibold transition-colors',
                                showDiagrams ? 'bg-signal/15 text-signal' : 'text-muted-foreground hover:bg-white/[0.06] hover:text-cream'
                            )}
                            title="Doigtés des accords du morceau (guitare, piano, basse ou ukulélé)"
                        >
                            <Grid3x3 className="h-3 w-3" />
                            Diagrammes
                        </button>
                        {showDiagrams && (
                            <div className="flex h-6 pointer-coarse:h-9 items-center rounded-md border border-white/10 p-0.5 animate-in fade-in duration-200" role="radiogroup" aria-label="Instrument des diagrammes">
                                {[['guitar', 'Guitare'], ['piano', 'Piano'], ['bass', 'Basse'], ['ukulele', 'Ukulélé']].map(([v, label]) => (
                                    <button
                                        key={v}
                                        type="button"
                                        role="radio"
                                        aria-checked={instrument === v}
                                        onClick={() => setInstrument(v)}
                                        className={cn(
                                            'h-full rounded px-1.5 pointer-coarse:px-2.5 text-[11px] font-semibold transition-colors',
                                            instrument === v ? 'bg-white/[0.1] text-cream' : 'text-muted-foreground hover:text-cream'
                                        )}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>
                        )}
                    </>
                </div>
            </div>
            )}
            {sectionBar}
            <div
                ref={scrollRef}
                onClick={resyncAt}
                className={cn(
                    'overflow-y-auto rounded-xl border border-white/10 bg-black/25 p-4 sm:p-5',
                    tapClass,
                    fill ? 'max-sm:max-h-[72dvh] sm:min-h-[140px] sm:flex-1' : 'max-h-[min(58dvh,560px)]'
                )}
            >
                {/* diagrammes dans la zone qui défile : jamais de débordement */}
                {showChords && showDiagrams && sheet.chords.length > 0 && (
                    <div className="mb-4 flex gap-2 overflow-x-auto border-b border-white/10 pb-3 animate-in fade-in slide-in-from-top-1 duration-200">
                        {instrument === 'piano'
                            ? soundChords.map((c) => <PianoDiagram key={c} name={c} label={show(c)} noteName={show} />)
                            : instrument === 'bass'
                            // la basse joue les notes réelles (pas de capo), comme le piano
                            ? soundChords.map((c) => <BassDiagram key={c} name={c} label={show(c)} noteName={show} />)
                            : instrument === 'ukulele'
                            // le ukulélé joue les accords réels (pas le capo de la guitare)
                            ? soundChords.map((c) => <ChordDiagram key={c} name={c} label={show(c)} instrument="ukulele" />)
                            : shownChords.map((c) => <ChordDiagram key={c} name={c} label={show(c)} />)}
                    </div>
                )}
                {grid}
            </div>
        </div>
    );
}
