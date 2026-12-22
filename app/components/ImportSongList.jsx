'use client';

// Import d'une liste de morceaux collée (note, message, tableur) : chaque ligne
// est cherchée sur iTunes (pochette, album, durée), on vérifie et corrige les
// correspondances, puis tout est ajouté au répertoire avec les paroles.

import { useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Check, FileText, Loader2, Music, RefreshCw, Search } from 'lucide-react';
import { Button } from '@/app/components/ui/button';
import { searchTracks, findLyrics, formatDuration } from '@/lib/music';
import { insertSong, STATUSES } from '@/lib/repertoire';
import { parseSongList, bestMatch, sameSong } from '@/lib/songlist';
import { cn } from '@/lib/utils';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Morceau retenu pour une ligne : la proposition choisie, ou la ligne telle que tapée
const songOf = (r) => (r.idx >= 0 && r.options[r.idx]
    ? r.options[r.idx]
    : { title: r.title, artist: r.artist, album: '', duration: null, cover: '' });

const PLACEHOLDER = `Un morceau par ligne, par exemple :
The Cranberries - Zombie
Oasis - Wonderwall
Sweet Dreams`;

export default function ImportSongList({ groupId, existingSongs = [], v2, onBack, onCancel, onDone, onBusy }) {
    const [text, setText] = useState('');
    const [phase, setPhase] = useState('edit'); // edit | match | adding | done
    const [rows, setRows] = useState([]);
    const [status, setStatus] = useState('to_learn');
    const [added, setAdded] = useState([]);
    const [error, setError] = useState('');
    const run = useRef(0); // change à chaque relance : la boucle en cours s'arrête

    const parsed = useMemo(() => parseSongList(text), [text]);
    const update = (i, patch) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

    const startMatch = async () => {
        const id = ++run.current;
        const initial = parsed.map((p) => ({ ...p, state: 'pending', options: [], idx: -1, checked: true, add: null }));
        setRows(initial);
        setPhase('match');
        setError('');
        for (let i = 0; i < initial.length; i++) {
            if (run.current !== id) return;
            update(i, { state: 'searching' });
            let res = null;
            // iTunes limite le nombre d'appels : une pause et un second essai si refus
            for (let attempt = 0; attempt < 2 && res === null; attempt++) {
                try {
                    res = await searchTracks(initial[i].query, { limit: 5, strict: true });
                } catch {
                    if (attempt === 0) await wait(2500);
                }
                if (run.current !== id) return;
            }
            if (res === null) {
                update(i, { state: 'error' });
                continue;
            }
            const idx = bestMatch(initial[i].query, res);
            update(i, { state: idx >= 0 ? 'found' : 'none', options: res, idx });
            await wait(250);
        }
    };

    const backToEdit = () => {
        run.current++;
        setPhase('edit');
        setRows([]);
    };

    // Doublons : déjà au répertoire, ou deux fois dans la liste collée
    const dups = useMemo(() => {
        const kept = [];
        return rows.map((r) => {
            const s = songOf(r);
            if (existingSongs.some((e) => sameSong(e, s))) return 'repertoire';
            if (r.checked && kept.some((k) => sameSong(k, s))) return 'list';
            if (r.checked) kept.push(s);
            return null;
        });
    }, [rows, existingSongs]);

    const searching = rows.some((r) => r.state === 'pending' || r.state === 'searching');
    const done = rows.filter((r) => r.state !== 'pending' && r.state !== 'searching').length;
    const found = rows.filter((r) => r.idx >= 0).length;
    const toAdd = rows.filter((r, i) => r.checked && !dups[i]);

    const cycle = (i) => {
        const r = rows[i];
        if (!r.options.length) return;
        // propositions suivantes, puis « tel que tapé », puis retour à la première
        update(i, { idx: r.idx + 1 >= r.options.length ? -1 : r.idx + 1 });
    };

    const addAll = async () => {
        const id = ++run.current;
        setPhase('adding');
        setError('');
        onBusy?.(true); // pas de fermeture de la fenêtre pendant l'ajout
        const todo = rows.map((r, i) => ({ r, i })).filter(({ r, i }) => r.checked && !dups[i]);
        const created = [];
        let failed = 0;
        for (const { r, i } of todo) {
            if (run.current !== id) return;
            update(i, { add: 'adding' });
            const s = songOf(r);
            let lyr = null;
            if (s.artist) {
                try { lyr = await findLyrics({ title: s.title, artist: s.artist, duration: s.duration }); } catch { lyr = null; }
            }
            const duration = s.duration || lyr?.duration || null;
            const { data, error: err } = await insertSong({
                group_id: groupId,
                title: s.title,
                artist: s.artist || '',
                youtube_url: '',
                lyrics: lyr?.lyrics || '',
                ...(duration ? { duration_seconds: Math.round(duration) } : {}),
                album: s.album || '',
                cover_url: s.cover || '',
                status,
            });
            if (err || !data) {
                failed++;
                update(i, { add: 'failed' });
            } else {
                created.push(data);
                update(i, { add: lyr?.lyrics ? 'lyrics' : 'added' });
            }
            setAdded([...created]);
        }
        onBusy?.(false);
        if (!failed) {
            await wait(450); // le temps de voir la dernière coche
            onDone(created);
            return;
        }
        setError(`${failed} morceau${failed > 1 ? 'x n\'ont' : ' n\'a'} pas pu être ajouté${failed > 1 ? 's' : ''}. Réessaie plus tard depuis la recherche.`);
        setPhase('done');
    };

    const labelClass = 'font-medium text-[11px] uppercase tracking-wider text-muted-foreground';

    // ---- 1. Saisie de la liste
    if (phase === 'edit') {
        return (
            <div className="flex flex-col gap-3 animate-in fade-in duration-200">
                <label htmlFor="import-list" className={labelClass}>Colle ta liste de morceaux</label>
                <textarea
                    id="import-list"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder={PLACEHOLDER}
                    rows={8}
                    autoFocus
                    className="w-full resize-y rounded-md border border-input bg-transparent px-3 py-2 font-mono text-sm text-cream outline-none transition-[color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                />
                <p className="text-xs text-muted-foreground">
                    Numéros, puces et durées sont ignorés. « Artiste - Titre », « Titre by Artiste » ou juste le titre : la recherche s&apos;occupe du reste. 40 morceaux max.
                </p>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                    <button type="button" onClick={onBack} className="flex items-center gap-1.5 px-1 text-xs font-medium text-muted-foreground transition-colors hover:text-cream">
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Ajouter un seul morceau
                    </button>
                    <div className="ml-auto flex gap-2">
                        <Button type="button" variant="outline" onClick={onCancel}>Annuler</Button>
                        <Button type="button" onClick={startMatch} disabled={!parsed.length}>
                            <Search className="h-4 w-4" />
                            {parsed.length ? `Chercher ${parsed.length} morceau${parsed.length > 1 ? 'x' : ''}` : 'Chercher'}
                        </Button>
                    </div>
                </div>
            </div>
        );
    }

    // ---- 2. Vérification puis ajout
    const adding = phase === 'adding';
    return (
        <div className="flex flex-col gap-3 animate-in fade-in duration-200">
            <div className="flex items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
                {searching ? (
                    <><Loader2 className="h-3.5 w-3.5 animate-spin text-signal" />Recherche… {done}/{rows.length}</>
                ) : adding ? (
                    <><Loader2 className="h-3.5 w-3.5 animate-spin text-signal" />Ajout avec les paroles… {added.length}/{toAdd.length}</>
                ) : phase === 'done' ? (
                    <>{added.length} ajouté{added.length > 1 ? 's' : ''}</>
                ) : (
                    <>
                        {found}/{rows.length} trouvé{found > 1 ? 's' : ''}
                        {rows.length - found > 0 && ` · ${rows.length - found} ajouté${rows.length - found > 1 ? 's' : ''} tel${rows.length - found > 1 ? 's' : ''} que tapé${rows.length - found > 1 ? 's' : ''}`}
                        <span className="hidden sm:inline"> · <RefreshCw className="inline h-3 w-3" /> change de version</span>
                    </>
                )}
            </div>

            <ul className="flex max-h-[min(46dvh,380px)] flex-col gap-0.5 overflow-y-auto rounded-xl border border-white/10 bg-black/25 p-1">
                {rows.map((r, i) => {
                    const s = songOf(r);
                    const dup = dups[i];
                    const off = !r.checked || dup;
                    return (
                        <li
                            key={`${r.query}-${i}`}
                            className={cn('flex items-center gap-2.5 rounded-lg px-2 py-1.5 transition-opacity animate-in fade-in slide-in-from-bottom-1 duration-200', off && 'opacity-50')}
                            style={{ animationDelay: `${Math.min(i, 12) * 20}ms`, animationFillMode: 'backwards' }}
                        >
                            <input
                                type="checkbox"
                                checked={r.checked && !dup}
                                disabled={Boolean(dup) || adding || phase === 'done'}
                                onChange={(e) => update(i, { checked: e.target.checked })}
                                aria-label={`Ajouter ${s.title}`}
                                className="h-4 w-4 shrink-0 accent-signal"
                            />
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-panel">
                                {r.state === 'searching' || r.state === 'pending' ? (
                                    <Loader2 className={cn('h-4 w-4 text-muted-foreground', r.state === 'searching' && 'animate-spin text-signal')} />
                                ) : s.cover ? (
                                    <img src={s.cover} alt="" className="h-full w-full object-cover animate-in fade-in duration-300" loading="lazy" />
                                ) : (
                                    <Music className="h-4 w-4 text-muted-foreground" />
                                )}
                            </div>
                            <div className="min-w-0 flex-1">
                                <div className="truncate text-sm font-semibold text-cream">{s.title}</div>
                                <div className="truncate text-xs text-muted-foreground">
                                    {r.idx >= 0
                                        ? `${s.artist}${s.album ? ` · ${s.album}` : ''}`
                                        : r.state === 'error'
                                            ? 'Recherche indisponible : ajouté tel que tapé'
                                            : r.state === 'none'
                                                ? `Introuvable : ajouté tel que tapé${s.artist ? ` (${s.artist})` : ''}`
                                                : s.artist || r.raw}
                                </div>
                            </div>
                            {dup ? (
                                <span className="shrink-0 rounded-full border border-signal/30 bg-signal/10 px-2 py-0.5 text-[10px] font-semibold text-signal">
                                    {dup === 'repertoire' ? 'Déjà là' : 'En double'}
                                </span>
                            ) : r.add === 'adding' ? (
                                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-signal" aria-label="Ajout en cours" />
                            ) : r.add === 'lyrics' ? (
                                <span className="flex shrink-0 items-center gap-1 text-[11px] text-chart-3 animate-in zoom-in-50 duration-200" title="Ajouté avec les paroles">
                                    <FileText className="h-3.5 w-3.5" /><Check className="h-4 w-4" />
                                </span>
                            ) : r.add === 'added' ? (
                                <Check className="h-4 w-4 shrink-0 text-chart-3 animate-in zoom-in-50 duration-200" aria-label="Ajouté" />
                            ) : r.add === 'failed' ? (
                                <AlertCircle className="h-4 w-4 shrink-0 text-vu" aria-label="Échec" />
                            ) : (
                                <span className="shrink-0 font-mono text-xs text-muted-foreground">{formatDuration(s.duration)}</span>
                            )}
                            {phase === 'match' && !searching && r.options.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => cycle(i)}
                                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-cream"
                                    title={r.idx + 1 >= r.options.length ? 'Garder ce qui a été tapé' : 'Autre proposition'}
                                    aria-label={`Autre proposition pour ${r.raw}`}
                                >
                                    <RefreshCw className="h-3.5 w-3.5" />
                                </button>
                            )}
                        </li>
                    );
                })}
            </ul>

            {v2 && phase === 'match' && (
                <div className="flex flex-col gap-1.5">
                    <span className={labelClass}>Où en est le groupe sur ces morceaux ?</span>
                    <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Statut des morceaux importés">
                        {STATUSES.map((st) => (
                            <button
                                key={st.value}
                                type="button"
                                role="radio"
                                aria-checked={status === st.value}
                                onClick={() => setStatus(st.value)}
                                className={cn(
                                    'flex h-9 items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition-all',
                                    status === st.value ? 'scale-[1.02]' : 'border-white/10 text-muted-foreground hover:text-cream'
                                )}
                                style={status === st.value ? { color: st.color, borderColor: `${st.color}66`, backgroundColor: `${st.color}1a` } : undefined}
                            >
                                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: st.color }} />
                                {st.short}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {error && (
                <div role="alert" className="flex items-center gap-2 rounded-md border border-vu/30 bg-vu/10 px-3 py-2 text-sm text-vu">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{error}</span>
                </div>
            )}

            <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                {phase === 'match' ? (
                    <button type="button" onClick={backToEdit} className="flex items-center gap-1.5 px-1 text-xs font-medium text-muted-foreground transition-colors hover:text-cream">
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Modifier la liste
                    </button>
                ) : <span />}
                {phase === 'done' ? (
                    <Button type="button" onClick={() => onDone(added)}>Fermer</Button>
                ) : (
                    <div className="ml-auto flex gap-2">
                        <Button type="button" variant="outline" onClick={() => { run.current++; onCancel(); }} disabled={adding}>Annuler</Button>
                        <Button type="button" onClick={addAll} disabled={searching || adding || !toAdd.length}>
                            {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                            {toAdd.length ? `Ajouter ${toAdd.length} morceau${toAdd.length > 1 ? 'x' : ''}` : 'Ajouter'}
                        </Button>
                    </div>
                )}
            </div>
        </div>
    );
}
