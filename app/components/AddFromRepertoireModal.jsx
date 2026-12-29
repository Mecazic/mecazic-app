'use client';

// Monter une setlist en quelques clics : on coche des morceaux du répertoire
// du groupe (les « prêts » en premier), le total s'affiche face à la durée du
// passage, et tout est ajouté d'un coup dans l'ordre des clics.

import { useMemo, useState } from 'react';
import { Search, Check, Loader2, Music, AlertCircle, ListPlus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/app/components/ui/dialog';
import { Button } from '@/app/components/ui/button';
import { formatDuration } from '@/lib/music';
import { statusOf, useCover } from '@/lib/repertoire';
import { cn } from '@/lib/utils';
import { fillSet, songSeconds, DEFAULT_SONG_SECONDS } from '@/lib/setlist';

const STATUS_ORDER = { ready: 0, learning: 1, to_learn: 2 };
const collator = new Intl.Collator('fr', { sensitivity: 'base' });
const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

function Row({ song, order, already, accent, onToggle }) {
    const cover = useCover(song);
    const selected = order > 0;
    const status = song.status ? statusOf(song.status) : null;
    return (
        <li>
            <button
                type="button"
                onClick={onToggle}
                aria-pressed={selected}
                className={cn(
                    'flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors',
                    selected ? 'bg-signal/10' : 'hover:bg-white/[0.05]'
                )}
            >
                <span
                    className={cn(
                        'flex h-6 w-6 shrink-0 items-center justify-center rounded-md border font-mono text-[11px] font-bold transition-all',
                        selected ? 'scale-105 border-signal bg-signal text-console' : 'border-white/20 text-transparent'
                    )}
                >
                    {selected ? order : '·'}
                </span>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-md border border-white/10" style={{ backgroundColor: `${accent}1f`, color: accent }}>
                    {cover ? <img src={cover} alt="" className="h-full w-full object-cover" loading="lazy" /> : <Music className="h-4 w-4" />}
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-cream">{song.title}</span>
                    <span className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                        {status && <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: status.color }} title={status.label} />}
                        <span className="truncate">{song.artist || 'Compo du groupe'}</span>
                        {already && <span className="shrink-0 text-signal">· déjà dans la setlist</span>}
                    </span>
                </span>
                {song.duration_seconds ? (
                    <span className="shrink-0 font-mono text-xs text-muted-foreground">{formatDuration(song.duration_seconds)}</span>
                ) : (
                    <span className="shrink-0 font-mono text-xs text-muted-foreground/60" title="Durée inconnue : comptée 3 min">≈ {formatDuration(DEFAULT_SONG_SECONDS)}</span>
                )}
            </button>
        </li>
    );
}

