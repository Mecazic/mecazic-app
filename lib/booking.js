// Réservations de la salle : dates d'une série hebdomadaire et chevauchements.

import { localDay } from './when.js';

const minutes = (hhmm) => {
    const [h, m] = (hhmm || '0:0').split(':').map(Number);
    return h * 60 + (m || 0);
};

// « 2027-01-05 », 4 → les 4 mêmes jours de semaine à partir de cette date
export function weeklyDates(date, count) {
    const out = [];
    const d = new Date(`${date}T12:00:00`); // midi : pas de piège aux changements d'heure
    for (let i = 0; i < count; i++) {
        out.push(localDay(d));
        d.setDate(d.getDate() + 7);
    }
    return out;
}

// Réservation qui chevauche le créneau (date, début, durée en minutes), ou null
export function conflictFor(reservations, date, start, duration) {
    const s = minutes(start);
    const e = s + duration;
    return reservations.find((r) => {
        if (r.date !== date) return false;
        const rs = minutes(r.start_time);
        return s < rs + r.duration && e > rs;
    }) || null;
}
