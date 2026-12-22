// Setlist d'un passage : version texte (à coller dans le groupe WhatsApp /
// Messenger) et données communes à l'impression.

import { transposeKey } from '@/lib/chords';

export function fmt(seconds) {
    const s = Math.max(0, Math.round(seconds || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Tonalité réellement jouée : tonalité d'origine + transposition du groupe.
export function playedKey(rep, transpose = 0) {
    if (!rep?.song_key) return '';
    return transpose ? transposeKey(rep.song_key, transpose) : rep.song_key;
}

// items : [{ song (set_songs), rep (group_repertoire ou null), key }]
export function setlistText({ concertName, date, groupName, startTime, durationMinutes, items }) {
    const total = items.reduce((t, it) => t + (it.song.duration_seconds || 0), 0);
    const head = [
        `${groupName} — ${concertName}`,
        [date, startTime && `${startTime.slice(0, 5)}`, durationMinutes && `${durationMinutes} min`].filter(Boolean).join(' · '),
        '',
    ];
    const lines = items.map((it, i) => {
        const meta = [it.key, it.rep?.bpm && `${it.rep.bpm} bpm`, it.rep?.capo && `capo ${it.rep.capo}`].filter(Boolean).join(', ');
        let line = `${i + 1}. ${it.song.title}${meta ? ` (${meta})` : ''} — ${fmt(it.song.duration_seconds)}`;
        if (it.song.assignments) line += `\n   ${it.song.assignments}`;
        if (it.song.notes) line += `\n   ${it.song.notes}`;
        return line;
    });
    return [...head, ...lines, '', `Total : ${fmt(total)}${durationMinutes ? ` / ${durationMinutes}:00` : ''}`].join('\n');
}
