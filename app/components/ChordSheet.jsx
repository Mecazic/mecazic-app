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
import { Minus, Plus, RotateCcw, Play, Pause, Save, Check, Loader2, Grid3x3, Printer, AudioLines } from 'lucide-react';
import { usePlayerOptional } from '@/app/contexts/PlayerContext';
import { findSyncedLyrics } from '@/lib/music';
import { alignLyrics, usableAlignment, indexAt } from '@/lib/lyricsync';
import PrintPortal from '@/app/components/PrintPortal';
import ChordDiagram, { PianoDiagram } from '@/app/components/ChordDiagram';
import { cn } from '@/lib/utils';
import { parseSheet, transposeChord, preferFlats, wordsOf, isChord, guessKey, capoSuggestion } from '@/lib/chords';
import { useLocalState } from '@/lib/repertoire';
import { useMetronome } from '@/lib/metronome';

const SIZES = [13, 15, 17, 20, 24, 28, 34, 40];
const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5];

function Pill({ children, className }) {
    return (
        <div className={cn('flex h-9 shrink-0 items-center gap-0.5 rounded-lg border border-white/10 bg-white/[0.04] p-1', className)}>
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
                'flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-muted-foreground transition-colors hover:bg-white/[0.07] hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-40',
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
    const guessed = useMemo(() => guessKey(sheet)?.key || '', [sheet]);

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
    const [showDiagrams, setShowDiagrams] = useLocalState('sheet:diagrams', false);
    const [instrument, setInstrument] = useLocalState('sheet:instrument', 'guitar'); // guitar | piano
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
    const nudgeOffset = (delta) => setSyncOffset((o) => Math.max(-30, Math.min(30, Math.round(((Number(o) || 0) + delta) * 10) / 10)));
    const offsetLabel = !syncOffset ? '±0 s' : `${syncOffset > 0 ? '+' : '−'}${Math.abs(syncOffset).toLocaleString('fr-FR', { minimumFractionDigits: 1 })} s`;

    const size = SIZES[Math.min(SIZES.length - 1, Math.max(0, sizeIdx))];
    const rate = RATES[rateIdx];
    const showChords = sheet.hasChords && !lyricsOnly;

    // Tonalité de référence : celle saisie, sinon {key:} du ChordPro, sinon celle
    // déduite des accords (guessKey), sinon le 1er accord.
    const declaredKey = songKey && isChord(songKey) ? songKey : (sheet.meta.key && isChord(sheet.meta.key) ? sheet.meta.key : '');
    const refKey = declaredKey || guessed || sheet.chords[0] || '';
    // Capodastre : la grille est écrite pour `capoValue` (0 = accords réels).
    // capoShift déplace le capo ; les accords affichés deviennent les formes à jouer
    // (formes = écrit + transposition − capoShift), le son reste celui de `steps`.
    const capoValue = Number(capo || sheet.meta.capo || 0);
    const totalCapo = capoValue + capoShift;
    const shapeSteps = steps - capoShift;
    const keyFlats = preferFlats({ key: refKey, steps, chords: sheet.chords });
    const useFlats = preferFlats({ key: refKey, steps: shapeSteps, chords: sheet.chords });
    const tx = (c) => (shapeSteps ? transposeChord(c, shapeSteps, useFlats) : c);
    // Accords qui sonnent (piano, basse) : pas de capo, seulement la transposition
    const soundSteps = steps + capoValue;
    const soundFlats = preferFlats({ key: refKey, steps: soundSteps, chords: sheet.chords });
    const sounding = (c) => (soundSteps ? transposeChord(c, soundSteps, soundFlats) : c);
    const capoTip = useMemo(
        () => (showChords ? capoSuggestion(sheet.chords, { capo: capoValue, steps }) : null),
        [showChords, sheet, capoValue, steps]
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
            el.addEventListener('wheel', stop, { passive: true });
            el.addEventListener('touchstart', stop, { passive: true });
            return () => {
                cancelAnimationFrame(raf);
                mark(null);
                el.removeEventListener('wheel', stop);
                el.removeEventListener('touchstart', stop);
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
        ? (steps ? `${refKey} → ${transposeChord(refKey, steps, keyFlats)}` : refKey)
        : stepLabel;

    // ------------------------------------------------------------------ barre d'outils
    const toolbar = (
        <div
            className={cn(
                'flex flex-wrap items-center gap-2',
                stage && 'glass-float pointer-events-auto max-w-full rounded-2xl p-2 shadow-2xl transition-opacity duration-500 max-sm:flex-nowrap max-sm:overflow-x-auto [scrollbar-width:none]',
                // pendant le défilement, la barre s'efface pour laisser voir les paroles
                stage && scrolling && 'opacity-40 hover:opacity-100 focus-within:opacity-100'
            )}
        >
            {(sheet.hasChords || declaredKey) && (
                <Pill>
                    <IconBtn label="Transposer d'un demi-ton vers le bas" onClick={() => changeSteps(-1)}>
                        <Minus className="h-3.5 w-3.5" />
                    </IconBtn>
                    <span
                        className="min-w-[64px] px-1 text-center font-mono text-xs font-semibold text-cream"
                        title={declaredKey ? 'Tonalité' : guessed ? 'Tonalité déduite des accords' : refKey ? 'Tonalité devinée d\'après le premier accord' : 'Transposition'}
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
                            title="Décalage entre la vidéo et les paroles (cliquer pour remettre à zéro)"
                            aria-label={`Décalage des paroles : ${offsetLabel}. Remettre à zéro`}
                            className={cn('min-w-[46px] rounded-md text-center font-mono text-[11px] transition-colors hover:text-cream', syncOffset ? 'text-signal' : 'text-muted-foreground')}
                        >
                            {offsetLabel}
                        </button>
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

            <Pill className={cn(metro.running && 'border-signal/40')}>
                <IconBtn
                    label={metro.running ? 'Arrêter le métronome' : `Métronome (${tempo} BPM)${bpm ? '' : ' — tempo non renseigné, 100 par défaut'}`}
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
                {bpm && tempo !== bpm ? (
                    <IconBtn label={`Revenir au tempo du morceau (${bpm})`} onClick={() => setTempo(bpm)}>
                        <span className="font-mono text-[10px]">{Math.round((tempo / bpm) * 100)}%</span>
                    </IconBtn>
                ) : null}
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
                            title={`Formes plus faciles : ${capoTip.shapes.join(' ')}`}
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
                <Pill className="ml-auto">
                    <IconBtn label="Imprimer la grille telle qu'affichée (tonalité, accords ou paroles seules)" onClick={() => setPrinting(true)}>
                        <Printer className="h-3.5 w-3.5" />
                    </IconBtn>
                </Pill>
            )}
        </div>
    );

    // ------------------------------------------------------------------ grille
    const renderLine = (line, key) => {
        if (line.empty) return <div key={key} style={{ height: '0.75em' }} aria-hidden="true" />;
        if (line.comment) {
            return (
                <div key={key} className="my-[0.3em] text-[0.85em] italic text-muted-foreground">
                    {line.comment}
                </div>
            );
        }
        if (line.chordOnly) {
            if (!showChords) return null;
            return (
                <div key={key} className="mb-[0.45em] flex flex-wrap gap-x-[1.1em] gap-y-1 font-mono text-[0.9em] font-semibold text-signal">
                    {line.segments.filter((s) => s.chord).map((s, i) => <span key={i}>{tx(s.chord)}</span>)}
                </div>
            );
        }
        const hasChords = showChords && line.segments.some((s) => s.chord);
        // repère des paroles synchronisées ; la ligne chantée reçoit data-current
        const li = lyricLines.index.get(line);
        const sung = '-mx-[0.35em] rounded-md px-[0.35em] transition-[background-color,box-shadow] duration-300 data-[current]:bg-white/[0.07] data-[current]:shadow-[inset_3px_0_0_var(--signal)]';
        if (!hasChords) {
            return (
                <div key={key} data-li={li} className={cn('mb-[0.2em] whitespace-pre-wrap leading-[1.45] text-cream/95', sung)}>
                    {line.segments.map((s) => s.text).join('')}
                </div>
            );
        }
        return (
            <div key={key} data-li={li} className={cn('mb-[0.35em] leading-[1.3]', sung)}>
                {wordsOf(line.segments).map((word, wi) => (
                    <span key={wi} className="inline-flex items-end align-bottom">
                        {word.map((p, pi) => (
                            <span key={pi} className="inline-flex flex-col">
                                {/* marge seulement si l'accord est plus large que sa syllabe
                                    (sinon deux accords se colleraient ; ailleurs elle créerait un trou) */}
                                <span className={cn('h-[1.3em] whitespace-pre font-mono text-[0.86em] font-semibold leading-[1.5] text-signal', p.chord && p.text.length <= tx(p.chord).length && 'pr-[0.4em]')}>
                                    {p.chord ? tx(p.chord) : ' '}
                                </span>
                                <span className="whitespace-pre text-cream/95">{p.text || ' '}</span>
                            </span>
                        ))}
                    </span>
                ))}
            </div>
        );
    };

    const renderGrid = (fontSize) => (
        <div style={{ fontSize }} className="select-text">
            {sheet.sections
                // paroles seules : une section faite uniquement d'accords (intro, solo) disparaît
                .filter((sec) => showChords || sec.lines.some((l) => l.comment || (!l.empty && !l.chordOnly)))
                .map((sec, si) => (
                <section
                    key={si}
                    className={cn(
                        si > 0 && 'mt-[1.05em]',
                        sec.chorus && 'rounded-r-lg border-l-2 border-signal/60 bg-signal/[0.045] py-[0.45em] pl-[0.85em] pr-2'
                    )}
                >
                    {sec.label && (
                        <div className={cn(
                            'mb-[0.45em] flex items-center gap-2 text-[0.62em] font-semibold uppercase tracking-[0.16em]',
                            sec.chorus ? 'text-signal' : 'text-muted-foreground'
                        )}>
                            <span className={cn('h-1.5 w-1.5 rounded-full', sec.chorus ? 'bg-signal' : 'bg-muted-foreground/60')} />
                            {sec.label}
                        </div>
                    )}
                    {sec.lines.map((ln, li) => renderLine(ln, li))}
                </section>
            ))}
        </div>
    );
    const grid = renderGrid(`${size}px`);

    // Impression : exactement ce qui est affiché (tonalité choisie, accords ou paroles seules)
    const lineCount = sheet.sections.reduce((t, sec) => t + sec.lines.length + 1, 0);
    const shownKey = refKey ? (steps ? transposeChord(refKey, steps, keyFlats) : refKey) : '';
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
                <div className={cn('print-chords', lineCount > 46 && 'print-cols-2')}>
                    {renderGrid(lineCount > 46 ? '10.5pt' : '12.5pt')}
                </div>
            </div>
        </PrintPortal>
    );

    if (stage) {
        return (
            <div className={cn('relative flex min-h-0 flex-1 flex-col', className)}>
                <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-5 pb-40 pt-6 sm:px-10 md:px-16">
                    <div className="mx-auto max-w-5xl">{grid}</div>
                </div>
                <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center px-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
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
                        <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Accords</span>
                        {sheet.chords.slice(0, 24).map((c) => (
                            <span key={c} className="rounded-md border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-signal">
                                {tx(c)}
                            </span>
                        ))}
                        <button
                            type="button"
                            onClick={() => setShowDiagrams((v) => !v)}
                            aria-expanded={showDiagrams}
                            className={cn(
                                'ml-1 flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-semibold transition-colors',
                                showDiagrams ? 'bg-signal/15 text-signal' : 'text-muted-foreground hover:bg-white/[0.06] hover:text-cream'
                            )}
                            title="Doigtés des accords du morceau (guitare ou piano)"
                        >
                            <Grid3x3 className="h-3 w-3" />
                            Diagrammes
                        </button>
                        {showDiagrams && (
                            <div className="flex h-6 items-center rounded-md border border-white/10 p-0.5 animate-in fade-in duration-200" role="radiogroup" aria-label="Instrument des diagrammes">
                                {[['guitar', 'Guitare'], ['piano', 'Piano']].map(([v, label]) => (
                                    <button
                                        key={v}
                                        type="button"
                                        role="radio"
                                        aria-checked={instrument === v}
                                        onClick={() => setInstrument(v)}
                                        className={cn(
                                            'h-full rounded px-1.5 text-[11px] font-semibold transition-colors',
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
                className={cn(
                    'overflow-y-auto rounded-xl border border-white/10 bg-black/25 p-4 sm:p-5',
                    fill ? 'max-sm:max-h-[72dvh] sm:min-h-[140px] sm:flex-1' : 'max-h-[min(58dvh,560px)]'
                )}
            >
                {/* diagrammes dans la zone qui défile : jamais de débordement */}
                {showChords && showDiagrams && sheet.chords.length > 0 && (
                    <div className="mb-4 flex gap-2 overflow-x-auto border-b border-white/10 pb-3 animate-in fade-in slide-in-from-top-1 duration-200">
                        {sheet.chords.slice(0, 24).map((c) => (instrument === 'piano'
                            ? <PianoDiagram key={c} name={sounding(c)} />
                            : <ChordDiagram key={c} name={tx(c)} />))}
                    </div>
                )}
                {grid}
            </div>
        </div>
    );
}
