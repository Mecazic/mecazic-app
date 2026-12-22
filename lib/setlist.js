// Setlist d'un passage : version texte (à coller dans le groupe WhatsApp /
// Messenger) et données communes à l'impression.

import { transposeKey } from './chords.js';

export function fmt(seconds) {
    const s = Math.max(0, Math.round(seconds || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Heure prévue de chaque morceau d'un passage : début du passage + durées
// cumulées. → { starts: ['21:00', '21:03'…], end: '21:41' } ; vide sans heure
// de début. Après minuit : « 00:12 ».
export function songClock(startTime, songs) {
    const m = /^(\d{1,2}):(\d{2})/.exec(startTime || '');
    if (!m) return { starts: [], end: '' };
    const hhmm = (sec) => {
        const mins = Math.floor(sec / 60);
        return `${String(Math.floor(mins / 60) % 24).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
    };
    let t = Number(m[1]) * 3600 + Number(m[2]) * 60;
    const starts = songs.map((s) => {
        const at = t;
        t += s.duration_seconds || 0;
        return hhmm(at);
    });
    return { starts, end: songs.length ? hhmm(t) : '' };
}

// Tonalité réellement jouée : tonalité d'origine + transposition du groupe.
export function playedKey(rep, transpose = 0) {
    if (!rep?.song_key) return '';
    return transpose ? transposeKey(rep.song_key, transpose) : rep.song_key;
}

// items : [{ song (set_songs), rep (group_repertoire ou null), key }]
export function setlistText({ concertName, date, groupName, startTime, durationMinutes, items }) {
    const total = items.reduce((t, it) => t + (it.song.duration_seconds || 0), 0);
    const clock = songClock(startTime, items.map((it) => it.song));
    const head = [
        `${groupName} — ${concertName}`,
        [date, startTime && `${startTime.slice(0, 5)}`, durationMinutes && `${durationMinutes} min`].filter(Boolean).join(' · '),
        '',
    ];
    const lines = items.map((it, i) => {
        const meta = [it.key, it.rep?.bpm && `${it.rep.bpm} bpm`, it.rep?.capo && `capo ${it.rep.capo}`].filter(Boolean).join(', ');
        let line = `${i + 1}. ${it.song.title}${meta ? ` (${meta})` : ''} — ${fmt(it.song.duration_seconds)}${clock.starts[i] ? ` · ${clock.starts[i]}` : ''}`;
        if (it.song.assignments) line += `\n   ${it.song.assignments}`;
        if (it.song.notes) line += `\n   ${it.song.notes}`;
        return line;
    });
    return [...head, ...lines, '', `Total : ${fmt(total)}${durationMinutes ? ` / ${durationMinutes}:00` : ''}${clock.end ? ` · fin vers ${clock.end}` : ''}`].join('\n');
}

// Déplace l'élément `from` à la position `to` puis renumérote toute la liste
// (0, 1, 2…) → { renumbered, changed: [{ id, value }] } ; null si rien ne bouge.
export function moveItem(list, from, to, field) {
    if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return null;
    const next = [...list];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    const changed = [];
    const renumbered = next.map((it, i) => {
        if (it[field] !== i) changed.push({ id: it.id, value: i });
        return { ...it, [field]: i };
    });
    return { renumbered, changed };
}

// Titre comparable : « Je veux » = « JE VEUX » = « je veux ! »
export const normTitle = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

// Morceau du répertoire correspondant à une chanson de setlist (même titre)
export const matchRepertoire = (repertoire, title) => (repertoire || []).find((r) => normTitle(r.title) === normTitle(title)) || null;

// Où en est le groupe sur une setlist ? Seules les chansons retrouvées dans le
// répertoire comptent (les autres n'ont pas de statut).
// → { matched, ready, toWork: [titres pas encore prêts] }
export function readiness(setSongs, repertoire) {
    let matched = 0;
    let ready = 0;
    const toWork = [];
    for (const s of setSongs || []) {
        const r = matchRepertoire(repertoire, s.title);
        if (!r) continue;
        matched += 1;
        if (r.status === 'ready') ready += 1;
        else toWork.push(s.title);
    }
    return { matched, ready, toWork };
}
