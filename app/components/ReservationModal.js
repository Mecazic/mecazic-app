'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/app/contexts/AuthContext';
import { CalendarDays, AlertCircle, Loader2, Repeat, Check, X, Minus, Plus } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/app/components/ui/dialog';
import { Input } from '@/app/components/ui/input';
import { DateField, TimeField } from '@/app/components/ui/date-time-field';
import { Button } from '@/app/components/ui/button';
import { cn } from '@/lib/utils';
import { weeklyDates, conflictFor } from '@/lib/booking';
import { dayLabel } from '@/lib/when';

export default function ReservationModal({ slot, onClose, onCreated }) {
    const { user, profile } = useAuth();
    const [title, setTitle] = useState('Répétition');
    const [duration, setDuration] = useState(60);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    // Série : la même répét' chaque semaine (créneaux déjà pris sautés)
    const [repeat, setRepeat] = useState('once'); // once | weekly
    const [weeks, setWeeks] = useState(4);
    const [plan, setPlan] = useState(null); // { key, items: [{ date, conflict }] }
    const [selectedGroupId, setSelectedGroupId] = useState(() =>
        profile?.groups?.length > 0 ? profile.groups[0].id : ''
    );
    // Groupes du profil parfois chargés après l'ouverture : sans choix explicite,
    // on prend le premier (la liste l'affiche déjà comme choisi)
    const groupId = selectedGroupId || profile?.groups?.[0]?.id || '';

    // Prochain créneau plein : la date ET l'heure viennent du même objet,
    // sinon à 23h le défaut devient 00:00 du même jour (dans le passé)
    const [customDate, setCustomDate] = useState(() => {
        if (slot) return slot.date;
        const d = new Date();
        d.setHours(d.getHours() + 1);
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    });

    const [customTime, setCustomTime] = useState(() => {
        if (slot) return slot.startTime;
        const d = new Date();
        d.setHours(d.getHours() + 1);
        return `${String(d.getHours()).padStart(2, '0')}:00`;
    });

    const activeDate = slot ? slot.date : customDate;
    const activeTime = slot ? slot.startTime : customTime;

    const durations = [
        { value: 30, label: '30 min' },
        { value: 60, label: '1h' },
        { value: 120, label: '2h' },
        { value: 240, label: '4h' },
    ];

    // Disponibilité de chaque semaine de la série, vérifiée pendant qu'on règle
    const planKey = repeat === 'weekly' && activeDate && activeTime ? `${activeDate}|${activeTime}|${duration}|${weeks}` : '';
    useEffect(() => {
        if (!planKey) return undefined;
        let cancelled = false;
        const dates = weeklyDates(activeDate, weeks);
        const t = setTimeout(async () => {
            const { data } = await supabase
                .from('reservations')
                .select('date, start_time, duration, groups(name)')
                .in('date', dates);
            if (cancelled) return;
            setPlan({ key: planKey, items: dates.map((d) => ({ date: d, conflict: conflictFor(data || [], d, activeTime, duration) })) });
        }, 250);
        return () => { cancelled = true; clearTimeout(t); };
    }, [planKey, activeDate, activeTime, duration, weeks]);
    const planReady = plan && plan.key === planKey;
    const freeCount = planReady ? plan.items.filter((i) => !i.conflict).length : 0;

    const getEndTime = () => {
        const [h, m] = activeTime.split(':').map(Number);
        const totalMinutes = h * 60 + m + duration;
        const endH = Math.floor(totalMinutes / 60);
        const endM = totalMinutes % 60;
        return `${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`;
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!profile?.groups || profile.groups.length === 0) {
            setError('Tu dois rejoindre un groupe avant de réserver.');
            return;
        }
        if (!groupId) {
            setError('Sélectionnez un groupe pour la réservation.');
            return;
        }

        if (!activeDate || !activeTime) {
            setError('Renseigne une date et une heure complètes.');
            return;
        }

        setLoading(true);
        setError('');

        try {
            // Check if slot is in the past
            const now = new Date();
            const slotDate = new Date(`${activeDate}T${activeTime}`);
            if (slotDate < now && !slot) {
                setError('La réservation ne peut pas être dans le passé.');
                setLoading(false);
                return;
            }

            // Conflits (revérifiés au moment de réserver)
            const dates = repeat === 'weekly' ? weeklyDates(activeDate, weeks) : [activeDate];
            const { data: existing } = await supabase
                .from('reservations')
                .select('date, start_time, duration, groups(name)')
                .in('date', dates);

            const [startH, startM] = activeTime.split(':').map(Number);
            const newStart = startH * 60 + startM;
            const newEnd = newStart + duration;

            const freeDates = dates.filter((d) => !conflictFor(existing || [], d, activeTime, duration));
            if (repeat !== 'weekly') {
                const conflict = conflictFor(existing || [], activeDate, activeTime, duration);
                if (conflict) {
                    setError(`Conflit avec une réservation de ${conflict.groups?.name || 'un groupe'}.`);
                    setLoading(false);
                    return;
                }
            } else if (!freeDates.length) {
                setError('Le créneau est déjà pris toutes ces semaines-là.');
                setLoading(false);
                return;
            }

            // Le calendrier n'affiche que 8h-23h : un créneau avant 8h serait invisible
            if (newStart < 8 * 60) {
                setError('La salle ouvre à 8h00.');
                setLoading(false);
                return;
            }

            // Check end time doesn't exceed 23:00
            if (newEnd > 23 * 60) {
                setError('La réservation ne peut pas dépasser 23h00.');
                setLoading(false);
                return;
            }

            // Création : une par date, pour qu'un créneau pris entre-temps
            // n'empêche pas les autres semaines d'être réservées
            let created = 0;
            let lastError = null;
            for (const date of freeDates) {
                const { error: insertError } = await supabase
                    .from('reservations')
                    .insert({
                        group_id: groupId,
                        user_id: user.id,
                        title,
                        date,
                        start_time: activeTime,
                        duration,
                    });
                if (insertError) lastError = insertError;
                else created++;
            }
            if (!created && lastError) throw lastError;

            onCreated();
        } catch (err) {
            if (err.code === '23P01') {
                // Contrainte anti-chevauchement de la base (race condition)
                setError('Ce créneau vient d\'être réservé par quelqu\'un d\'autre.');
            } else {
                setError(err.message);
            }
        } finally {
            setLoading(false);
        }
    };

    const dayNames = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
    const monthNames = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin',
        'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
    const dateObj = new Date(activeDate + 'T00:00:00');
    const dateLabel = `${dayNames[dateObj.getDay()]} ${dateObj.getDate()} ${monthNames[dateObj.getMonth()]}`;

    const labelClass = 'text-[11px] font-medium uppercase tracking-wider text-muted-foreground';

    return (
        <Dialog open onOpenChange={(o) => !o && onClose()}>
            <DialogContent className="border-border bg-card sm:max-w-md">
                <DialogHeader>
                    <DialogTitle className="font-caps uppercase tracking-normal text-cream">
                        Nouvelle réservation
                    </DialogTitle>
                </DialogHeader>

                <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                    {/* Date & heure */}
                    {slot ? (
                        <div className="flex items-center gap-3 rounded-md border border-border bg-panel px-4 py-3">
                            <CalendarDays className="h-5 w-5 text-signal" />
                            <div>
                                <div className="font-semibold text-cream">{dateLabel}</div>
                                <div className="font-mono text-xs text-muted-foreground">
                                    {activeTime} → {getEndTime()}
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className="flex gap-3">
                            <div className="flex flex-1 flex-col gap-1.5">
                                <label htmlFor="resa-date" className={labelClass}>Date</label>
                                <DateField
                                    id="resa-date"
                                    value={activeDate}
                                    onChange={setCustomDate}
                                    required
                                />
                            </div>
                            <div className="flex flex-1 flex-col gap-1.5">
                                <label htmlFor="resa-time" className={labelClass}>Heure de début</label>
                                <TimeField
                                    id="resa-time"
                                    value={activeTime}
                                    onChange={setCustomTime}
                                    required
                                />
                            </div>
                        </div>
                    )}

                    {/* Groupe */}
                    {profile?.groups?.length > 0 && (
                        <div className="flex flex-col gap-1.5">
                            <label htmlFor="resa-group" className={labelClass}>Groupe</label>
                            {profile.groups.length === 1 ? (
                                <span
                                    className="w-fit rounded-full px-3 py-1 text-sm font-semibold text-white"
                                    style={{ backgroundColor: profile.groups[0].color }}
                                >
                                    {profile.groups[0].name}
                                </span>
                            ) : (
                                <select
                                    id="resa-group"
                                    className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm text-cream outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                                    value={groupId}
                                    onChange={(e) => setSelectedGroupId(e.target.value)}
                                    required
                                >
                                    {profile.groups.map(g => (
                                        <option key={g.id} value={g.id}>
                                            {g.name}
                                        </option>
                                    ))}
                                </select>
                            )}
                        </div>
                    )}

                    {/* Titre */}
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor="resa-title" className={labelClass}>Titre</label>
                        <Input
                            id="resa-title"
                            type="text"
                            autoComplete="off"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            placeholder="Ex : Répétition concert"
                            maxLength={50}
                        />
                    </div>

                    {/* Durée */}
                    <div className="flex flex-col gap-1.5">
                        <span className={labelClass}>Durée</span>
                        <div className="grid grid-cols-4 gap-2" role="group" aria-label="Durée de la réservation">
                            {durations.map((d) => (
                                <button
                                    key={d.value}
                                    type="button"
                                    onClick={() => setDuration(d.value)}
                                    aria-pressed={duration === d.value}
                                    className={cn(
                                        'rounded-md border py-2 text-sm font-semibold transition-colors',
                                        duration === d.value
                                            ? 'border-signal bg-signal/15 text-signal'
                                            : 'border-border bg-panel text-muted-foreground hover:border-signal/50 hover:text-cream'
                                    )}
                                >
                                    {d.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Répétition chaque semaine */}
                    <div className="flex flex-col gap-1.5">
                        <span className={labelClass}>Répéter</span>
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Fréquence">
                                {[['once', 'Une fois'], ['weekly', 'Chaque semaine']].map(([v, label]) => (
                                    <button
                                        key={v}
                                        type="button"
                                        role="radio"
                                        aria-checked={repeat === v}
                                        onClick={() => setRepeat(v)}
                                        className={cn(
                                            'flex items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-sm font-semibold transition-colors',
                                            repeat === v
                                                ? 'border-signal bg-signal/15 text-signal'
                                                : 'border-border bg-panel text-muted-foreground hover:border-signal/50 hover:text-cream'
                                        )}
                                    >
                                        {v === 'weekly' && <Repeat className="h-3.5 w-3.5" />}
                                        {label}
                                    </button>
                                ))}
                            </div>
                            {repeat === 'weekly' && (
                                <div className="flex items-center gap-1 animate-in fade-in duration-200">
                                    <Button type="button" variant="ghost" size="icon-sm" onClick={() => setWeeks((w) => Math.max(2, w - 1))} disabled={weeks <= 2} aria-label="Une semaine de moins">
                                        <Minus className="h-3.5 w-3.5" />
                                    </Button>
                                    <span className="min-w-[88px] text-center text-sm text-cream" aria-live="polite">{weeks} semaines</span>
                                    <Button type="button" variant="ghost" size="icon-sm" onClick={() => setWeeks((w) => Math.min(12, w + 1))} disabled={weeks >= 12} aria-label="Une semaine de plus">
                                        <Plus className="h-3.5 w-3.5" />
                                    </Button>
                                </div>
                            )}
                        </div>
                        {repeat === 'weekly' && (
                            <ul className="mt-1 flex flex-wrap gap-1.5 animate-in fade-in slide-in-from-top-1 duration-200" aria-label="Semaines de la série">
                                {(planReady ? plan.items : weeklyDates(activeDate, weeks).map((date) => ({ date, pending: true }))).map((it) => (
                                    <li
                                        key={it.date}
                                        title={it.conflict ? `Déjà pris par ${it.conflict.groups?.name || 'un groupe'} : semaine sautée` : undefined}
                                        className={cn(
                                            'flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-colors',
                                            it.pending ? 'border-white/10 text-muted-foreground'
                                                : it.conflict ? 'border-vu/30 bg-vu/10 text-vu line-through decoration-vu/60'
                                                    : 'border-chart-3/30 bg-chart-3/10 text-chart-3'
                                        )}
                                    >
                                        {it.pending ? <Loader2 className="h-3 w-3 animate-spin" /> : it.conflict ? <X className="h-3 w-3" /> : <Check className="h-3 w-3" />}
                                        {dayLabel(it.date)}
                                    </li>
                                ))}
                            </ul>
                        )}
                        {repeat === 'weekly' && planReady && freeCount < plan.items.length && (
                            <p className="text-xs text-muted-foreground">
                                {plan.items.length - freeCount} semaine{plan.items.length - freeCount > 1 ? 's' : ''} déjà prise{plan.items.length - freeCount > 1 ? 's' : ''} : sautée{plan.items.length - freeCount > 1 ? 's' : ''}.
                            </p>
                        )}
                    </div>

                    {error && (
                        <div role="alert" className="flex items-center gap-2 rounded-md border border-vu/30 bg-vu/10 px-3 py-2 text-sm text-vu">
                            <AlertCircle className="h-4 w-4 shrink-0" />
                            <span>{error}</span>
                        </div>
                    )}

                    <div className="mt-2 flex justify-end gap-2">
                        <Button type="button" variant="outline" onClick={onClose}>
                            Annuler
                        </Button>
                        <Button type="submit" disabled={loading || !title.trim() || (repeat === 'weekly' && (!planReady || !freeCount))}>
                            {loading ? (
                                <>
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                    Réservation…
                                </>
                            ) : repeat === 'weekly' ? (
                                planReady ? `Réserver ${freeCount} créneau${freeCount > 1 ? 'x' : ''}` : 'Réserver'
                            ) : (
                                'Réserver'
                            )}
                        </Button>
                    </div>
                </form>
            </DialogContent>
        </Dialog>
    );
}
