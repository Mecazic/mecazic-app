'use client';

// Répertoire d'un groupe : recherche, filtres par statut, tri, pochettes,
// résumé (durée totale, morceaux prêts → de quoi monter un set), lancement
// du mode scène sur la liste affichée.

import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import {
    Guitar, Plus, Search, Play, Maximize2, Trash2, FileText, Music, X, ArrowDownAZ, ListMusic, Wand2, Loader2, BookOpen, RotateCcw,
} from 'lucide-react';
import { Button } from '@/app/components/ui/button';
import StatusPill from '@/app/components/StatusPill';
import { tempoOf, useCover, useTempo, useKeyName, useLocalState, STATUSES, statusOf, transposeOf } from '@/lib/repertoire';
import PrintSongbook from '@/app/components/PrintSongbook';
import { formatDuration, findLyrics } from '@/lib/music';
import { youtubeId } from '@/lib/youtube';
import { looksLikeChordsOverLyrics, lyricLines, lyricsIndex, lyricsMatch, chordName } from '@/lib/chords';
import { cn } from '@/lib/utils';
import { useSlider } from '@/lib/motion';

const SORTS = [
    { id: 'title', label: 'Titre A→Z' },
    { id: 'artist', label: 'Artiste' },
    { id: 'recent', label: 'Derniers ajoutés' },
    { id: 'status', label: 'Statut' },
];
const STATUS_ORDER = { ready: 0, learning: 1, to_learn: 2 };

const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
// un seul comparateur : localeCompare(…, options) en recrée un à chaque comparaison
const collator = new Intl.Collator('fr', { sensitivity: 'base' });
// [Am] comme [Lam] : un accord entre crochets, ou une grille « accords au-dessus »
const hasChordsIn = (lyrics) => Boolean(lyrics)
    && ((lyrics.match(/\[[^\]\s]{1,12}\]/g) || []).some((t) => chordName(t.slice(1, -1))) || looksLikeChordsOverLyrics(lyrics));

