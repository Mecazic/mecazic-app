'use client';

// « Autres paroles » : quand les paroles récupérées ne sont pas les bonnes
// (version live, homonyme, autre langue), on liste les versions trouvées et on
// en choisit une. Recherche libre possible si le titre ou l'artiste est mal écrit.

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, Loader2, Search, SearchX } from 'lucide-react';
import { Button } from '@/app/components/ui/button';
import { findLyricsVersions, formatDuration } from '@/lib/music';
import { cn } from '@/lib/utils';

const norm = (s) => (s || '').toLowerCase().replace(/\[[^\]]*\]/g, '').replace(/[^a-z0-9à-ÿ]+/g, ' ').trim();
const sameText = (a, b) => norm(a).slice(0, 240) === norm(b).slice(0, 240);

export default function LyricsVersions({ title, artist, duration, current, onPick, onCancel }) {
    const [query, setQuery] = useState(`${title || ''} ${artist || ''}`.trim());
    const [state, setState] = useState({ status: 'loading', list: [] });
    const [open, setOpen] = useState(null); // id de la version dépliée
    const [picking, setPicking] = useState(null);
    const ctrl = useRef(null);

    const run = async (params) => {
        ctrl.current?.abort();
        const c = new AbortController();
        ctrl.current = c;
        setState((s) => ({ status: 'loading', list: s.list }));
        setOpen(null);
        try {
            const list = await findLyricsVersions(params, { signal: c.signal });
            if (!c.signal.aborted) setState({ status: list.length ? 'ok' : 'empty', list });
        } catch {
            if (!c.signal.aborted) setState({ status: 'error', list: [] });
        }
    };

    useEffect(() => {
        run({ title, artist, duration });
        return () => ctrl.current?.abort();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [title, artist, duration]);

    const submit = (e) => {
        e.preventDefault();
        const q = query.trim();
        if (q.length >= 2) run({ query: q });
    };

    const pick = async (v) => {
        setPicking(v.id);
        const ok = await onPick(v);
        if (!ok) setPicking(null);
    };

    return (
        <div className="flex flex-col gap-3 animate-in fade-in slide-in-from-bottom-1 duration-200">
            <div className="flex items-center gap-2">
                <Button variant="ghost" size="sm" onClick={onCancel} className="-ml-2">
                    <ArrowLeft className="h-4 w-4" />
                    Retour
                </Button>
                <span className="text-sm font-semibold text-cream">Choisir d&apos;autres paroles</span>
            </div>

            <form onSubmit={submit} className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Titre et artiste…"
                    aria-label="Chercher des paroles"
                    className="h-9 w-full rounded-lg border border-white/10 bg-white/[0.04] pl-9 pr-24 text-sm text-cream outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40"
                />
                <button
                    type="submit"
                    className="absolute right-1 top-1/2 h-7 -translate-y-1/2 rounded-md bg-white/[0.08] px-3 text-xs font-semibold text-cream transition-colors hover:bg-white/[0.14]"
                >
                    Chercher
                </button>
            </form>

            {state.status === 'loading' && state.list.length === 0 && (
                <div className="flex flex-col gap-2" aria-busy="true" aria-label="Recherche en cours">
                    {[0, 1, 2].map((i) => (
                        <div key={i} className="h-[68px] animate-pulse rounded-xl border border-white/5 bg-white/[0.03]" />
                    ))}
                </div>
            )}

            {(state.status === 'empty' || state.status === 'error') && (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-white/15 px-6 py-8 text-center text-sm text-muted-foreground">
                    <SearchX className="h-7 w-7 opacity-50" />
                    {state.status === 'error'
                        ? 'Recherche impossible pour le moment (connexion ?).'
                        : 'Rien trouvé. Essaie avec moins de mots, ou le titre seul.'}
                </div>
            )}

            {state.list.length > 0 && (
                <ul className={cn('flex flex-col gap-2 transition-opacity', state.status === 'loading' && 'opacity-50')}>
                    {state.list.map((v) => {
                        const isCurrent = current && sameText(v.lyrics, current);
                        const expanded = open === v.id;
                        return (
                            <li
                                key={v.id}
                                className={cn(
                                    'rounded-xl border bg-white/[0.03] transition-colors',
                                    isCurrent ? 'border-signal/40' : 'border-white/10 hover:border-white/20'
                                )}
                            >
                                <div className="flex items-start gap-3 p-3">
                                    <button
                                        type="button"
                                        onClick={() => setOpen(expanded ? null : v.id)}
                                        aria-expanded={expanded}
                                        className="min-w-0 flex-1 text-left"
                                    >
                                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                            <span className="text-sm font-semibold text-cream">{v.title}</span>
                                            <span className="text-xs text-muted-foreground">{v.artist}</span>
                                            {isCurrent && (
                                                <span className="rounded-full bg-signal/15 px-1.5 py-px text-[10px] font-semibold text-signal">Actuelles</span>
                                            )}
                                        </div>
                                        <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                                            {v.album && <span className="truncate">{v.album}</span>}
                                            {v.duration ? <span className="shrink-0">· {formatDuration(v.duration)}</span> : null}
                                            <ChevronDown className={cn('ml-auto h-3.5 w-3.5 shrink-0 transition-transform', expanded && 'rotate-180')} />
                                        </div>
                                        {!expanded && (
                                            <p className="mt-1.5 line-clamp-2 text-xs italic text-cream/70">
                                                {v.preview.join(' / ')}
                                            </p>
                                        )}
                                    </button>
                                    <Button
                                        size="sm"
                                        variant={isCurrent ? 'outline' : 'default'}
                                        disabled={isCurrent || picking !== null}
                                        onClick={() => pick(v)}
                                        className="shrink-0"
                                    >
                                        {picking === v.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                                        {isCurrent ? 'En place' : 'Utiliser'}
                                    </Button>
                                </div>
                                {expanded && (
                                    <pre className="mx-3 mb-3 max-h-60 overflow-y-auto whitespace-pre-wrap rounded-lg bg-black/25 p-3 font-sans text-xs leading-relaxed text-cream/85 animate-in fade-in duration-150">
                                        {v.lyrics}
                                    </pre>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}

            <p className="text-[11px] text-muted-foreground">
                Paroles issues de LRCLIB (base libre). Les sections couplet / refrain sont ajoutées automatiquement.
            </p>
        </div>
    );
}
