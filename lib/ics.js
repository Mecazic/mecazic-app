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

    const now = new Date();
    const dtstamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;

    const when = timed.length
        ? [`DTSTART:${stamp(concert.date, Math.min(...starts))}`, `DTEND:${stamp(concert.date, Math.max(...ends, Math.min(...starts) + 30))}`]
        : [`DTSTART;VALUE=DATE:${dayStamp(concert.date)}`, `DTEND;VALUE=DATE:${dayStamp(concert.date, 1)}`];

    const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Mecazic//Concerts//FR',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'BEGIN:VEVENT',
        `UID:concert-${concert.id}@mecazic`,
        `DTSTAMP:${dtstamp}`,
        ...when,
        `SUMMARY:${esc(concert.name)}`,
        concert.location ? `LOCATION:${esc(concert.location)}` : null,
        desc ? `DESCRIPTION:${esc(desc)}` : null,
        url ? `URL:${esc(url)}` : null,
        'END:VEVENT',
        'END:VCALENDAR',
    ].filter(Boolean);
    return lines.map(fold).join('\r\n') + '\r\n';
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
