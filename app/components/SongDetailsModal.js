'use client';

// Fiche d'un morceau du répertoire : trois onglets
//   - Accords & paroles : la grille (transposable, défilement), édition avec
//     aperçu, récupération des paroles en un clic
//   - Écouter : vidéo YouTube, mini-lecteur, liens tablatures/grilles
//   - Infos & notes : titre, durée, tonalité, BPM (tap tempo), capo, notes
// + statut du groupe et accès au mode scène.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Trash2, Pencil, ExternalLink, Music, Maximize2, Play, Download, Loader2,
    Guitar, FileText, Info, Headphones, Check, AlertCircle, Clock, Gauge, KeyRound, StickyNote, RefreshCw, ListMusic, Link2, ClipboardPaste, X,
} from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/app/components/ui/dialog';
import { Button } from '@/app/components/ui/button';
import { Input } from '@/app/components/ui/input';
import { useConfirm } from '@/app/components/ui/confirm-dialog';
import ChordSheet from '@/app/components/ChordSheet';
import { useAfterPaint } from '@/lib/useAfterPaint';
import ChordEditor from '@/app/components/ChordEditor';
import LyricsVersions from '@/app/components/LyricsVersions';
import StatusPill from '@/app/components/StatusPill';
import { usePlayer } from '@/app/contexts/PlayerContext';
import { youtubeId } from '@/lib/youtube';
import { findLyrics, formatDuration, parseDuration } from '@/lib/music';
import { chordName, parseSheet, transposeKey, soundingKey } from '@/lib/chords';
import { updateSong, deleteSong, useCover, useTempo, useKeyName } from '@/lib/repertoire';
import { chordsPage, readPasted } from '@/lib/chordsource';
import { cn } from '@/lib/utils';
import { smoothScroll, useSlider } from '@/lib/motion';
import { isPhone } from '@/lib/phone';

const TABS = [
    { id: 'sheet', label: 'Accords & paroles', short: 'Grille', icon: FileText },
    { id: 'listen', label: 'Écouter', short: 'Écouter', icon: Headphones },
    { id: 'info', label: 'Infos & notes', short: 'Infos', icon: Info },
];

function TapTempo({ onBpm }) {
    const taps = useRef([]);
    const [flash, setFlash] = useState(false);
    const tap = () => {
        const now = performance.now();
        taps.current = [...taps.current.filter((t) => now - t < 3000), now].slice(-8);
        setFlash(true);
        setTimeout(() => setFlash(false), 90);
        if (taps.current.length >= 3) {
            const gaps = taps.current.slice(1).map((t, i) => t - taps.current[i]);
            const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
            onBpm(Math.round(60000 / avg));
        }
    };
    return (
        <button
            type="button"
            onClick={tap}
            className={cn(
                'h-9 shrink-0 rounded-md border border-white/10 px-3 text-xs font-semibold text-muted-foreground transition-all hover:text-cream active:scale-95',
                flash ? 'border-signal/60 bg-signal/20 text-signal' : 'bg-white/[0.04]'
            )}
            title="Tape en rythme (au moins 3 fois)"
        >
            Tap
        </button>
    );
}

