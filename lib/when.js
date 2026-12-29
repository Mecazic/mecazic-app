// « Aujourd'hui », « Demain », « Dans 5 jours », « Dans 3 semaines », « Dans 2 mois »
// date : « 2027-01-16 » (jour local) ; now : Date (injectable pour les tests)
export function countdown(date, now = new Date()) {
    if (!date) return null;
    const day = new Date(`${date}T00:00:00`);
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const days = Math.round((day - today) / 86400000); // round : changements d'heure
    if (days < 0) return null;
    if (days === 0) return "Aujourd'hui";
    if (days === 1) return 'Demain';
    if (days < 14) return `Dans ${days} jours`;
    if (days < 60) return `Dans ${Math.floor(days / 7)} semaines`;
    return `Dans ${Math.round(days / 30)} mois`;
}

// Jour local « AAAA-MM-JJ » (toISOString donnerait la date UTC : la veille
// entre minuit et 1 h / 2 h à Paris)
export function localDay(d = new Date()) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Répétition terminée ? (date + heure de début + durée en minutes)
export function isOver(resa, now = new Date()) {
    if (!resa?.date || !resa.start_time) return false;
    const [y, mo, d] = resa.date.split('-').map(Number);
    const [h, m] = resa.start_time.split(':').map(Number);
    return new Date(y, mo - 1, d, h, m + (resa.duration || 0)) <= now;
}

// « Aujourd'hui », « Demain », sinon « mar. 5 janv. »
const SHORT = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
export function dayLabel(date, now = new Date()) {
    const c = countdown(date, now);
    if (c === "Aujourd'hui" || c === 'Demain') return c;
    return SHORT.format(new Date(`${date}T00:00:00`));
}
