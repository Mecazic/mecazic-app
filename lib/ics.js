// Concert → fichier .ics (Google Agenda, Apple Calendrier, Outlook…).
// Heures « flottantes » (sans fuseau) : l'agenda les lit à l'heure locale,
// ce qui est ce qu'on veut pour un concert à Paris vu depuis Paris.

const pad = (n) => String(n).padStart(2, '0');

// « 21:00 » + 30 min → minutes depuis minuit (peut dépasser 24 h)
const toMinutes = (t) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(t || '');
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const hhmm = (mins) => `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}`;

// date « 2027-01-16 » + minutes → « 20270116T210000 » (gère le passage à minuit)
function stamp(date, mins) {
    const d = new Date(`${date}T00:00:00`);
    d.setMinutes(d.getMinutes() + mins);
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
}
const dayStamp = (date, plusDays = 0) => {
    const d = new Date(`${date}T00:00:00`);
    d.setDate(d.getDate() + plusDays);
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
};

// Échappement RFC 5545 : \ ; , et retours à la ligne
const esc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

// Lignes de 75 octets max, suite précédée d'une espace (sans couper un caractère UTF-8)
function fold(line) {
    const enc = new TextEncoder();
    if (enc.encode(line).length <= 75) return line;
    const out = [];
    let cur = '';
    let size = 0;
    for (const ch of line) {
        const n = enc.encode(ch).length;
        const limit = out.length ? 74 : 75; // la suite commence par une espace
        if (size + n > limit) {
            out.push(cur);
            cur = '';
            size = 0;
        }
        cur += ch;
        size += n;
    }
    out.push(cur);
    return out.map((l, i) => (i ? ` ${l}` : l)).join('\r\n');
}

// Programme lisible : « 21:00–21:30  Groupe des bgs (3 morceaux) »
export function programLines(sets, songsBySet = {}) {
    return [...sets]
        .sort((a, b) => (toMinutes(a.start_time) ?? 1e9) - (toMinutes(b.start_time) ?? 1e9))
        .map((s) => {
            const start = toMinutes(s.start_time);
            const when = start == null ? '' : `${hhmm(start)}${s.duration_minutes ? `–${hhmm(start + s.duration_minutes)}` : ''}  `;
            const n = (songsBySet[s.id] || []).length;
            return `${when}${s.groups?.name || 'Groupe'}${n ? ` (${n} morceau${n > 1 ? 'x' : ''})` : ''}`;
        });
}

/**
 * @param concert  { id, name, date, location, description }
 * @param sets     passages { id, start_time, duration_minutes, group_id, groups: { name } }
 * @param options  { songsBySet, myGroupIds, url }
 */
export function concertIcs(concert, sets = [], { songsBySet = {}, myGroupIds = [], url = '' } = {}) {
    const timed = sets.filter((s) => toMinutes(s.start_time) != null);
    const starts = timed.map((s) => toMinutes(s.start_time));
    const ends = timed.map((s) => toMinutes(s.start_time) + (s.duration_minutes || 0));

    const mine = timed.filter((s) => myGroupIds.includes(s.group_id));
    const desc = [
        ...mine.map((s) => `Ton passage : ${hhmm(toMinutes(s.start_time))} avec ${s.groups?.name || 'ton groupe'}`),
        mine.length ? '' : null,
        sets.length ? 'Programme :' : null,
        ...programLines(sets, songsBySet),
        concert.description ? `\n${concert.description}` : null,
        url ? `\n${url}` : null,
    ].filter((l) => l !== null).join('\n').trim();

    const start = timed.length ? Math.min(...starts) : null;
    return buildIcs({
        uid: `concert-${concert.id}@mecazic`,
        summary: concert.name,
        date: concert.date,
        start,
        end: start == null ? null : Math.max(...ends, start + 30),
        location: concert.location,
        description: desc,
        url,
    });
}

/**
 * Un événement .ics. start / end : minutes depuis minuit le jour `date`
 * (end peut dépasser 24 h) ; start null → événement « journée entière ».
 */
export function buildIcs(event) {
    return calendarIcs([event]);
}

// Plusieurs événements dans un seul fichier (un VCALENDAR, un VEVENT chacun)
function calendarIcs(events) {
    const now = new Date();
    const dtstamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
    const vevent = ({ uid, summary, date, start = null, end = null, location = '', description = '', url = '' }) => [
        'BEGIN:VEVENT',
        `UID:${uid}`,
        `DTSTAMP:${dtstamp}`,
        ...(start != null
            ? [`DTSTART:${stamp(date, start)}`, `DTEND:${stamp(date, end ?? start + 60)}`]
            : [`DTSTART;VALUE=DATE:${dayStamp(date)}`, `DTEND;VALUE=DATE:${dayStamp(date, 1)}`]),
        `SUMMARY:${esc(summary)}`,
        location ? `LOCATION:${esc(location)}` : null,
        description ? `DESCRIPTION:${esc(description)}` : null,
        url ? `URL:${esc(url)}` : null,
        'END:VEVENT',
    ];
    const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Mecazic//Concerts//FR',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        ...events.flatMap(vevent),
        'END:VCALENDAR',
    ].filter(Boolean);
    return lines.map(fold).join('\r\n') + '\r\n';
}

// Réservation de la salle (répét') → événement
function reservationEvent(resa, url) {
    const start = toMinutes(resa.start_time);
    const group = resa.groups?.name;
    return {
        uid: `resa-${resa.id}@mecazic`, // même UID qu'à l'unité : pas de doublon si on réimporte
        summary: [`Répét'${group ? ` ${group}` : ''}`, resa.title].filter(Boolean).join(' · '),
        date: resa.date,
        start,
        end: start == null ? null : start + (resa.duration || 60),
        location: 'Salle de musique Mecazic, ISAE-Supmeca',
        description: resa.profiles?.username ? `Réservé par ${resa.profiles.username}` : '',
        url,
    };
}

// Réservation de la salle (répét') → .ics
export function reservationIcs(resa, { url = '' } = {}) {
    return calendarIcs([reservationEvent(resa, url)]);
}

// Toutes les répét' à venir d'un groupe → un seul .ics
export function reservationsIcs(list, { url = '' } = {}) {
    return calendarIcs(list.map((r) => reservationEvent(r, url)));
}

// Texte du programme complet, à coller dans WhatsApp
export function programText(concert, sets = [], { songsBySet = {}, dateLabel = '' } = {}) {
    return [
        concert.name,
        [dateLabel, concert.location].filter(Boolean).join(' · '),
        '',
        ...programLines(sets, songsBySet),
    ].join('\n').trim();
}

// Téléchargement côté navigateur
export function downloadIcs(filename, content) {
    const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