export default function AddFromRepertoireModal({
    setId, groupName, accent = '#FFAA2B', repertoire = [], existingSongs = [],
    setDurationMinutes = 0, onClose, onSaved,
}) {
    const [query, setQuery] = useState('');
    const [picked, setPicked] = useState([]); // ids, dans l'ordre des clics
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    const existingTitles = useMemo(() => new Set(existingSongs.map((s) => norm(s.title))), [existingSongs]);
    // les « prêts » d'abord, puis par titre
    const sorted = useMemo(() => [...repertoire].sort((a, b) => (STATUS_ORDER[a.status] ?? 3) - (STATUS_ORDER[b.status] ?? 3)
        || collator.compare(a.title || '', b.title || '')), [repertoire]);
    const list = useMemo(() => {
        const q = norm(query);
        return q ? sorted.filter((s) => norm(`${s.title} ${s.artist}`).includes(q)) : sorted;
    }, [sorted, query]);

    const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

    const current = existingSongs.reduce((t, s) => t + (s.duration_seconds || 0), 0);
    // un morceau sans durée est enregistré à 3 min : compté pareil ici
    const added = picked.reduce((t, id) => t + songSeconds(repertoire.find((s) => s.id === id)), 0);
    const limit = setDurationMinutes * 60;
    const after = current + added;
    const over = limit > 0 && after > limit;

    // « Compléter avec les prêts » : ce qui tient encore dans le passage (sans
    // dépasser), parmi les morceaux prêts ni cochés ni déjà dans la setlist.
    // Sans statut dans le répertoire : tous les morceaux.
    const withStatus = repertoire.some((s) => s.status);
    const fillIds = useMemo(() => {
        if (!limit || after >= limit) return [];
        const candidates = sorted.filter((s) => (!withStatus || s.status === 'ready')
            && !picked.includes(s.id) && !existingTitles.has(norm(s.title)));
        return fillSet(candidates, limit - after);
    }, [sorted, withStatus, picked, existingTitles, limit, after]);

    const save = async () => {
        if (!picked.length) return;
        setSaving(true);
        setError('');
        // à la suite du plus grand numéro d'ordre (il peut y avoir des trous après une suppression)
        const base = existingSongs.reduce((m, s) => Math.max(m, s.song_order ?? -1), -1) + 1;
        const rows = picked.map((id, i) => {
            const s = repertoire.find((x) => x.id === id);
            return {
                set_id: setId,
                title: s.title,
                duration_seconds: songSeconds(s),
                assignments: '',
                notes: '',
                song_order: base + i,
            };
        });
        const { error: err } = await supabase.from('set_songs').insert(rows);
        setSaving(false);
        if (err) { setError(err.message); return; }
        onSaved();
    };

    return (
        <Dialog open onOpenChange={(o) => !o && onClose()}>
            <DialogContent className="flex max-h-[min(90dvh,calc(100dvh-1rem-var(--player-h)))] flex-col sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle className="font-display tracking-normal text-cream">
                        Setlist depuis le répertoire
                    </DialogTitle>
                    <p className="text-sm text-muted-foreground">
                        Coche les morceaux de <span style={{ color: accent }} className="font-semibold">{groupName}</span> dans l&apos;ordre du passage.
                    </p>
                </DialogHeader>

                {repertoire.length === 0 ? (
                    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-white/15 px-6 py-8 text-center text-sm text-muted-foreground">
                        <Music className="h-8 w-8 opacity-40" />
                        Le répertoire de ce groupe est vide. Ajoute des morceaux depuis la page du groupe.
                    </div>
                ) : (
                    <>
                        <div className="relative">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                            <input
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                placeholder="Filtrer…"
                                aria-label="Filtrer le répertoire"
                                className="h-9 w-full rounded-lg border border-white/10 bg-white/[0.04] pl-9 pr-3 text-sm text-cream outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40"
                                autoFocus
                            />
                        </div>
                        <ul className="-mx-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1">
                            {list.map((s) => (
                                <Row
                                    key={s.id}
                                    song={s}
                                    accent={accent}
                                    order={picked.indexOf(s.id) + 1}
                                    already={existingTitles.has(norm(s.title))}
                                    onToggle={() => toggle(s.id)}
                                />
                            ))}
                        </ul>
                    </>
                )}

                {limit > 0 && (
                    <div className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between font-mono text-[11px] text-muted-foreground">
                            <span>
                                Setlist : {formatDuration(after)} / {formatDuration(limit)}
                                {!over && after < limit && <span className="text-muted-foreground/70"> · reste {formatDuration(limit - after)}</span>}
                            </span>
                            {added > 0 && <span className="text-signal">+{formatDuration(added)}</span>}
                        </div>
                        <div className="relative h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                            <div className="absolute inset-y-0 left-0 rounded-full opacity-60 transition-all duration-300" style={{ width: `${Math.min(100, (current / limit) * 100)}%`, backgroundColor: accent }} />
                            <div
                                className={cn('absolute inset-y-0 rounded-full transition-all duration-300', over ? 'bg-vu' : 'bg-signal')}
                                style={{ left: `${Math.min(100, (current / limit) * 100)}%`, width: `${Math.max(0, Math.min(100, (after / limit) * 100) - Math.min(100, (current / limit) * 100))}%` }}
                            />
                        </div>
                        {fillIds.length > 0 && (
                            <button
                                type="button"
                                onClick={() => setPicked((p) => [...p, ...fillIds])}
                                className="flex items-center gap-1.5 self-start rounded-md px-1.5 py-1 text-xs font-medium text-signal transition-colors hover:bg-signal/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 animate-in fade-in duration-200"
                                title="Coche les morceaux qui tiennent encore dans le passage, sans le dépasser (tu peux en décocher ensuite)"
                            >
                                <ListPlus className="h-3.5 w-3.5" />
                                Compléter avec {withStatus ? 'les prêts' : 'le répertoire'} (+{fillIds.length})
                            </button>
                        )}
                        {over && (
                            <span className="flex items-center gap-1 text-xs text-vu">
                                <AlertCircle className="h-3.5 w-3.5" />
                                Ça dépasse la durée du passage de {formatDuration(after - limit)}.
                            </span>
                        )}
                    </div>
                )}

                {error && <p role="alert" className="text-sm text-vu">{error}</p>}

                <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={onClose}>Annuler</Button>
                    <Button onClick={save} disabled={!picked.length || saving}>
                        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                        {picked.length ? `Ajouter ${picked.length} morceau${picked.length > 1 ? 'x' : ''}` : 'Ajouter'}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
