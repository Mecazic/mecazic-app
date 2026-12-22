'use client';

import { useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { AlertCircle, ListMusic } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/app/components/ui/dialog';
import { Input } from '@/app/components/ui/input';
import { Button } from '@/app/components/ui/button';

const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

export default function SongModal({ setId, song, currentOrder, repertoire = [], onClose, onSaved }) {
    const [title, setTitle] = useState(song?.title || '');
    const [suggestOpen, setSuggestOpen] = useState(false);
    const [minutes, setMinutes] = useState(song ? Math.floor(song.duration_seconds / 60) : 3);
    const [seconds, setSeconds] = useState(song ? song.duration_seconds % 60 : 0);
    const [assignments, setAssignments] = useState(song?.assignments || '');
    const [notes, setNotes] = useState(song?.notes || '');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    // Suggestions tirées du répertoire du groupe : un clic remplit titre + durée.
    const suggestions = useMemo(() => {
        const q = norm(title);
        if (!q || !repertoire.length) return [];
        return repertoire
            .filter((r) => norm(`${r.title} ${r.artist}`).includes(q) && norm(r.title) !== q)
            .slice(0, 5);
    }, [title, repertoire]);

    const pickSuggestion = (r) => {
        setTitle(r.title);
        if (r.duration_seconds) {
            setMinutes(Math.floor(r.duration_seconds / 60));
            setSeconds(r.duration_seconds % 60);
        }
        setSuggestOpen(false);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!title.trim()) {
            setError('Le titre est obligatoire.');
            return;
        }

        setSaving(true);
        setError('');

        const durationSeconds = (minutes * 60) + seconds;

        try {
            const payload = {
                title: title.trim(),
                duration_seconds: durationSeconds,
                assignments: assignments.trim(),
                notes: notes.trim(),
            };

            if (song) {
                const { error: err } = await supabase
                    .from('set_songs')
                    .update(payload)
                    .eq('id', song.id);
                if (err) throw err;
            } else {
                const { error: err } = await supabase
                    .from('set_songs')
                    .insert({
                        ...payload,
                        set_id: setId,
                        song_order: currentOrder,
                    });
                if (err) throw err;
            }
            onSaved();
        } catch (err) {
            setError(err.message);
        } finally {
            setSaving(false);
        }
    };

    const labelClass = 'text-[11px] font-medium uppercase tracking-wider text-muted-foreground';
    const textareaClass = 'w-full resize-y rounded-md border border-input bg-transparent px-3 py-2 text-sm text-cream outline-none transition-[color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

    return (
        <Dialog open onOpenChange={(o) => !o && onClose()}>
            <DialogContent className="border-border bg-card sm:max-w-md">
                <DialogHeader>
                    <DialogTitle className="font-display tracking-normal text-cream">
                        {song ? 'Modifier la chanson' : 'Ajouter une chanson'}
                    </DialogTitle>
                </DialogHeader>

                <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                    <div className="flex flex-col gap-1.5">
                        <label className={labelClass}>Titre de la chanson *</label>
                        <div className="relative">
                            <Input
                                type="text"
                                value={title}
                                onChange={(e) => { setTitle(e.target.value); setSuggestOpen(true); }}
                                onFocus={() => setSuggestOpen(true)}
                                onBlur={() => setTimeout(() => setSuggestOpen(false), 120)}
                                placeholder={repertoire.length ? 'Tape un titre du répertoire…' : 'Ex : Highway to Hell'}
                                autoComplete="off"
                                autoFocus
                            />
                            {suggestOpen && suggestions.length > 0 && (
                                <ul className="absolute inset-x-0 top-full z-10 mt-1 flex flex-col gap-0.5 rounded-lg border border-white/10 bg-popover p-1 shadow-2xl animate-in fade-in slide-in-from-top-1 duration-150">
                                    {suggestions.map((r) => (
                                        <li key={r.id}>
                                            <button
                                                type="button"
                                                onMouseDown={(e) => { e.preventDefault(); pickSuggestion(r); }}
                                                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-white/[0.07]"
                                            >
                                                <ListMusic className="h-3.5 w-3.5 shrink-0 text-signal" />
                                                <span className="min-w-0 flex-1 truncate">
                                                    <span className="font-semibold text-cream">{r.title}</span>
                                                    <span className="text-muted-foreground"> · {r.artist || 'compo'}</span>
                                                </span>
                                                {r.duration_seconds ? (
                                                    <span className="font-mono text-xs text-muted-foreground">
                                                        {Math.floor(r.duration_seconds / 60)}:{String(r.duration_seconds % 60).padStart(2, '0')}
                                                    </span>
                                                ) : null}
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                        <label className={labelClass}>Durée</label>
                        <div className="flex items-center gap-2">
                            <div className="flex items-center gap-1.5">
                                <Input
                                    type="number"
                                    className="w-20 text-center font-mono"
                                    value={minutes}
                                    onChange={(e) => setMinutes(Math.max(0, parseInt(e.target.value) || 0))}
                                    min="0"
                                    max="30"
                                />
                                <span className="text-sm text-muted-foreground">min</span>
                            </div>
                            <span className="text-lg font-bold text-muted-foreground">:</span>
                            <div className="flex items-center gap-1.5">
                                <Input
                                    type="number"
                                    className="w-20 text-center font-mono"
                                    value={seconds}
                                    onChange={(e) => setSeconds(Math.min(59, Math.max(0, parseInt(e.target.value) || 0)))}
                                    min="0"
                                    max="59"
                                />
                                <span className="text-sm text-muted-foreground">sec</span>
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                        <label className={labelClass}>Qui joue quoi ?</label>
                        <textarea
                            className={textareaClass}
                            value={assignments}
                            onChange={(e) => setAssignments(e.target.value)}
                            placeholder="Ex : Tom → guitare lead, Léa → chant, Max → batterie"
                            rows={2}
                        />
                    </div>

                    <div className="flex flex-col gap-1.5">
                        <label className={labelClass}>Notes</label>
                        <textarea
                            className={textareaClass}
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder="Remarques, tempo, tonalité…"
                            rows={2}
                        />
                    </div>

                    {error && (
                        <div className="flex items-center gap-2 rounded-md border border-vu/30 bg-vu/10 px-3 py-2 text-sm text-vu">
                            <AlertCircle className="h-4 w-4 shrink-0" />
                            <span>{error}</span>
                        </div>
                    )}

                    <div className="mt-2 flex justify-end gap-2">
                        <Button type="button" variant="outline" onClick={onClose}>
                            Annuler
                        </Button>
                        <Button type="submit" disabled={saving}>
                            {saving ? 'Enregistrement…' : (song ? 'Modifier' : 'Ajouter')}
                        </Button>
                    </div>
                </form>
            </DialogContent>
        </Dialog>
    );
}