function totalLabel(seconds) {
    const m = Math.round(seconds / 60);
    if (m < 60) return `${m} min`;
    return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

// mémorisée : en tapant dans la recherche, seules les lignes qui changent sont redessinées
const SongRow = memo(function SongRow({ song, index, accent, v2, canModify, canDelete, highlight, snippet, onOpen, onStage, onPlay, onStatusChange, onDelete }) {
    const cover = useCover(song, { persist: canModify });
    const bpm = useTempo(song, { persist: canModify });
    const vid = youtubeId(song.youtube_url);
    const lyrics = Boolean(song.lyrics?.trim());
    const chords = hasChordsIn(song.lyrics);
    const keyName = useKeyName();
    const iconBtn = 'flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white/[0.07] hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60';

    return (
        <li
            className={cn(
                // hors écran, la ligne n'est ni mise en page ni peinte (gros répertoire)
                'group/row relative flex items-center gap-3 rounded-xl border border-transparent px-2 py-2 transition-colors duration-150 hover:bg-white/[0.045] animate-in fade-in duration-200 [content-visibility:auto] [contain-intrinsic-size:auto_56px]',
                highlight && 'border-signal/40 bg-signal/[0.07]'
            )}
        >
            {/* zone cliquable principale */}
            <button
                type="button"
                onClick={() => onOpen(song)}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                aria-label={`Ouvrir la fiche de ${song.title}`}
            >
                <span
                    className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg "
                    style={{ backgroundColor: `${accent}1f`, color: accent }}
                >
                    {cover ? <img src={cover} alt="" className="h-full w-full object-cover animate-in fade-in duration-500" loading="lazy" /> : <Music className="h-5 w-5" />}
                    {v2 && (
                        // statut sur mobile (la pastille complète est masquée faute de place)
                        <span
                            className="absolute bottom-0.5 right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-card sm:hidden"
                            style={{ backgroundColor: statusOf(song.status).color }}
                            title={statusOf(song.status).label}
                        />
                    )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-semibold text-cream">{song.title}</span>
                    <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                        <span className="truncate">{song.artist || 'Compo du groupe'}</span>
                        {(song.song_key || bpm) && (
                            <span className="hidden shrink-0 font-mono text-[11px] text-muted-foreground/80 md:inline">
                                {song.song_key ? `· ${keyName(song.song_key)}` : ''}{bpm ? ` · ${bpm} bpm` : ''}
                            </span>
                        )}
                    </span>
                    {snippet && (
                        // trouvé dans les paroles : le passage, surligné
                        <span className="mt-0.5 truncate text-[11px] italic text-muted-foreground animate-in fade-in duration-200">
                            <span className="not-italic text-muted-foreground/70">paroles : </span>
                            « {snippet.before}<mark className="rounded-sm bg-signal/20 px-0.5 not-italic text-cream">{snippet.match}</mark>{snippet.after} »
                        </span>
                    )}
                </span>
                <span className="hidden shrink-0 items-center gap-1.5 sm:flex" aria-hidden="true">
                    <Guitar className={cn('h-3.5 w-3.5', chords ? 'text-signal' : 'text-muted-foreground/25')} />
                    <FileText className={cn('h-3.5 w-3.5', lyrics ? 'text-cream/70' : 'text-muted-foreground/25')} />
                </span>
                <span className="w-11 shrink-0 text-right font-mono text-xs text-muted-foreground">{formatDuration(song.duration_seconds)}</span>
            </button>
            <span className="sr-only">{chords ? 'Accords disponibles. ' : ''}{lyrics ? 'Paroles disponibles.' : 'Pas de paroles.'}</span>

            {v2 && (
                <span className="hidden w-[118px] shrink-0 sm:block">
                    <StatusPill value={song.status} onChange={canModify ? (s) => onStatusChange(song, s) : undefined} />
                </span>
            )}

            <span className="flex shrink-0 items-center gap-0.5">
                {vid ? (
                    <button type="button" className={cn(iconBtn, 'hover:text-signal')} onClick={() => onPlay(song, vid)} aria-label={`Écouter ${song.title}`} title="Écouter (mini-lecteur)">
                        <Play className="h-4 w-4" />
                    </button>
                ) : (
                    <span className="h-8 w-8 max-sm:hidden" aria-hidden="true" />
                )}
                <button
                    type="button"
                    className={cn(iconBtn, !lyrics && 'opacity-40')}
                    onClick={() => onStage(song)}
                    aria-label={`Mode scène : ${song.title}`}
                    title="Mode scène"
                >
                    <Maximize2 className="h-4 w-4" />
                </button>
                {canDelete && (
                    <button
                        type="button"
                        className={cn(iconBtn, 'max-sm:hidden hover:text-vu [@media(hover:hover)]:opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100')}
                        onClick={(e) => onDelete(song, e.currentTarget.closest('li'))}
                        aria-label={`Supprimer ${song.title} du répertoire`}
                        title="Supprimer"
                    >
                        <Trash2 className="h-4 w-4" />
                    </button>
                )}
            </span>
        </li>
    );
});

export default function RepertoirePanel({
    songs,
    groupName = '',
    accent = '#FFAA2B',
    v2,
    canAdd,
    canModify,
    canDelete,
    highlightId,
    onAdd,
    onOpen,
    onStage,
    onPlay,
    onStatusChange,
    onDelete,
    onSaveLyrics, // (song, { lyrics, duration_seconds? }) => Promise : remplissage des paroles manquantes
}) {
    const [query, setQuery] = useState('');
    const [filling, setFilling] = useState(null); // { done, total, found, running, notFound } pendant / après le remplissage
    const stopRef = useRef(false);

    // Paroles manquantes : on les cherche une par une (LRCLIB puis lyrics.ovh)
    const missing = songs.filter((s) => !s.lyrics?.trim() && s.artist?.trim());
    // list : par défaut tous les morceaux sans paroles ; « Réessayer » ne relance
    // que ceux dont la recherche a échoué (service saturé, connexion).
    const fillLyrics = async (list = missing) => {
        const todo = [...list];
        const notFound = []; // rien trouvé
        const failed = []; // recherche impossible pour l'instant : à réessayer
        let found = 0;
        let done = 0;
        let busyInARow = 0;
        stopRef.current = false;
        const report = (running, extra = {}) => setFilling({ done, total: todo.length, found, running, notFound: [...notFound], failed: [...failed], ...extra });
        report(true);
        for (let i = 0; i < todo.length; i += 1) {
            const s = todo[i];
            if (stopRef.current) break;
            // service saturé deux fois de suite : inutile d'insister, le reste est à réessayer
            if (busyInARow >= 2) { failed.push(...todo.slice(i)); done = todo.length; break; }
            try {
                const res = await findLyrics({ title: s.title, artist: s.artist, duration: s.duration_seconds });
                busyInARow = 0;
                if (res?.lyrics) {
                    const fields = { lyrics: res.lyrics };
                    if (!s.duration_seconds && res.duration) fields.duration_seconds = Math.round(res.duration);
                    await onSaveLyrics(s, fields);
                    found++;
                } else {
                    notFound.push(s);
                }
            } catch (err) {
                console.error('Paroles', s.title, err);
                failed.push(s);
                if (err?.busy) busyInARow += 1;
            }
            done++;
            report(true);
            // petite pause entre deux morceaux : le service de paroles ne sature pas
            if (i < todo.length - 1 && !stopRef.current) await new Promise((r) => setTimeout(r, 250));
        }
        report(false, { stopped: stopRef.current });
        // tout trouvé : le bilan s'efface seul ; sinon la liste reste
        if (!notFound.length && !failed.length) {
            setTimeout(() => setFilling((f) => (f && !f.running && !f.notFound.length && !f.failed?.length ? null : f)), 5000);
        }
    };
    const [filter, setFilter] = useState('all');
    // tri gardé d'une visite à l'autre (le filtre non : il cacherait des morceaux sans prévenir)
    const [savedSort, setSort] = useLocalState('repertoire:sort', 'title');
    const sort = SORTS.some((s) => s.id === savedSort) && (v2 || savedSort !== 'status') ? savedSort : 'title';

    // « Sans accords » : les grilles à écrire pour les guitaristes (avec le filtre de statut)
    const [onlyNoChords, setOnlyNoChords] = useState(false);
    const noChordsIds = useMemo(() => new Set(songs.filter((s) => !hasChordsIn(s.lyrics)).map((s) => s.id)), [songs]);
    const noChords = noChordsIds.size;

    const counts = useMemo(() => {
        const c = { all: songs.length };
        for (const s of STATUSES) c[s.value] = songs.filter((x) => (x.status || 'to_learn') === s.value).length;
        return c;
    }, [songs]);

    // Paroles en texte seul, par morceau : pour chercher « hello darkness »
    // La liste suit la saisie avec un temps de retard : le champ reste vif même
    // avec un gros répertoire (React peut interrompre le calcul de la liste).
    const deferredQuery = useDeferredValue(query);
    const stale = deferredQuery !== query;
    // paroles préparées pour la recherche seulement quand on va chercher (champ
    // ouvert ou 3 lettres tapées) : rien à payer à l'affichage de la page
    const [wantIndex, setWantIndex] = useState(false);
    const needIndex = wantIndex || deferredQuery.trim().length >= 3;
    const lyricIndex = useMemo(
        () => (needIndex ? new Map(songs.map((s) => [s.id, s.lyrics ? lyricsIndex(lyricLines(s.lyrics)) : null])) : null),
        [songs, needIndex]
    );
    const searchKeys = useMemo(() => new Map(songs.map((s) => [s.id, norm(`${s.title} ${s.artist}`)])), [songs]);

    // Morceaux trouvés par leurs paroles seulement → passage à afficher
    const { list, snippets } = useMemo(() => {
        const q = norm(deferredQuery.trim());
        const found = new Map();
        let out = songs.filter((s) => {
            if (!q || searchKeys.get(s.id).includes(q)) return true;
            const m = lyricsMatch(lyricIndex?.get(s.id), deferredQuery);
            if (m) found.set(s.id, m);
            return Boolean(m);
        });
        if (v2 && filter !== 'all') out = out.filter((s) => (s.status || 'to_learn') === filter);
        if (onlyNoChords) out = out.filter((s) => noChordsIds.has(s.id));
        const byTitle = (a, b) => collator.compare(a.title || '', b.title || '');
        out = [...out].sort((a, b) => {
            if (sort === 'artist') return collator.compare(a.artist || '', b.artist || '') || byTitle(a, b);
            if (sort === 'recent') return new Date(b.created_at || 0) - new Date(a.created_at || 0);
            if (sort === 'status') return (STATUS_ORDER[a.status] ?? 3) - (STATUS_ORDER[b.status] ?? 3) || byTitle(a, b);
            return byTitle(a, b);
        });
        // titre / artiste d'abord, puis les morceaux trouvés dans les paroles
        if (found.size) out = [...out.filter((s) => !found.has(s.id)), ...out.filter((s) => found.has(s.id))];
        return { list: out, snippets: found };
    }, [songs, deferredQuery, filter, sort, v2, lyricIndex, searchKeys, onlyNoChords, noChordsIds]);
    // « enchaîner à partir d'ici » : même fonction d'un rendu à l'autre (lignes mémorisées)
    const listRef = useRef(list);
    useEffect(() => { listRef.current = list; }, [list]);
    // gros répertoire : les 40 premières lignes tout de suite, le reste juste après
    // (rendu interruptible : la page répond pendant ce temps)
    const FIRST = 40;
    const [full, setFull] = useState(false);
    const [, startTransition] = useTransition();
    useEffect(() => {
        if (full || list.length <= FIRST) return undefined;
        const t = setTimeout(() => startTransition(() => setFull(true)), 0);
        return () => clearTimeout(t);
    }, [full, list.length]);
    const shown = full ? list : list.slice(0, FIRST);
    const stageFrom = useCallback((s) => onStage(listRef.current, listRef.current.indexOf(s)), [onStage]);

    const total = songs.reduce((t, s) => t + (s.duration_seconds || 0), 0);
    const readySongs = songs.filter((s) => s.status === 'ready');
    const readyTotal = readySongs.reduce((t, s) => t + (s.duration_seconds || 0), 0);
    const filtered = query.trim() || (v2 && filter !== 'all') || onlyNoChords;

    // Carnet : les grilles des morceaux affichés (filtre et tri compris)
    const [slideRef, slideStyle] = useSlider(`${filter}:${v2}:${songs.length > 2}`);
    const [printing, setPrinting] = useState(false);
    const printable = list.filter((s) => s.lyrics?.trim());
    const bookLabel = query.trim() ? `« ${query.trim()} »` : v2 && filter !== 'all' ? statusOf(filter).label : 'Répertoire';

    return (
        <div className="surface rounded-xl p-5">
            {/* En-tête */}
            <div className="mb-4 flex flex-wrap items-center gap-3">
                <h2 className="flex items-center gap-2 font-display text-base font-bold tracking-normal text-cream">
                    <Guitar className="h-4 w-4 text-signal" />
                    Répertoire
                    <span className="text-sm font-normal text-muted-foreground">{songs.length}</span>
                </h2>
                {songs.length > 0 && (
                    <span className="text-xs tabular-nums text-muted-foreground">
                        {totalLabel(total)}
                        {v2 && readySongs.length > 0 && (
                            <span className="text-chart-3"> · {readySongs.length} prêt{readySongs.length > 1 ? 's' : ''} ({totalLabel(readyTotal)})</span>
                        )}
                    </span>
                )}
                <div className="ml-auto flex items-center gap-2">
                    {filling ? (
                        <span
                            className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs text-muted-foreground animate-in fade-in duration-200"
                            role="status"
                        >
                            {filling.running ? (
                                <>
                                    <Loader2 className="h-3.5 w-3.5 animate-spin text-signal" />
                                    Paroles… {filling.done}/{filling.total}
                                    <button
                                        type="button"
                                        onClick={() => { stopRef.current = true; }}
                                        className="ml-1 rounded px-1 text-[11px] font-medium text-muted-foreground underline-offset-2 hover:text-cream hover:underline"
                                    >
                                        Arrêter
                                    </button>
                                </>
                            ) : (
                                <>
                                    <FileText className="h-3.5 w-3.5 text-chart-3" />
                                    {filling.found} trouvée{filling.found > 1 ? 's' : ''}
                                    {filling.notFound.length > 0 ? ` · ${filling.notFound.length} introuvable${filling.notFound.length > 1 ? 's' : ''}` : ''}
                                    {filling.failed?.length > 0 ? ` · ${filling.failed.length} à réessayer` : ''}
                                </>
                            )}
                        </span>
                    ) : canModify && onSaveLyrics && missing.length > 0 ? (
                        <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => fillLyrics()}
                            title="Chercher automatiquement les paroles des morceaux qui n'en ont pas"
                        >
                            <Wand2 className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Compléter les paroles</span>
                            <span className="rounded-full bg-white/10 px-1.5 font-mono text-[10px]">{missing.length}</span>
                        </Button>
                    ) : null}
                    {printable.length > 0 && (
                        <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setPrinting(true)}
                            aria-label={`Imprimer les grilles affichées (${printable.length})`}
                            title={`Imprimer les grilles des morceaux affichés, une par page (${printable.length})`}
                        >
                            <BookOpen className="h-3.5 w-3.5" />
                            <span className="hidden lg:inline">Carnet</span>
                        </Button>
                    )}
                    {list.length > 0 && (
                        <Button size="sm" variant="outline" onClick={() => onStage(list, 0)} title="Enchaîner les morceaux affichés en plein écran">
                            <ListMusic className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Répéter la liste</span>
                        </Button>
                    )}
                    {canAdd && (
                        <Button size="sm" onClick={onAdd}>
                            <Plus className="h-3.5 w-3.5" />
                            Ajouter
                        </Button>
                    )}
                </div>
            </div>

            {/* Bilan : morceaux dont les paroles n'ont pas été trouvées, à ouvrir un par un */}
            {filling && !filling.running && (filling.notFound.length > 0 || filling.failed?.length > 0) && (
                <div className="mb-3 flex items-start gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-muted-foreground animate-in fade-in slide-in-from-top-1 duration-200" role="status">
                    <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <div className="min-w-0 flex-1">
                        {filling.failed?.length > 0 && (
                            <p className={cn('flex flex-wrap items-center gap-x-2 gap-y-1', filling.notFound.length > 0 && 'mb-2')}>
                                <span>
                                    Le service de paroles ne répond pas pour l&apos;instant ({filling.failed.length} morceau{filling.failed.length > 1 ? 'x' : ''} pas encore cherché{filling.failed.length > 1 ? 's' : ''}).
                                </span>
                                <button
                                    type="button"
                                    onClick={() => fillLyrics(filling.failed)}
                                    className="flex items-center gap-1 rounded-md border border-signal/40 bg-signal/10 px-2 py-0.5 font-medium text-cream transition-colors hover:bg-signal/20"
                                >
                                    <RotateCcw className="h-3 w-3" />
                                    Réessayer
                                </button>
                            </p>
                        )}
                        {filling.notFound.length > 0 && (<>
                        <p>
                            Paroles introuvables pour {filling.notFound.length} morceau{filling.notFound.length > 1 ? 'x' : ''}
                            {filling.stopped ? ' (recherche arrêtée)' : ''}. Ouvre la fiche pour chercher une autre version ou coller les paroles :
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {filling.notFound.map((s) => (
                                <button
                                    key={s.id}
                                    type="button"
                                    onClick={() => onOpen(songs.find((x) => x.id === s.id) || s)}
                                    className="max-w-full truncate rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-cream transition-colors hover:border-signal/40 hover:bg-signal/10"
                                >
                                    {s.title}
                                </button>
                            ))}
                        </div>
                        </>)}
                    </div>
                    <button type="button" onClick={() => setFilling(null)} className="flex h-5 w-5 shrink-0 items-center justify-center rounded hover:text-cream" aria-label="Fermer le bilan des paroles">
                        <X className="h-3.5 w-3.5" />
                    </button>
                </div>
            )}

            {/* Outils */}
            {songs.length > 2 && (
                <div className="mb-3 flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                    <div className="relative min-w-0 flex-1">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <input
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            onFocus={() => setWantIndex(true)}
                            placeholder="Chercher"
                            aria-label="Chercher dans le répertoire (titre, artiste ou paroles)"
                            className="surface-control h-9 w-full rounded-lg pl-8 pr-7 text-sm text-cream outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40"
                        />
                        {query && (
                            <button type="button" onClick={() => setQuery('')} className="absolute right-1.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-cream" aria-label="Effacer le filtre">
                                <X className="h-3 w-3" />
                            </button>
                        )}
                    </div>

                    <label className="relative flex shrink-0 items-center">
                        <ArrowDownAZ className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-muted-foreground" />
                        <select
                            value={sort}
                            onChange={(e) => setSort(e.target.value)}
                            aria-label="Trier le répertoire"
                            className="surface-control h-9 appearance-none rounded-lg pl-7 pr-3 text-xs font-medium text-cream outline-none focus-visible:border-ring"
                        >
                            {SORTS.filter((s) => v2 || s.id !== 'status').map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                        </select>
                    </label>
                    </div>

                    {/* sur téléphone, les statuts prennent toute la largeur et le reste passe dessous */}
                    <div className="flex flex-wrap items-center gap-2 empty:hidden">
                    {v2 && (
                        <div className="surface-control relative flex h-9 items-center rounded-lg p-[3px] max-sm:w-full" ref={slideRef} role="group" aria-label="Filtrer par statut">
                            <span className="pointer-events-none absolute inset-y-[3px] left-0 rounded-md bg-white/[0.12] transition-[transform,width] duration-200 ease-out motion-reduce:transition-none" style={slideStyle} aria-hidden="true" />
                            {[{ value: 'all', short: 'Tous', color: null }, ...STATUSES].map((s) => (
                                <button
                                    key={s.value}
                                    type="button"
                                    onClick={() => setFilter(s.value)}
                                    aria-pressed={filter === s.value}
                                    data-current={filter === s.value}
                                    className={cn(
                                        'relative flex h-full items-center justify-center gap-1 whitespace-nowrap rounded-md px-1 text-[11px] max-sm:flex-auto sm:gap-1.5 sm:px-2.5 sm:text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
                                        filter === s.value ? 'text-cream' : 'text-muted-foreground hover:text-cream'
                                    )}
                                >
                                    {s.color && <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: s.color }} />}
                                    {s.short}
                                    <span className="font-mono text-[10px] text-muted-foreground max-[374px]:hidden">{counts[s.value]}</span>
                                </button>
                            ))}
                        </div>
                    )}

                    {(noChords > 0 || onlyNoChords) && (
                        <button
                            type="button"
                            onClick={() => setOnlyNoChords((v) => !v)}
                            aria-pressed={onlyNoChords}
                            title="Morceaux sans grille d'accords : à écrire pour les guitaristes"
                            className={cn(
                                'surface-control flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition-colors duration-150',
                                onlyNoChords ? 'border-signal/60 text-signal' : 'text-muted-foreground hover:text-cream'
                            )}
                        >
                            <Guitar className="h-3.5 w-3.5" />
                            Sans accords
                            <span className="font-mono text-[10px] text-muted-foreground">{noChords}</span>
                        </button>
                    )}
                    </div>
                </div>
            )}

            {/* Liste */}
            {songs.length === 0 ? (
                <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-white/15 px-6 py-10 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full" style={{ backgroundColor: `${accent}1f`, color: accent }}>
                        <Music className="h-6 w-6" />
                    </div>
                    <div>
                        <div className="font-display text-base font-semibold text-cream">Le répertoire est vide</div>
                        <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                            {canAdd
                                ? 'Tape un titre : pochette, durée et paroles sont récupérées automatiquement.'
                                : 'Le créateur du groupe et les membres qu\'il autorise peuvent ajouter des morceaux.'}
                        </p>
                    </div>
                    {canAdd && (
                        <Button onClick={onAdd}>
                            <Plus className="h-4 w-4" />
                            Ajouter le premier morceau
                        </Button>
                    )}
                </div>
            ) : list.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted-foreground">
                    Aucun morceau ne correspond.
                    {filtered && (
                        <Button size="sm" variant="ghost" onClick={() => { setQuery(''); setFilter('all'); setOnlyNoChords(false); }}>
                            Tout afficher
                        </Button>
                    )}
                </div>
            ) : (
                <ul className={cn('-mx-2 flex flex-col transition-opacity duration-200', stale && 'opacity-60')} aria-busy={stale || undefined}>
                    {shown.map((song, i) => (
                        <SongRow
                            key={song.id}
                            song={song}
                            index={i}
                            accent={accent}
                            v2={v2}
                            canModify={canModify}
                            canDelete={canDelete}
                            highlight={song.id === highlightId}
                            snippet={snippets.get(song.id)}
                            onOpen={onOpen}
                            onStage={stageFrom}
                            onPlay={onPlay}
                            onStatusChange={onStatusChange}
                            onDelete={onDelete}
                        />
                    ))}
                </ul>
            )}
            {printing && (
                <PrintSongbook
                    groupName={groupName}
                    subtitle={bookLabel}
                    songs={printable.map((s) => ({ ...s, steps: transposeOf(s, v2), note: '' }))}
                    onDone={() => setPrinting(false)}
                />
            )}
        </div>
    );
}
