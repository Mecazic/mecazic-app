'use client';

// Ajout d'un morceau au répertoire.
// On tape quelques lettres → suggestions iTunes (pochette, album, durée) →
// un clic remplit tout, et les paroles sont cherchées en arrière-plan.
// Saisie manuelle toujours possible (morceau rare, compo du groupe…).

import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Search, Loader2, Music, Check, X, FileText, PenLine, CircleSlash, ListPlus } from 'lucide-react';
import ImportSongList from '@/app/components/ImportSongList';
import { sameSong } from '@/lib/songlist';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/app/components/ui/dialog';
import { Input } from '@/app/components/ui/input';
import { Button } from '@/app/components/ui/button';
import { searchTracks, findLyrics, formatDuration } from '@/lib/music';
import { youtubeId } from '@/lib/youtube';
import { insertSong, useRepertoireV2, STATUSES } from '@/lib/repertoire';
import { cn } from '@/lib/utils';

// initialQuery : recherche lancée à l'ouverture (ex. un titre de setlist hors répertoire)
export default function AddRepertoireSongModal({ groupId, existingSongs = [], initialQuery = '', onClose, onSaved, onImported }) {
    const v2 = useRepertoireV2();
    const [query, setQuery] = useState(initialQuery);
    const [results, setResults] = useState([]);
    const [searching, setSearching] = useState(false);
    const [searchError, setSearchError] = useState(false);
    const [active, setActive] = useState(0);
    const [picked, setPicked] = useState(null); // { title, artist, album, duration, cover }
    const [manual, setManual] = useState(false);
    const [bulk, setBulk] = useState(false); // import d'une liste collée
    const [busy, setBusy] = useState(false);
    const [title, setTitle] = useState('');
    const [artist, setArtist] = useState('');
    const [youtubeUrl, setYoutubeUrl] = useState('');
    const [status, setStatus] = useState('to_learn');
    const [lyricsState, setLyricsState] = useState({ state: 'idle' }); // idle | loading | found | none
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const lyricsPromise = useRef(null);
    const searchRef = useRef(null);

    // Entrée tapée avant l'arrivée des résultats de la requête en cours : on attend
    // ces résultats au lieu de prendre le 1er d'une liste périmée (« zombie » →
    // Miley Cyrus alors qu'on a tapé « zombie cranb »).
    const resultsFor = useRef('');
    const pendingEnter = useRef(false);
    const navigated = useRef(false);

    // ---- recherche pendant la saisie (anti-rebond 280 ms, requêtes annulées)
    useEffect(() => {
        if (manual || picked) return undefined;
        const q = query.trim();
        if (q.length < 2) { setResults([]); setSearching(false); return undefined; }
        const ctrl = new AbortController();
        setSearching(true);
        setSearchError(false);
        const t = setTimeout(async () => {
            try {
                const res = await searchTracks(q, { signal: ctrl.signal, limit: 7 });
                setResults(res);
                setActive(0);
                resultsFor.current = q;
                navigated.current = false;
                if (pendingEnter.current) {
                    pendingEnter.current = false;
                    if (res[0]) pick(res[0]);
                }
            } catch {
                if (!ctrl.signal.aborted) setSearchError(true);
            } finally {
                if (!ctrl.signal.aborted) setSearching(false);
            }
        }, 280);
        return () => { clearTimeout(t); ctrl.abort(); };
    }, [query, manual, picked]);

    const startLyrics = (song) => {
        setLyricsState({ state: 'loading' });
        // morceau changé entre-temps : la réponse de l'ancien n'affiche plus rien
        const current = () => lyricsPromise.current === p;
        const p = findLyrics(song)
            .then((res) => {
                if (current()) setLyricsState(res ? { state: 'found', ...res } : { state: 'none' });
                return res;
            })
            .catch(() => { if (current()) setLyricsState({ state: 'error' }); return null; });
        lyricsPromise.current = p;
        return p;
    };

    const pick = (r) => {
        setPicked(r);
        setTitle(r.title);
        setArtist(r.artist);
        setError('');
        startLyrics({ title: r.title, artist: r.artist, duration: r.duration });
    };

    const reset = () => {
        setPicked(null);
        setManual(false);
        setLyricsState({ state: 'idle' });
        lyricsPromise.current = null;
        requestAnimationFrame(() => searchRef.current?.focus());
    };

    const goManual = () => {
        setManual(true);
        setPicked(null);
        setLyricsState({ state: 'idle' });
        // pré-remplit le titre avec ce qui a été tapé
        if (query.trim() && !title) setTitle(query.trim());
    };

    const onSearchKey = (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            const stale = searching || resultsFor.current !== query.trim();
            // choix explicite aux flèches : respecté ; sinon on attend les bons résultats
            if (stale && !navigated.current) { pendingEnter.current = query.trim().length >= 2; return; }
            if (results[active]) pick(results[active]);
            return;
        }
        if (!results.length) return;
        if (e.key === 'ArrowDown') { e.preventDefault(); navigated.current = true; setActive((i) => (i + 1) % results.length); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); navigated.current = true; setActive((i) => (i - 1 + results.length) % results.length); }
    };

    const duplicate = useMemo(() => {
        if (!title.trim()) return null;
        return existingSongs.find((s) => sameSong(s, { title, artist })) || null;
    }, [title, artist, existingSongs]);

    const handleSubmit = async (e) => {
        e?.preventDefault();
        if (!title.trim()) {
            setError('Le titre est obligatoire.');
            return;
        }
        if (youtubeUrl.trim() && !youtubeId(youtubeUrl)) {
            setError('Le lien YouTube n\'est pas valide.');
            return;
        }
        setSaving(true);
        setError('');
        try {
            // paroles : on attend la recherche en cours, ou on la lance (saisie manuelle)
            let lyr = null;
            if (lyricsPromise.current) lyr = await lyricsPromise.current;
            else if (artist.trim()) lyr = await startLyrics({ title: title.trim(), artist: artist.trim() });

            const duration = picked?.duration || lyr?.duration || null;
            const payload = {
                group_id: groupId,
                title: title.trim(),
                artist: artist.trim(),
                youtube_url: youtubeUrl.trim() || '',
                lyrics: lyr?.lyrics || '',
                ...(duration ? { duration_seconds: duration } : {}),
                album: picked?.album || '',
                cover_url: picked?.cover || '',
                status,
            };
            const { data, error: err } = await insertSong(payload);
            if (err) throw err;
            onSaved(data);
        } catch (err) {
            setError(err.message || 'L\'ajout a échoué, réessaie.');
        } finally {
            setSaving(false);
        }
    };

    const labelClass = 'font-medium text-[11px] uppercase tracking-wider text-muted-foreground';
    const showSearch = !picked && !manual;

    return (
        <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle className="font-display tracking-normal text-cream">
                        {bulk ? 'Importer une liste' : 'Ajouter au répertoire'}
                    </DialogTitle>
                </DialogHeader>

                {bulk ? (
                    <ImportSongList
                        groupId={groupId}
                        existingSongs={existingSongs}
                        v2={v2}
                        onBack={() => { setBulk(false); requestAnimationFrame(() => searchRef.current?.focus()); }}
                        onCancel={onClose}
                        onBusy={setBusy}
                        onDone={(created) => (onImported ? onImported(created) : onSaved(null))}
                    />
                ) : (
                <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                    {/* 1. Recherche */}
                    {showSearch && (
                        <div className="flex flex-col gap-2 animate-in fade-in duration-200">
                            <div className="relative">
                                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                                <Input
                                    ref={searchRef}
                                    type="text"
                                    value={query}
                                    onChange={(e) => setQuery(e.target.value)}
                                    onKeyDown={onSearchKey}
                                    placeholder="Titre, artiste… (ex : zombie cranberries)"
                                    className="h-11 pl-9 pr-9 text-base"
                                    autoFocus
                                    autoComplete="off"
                                    role="combobox"
                                    aria-expanded={results.length > 0}
                                    aria-controls="song-suggestions"
                                    aria-activedescendant={results.length ? `song-sugg-${active}` : undefined}
                                    aria-label="Chercher un morceau"
                                />
                                {searching && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-signal" />}
                            </div>

                            {results.length > 0 && (
                                <ul id="song-suggestions" role="listbox" className="flex max-h-[min(46dvh,360px)] flex-col gap-0.5 overflow-y-auto rounded-xl border border-white/10 bg-black/25 p-1">
                                    {results.map((r, i) => (
                                        <li
                                            key={`${r.title}-${r.artist}-${i}`}
                                            id={`song-sugg-${i}`}
                                            role="option"
                                            aria-selected={i === active}
                                            onMouseEnter={() => setActive(i)}
                                            onMouseDown={(e) => { e.preventDefault(); pick(r); }}
                                            className={cn(
                                                'flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 transition-colors animate-in fade-in slide-in-from-bottom-1 duration-200',
                                                i === active ? 'bg-white/[0.08]' : 'hover:bg-white/[0.05]'
                                            )}
                                            style={{ animationDelay: `${i * 25}ms`, animationFillMode: 'backwards' }}
                                        >
                                            <div className="h-10 w-10 shrink-0 overflow-hidden rounded-md bg-panel">
                                                {r.cover ? <img src={r.cover} alt="" className="h-full w-full object-cover" loading="lazy" /> : <Music className="m-2.5 h-5 w-5 text-muted-foreground" />}
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <div className="truncate text-sm font-semibold text-cream">{r.title}</div>
                                                <div className="truncate text-xs text-muted-foreground">{r.artist}{r.album ? ` · ${r.album}` : ''}</div>
                                            </div>
                                            <span className="shrink-0 font-mono text-xs text-muted-foreground">{formatDuration(r.duration)}</span>
                                        </li>
                                    ))}
                                </ul>
                            )}

                            {!searching && query.trim().length >= 2 && !results.length && (
                                <p className="px-1 text-xs text-muted-foreground">
                                    {searchError ? 'Recherche indisponible pour le moment.' : 'Aucun morceau trouvé.'}
                                </p>
                            )}

                            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                                <button type="button" onClick={goManual} className="flex items-center gap-1.5 px-1 text-xs font-medium text-muted-foreground transition-colors hover:text-cream">
                                    <PenLine className="h-3.5 w-3.5" />
                                    Saisir à la main (compo, morceau introuvable…)
                                </button>
                                <button type="button" onClick={() => setBulk(true)} className="flex items-center gap-1.5 px-1 text-xs font-medium text-muted-foreground transition-colors hover:text-cream">
                                    <ListPlus className="h-3.5 w-3.5" />
                                    Coller une liste de morceaux
                                </button>
                            </div>
                        </div>
                    )}

                    {/* 2. Morceau choisi */}
                    {picked && (
                        <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-3 animate-in fade-in zoom-in-95 duration-200">
                            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-panel shadow-lg">
                                {picked.cover ? <img src={picked.cover} alt="" className="h-full w-full object-cover" /> : <Music className="m-5 h-6 w-6 text-muted-foreground" />}
                            </div>
                            <div className="min-w-0 flex-1">
                                <div className="truncate font-display text-base font-semibold text-cream">{picked.title}</div>
                                <div className="truncate text-xs text-muted-foreground">{picked.artist}{picked.album ? ` · ${picked.album}` : ''}</div>
                                <div className="mt-1 font-mono text-xs text-muted-foreground">{formatDuration(picked.duration)}</div>
                            </div>
                            <Button type="button" variant="ghost" size="icon-sm" onClick={reset} aria-label="Choisir un autre morceau" title="Choisir un autre morceau">
                                <X className="h-4 w-4" />
                            </Button>
                        </div>
                    )}

                    {/* 2 bis. Saisie manuelle */}
                    {manual && (
                        <div className="flex flex-col gap-3 animate-in fade-in duration-200">
                            <div className="flex flex-col gap-1.5">
                                <label htmlFor="add-song-title" className={labelClass}>Titre du morceau *</label>
                                <Input id="add-song-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex : Zombie" autoFocus />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label htmlFor="add-song-artist" className={labelClass}>Artiste / Groupe</label>
                                <Input id="add-song-artist" type="text" value={artist} onChange={(e) => setArtist(e.target.value)} placeholder="Ex : The Cranberries (vide pour une compo)" />
                            </div>
                            <button type="button" onClick={reset} className="flex items-center gap-1.5 self-start text-xs font-medium text-muted-foreground transition-colors hover:text-cream">
                                <Search className="h-3.5 w-3.5" />
                                Revenir à la recherche
                            </button>
                        </div>
                    )}

                    {/* Paroles : état de la recherche */}
                    {lyricsState.state !== 'idle' && (
                        <div className="flex items-center gap-2 text-xs animate-in fade-in duration-200" aria-live="polite">
                            {lyricsState.state === 'loading' && (<><Loader2 className="h-3.5 w-3.5 animate-spin text-signal" /><span className="text-muted-foreground">Recherche des paroles…</span></>)}
                            {lyricsState.state === 'found' && (<><FileText className="h-3.5 w-3.5 text-chart-3" /><span className="text-chart-3">Paroles trouvées</span><span className="text-muted-foreground">· {lyricsState.source} — tu pourras ajouter les accords ensuite</span></>)}
                            {lyricsState.state === 'error' && (<><CircleSlash className="h-3.5 w-3.5 text-muted-foreground" /><span className="text-muted-foreground">Service de paroles indisponible pour l&apos;instant — « Compléter les paroles » du répertoire pourra réessayer.</span></>)}
                            {lyricsState.state === 'none' && (<><CircleSlash className="h-3.5 w-3.5 text-muted-foreground" /><span className="text-muted-foreground">Pas de paroles trouvées — tu pourras les coller dans la fiche.</span></>)}
                        </div>
                    )}

                    {(picked || manual) && (
                        <div className="flex flex-col gap-4 animate-in fade-in slide-in-from-bottom-1 duration-200">
                            {v2 && (
                                <div className="flex flex-col gap-1.5">
                                    <span className={labelClass}>Où en est le groupe ?</span>
                                    <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Statut du morceau">
                                        {STATUSES.map((s) => (
                                            <button
                                                key={s.value}
                                                type="button"
                                                role="radio"
                                                aria-checked={status === s.value}
                                                onClick={() => setStatus(s.value)}
                                                className={cn(
                                                    'flex h-9 items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition-all',
                                                    status === s.value ? 'scale-[1.02]' : 'border-white/10 text-muted-foreground hover:text-cream'
                                                )}
                                                style={status === s.value ? { color: s.color, borderColor: `${s.color}66`, backgroundColor: `${s.color}1a` } : undefined}
                                            >
                                                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: s.color }} />
                                                {s.short}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            <div className="flex flex-col gap-1.5">
                                <label htmlFor="add-song-yt" className={labelClass}>Lien YouTube (optionnel)</label>
                                <Input id="add-song-yt" type="url" value={youtubeUrl} onChange={(e) => setYoutubeUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" />
                                <small className="text-xs text-muted-foreground">Pour l&apos;écouter dans l&apos;app. Tu pourras l&apos;ajouter plus tard.</small>
                            </div>
                        </div>
                    )}

                    {duplicate && (
                        <div className="flex items-center gap-2 rounded-md border border-signal/30 bg-signal/10 px-3 py-2 text-xs text-signal">
                            <AlertCircle className="h-4 w-4 shrink-0" />
                            « {duplicate.title} » est déjà dans le répertoire.
                        </div>
                    )}

                    {error && (
                        <div role="alert" className="flex items-center gap-2 rounded-md border border-vu/30 bg-vu/10 px-3 py-2 text-sm text-vu">
                            <AlertCircle className="h-4 w-4 shrink-0" />
                            <span>{error}</span>
                        </div>
                    )}

                    <div className="mt-1 flex justify-end gap-2">
                        <Button type="button" variant="outline" onClick={onClose}>Annuler</Button>
                        <Button type="submit" disabled={saving || (!picked && !manual) || !title.trim()}>
                            {saving ? (<><Loader2 className="h-4 w-4 animate-spin" />Ajout…</>) : (<><Check className="h-4 w-4" />Ajouter</>)}
                        </Button>
                    </div>
                </form>
                )}
            </DialogContent>
        </Dialog>
    );
}