export default function SongDetailsModal({
    song: initialSong,
    canModify,
    canDelete,
    v2,
    transposeFor,
    onSaveTranspose,
    saveLabel,
    onUpdated,
    onDeleted,
    onStage,
    onClose,
    accent = '#FFAA2B',
}) {
    const [song, setSong] = useState(initialSong);
    const [tab, setTab] = useState('sheet');
    const [slideRef, slideStyle] = useSlider(tab);
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(initialSong?.lyrics || '');
    const [savingLyrics, setSavingLyrics] = useState(false);
    const [fetching, setFetching] = useState(false);
    const [fetchMsg, setFetchMsg] = useState('');
    const [versions, setVersions] = useState(false); // panneau « Autres paroles »
    const { confirm, notice, confirmUi } = useConfirm();
    const keyName = useKeyName(); // tonalités dans la notation choisie (Do Ré Mi ou C D E)
    const { play, current } = usePlayer();
    const cover = useCover(song, { persist: canModify });
    const bpm = useTempo(song, { persist: canModify }); // saisi par le groupe, sinon trouvé sur internet

    useEffect(() => { setSong(initialSong); }, [initialSong]);
    // la fenêtre s'ouvre d'abord (animation fluide), la grille suit juste après
    const sheetReady = useAfterPaint();

    // Lien direct vers cette fiche (à envoyer au groupe) : partage du téléphone
    // sur écran tactile, sinon copié
    const [linkCopied, setLinkCopied] = useState(false);
    const shareLink = async () => {
        const url = `${window.location.origin}/groups/${song.group_id}?song=${song.id}`;
        const label = [song.title, song.artist].filter(Boolean).join(' — ');
        if (navigator.share && window.matchMedia?.('(pointer: coarse)').matches) {
            try { await navigator.share({ title: label, url }); } catch { /* partage annulé */ }
            return;
        }
        try {
            await navigator.clipboard.writeText(url);
            setLinkCopied(true);
            setTimeout(() => setLinkCopied(false), 2000);
        } catch {
            await notice({ title: 'Copie impossible', description: `Le navigateur a refusé l'accès au presse-papiers. Lien : ${url}` });
        }
    };

    // Tonalité déduite de la grille, proposée quand aucune n'est saisie
    // ({key:} de la grille, ou déduite des accords en tenant compte du capo : capo 2 + Em → F#m)
    const guessedKey = useMemo(() => {
        if (song.song_key || !song.lyrics?.trim()) return null;
        const k = soundingKey(parseSheet(song.lyrics), { capo: song.capo });
        return k.source === 'declared' || k.source === 'guessed' ? { key: k.key } : null;
    }, [song.song_key, song.lyrics, song.capo]);

    const apply = async (fields) => {
        const optimistic = { ...song, ...fields };
        setSong(optimistic);
        const { data, error } = await updateSong(song.id, fields);
        if (error) {
            setSong(song);
            await notice({ title: 'Enregistrement impossible', description: error.message });
            return false;
        }
        const next = data ? { ...optimistic, ...data } : optimistic;
        setSong(next);
        onUpdated?.(next);
        return true;
    };

    const saveLyrics = async () => {
        setSavingLyrics(true);
        const ok = await apply({ lyrics: draft });
        setSavingLyrics(false);
        if (ok) setEditing(false);
    };

    // Grille copiée sur Ultimate Guitar (ou ailleurs) → convertie et ouverte dans
    // l'éditeur. Rien n'est enregistré avant « Enregistrer ».
    const [pasteMsg, setPasteMsg] = useState('');
    const pasteSheet = async () => {
        setFetchMsg('');
        let text = null;
        try { text = await navigator.clipboard.readText(); } catch { /* accès refusé */ }
        const found = text == null ? null : readPasted(text);
        if (found?.link) {
            const ok = await apply({ chords_link: found.link });
            if (ok) await notice({ title: 'Page gardée pour ce morceau', description: 'Le lien Ultimate Guitar ouvrira directement cette page. Pour la grille, copie son texte puis clique à nouveau sur « Coller une grille ».' });
            return;
        }
        setDraft(found?.sheet || song.lyrics || '');
        setPasteMsg(found
            ? 'Grille collée et mise en forme. Vérifie l\'aperçu, puis enregistre.'
            : text == null
                ? 'Le navigateur bloque l\'accès au presse-papiers : colle la grille ici avec Ctrl+V.'
                : 'Pas d\'accords dans ce que tu as copié. Sur la page, sélectionne la grille (accords et paroles), copie-la, puis colle-la ici.');
        setEditing(true);
    };

    const autoFetch = async () => {
        setFetching(true);
        setFetchMsg('');
        try {
            const res = await findLyrics({ title: song.title, artist: song.artist, duration: song.duration_seconds });
            if (!res) { setFetchMsg('Aucune parole trouvée pour ce titre. Tu peux coller la grille à la main.'); return; }
            if (canModify) {
                await apply({ lyrics: res.lyrics });
            } else {
                setSong((s) => ({ ...s, lyrics: res.lyrics }));
            }
        } catch {
            setFetchMsg('Le service de paroles ne répond pas pour l\'instant (connexion ou trop de recherches) : réessaie dans une minute.');
        } finally {
            setFetching(false);
        }
    };

    // Remplace les paroles par une autre version (confirmation si la grille a des accords)
    const pickVersion = async (v) => {
        if (song.lyrics?.trim() && parseSheet(song.lyrics).hasChords) {
            const ok = await confirm({
                title: 'Remplacer la grille ?',
                description: 'Ta grille contient des accords : ils seront remplacés par ces paroles (sans accords).',
                actionLabel: 'Remplacer',
            });
            if (!ok) return false;
        }
        if (canModify) {
            const ok = await apply({ lyrics: v.lyrics });
            if (!ok) return false;
        } else {
            setSong((s) => ({ ...s, lyrics: v.lyrics }));
        }
        setFetchMsg('');
        setVersions(false);
        return true;
    };

    const handleDelete = async () => {
        const ok = await confirm({
            title: `Supprimer « ${song.title} » ?`,
            description: 'Le morceau sera retiré du répertoire du groupe (avec ses paroles et accords).',
            actionLabel: 'Supprimer',
            destructive: true,
        });
        if (!ok) return;
        const { error } = await deleteSong(song.id);
        if (error) {
            await notice({ title: 'La suppression a échoué', description: error.message || 'Réessaie.' });
            return;
        }
        onDeleted?.(song.id);
        onClose();
    };

    const vid = youtubeId(song?.youtube_url);
    const q = encodeURIComponent(`${song?.artist || ''} ${song?.title || ''}`.trim());
    const transpose = transposeFor ? transposeFor(song) : song.transpose || 0;
    const hasLyrics = Boolean(song?.lyrics?.trim());
    const sheetFills = tab === 'sheet' && hasLyrics && !editing && !versions; // la grille prend toute la hauteur

    // Téléphone : l'en-tête s'efface quand on fait défiler (ou dès qu'on lance la
    // musique ou un défilement) et la grille prend tout l'écran. Tirer vers le bas le ramène.
    const panelRef = useRef(null);
    const [folded, setFolded] = useState(false);
    const [scrollOn, setScrollOn] = useState(false);
    const onSheetScroll = (e) => {
        const el = e.currentTarget;
        if (e.target !== el) return;
        setFolded(sheetFills && isPhone() && el.scrollTop > 0 && el.scrollTop >= el.scrollHeight - el.clientHeight - 24); // marge : l'en-tête peut grandir pendant l'animation
    };
    const onPlayingChange = useCallback((on) => {
        setScrollOn(on);
        const el = panelRef.current?.closest('[data-slot=dialog-content]');
        if (on && el && isPhone()) el.scrollTo({ top: el.scrollHeight, behavior: smoothScroll() });
    }, []);

    // ------------------------------------------------------------------ onglet Infos
    const [info, setInfo] = useState(null);
    useEffect(() => {
        setInfo({
            title: song.title || '',
            artist: song.artist || '',
            duration: song.duration_seconds ? formatDuration(song.duration_seconds) : '',
            key: keyName(song.song_key) || '',
            bpm: song.bpm ? String(song.bpm) : '',
            capo: String(song.capo || 0),
            notes: song.notes || '',
        });
    }, [song]);
    // tempo trouvé après l'ouverture : il remplit le champ s'il est encore vide
    useEffect(() => {
        if (bpm) setInfo((i) => (i && !i.bpm ? { ...i, bpm: String(bpm) } : i));
    }, [bpm, song]);
    const [infoError, setInfoError] = useState('');
    const [infoSaved, setInfoSaved] = useState(false);
    const [savingInfo, setSavingInfo] = useState(false);

    const saveInfo = async (e) => {
        e.preventDefault();
        setInfoError('');
        if (!info.title.trim()) { setInfoError('Le titre est obligatoire.'); return; }
        const dur = info.duration.trim() ? parseDuration(info.duration) : null;
        if (info.duration.trim() && dur == null) { setInfoError('Durée : écris-la comme 3:45.'); return; }
        const keyRaw = info.key.trim();
        const key = keyRaw ? chordName(keyRaw) : ''; // « Lam » accepté, enregistré « Am »
        if (keyRaw && !key) { setInfoError('Tonalité : écris-la comme un accord (Am, F#, Bb ou Lam, Fa#, Sib).'); return; }
        const bpm = info.bpm.trim() ? Number(info.bpm) : null;
        if (bpm != null && (!Number.isFinite(bpm) || bpm < 20 || bpm > 400)) { setInfoError('BPM : entre 20 et 400.'); return; }
        setSavingInfo(true);
        const ok = await apply({
            title: info.title.trim(),
            artist: info.artist.trim(),
            ...(dur != null ? { duration_seconds: dur } : {}),
            song_key: key,
            bpm: bpm ? Math.round(bpm) : null,
            capo: Number(info.capo) || 0,
            notes: info.notes.trim(),
        });
        setSavingInfo(false);
        if (ok) { setInfoSaved(true); setTimeout(() => setInfoSaved(false), 1800); }
    };

    // ------------------------------------------------------------------ onglet Écouter
    const [ytDraft, setYtDraft] = useState('');
    const [ytError, setYtError] = useState('');
    const [editingYt, setEditingYt] = useState(false);
    const saveYt = async () => {
        const url = ytDraft.trim();
        if (url && !youtubeId(url)) { setYtError('Ce lien YouTube n\'est pas valide.'); return; }
        setYtError('');
        const ok = await apply({ youtube_url: url });
        if (ok) { setEditingYt(false); setYtDraft(''); }
    };

    const labelClass = 'text-xs font-medium text-muted-foreground';
    const metaChip = 'inline-flex h-6 items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-2 font-mono text-[11px] text-muted-foreground';
    const linkBtn = 'flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm transition-colors hover:border-white/20 hover:bg-white/[0.06]';

    return (
        <Dialog open onOpenChange={(o) => !o && onClose()}>
            {/* hauteur fixe : la fiche ne « saute » pas quand on change d'onglet */}
            {/* mobile : toute la fiche défile (l'en-tête s'efface) ; desktop : seule la grille défile */}
            <DialogContent
                className={cn(
                    'flex h-[92dvh] flex-col gap-0 overflow-y-auto overscroll-contain p-0 sm:h-[min(860px,90dvh)] short:h-[calc(100dvh-1rem)] short:max-h-none sm:max-w-4xl sm:overflow-hidden',
                    // lecteur en barre : la fenêtre s'arrête au-dessus de lui
                    current && 'bar:sm:top-[calc(50%-2rem)] bar:sm:h-[min(860px,calc(100dvh-5.5rem))] bar:short:h-[calc(100dvh-5rem)]',
                    // téléphone : tout l'écran
                    'phone:top-0 phone:bottom-auto phone:left-0 phone:h-[calc(100dvh-var(--player-h))] phone:max-h-none phone:max-w-none phone:translate-x-0 phone:translate-y-0 phone:overflow-y-auto phone:rounded-none phone:border-0 phone:pr-[env(safe-area-inset-right)] phone:pl-[env(safe-area-inset-left)]'
                )}
                onScroll={onSheetScroll}
            >
                {/* ---- En-tête */}
                <DialogHeader className="relative shrink-0 gap-0 p-5 pb-0 short:pt-3.5 text-left phone:px-4 phone:pt-3">
                    <div className="relative flex flex-wrap items-start gap-x-4 gap-y-3 pr-8 phone:gap-x-3 phone:gap-y-2.5">
                        <div className="h-[72px] w-[72px] short:h-[60px] short:w-[60px] phone:h-[52px] phone:w-[52px] shrink-0 overflow-hidden rounded-lg bg-panel">
                            {cover ? (
                                <img src={cover} alt="" className="h-full w-full object-cover animate-in fade-in duration-200" />
                            ) : (
                                <div className="flex h-full w-full items-center justify-center" style={{ color: accent }}>
                                    <Music className="h-7 w-7" />
                                </div>
                            )}
                        </div>
                        <div className="min-w-0 flex-1">
                            <DialogTitle className="truncate font-caps text-2xl uppercase leading-tight tracking-normal text-cream phone:text-xl">
                                {song.title}
                            </DialogTitle>
                            <div className="truncate text-sm text-muted-foreground">
                                {song.artist || 'Composition du groupe'}
                                {song.album ? <span className="text-muted-foreground/70"> · {song.album}</span> : null}
                            </div>
                            <div className="mt-2 short:mt-1 flex flex-wrap items-center gap-1.5">
                                {v2 && (
                                    <StatusPill
                                        value={song.status}
                                        onChange={canModify ? (status) => apply({ status }) : undefined}
                                    />
                                )}
                                <span className={metaChip} title="Durée"><Clock className="h-3 w-3" />{formatDuration(song.duration_seconds)}</span>
                                {song.song_key ? (
                                    <span className={metaChip} title="Tonalité">
                                        <KeyRound className="h-3 w-3" />
                                        {transpose ? `${keyName(transposeKey(song.song_key, transpose))} (orig. ${keyName(song.song_key)})` : keyName(song.song_key)}
                                    </span>
                                ) : guessedKey ? (
                                    canModify ? (
                                        <button
                                            type="button"
                                            onClick={() => apply({ song_key: guessedKey.key })}
                                            className={cn(metaChip, 'border-dashed transition-colors hover:border-signal/50 hover:text-cream')}
                                            title="Déduite des accords de la grille : cliquer pour l'enregistrer comme tonalité"
                                        >
                                            <KeyRound className="h-3 w-3" />
                                            {keyName(guessedKey.key)} ?
                                        </button>
                                    ) : (
                                        <span className={cn(metaChip, 'border-dashed')} title="Tonalité déduite des accords">
                                            <KeyRound className="h-3 w-3" />~{guessedKey.key}
                                        </span>
                                    )
                                ) : null}
                                {bpm ? <span className={metaChip} title={song.bpm ? 'Tempo' : 'Tempo trouvé sur internet'}><Gauge className="h-3 w-3" />{bpm} BPM</span> : null}
                                {song.capo ? <span className={cn(metaChip, 'text-signal')}>Capo {song.capo}</span> : null}
                            </div>
                        </div>
                        <div className="relative flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap">
                            <Button
                                size="sm"
                                onClick={() => onStage?.(song)}
                                disabled={!onStage}
                                className="bg-signal text-console hover:bg-signal/90"
                                title="Plein écran pour jouer (défilement, gros texte)"
                            >
                                <Maximize2 className="h-3.5 w-3.5" />
                                Mode scène
                            </Button>
                            {vid && (
                                <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => play({ videoId: vid, title: song.title, artist: song.artist })}
                                    className={cn(hasLyrics && 'phone:hidden')} // déjà dans la barre d'outils de la grille
                                >
                                    <Play className="h-3.5 w-3.5" />
                                    {current?.videoId === vid ? 'En lecture' : 'Écouter'}
                                </Button>
                            )}
                            {song.group_id && (
                                <Button
                                    size="icon-sm"
                                    variant="outline"
                                    onClick={shareLink}
                                    aria-label={linkCopied ? 'Lien copié' : 'Copier le lien de cette fiche'}
                                    title="Lien direct vers cette fiche, à envoyer au groupe"
                                >
                                    {linkCopied ? <Check className="h-3.5 w-3.5 text-chart-3 animate-in zoom-in-50 duration-200" /> : <Link2 className="h-3.5 w-3.5" />}
                                </Button>
                            )}
                            {canDelete && (
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    onClick={handleDelete}
                                    className="text-muted-foreground hover:bg-vu/10 hover:text-vu max-sm:ml-auto"
                                    aria-label="Supprimer du répertoire"
                                    title="Supprimer du répertoire"
                                >
                                    <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                            )}
                        </div>

                    </div>

                    {/* Onglets */}
                    <div role="tablist" aria-label="Sections du morceau" ref={slideRef} className="relative -mx-5 mt-3 short:mt-1.5 flex gap-1 border-b border-white/10 px-2 phone:-mx-4 phone:mt-2">
                        {TABS.map((t) => {
                            const Icon = t.icon;
                            const selected = tab === t.id;
                            return (
                                <button
                                    key={t.id}
                                    type="button"
                                    role="tab"
                                    id={`song-tab-${t.id}`}
                                    aria-selected={selected}
                                    data-current={selected}
                                    aria-controls={`song-panel-${t.id}`}
                                    onClick={() => setTab(t.id)}
                                    className={cn(
                                        'relative flex items-center gap-1.5 px-3 pb-2.5 pt-1 text-xs font-semibold transition-colors sm:text-sm',
                                        selected ? 'text-cream' : 'text-muted-foreground hover:text-cream'
                                    )}
                                >
                                    <Icon className="h-3.5 w-3.5" />
                                    <span className="sm:hidden">{t.short}</span>
                                    <span className="hidden sm:inline">{t.label}</span>
                                </button>
                            );
                        })}
                        <span className="pointer-events-none absolute -bottom-px left-0 h-0.5 rounded-full bg-signal transition-[transform,width] duration-200 ease-out motion-reduce:transition-none" style={slideStyle} aria-hidden="true" />
                    </div>
                </DialogHeader>

                {/* ---- Contenu */}
                <div
                    key={tab}
                    ref={panelRef}
                    role="tabpanel"
                    id={`song-panel-${tab}`}
                    aria-labelledby={`song-tab-${tab}`}
                    className={cn(
                        'flex-1 shrink-0 p-5 short:py-3 animate-in fade-in duration-150 sm:min-h-0 sm:shrink',
                        // téléphone : la grille fait toute la hauteur de l'écran une fois l'en-tête parti
                        sheetFills
                            ? cn('flex flex-col sm:overflow-hidden phone:h-[calc(100dvh-var(--player-h))] phone:flex-none phone:px-3 phone:pt-2', current ? 'phone:pb-2' : 'phone:pb-[max(0.5rem,env(safe-area-inset-bottom))]')
                            : 'sm:overflow-y-auto phone:shrink-0 phone:overflow-visible phone:p-4'
                    )}
                >
                    {tab === 'sheet' && (
                        versions ? (
                            <LyricsVersions
                                title={song.title}
                                artist={song.artist}
                                duration={song.duration_seconds}
                                current={song.lyrics}
                                onPick={pickVersion}
                                onCancel={() => setVersions(false)}
                            />
                        ) : editing ? (
                            <div className="flex flex-col gap-3">
                                {pasteMsg && <p role="status" className="rounded-lg border border-signal/30 bg-signal/[0.08] px-3 py-2 text-xs text-cream animate-in fade-in duration-200">{pasteMsg}</p>}
                                <ChordEditor
                                    value={draft}
                                    onChange={setDraft}
                                    songKey={song.song_key}
                                    capo={song.capo}
                                    onFetchLyrics={() => findLyrics({ title: song.title, artist: song.artist, duration: song.duration_seconds })}
                                />
                                <div className="flex justify-end gap-2">
                                    <Button variant="outline" onClick={() => { setEditing(false); setDraft(song.lyrics || ''); }}>Annuler</Button>
                                    <Button onClick={saveLyrics} disabled={savingLyrics}>
                                        {savingLyrics ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                                        Enregistrer
                                    </Button>
                                </div>
                            </div>
                        ) : hasLyrics ? (
                            <div className="flex min-h-0 flex-1 flex-col gap-3 phone:gap-2">
                                {sheetReady ? <div className="flex min-h-0 flex-1 flex-col animate-in fade-in duration-200"><ChordSheet
                                    fill
                                    locked={!folded}
                                    leading={folded && (
                                        <Button
                                            size="icon-sm"
                                            variant="ghost"
                                            onClick={onClose}
                                            className="hidden shrink-0 text-muted-foreground phone:flex pointer-coarse:size-10 animate-in fade-in duration-150"
                                            aria-label="Fermer la fiche"
                                        >
                                            <X className="h-5 w-5" />
                                        </Button>
                                    )}
                                    onActiveChange={onPlayingChange}
                                    videoId={vid || ''}
                                    source={song.lyrics}
                                    songKey={song.song_key}
                                    capo={song.capo}
                                    duration={song.duration_seconds}
                                    bpm={bpm}
                                    title={song.title}
                                    artist={song.artist}
                                    transpose={transpose}
                                    onSaveTranspose={onSaveTranspose ? async (steps) => {
                                        await onSaveTranspose(song, steps);
                                        setSong((s) => ({ ...s, transpose: steps }));
                                    } : undefined}
                                    onSaveBpm={canModify && v2 ? (value) => apply({ bpm: value }) : undefined}
                                    saveLabel={saveLabel}
                                /></div> : <div className="min-h-0 flex-1" aria-busy="true" />}
                                {canModify && (
                                    <div className={cn('flex shrink-0 flex-wrap items-center gap-2 [scrollbar-width:none] phone:flex-nowrap phone:overflow-x-auto phone:overscroll-x-contain', scrollOn && 'phone:hidden')}>
                                        <Button variant="outline" size="sm" onClick={() => { setPasteMsg(''); setDraft(song.lyrics || ''); setEditing(true); }}>
                                            <Pencil className="h-3.5 w-3.5" />
                                            Modifier la grille
                                        </Button>
                                        <Button variant="ghost" size="sm" onClick={pasteSheet} title="Copie une grille (accords et paroles) sur Ultimate Guitar, puis clique ici">
                                            <ClipboardPaste className="h-3.5 w-3.5" />
                                            Coller une grille
                                        </Button>
                                        <Button variant="ghost" size="sm" onClick={() => setVersions(true)} title="Pas les bonnes paroles ? Choisir une autre version">
                                            <RefreshCw className="h-3.5 w-3.5" />
                                            Autres paroles
                                        </Button>
                                        <a
                                            href={chordsPage(song)}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-cream phone:shrink-0 phone:whitespace-nowrap"
                                        >
                                            Ouvrir la grille sur Ultimate Guitar <ExternalLink className="h-3 w-3" />
                                        </a>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-white/15 px-6 py-10 text-center">
                                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-signal/10 text-signal">
                                    <FileText className="h-6 w-6" />
                                </div>
                                <div>
                                    <div className="font-display text-base font-semibold text-cream">Pas encore de paroles</div>
                                    <p className="mt-1 max-w-md text-sm text-muted-foreground">
                                        Récupère les paroles automatiquement, ou colle une grille d&apos;accords trouvée sur Ultimate Guitar : elle sera mise en forme toute seule.
                                    </p>
                                </div>
                                <div className="flex flex-wrap justify-center gap-2">
                                    <Button onClick={autoFetch} disabled={fetching}>
                                        {fetching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                                        {fetching ? 'Recherche…' : 'Récupérer les paroles'}
                                    </Button>
                                    <Button variant="outline" onClick={() => setVersions(true)}>
                                        <ListMusic className="h-4 w-4" />
                                        Choisir une version
                                    </Button>
                                    {canModify && (
                                        <Button variant="outline" onClick={pasteSheet}>
                                            <ClipboardPaste className="h-4 w-4" />
                                            Coller une grille
                                        </Button>
                                    )}
                                </div>
                                {fetchMsg && <p className="text-xs text-muted-foreground" aria-live="polite">{fetchMsg}</p>}
                                <a
                                    href={chordsPage(song)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-cream"
                                >
                                    Ouvrir la grille sur Ultimate Guitar <ExternalLink className="h-3 w-3" />
                                </a>
                            </div>
                        )
                    )}

                    {tab === 'listen' && (
                        <div className="grid gap-4 md:grid-cols-[1.4fr_1fr]">
                            <div className="flex flex-col gap-3">
                                {vid && !editingYt ? (
                                    <>
                                        <div className="aspect-video overflow-hidden rounded-xl border border-white/10 bg-black">
                                            <iframe
                                                src={`https://www.youtube.com/embed/${vid}`}
                                                title={`${song.title} — YouTube`}
                                                allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                                allowFullScreen
                                                className="h-full w-full"
                                            />
                                        </div>
                                        <div className="flex flex-wrap gap-2">
                                            <Button size="sm" variant="outline" onClick={() => play({ videoId: vid, title: song.title, artist: song.artist })}>
                                                <Play className="h-3.5 w-3.5" />
                                                Mini-lecteur (continue en naviguant)
                                            </Button>
                                            {canModify && (
                                                <Button size="sm" variant="ghost" onClick={() => { setYtDraft(song.youtube_url || ''); setEditingYt(true); }}>
                                                    <Pencil className="h-3.5 w-3.5" />
                                                    Changer le lien
                                                </Button>
                                            )}
                                        </div>
                                    </>
                                ) : (
                                    <div className="flex flex-col gap-3 rounded-xl border border-dashed border-white/15 p-5">
                                        <div className="flex items-center gap-2 text-sm text-cream">
                                            <Headphones className="h-4 w-4 text-signal" />
                                            {vid ? 'Changer la vidéo' : 'Aucune vidéo pour ce morceau'}
                                        </div>
                                        {canModify ? (
                                            <>
                                                <p className="text-xs text-muted-foreground">
                                                    Ouvre YouTube, copie le lien de la bonne version, et colle-le ici.
                                                </p>
                                                <div className="flex gap-2">
                                                    <Input
                                                        value={ytDraft}
                                                        onChange={(e) => setYtDraft(e.target.value)}
                                                        onKeyDown={(e) => e.key === 'Enter' && saveYt()}
                                                        placeholder="https://www.youtube.com/watch?v=…"
                                                        aria-label="Lien YouTube"
                                                    />
                                                    <Button onClick={saveYt} disabled={!ytDraft.trim() && !vid}>OK</Button>
                                                </div>
                                                {ytError && <p className="text-xs text-vu">{ytError}</p>}
                                            </>
                                        ) : null}
                                        <div className="flex flex-wrap gap-2">
                                            <Button asChild size="sm" variant="outline">
                                                <a href={`https://www.youtube.com/results?search_query=${q}`} target="_blank" rel="noopener noreferrer">
                                                    Chercher sur YouTube <ExternalLink className="h-3.5 w-3.5" />
                                                </a>
                                            </Button>
                                            {editingYt && <Button size="sm" variant="ghost" onClick={() => setEditingYt(false)}>Annuler</Button>}
                                        </div>
                                    </div>
                                )}
                            </div>
                            <div className="flex flex-col gap-2">
                                <span className={labelClass}>Apprendre le morceau</span>
                                <a className={linkBtn} href={`https://www.songsterr.com/a/wa/bestMatchForQueryString?s=${encodeURIComponent(song.title || '')}&a=${encodeURIComponent(song.artist || '')}`} target="_blank" rel="noopener noreferrer">
                                    <span className="flex items-center gap-2.5"><Guitar className="h-4 w-4 text-signal" /><span><span className="block font-semibold text-cream">Songsterr</span><span className="text-xs text-muted-foreground">Tablatures guitare, basse, batterie</span></span></span>
                                    <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
                                </a>
                                <a className={linkBtn} href={chordsPage(song)} target="_blank" rel="noopener noreferrer">
                                    <span className="flex items-center gap-2.5"><FileText className="h-4 w-4 text-signal" /><span><span className="block font-semibold text-cream">Ultimate Guitar</span><span className="text-xs text-muted-foreground">Grilles d&apos;accords (à coller dans la fiche)</span></span></span>
                                    <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
                                </a>
                                <a className={linkBtn} href={`https://www.youtube.com/results?search_query=${q}%20tutorial`} target="_blank" rel="noopener noreferrer">
                                    <span className="flex items-center gap-2.5"><Play className="h-4 w-4 text-signal" /><span><span className="block font-semibold text-cream">Tutos YouTube</span><span className="text-xs text-muted-foreground">Leçons et covers</span></span></span>
                                    <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
                                </a>
                            </div>
                        </div>
                    )}

                    {tab === 'info' && info && (
                        canModify ? (
                            <form onSubmit={saveInfo} className="grid gap-4 sm:grid-cols-2">
                                <div className="flex flex-col gap-1.5">
                                    <label htmlFor="song-info-title" className={labelClass}>Titre *</label>
                                    <Input id="song-info-title" value={info.title} onChange={(e) => setInfo({ ...info, title: e.target.value })} />
                                </div>
                                <div className="flex flex-col gap-1.5">
                                    <label htmlFor="song-info-artist" className={labelClass}>Artiste</label>
                                    <Input id="song-info-artist" value={info.artist} onChange={(e) => setInfo({ ...info, artist: e.target.value })} />
                                </div>
                                <div className="flex flex-col gap-1.5">
                                    <label htmlFor="song-info-duration" className={labelClass}>Durée</label>
                                    <Input id="song-info-duration" value={info.duration} onChange={(e) => setInfo({ ...info, duration: e.target.value })} placeholder="3:45" className="font-mono" inputMode="numeric" />
                                </div>
                                {v2 ? (
                                    <>
                                        <div className="flex flex-col gap-1.5">
                                            <label htmlFor="song-info-key" className={labelClass}>Tonalité d&apos;origine</label>
                                            <Input id="song-info-key" value={info.key} onChange={(e) => setInfo({ ...info, key: e.target.value })} placeholder="Am, F#, Bb…" className="font-mono" />
                                        </div>
                                        <div className="flex flex-col gap-1.5">
                                            <label htmlFor="song-info-bpm" className={labelClass}>Tempo (BPM)</label>
                                            <div className="flex gap-2">
                                                <Input id="song-info-bpm" value={info.bpm} onChange={(e) => setInfo({ ...info, bpm: e.target.value.replace(/[^\d]/g, '') })} placeholder="120" className="font-mono" inputMode="numeric" />
                                                <TapTempo onBpm={(bpm) => setInfo((i) => ({ ...i, bpm: String(bpm) }))} />
                                            </div>
                                        </div>
                                        <div className="flex flex-col gap-1.5">
                                            <label htmlFor="song-info-capo" className={labelClass}>Capodastre</label>
                                            <select
                                                id="song-info-capo"
                                                value={info.capo}
                                                onChange={(e) => setInfo({ ...info, capo: e.target.value })}
                                                className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm text-cream outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                                            >
                                                <option value="0">Sans capo</option>
                                                {Array.from({ length: 9 }, (_, i) => i + 1).map((n) => <option key={n} value={String(n)}>Case {n}</option>)}
                                            </select>
                                        </div>
                                        <div className="flex flex-col gap-1.5 sm:col-span-2">
                                            <label htmlFor="song-info-notes" className={labelClass}>Notes du groupe</label>
                                            <textarea
                                                id="song-info-notes"
                                                rows={4}
                                                value={info.notes}
                                                onChange={(e) => setInfo({ ...info, notes: e.target.value })}
                                                placeholder={'Structure : intro ×2, couplet, refrain…\nQui chante quoi, arrangements, points à travailler'}
                                                className="w-full resize-y rounded-md border border-input bg-transparent px-3 py-2 text-sm text-cream outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                                            />
                                        </div>
                                    </>
                                ) : (
                                    <p className="self-end text-xs leading-relaxed text-muted-foreground sm:col-span-1">
                                        {bpm ? <span className="mb-1 block text-sm text-cream">Tempo : <span className="font-mono">{bpm}</span> BPM</span> : null}
                                        Tonalité, tempo modifiable, capo et notes arrivent avec la prochaine mise à jour de la base de données.
                                    </p>
                                )}
                                <div className="flex items-center justify-end gap-3 sm:col-span-2">
                                    {infoError && (
                                        <span role="alert" className="mr-auto flex items-center gap-1.5 text-xs text-vu">
                                            <AlertCircle className="h-3.5 w-3.5" />{infoError}
                                        </span>
                                    )}
                                    {infoSaved && <span className="flex items-center gap-1 text-xs text-chart-3 animate-in fade-in"><Check className="h-3.5 w-3.5" />Enregistré</span>}
                                    <Button type="submit" disabled={savingInfo}>
                                        {savingInfo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                                        Enregistrer
                                    </Button>
                                </div>
                            </form>
                        ) : (
                            <dl className="grid gap-4 text-sm sm:grid-cols-2">
                                {[
                                    ['Artiste', song.artist || '—'],
                                    ['Durée', formatDuration(song.duration_seconds)],
                                    ['Tonalité', keyName(song.song_key) || '—'],
                                    ['Tempo', bpm ? `${bpm} BPM` : '—'],
                                    ['Capodastre', song.capo ? `Case ${song.capo}` : 'Sans capo'],
                                ].map(([k, v]) => (
                                    <div key={k}><dt className={labelClass}>{k}</dt><dd className="mt-1 text-cream">{v}</dd></div>
                                ))}
                                {song.notes ? (
                                    <div className="sm:col-span-2">
                                        <dt className={cn(labelClass, 'flex items-center gap-1.5')}><StickyNote className="h-3 w-3" />Notes du groupe</dt>
                                        <dd className="mt-1 whitespace-pre-wrap text-cream">{song.notes}</dd>
                                    </div>
                                ) : null}
                            </dl>
                        )
                    )}
                </div>
                {confirmUi}
            </DialogContent>
        </Dialog>
    );
}
