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
import { Minus, Plus, RotateCcw, Play, Pause, Save, Check, Loader2, Grid3x3, Printer, AudioLines, Copy, X, Timer, Headphones } from 'lucide-react';
import { usePlayerOptional } from '@/app/contexts/PlayerContext';
import { findSyncedLyrics } from '@/lib/music';
import { alignLyrics, usableAlignment, indexAt, timeOfLine } from '@/lib/lyricsync';
import PrintPortal from '@/app/components/PrintPortal';
import SheetBody from '@/app/components/SheetBody';
import ChordDiagram, { PianoDiagram, BassDiagram, DiagramStrip } from '@/app/components/ChordDiagram';
import { cn } from '@/lib/utils';
import { smoothScroll } from '@/lib/motion';
import { parseSheet, transposeChord, preferFlats, spelling, capoSuggestion, simplifyChord, latinChord, sheetText, soundingKey } from '@/lib/chords';
import { useLocalState } from '@/lib/repertoire';
import { useMetronome } from '@/lib/metronome';
import { useWakeLock } from '@/lib/wakelock';

const SIZES = [13, 15, 17, 20, 24, 28, 34, 40];
const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5];
const clampBpm = (n) => Math.max(30, Math.min(300, Math.round(n)));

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

// Tempo : on clique sur le chiffre, on tape, Entrée (ou clic ailleurs) valide
function BpmInput({ value, onCommit, dim }) {
    const [draft, setDraft] = useState(null); // null = pas en train de taper
    const commit = () => {
        if (draft) onCommit(clampBpm(Number(draft)));
        setDraft(null);
    };
    return (
        <input
            type="text"
            inputMode="numeric"
            maxLength={3}
            value={draft ?? value}
            onFocus={(e) => { setDraft(String(value)); const el = e.currentTarget; requestAnimationFrame(() => el.select()); }}
            onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))}
            onBlur={commit}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            aria-label="Tempo en BPM"
            title="Cliquer pour taper le tempo (30 à 300)"
            className={cn('h-7 w-9 pointer-coarse:h-9 pointer-coarse:w-12 pointer-coarse:text-base cursor-text rounded-md bg-white/[0.06] text-center font-mono text-[11px] font-semibold text-cream outline-none transition-colors hover:bg-white/[0.1] focus:bg-white/[0.12] focus:ring-2 focus:ring-ring/60', dim && 'text-muted-foreground')}
        />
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
    onSaveBpm, // (bpm) => Promise : enregistre le tempo pour le groupe
    saveLabel = 'Pour le groupe',
    stage = false,
    onPageEnd = null, // mode scène : « page suivante » en bas de la grille → morceau suivant (d = 1 / -1)
    videoId = '', // vidéo YouTube du morceau : si c'est elle qui joue, le défilement peut la suivre
    compact = false,
    fill = false,
    locked = false, // téléphone : la fiche défile d'abord (l'en-tête s'efface), les paroles ensuite
    leading = null, // bouton posé avant la barre d'outils
    onActiveChange, // (bool) : un défilement ou la musique vient de démarrer / s'arrêter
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
    // ÷2 / ×2 : même vitesse, comptée autrement ; le défilement Auto ne change donc pas
    const [feel, setFeel] = useState(1);
    useEffect(() => { setTempo(bpm || 100); setFeel(1); }, [bpm]);
    const typeTempo = (n) => {
        if (bpm && n === Math.round(bpm / 2)) setFeel(0.5);
        else if (bpm && n === bpm * 2) setFeel(2);
        else setFeel(1);
        setTempo(n);
    };
    const [savingBpm, setSavingBpm] = useState(false);
    const saveBpm = async () => {
        setSavingBpm(true);
        try { await onSaveBpm(tempo); } catch { /* le parent affiche l'erreur */ } finally { setSavingBpm(false); }
    };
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
    const [showDiagrams, setShowDiagrams] = useLocalState('sheet:diagrams', false);
    const [instrument, setInstrument] = useLocalState('sheet:instrument', 'guitar'); // guitar | piano | bass | ukulele
    // Défilement : 'manual' (vitesse choisie), 'auto' (minutage des paroles, sans
    // musique), 'music' (suit la vidéo qui joue) ; null = arrêté
    const [mode, setMode] = useState(null);
    const [rateIdx, setRateIdx] = useState(2);
    const [autoRate, setAutoRate] = useState(100); // % de la vitesse du morceau, par pas de 5
    const [savingKey, setSavingKey] = useState('idle'); // idle | saving | saved
    const scrollRef = useRef(null);

    // Un seul des trois à la fois. La musique du morceau joue ⇔ mode « Écouter » ;
    // lancer Défiler ou Auto la met en pause, la relancer les arrête.
    const player = usePlayerOptional();
    const musicMatch = Boolean(videoId && player?.current?.videoId === videoId);
    const playing = Boolean(musicMatch && player.isPlaying);
    const apiRef = player?.apiRef;
    useEffect(() => { setMode((m) => (playing ? 'music' : m === 'music' ? null : m)); }, [playing]);

    // Durée réelle du clip : c'est elle qui désigne la bonne version des paroles
    // minutées (la fiche peut porter celle d'une version acoustique, live…)
    const [clipDuration, setClipDuration] = useLocalState(`clip:duration:${videoId || 'none'}`, 0);
    const [clipTimeout, setClipTimeout] = useState(false);
    useEffect(() => {
        if (!musicMatch || clipDuration) return undefined;
        let tries = 0;
        const t = setInterval(() => {
            const api = apiRef.current;
            const d = api?.videoId() === videoId ? Math.round(api.duration()) : 0;
            tries += 1;
            if (d) setClipDuration(d);
            else if (tries > 32) setClipTimeout(true); // 8 s : on se contente de la fiche
            else return;
            clearInterval(t);
        }, 250);
        return () => clearInterval(t);
    }, [musicMatch, clipDuration, videoId, apiRef, setClipDuration]);
    const songDuration = clipDuration || duration || null;
    const durationKnown = Boolean(clipDuration) || !musicMatch || clipTimeout;

    // Paroles minutées (LRCLIB) ; sans elles, proportion de la durée du morceau
    const syncKey = !compact && title && artist ? `${title}|${artist}|${songDuration}` : '';
    const [synced, setSynced] = useState(null); // { key, lines | null }
    useEffect(() => {
        if (!syncKey || !durationKnown) return undefined;
        let cancelled = false;
        findSyncedLyrics({ title, artist, duration: songDuration }).then((res) => {
            if (!cancelled) setSynced({ key: syncKey, lines: res?.lines || null, duration: res?.duration || null });
        });
        return () => { cancelled = true; };
    }, [syncKey, durationKnown, title, artist, songDuration]);
    // clip monté autrement que la version des paroles : le calage ne peut pas être exact
    const otherCut = Boolean(clipDuration && synced?.key === syncKey && synced.duration && Math.abs(synced.duration - clipDuration) > 3);
    const syncLoading = Boolean(syncKey) && synced?.key !== syncKey;
    const syncMap = useMemo(() => {
        if (!synced || synced.key !== syncKey || !synced.lines) return null;
        const map = alignLyrics(lyricLines.texts, synced.lines);
        return usableAlignment(map, synced.lines) ? map : null;
    }, [synced, syncKey, lyricLines]);
    const syncRef = useRef({ map: null, loading: false });
    useEffect(() => { syncRef.current = { map: syncMap, loading: syncLoading }; }, [syncMap, syncLoading]);

    // Décalage vidéo / paroles (clip monté autrement que le disque) : seulement par
    // les boutons ± 0,5 s, jamais en cliquant une ligne. Retenu pour chaque vidéo.
    const [syncOffset, setSyncOffset] = useLocalState(`sync:adjust:${videoId || 'none'}`, 0);
    const offsetRef = useRef(0);
    useEffect(() => { offsetRef.current = Number(syncOffset) || 0; }, [syncOffset]);
    const nudgeOffset = (delta) => setSyncOffset((o) => Math.max(-90, Math.min(90, Math.round(((Number(o) || 0) + delta) * 10) / 10)));
    const offsetLabel = !syncOffset ? '±0 s' : `${syncOffset > 0 ? '+' : '−'}${Math.abs(syncOffset).toLocaleString('fr-FR', { minimumFractionDigits: 1 })} s`;

    // Défilement Auto : avance dans le minutage des paroles, au tempo choisi
    const clock = useRef(0);
    const autoSpeed = (autoRate / 100) * (bpm ? tempo / (bpm * feel) : 1);
    const speedRef = useRef(1);
    useEffect(() => { speedRef.current = autoSpeed; }, [autoSpeed]);

    const topOf = (node) => {
        const el = scrollRef.current;
        return node.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
    };
    // Aller à une ligne : la musique s'y place, comme sur Spotify
    const canSeek = musicMatch && (mode === 'music' || !mode);
    const goToLine = (node) => {
        const { map, loading } = syncRef.current;
        const api = apiRef.current;
        if (loading || !api) return;
        const d = api.duration() || duration || 0;
        const t = map
            ? timeOfLine(map, Number(node.getAttribute('data-li')), api.time() - offsetRef.current)
            : (topOf(node) / scrollRef.current.scrollHeight) * d;
        api.seek(Math.max(0, t + (map ? offsetRef.current : 0) + 0.05));
        player.resume();
        setMode('music');
    };
    const onTapLine = (e) => {
        if (!canSeek || window.getSelection()?.toString()) return; // texte en cours de sélection
        const node = e.target.closest?.('[data-li]');
        if (!node) return;
        goToLine(node);
    };
    // survol seulement à la souris : au doigt, la ligne touchée resterait grisée
    const tapClass = canSeek && '[&_[data-li]]:cursor-pointer [&_[data-li]]:rounded-md [@media(hover:hover)]:[&_[data-li]:hover]:bg-white/[0.05]';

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

    const snapRef = useRef(false);
    // ---- défilement (rAF, position flottante → mouvement fluide)
    useEffect(() => {
        const el = scrollRef.current;
        if (!mode || !el) return undefined;
        const stop = () => setMode(null);
        let pos = el.scrollTop;
        let last = performance.now();
        let raf = 0;
        let marked = null; // ligne surlignée
        const mark = (node) => {
            if (node === marked) return;
            marked?.removeAttribute('data-current');
            node?.setAttribute('data-current', '');
            marked = node;
        };
        const topIn = (node) => node.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;

        // hauteur du texte chanté à l'instant `time`, en glissant d'une ligne à la suivante
        const lineAt = (li) => el.querySelector(`[data-li="${li}"]`);
        const heightAt = (map, time) => {
            const i = Math.max(0, indexAt(map, time));
            let from = i;
            while (from > 0 && map[from - 1].li === map[i].li) from -= 1; // ligne chantée plusieurs fois de suite
            let to = i + 1;
            while (to < map.length && map[to].li === map[i].li) to += 1;
            const y = topIn(lineAt(map[i].li));
            if (to >= map.length || map[to].li < map[i].li) return y;
            const share = (time - map[from].t) / (map[to].t - map[from].t);
            return y + (topIn(lineAt(map[to].li)) - y) * Math.min(1, Math.max(0, share));
        };

        // allure régulière : ×1 = toute la grille en ~85 % de la durée du morceau
        const steady = (dt, speed) => {
            const max = el.scrollHeight - el.clientHeight;
            pos += (songDuration ? Math.max(2, max / (songDuration * 0.85)) : 24 + size) * speed * dt;
            el.scrollTop = pos;
            return pos < max - 1;
        };
        const manualTick = (dt) => {
            if (Math.abs(el.scrollTop - pos) > 4) pos = el.scrollTop; // saut : on repart de là
            return steady(dt, rate);
        };

        // Auto : part aussitôt de ce qu'on a sous les yeux (jamais d'attente d'intro)
        // et avance comme le chant. Rien n'est surligné.
        let shift = null; // écart entre la grille et le texte chanté, fixé au départ
        const autoTick = (dt, elapsed) => {
            const { map } = syncRef.current;
            if (Math.abs(el.scrollTop - pos) > 4) { pos = el.scrollTop; shift = null; }
            if (!map) return steady(dt, speedRef.current); // minutage pas encore là, ou inexistant
            if (shift === null) {
                const node = [...el.querySelectorAll('[data-li]')].find((n) => topIn(n) >= pos - 2);
                if (!node) return false;
                clock.current = timeOfLine(map, Number(node.getAttribute('data-li')), clock.current);
                shift = pos - heightAt(map, clock.current);
            }
            clock.current += elapsed * speedRef.current;
            const max = el.scrollHeight - el.clientHeight;
            const target = Math.max(0, Math.min(max, heightAt(map, clock.current) + shift));
            pos += (target - pos) * Math.min(1, dt * 4);
            el.scrollTop = pos;
            if (clock.current > map[map.length - 1].t + 5) return false;
            // en bas, sauf s'il faut encore remonter à un refrain écrit une seule fois
            const i = Math.max(0, indexAt(map, clock.current));
            return pos < max - 1 || map.slice(i).some((m) => m.li < map[i].li);
        };

        // Musique : la ligne chantée est surlignée et vient au tiers haut
        const musicTick = (dt) => {
            const { map, loading } = syncRef.current;
            const api = apiRef.current;
            if (loading || !api || api.videoId() !== videoId) return true;
            const d = api.duration() || songDuration || 0;
            // un quart de seconde d'avance : l'œil arrive sur la ligne avec la voix
            const time = api.time() - (map ? offsetRef.current - 0.25 : 0);
            let target = null;
            if (map) {
                const i = indexAt(map, time);
                mark(i >= 0 ? lineAt(map[i].li) : null);
                target = i < 0 ? 0 : heightAt(map, time) - el.clientHeight * 0.35;
            } else if (d) target = Math.min(1, time / d) * el.scrollHeight - el.clientHeight * 0.35;
            if (target !== null) {
                target = Math.max(0, Math.min(el.scrollHeight - el.clientHeight, target));
                pos += (target - pos) * (snapRef.current ? 1 : Math.min(1, dt * 2.5));
                snapRef.current = false;
                el.scrollTop = pos;
            }
            return true;
        };

        const tick = (now) => {
            const elapsed = (now - last) / 1000;
            last = now;
            const dt = Math.min(0.1, elapsed);
            const on = mode === 'manual' ? manualTick(dt) : mode === 'auto' ? autoTick(dt, elapsed) : musicTick(dt);
            if (!on) { stop(); return; }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        // l'utilisateur reprend la main → on s'arrête. En suivi, un simple toucher
        // sert à choisir une ligne : seul le doigt qui glisse arrête.
        const touch = mode === 'music' ? 'touchmove' : 'touchstart';
        el.addEventListener('wheel', stop, { passive: true });
        el.addEventListener(touch, stop, { passive: true });
        return () => {
            cancelAnimationFrame(raf);
            mark(null);
            el.removeEventListener('wheel', stop);
            el.removeEventListener(touch, stop);
        };
    }, [mode, rate, songDuration, size, videoId, apiRef]);

    // Fiche : l'écran reste allumé pendant qu'on joue (le mode scène s'en charge déjà)
    const active = Boolean(mode);
    useWakeLock(active && !stage);
    useEffect(() => {
        if (!active) return undefined;
        onActiveChange?.(true);
        return () => onActiveChange?.(false);
    }, [active, onActiveChange]);

    // Refrain suivant (raccourci R du mode scène)
    const nextChorus = () => {
        const el = scrollRef.current;
        const nodes = sheet.sections.map((s, i) => (s.chorus ? el?.querySelector(`[data-sec="${i}"]`) : null)).filter(Boolean);
        if (!nodes.length) return;
        const from = el.scrollTop + (canSeek ? el.clientHeight * 0.35 : 8) + 8;
        const node = nodes.find((n) => topOf(n) > from) || nodes[0];
        const line = canSeek && node.querySelector('[data-li]');
        if (line) { goToLine(line); return; }
        const top = Math.max(0, topOf(node) - 8);
        if (mode) el.scrollTop = top; // pendant un défilement, saut net : il repart de là
        else el.scrollTo({ top, behavior: smoothScroll() });
    };

    // Lancer un défilement : la musique s'arrête, on part de ce qui est à l'écran
    const startScroll = (next) => {
        const el = scrollRef.current;
        if (!el) return;
        clock.current = playing ? Math.max(0, (apiRef.current?.time() || 0) - offsetRef.current) : 0;
        if (musicMatch) player.pause();
        if (el.scrollTop >= el.scrollHeight - el.clientHeight - 2) { el.scrollTop = 0; clock.current = 0; } // fini : on reprend au début
        if (next === 'auto') setAutoRate(100);
        setMode(next);
    };
    const toggleManual = () => (mode === 'manual' ? setMode(null) : startScroll('manual'));
    const toggleAuto = () => (mode === 'auto' ? setMode(null) : startScroll('auto'));
    // Synchro : saute à la ligne qu'on entend, et la suit
    const syncNow = () => { snapRef.current = true; setMode('music'); };
    const toggleMusic = () => {
        if (playing) { player.pause(); return; }
        player.play({ videoId, title, artist });
        setMode('music');
    };
    // Espace : arrête ce qui tourne, sinon relance la musique chargée ou le défilement
    const toggleScroll = () => {
        if (playing) player.pause();
        else if (mode) setMode(null);
        else if (musicMatch) toggleMusic();
        else startScroll('manual');
    };
    const faster = (d) => (mode === 'auto'
        ? setAutoRate((r) => Math.max(50, Math.min(150, r + d * 5)))
        : setRateIdx((i) => Math.max(0, Math.min(RATES.length - 1, i + d))));

    // ---- raccourcis clavier (mode scène)
    useEffect(() => {
        if (!stage) return undefined;
        const onKey = (e) => {
            if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
            if (e.key === ' ') { e.preventDefault(); toggleScroll(); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); faster(1); }
            else if (e.key === 'ArrowDown') { e.preventDefault(); faster(-1); }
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
                if (mode && mode !== 'manual') setMode(null); // on reprend la main
                const top = el.scrollTop + (down ? 1 : -1) * Math.round(el.clientHeight * 0.85);
                // pendant le défilement auto, saut net (il repart de là) ; sinon, glissé
                if (mode === 'manual') el.scrollTop = top;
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
    // Toujours entière ; sur téléphone, une seule ligne qu'on fait glisser.
    const toolbar = (
        <div
            className={cn(
                'flex shrink-0 flex-wrap items-center gap-2 [scrollbar-width:none]',
                // le fondu à droite montre qu'il y a une suite
                'phone:flex-nowrap phone:overflow-x-auto phone:overscroll-x-contain phone:pr-6 phone:[mask-image:linear-gradient(to_right,#000_calc(100%-1.5rem),transparent)]',
                stage && 'sm:justify-center phone:justify-start'
            )}
            data-no-swipe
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

            <Pill>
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

            {/* sur téléphone, le défilement passe en tête (la barre glisse horizontalement) */}
            <Pill className={cn(mode && 'border-signal/40', 'phone:order-first')}>
                <IconBtn label={mode === 'manual' ? 'Arrêter le défilement' : 'Défiler à la vitesse choisie'} onClick={toggleManual} active={mode === 'manual'}>
                    {mode === 'manual' ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    <span className="ml-1 text-[11px] font-semibold">Défiler</span>
                </IconBtn>
                <IconBtn
                    label={mode === 'auto'
                        ? (syncMap ? 'Arrêter (à la vitesse du chant)' : 'Arrêter (vitesse estimée d\'après la durée du morceau)')
                        : 'Défiler tout de suite à la vitesse du morceau, sans musique : à lancer quand le chant commence'}
                    onClick={toggleAuto}
                    active={mode === 'auto'}
                >
                    {mode === 'auto' ? <Pause className="h-3.5 w-3.5" /> : <Timer className="h-3.5 w-3.5" />}
                    <span className="ml-1 text-[11px] font-semibold">Auto{mode === 'auto' && !syncMap && !syncLoading ? ' ≈' : ''}</span>
                </IconBtn>
                {videoId && player && (
                    <IconBtn
                        label={playing ? 'Mettre la musique en pause' : 'Écouter, avec les paroles synchronisées'}
                        onClick={toggleMusic}
                        active={playing}
                    >
                        {playing ? <Pause className="h-3.5 w-3.5" /> : <Headphones className="h-3.5 w-3.5" />}
                        <span className="ml-1 text-[11px] font-semibold">Écouter</span>
                    </IconBtn>
                )}
                {playing && (
                    <IconBtn label={otherCut
                        ? 'Ce clip n\'a pas la durée de la version album : les paroles peuvent être décalées. Mets le lien de la version album (« audio ») dans l\'onglet Écouter.'
                        : 'Remettre les paroles sur ce qu\'on entend'} onClick={syncNow} active={mode === 'music'}>
                        <AudioLines className="h-3.5 w-3.5" />
                        <span className="ml-1 text-[11px] font-semibold">Synchro{otherCut ? ' ≈' : ''}</span>
                    </IconBtn>
                )}
                <span className="mx-0.5 h-4 w-px bg-white/10" aria-hidden="true" />
                {mode === 'music' ? (syncMap && (
                    <>
                        <IconBtn label="Paroles plus tôt (−0,5 s)" onClick={() => nudgeOffset(-0.5)}>
                            <Minus className="h-3 w-3" />
                        </IconBtn>
                        <button
                            type="button"
                            onClick={() => setSyncOffset(0)}
                            title="Décalage entre la vidéo et les paroles, si le clip a une intro différente (cliquer pour remettre à zéro)"
                            aria-label={`Décalage des paroles : ${offsetLabel}. Remettre à zéro`}
                            className={cn('min-w-[46px] rounded-md text-center font-mono text-[11px] transition-colors hover:text-cream', syncOffset ? 'text-signal' : 'text-muted-foreground')}
                        >
                            {offsetLabel}
                        </button>
                        <IconBtn label="Paroles plus tard (+0,5 s)" onClick={() => nudgeOffset(0.5)}>
                            <Plus className="h-3 w-3" />
                        </IconBtn>
                    </>
                )) : (
                    <>
                        <IconBtn label="Ralentir" onClick={() => faster(-1)} disabled={mode === 'auto' ? autoRate <= 50 : rateIdx <= 0}>
                            <Minus className="h-3 w-3" />
                        </IconBtn>
                        <span className="min-w-[38px] text-center font-mono text-[11px] text-muted-foreground">{mode === 'auto' ? `${Math.round(autoSpeed * 100)}%` : `×${rate}`}</span>
                        <IconBtn label="Accélérer" onClick={() => faster(1)} disabled={mode === 'auto' ? autoRate >= 150 : rateIdx >= RATES.length - 1}>
                            <Plus className="h-3 w-3" />
                        </IconBtn>
                    </>
                )}
            </Pill>

            <Pill className={cn(metro.running && 'border-signal/40')}>
                <IconBtn
                    label={metro.running ? 'Arrêter le métronome' : `Métronome (${tempo} BPM)${bpm ? '' : ' — tempo du morceau inconnu, 100 par défaut'}`}
                    onClick={metro.toggle}
                    active={metro.running}
                >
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
                </IconBtn>
                <IconBtn label="Tempo −1" onClick={() => setTempo((t) => clampBpm(t - 1))} disabled={tempo <= 30}>
                    <Minus className="h-3 w-3" />
                </IconBtn>
                <BpmInput value={tempo} onCommit={typeTempo} dim={!bpm} />
                <IconBtn label="Tempo +1" onClick={() => setTempo((t) => clampBpm(t + 1))} disabled={tempo >= 300}>
                    <Plus className="h-3 w-3" />
                </IconBtn>
                {/* tempo ressenti deux fois plus lent ou plus rapide que celui trouvé */}
                <IconBtn
                    label={tempo >= 120 ? 'Compter deux fois moins de temps' : 'Compter deux fois plus de temps'}
                    onClick={() => { const k = tempo >= 120 ? 0.5 : 2; setTempo(clampBpm(tempo * k)); setFeel(feel * k); }}
                >
                    <span className="font-mono text-[10px]">{tempo >= 120 ? '÷2' : '×2'}</span>
                </IconBtn>
                {bpm && tempo !== bpm ? (
                    <IconBtn label={`Revenir au tempo du morceau (${bpm})`} onClick={() => { setTempo(bpm); setFeel(1); }}>
                        <RotateCcw className="h-3.5 w-3.5" />
                    </IconBtn>
                ) : null}
                {onSaveBpm && tempo !== (bpm || 100) && (
                    <button
                        type="button"
                        onClick={saveBpm}
                        disabled={savingBpm}
                        className="ml-0.5 flex h-7 items-center gap-1 rounded-md bg-signal/15 px-2 text-[11px] font-semibold text-signal transition-colors hover:bg-signal/25"
                        title="Enregistrer ce tempo : tout le groupe le verra"
                    >
                        {savingBpm ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                        Pour le groupe
                    </button>
                )}
            </Pill>

            {showChords ? (
                <Pill className={cn(totalCapo > 0 && 'border-signal/30')}>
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
                <Pill className="ml-auto phone:ml-0">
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

    if (stage) {
        return (
            <div className={cn('relative flex min-h-0 flex-1 flex-col', className)}>
                <div ref={scrollRef} onClick={onTapLine} className={cn('min-h-0 flex-1 overflow-y-auto px-5 pb-24 pt-6 sm:px-10 md:px-16 phone:px-3 phone:pt-4 low:px-8', tapClass)}>
                    <div className="mx-auto max-w-5xl">{grid}</div>
                </div>
                {/* commandes posées sous les paroles : elles n'en cachent aucune */}
                <div className="shrink-0 border-t border-white/10 bg-white/[0.04] px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] low:pt-1 low:pb-[max(0.25rem,env(safe-area-inset-bottom))]">
                    {toolbar}
                </div>
            </div>
        );
    }

    if (compact) return <div className={className}>{grid}</div>;

    return (
        <div className={cn('flex flex-col gap-3', fill && 'min-h-0 flex-1 phone:gap-2', className)}>
            <div className="flex shrink-0 items-center gap-2">
                {leading}
                <div className="min-w-0 flex-1">{toolbar}</div>
            </div>
            {printView}
            {showChords && sheet.chords.length > 0 && (
            <div className="flex shrink-0 flex-col gap-2">
                {/* téléphone : une seule ligne qu'on fait glisser, les diagrammes en premier */}
                <div className="flex flex-wrap items-center gap-1.5 [scrollbar-width:none] phone:flex-nowrap phone:overflow-x-auto phone:overscroll-x-contain phone:*:shrink-0">
                    <>
                        <span className="mr-1 text-xs font-medium text-muted-foreground phone:hidden">Accords</span>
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
                                'ml-1 flex h-6 pointer-coarse:h-9 items-center gap-1 rounded-md px-2 text-[11px] font-semibold transition-colors phone:order-first phone:ml-0',
                                showDiagrams ? 'bg-signal/15 text-signal' : 'text-muted-foreground hover:bg-white/[0.06] hover:text-cream'
                            )}
                            title="Doigtés des accords du morceau (guitare, piano, basse ou ukulélé)"
                        >
                            <Grid3x3 className="h-3 w-3" />
                            Diagrammes
                        </button>
                        {showDiagrams && (
                            <div className="flex h-6 pointer-coarse:h-9 items-center rounded-md border border-white/10 p-0.5 animate-in fade-in duration-200 phone:order-first" role="radiogroup" aria-label="Instrument des diagrammes">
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
            <div
                ref={scrollRef}
                onClick={onTapLine}
                className={cn(
                    'overflow-y-auto rounded-xl border border-white/10 bg-black/25 p-4 sm:p-5 phone:p-3',
                    tapClass,
                    fill ? cn('min-h-0 flex-1 sm:min-h-[140px] phone:min-h-0', locked && 'phone:overflow-hidden') : 'max-h-[min(58dvh,560px)]'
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
