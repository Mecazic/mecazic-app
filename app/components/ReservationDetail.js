'use client';

import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/app/contexts/AuthContext';
import { Tag, Users, CalendarDays, Clock, User, Trash2, CalendarPlus } from 'lucide-react';
import { reservationIcs, downloadIcs } from '@/lib/ics';
import { isOver } from '@/lib/when';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/app/components/ui/dialog';
import { Button } from '@/app/components/ui/button';
import { useConfirm } from '@/app/components/ui/confirm-dialog';

// Ligne « icône + libellé + valeur » (hors du composant : pas recréée à chaque rendu)
function Row({ icon: Icon, label, children }) {
    return (
        <div className="flex items-start gap-3">
            <Icon className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
                <div className="text-xs font-medium text-muted-foreground">{label}</div>
                <div className="mt-0.5 font-medium text-cream">{children}</div>
            </div>
        </div>
    );
}

export default function ReservationDetail({ reservation, onClose, onDeleted }) {
    const { user, profile } = useAuth();
    const [loading, setLoading] = useState(false);
    const [deleteError, setDeleteError] = useState('');
    const { confirm, confirmUi } = useConfirm();

    const over = isOver(reservation);
    const isAdmin = profile?.role === 'admin';
    const canDelete = isAdmin || user?.id === reservation.user_id;

    const handleDelete = async () => {
        const ok = await confirm({
            title: 'Supprimer cette réservation ?',
            description: 'Le créneau sera libéré pour les autres groupes.',
            actionLabel: 'Supprimer',
            destructive: true,
        });
        if (!ok) return;

        setLoading(true);
        setDeleteError('');
        const { error } = await supabase
            .from('reservations')
            .delete()
            .eq('id', reservation.id);

        if (error) {
            setDeleteError(error.message || 'La suppression a échoué — réessaie.');
        } else {
            onDeleted();
        }
        setLoading(false);
    };

    const getEndTime = (startTime, duration) => {
        const [h, m] = startTime.split(':').map(Number);
        const totalMinutes = h * 60 + m + duration;
        const endH = Math.floor(totalMinutes / 60);
        const endM = totalMinutes % 60;
        return `${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`;
    };

    const dayNames = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
    const monthNames = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin',
        'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
    const dateObj = new Date(reservation.date + 'T00:00:00');
    const dateLabel = `${dayNames[dateObj.getDay()]} ${dateObj.getDate()} ${monthNames[dateObj.getMonth()]}`;

    const durationLabels = { 30: '30 min', 60: '1 heure', 120: '2 heures', 240: '4 heures' };

    return (
        <Dialog open onOpenChange={(o) => !o && onClose()}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle className="font-display tracking-normal text-cream">
                        Détails de la réservation
                    </DialogTitle>
                </DialogHeader>

                <div className="flex flex-col gap-4">
                    <Row icon={Tag} label="Titre">{reservation.title}</Row>

                    <Row icon={Users} label="Groupe">
                        <span
                            className="inline-block rounded-full px-3 py-0.5 text-sm font-semibold text-white"
                            style={{ backgroundColor: reservation.groups?.color }}
                        >
                            {reservation.groups?.name}
                        </span>
                    </Row>

                    <Row icon={CalendarDays} label="Date">{dateLabel}</Row>

                    <Row icon={Clock} label="Horaire">
                        {reservation.start_time.slice(0, 5)} → {getEndTime(reservation.start_time, reservation.duration)}
                        <span className="ml-2 font-medium text-xs text-muted-foreground">
                            ({durationLabels[reservation.duration]})
                        </span>
                        {over && <span className="ml-2 rounded-full bg-white/[0.07] px-2 py-0.5 text-xs font-medium text-muted-foreground">Fini</span>}
                    </Row>

                    <Row icon={User} label="Réservé par">
                        {reservation.profiles?.username || 'Inconnu'}
                    </Row>
                </div>

                {deleteError && (
                    <div role="alert" className="rounded-md border border-vu/30 bg-vu/10 px-3 py-2 text-sm text-vu">
                        {deleteError}
                    </div>
                )}

                <div className="mt-2 flex flex-wrap justify-end gap-2">
                    {!over && (
                        <Button
                            variant="outline"
                            className="mr-auto"
                            onClick={() => downloadIcs(`repet-${reservation.date}.ics`, reservationIcs(reservation, { url: window.location.origin }))}
                            title="Télécharge un fichier .ics (Google Agenda, Apple Calendrier, Outlook)"
                        >
                            <CalendarPlus className="h-4 w-4" />
                            Agenda
                        </Button>
                    )}
                    <Button variant="outline" onClick={onClose}>Fermer</Button>
                    {canDelete && (
                        <Button variant="destructive" onClick={handleDelete} disabled={loading}>
                            <Trash2 className="h-4 w-4" />
                            {loading ? 'Suppression…' : 'Supprimer'}
                        </Button>
                    )}
                </div>
                {confirmUi}
            </DialogContent>
        </Dialog>
    );
}
