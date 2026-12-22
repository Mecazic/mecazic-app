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

// ---- Séance de répét' : ce qu'il reste à travailler, dans l'ordre utile
// 1. les morceaux pas encore prêts des concerts qui suivent la répét' (ordre
//    de la setlist, concert le plus proche d'abord ; un concert = un bloc même
//    si le groupe y a deux passages)
// 2. les morceaux « en cours », puis « à apprendre » du répertoire
// gigs : passages du groupe [{ concerts: { id, name, date }, set_songs: [{ title, song_order }] }]
// → { sections: [{ kind: 'gig' | 'learning' | 'to_learn', concert?, songs: [rep] }],
//     songs: [rep] (sans doublon, dans l'ordre), more: morceaux au-delà de `limit` }
export function rehearsalPlan({ date, gigs, repertoire, limit = 12 }) {
    const reps = repertoire || [];
    const seen = new Set();
    const sections = [];
    const add = (section, list) => {
        const fresh = list.filter((r) => r && !seen.has(r.id));
        fresh.forEach((r) => seen.add(r.id));
        if (!fresh.length) return;
        const same = section.kind === 'gig' && sections.find((s) => s.kind === 'gig' && s.concert.id === section.concert.id);
        if (same) same.songs.push(...fresh);
        else sections.push({ ...section, songs: fresh });
    };
    const upcoming = (gigs || [])
        .filter((g) => g.concerts?.date && (!date || g.concerts.date >= date))
        .sort((a, b) => a.concerts.date.localeCompare(b.concerts.date) || (a.start_time || '').localeCompare(b.start_time || ''));
    for (const g of upcoming) {
        const ordered = [...(g.set_songs || [])].sort((a, b) => (a.song_order ?? 0) - (b.song_order ?? 0));
        add({ kind: 'gig', concert: g.concerts }, ordered.map((s) => matchRepertoire(reps, s.title)).filter((r) => r && r.status !== 'ready'));
    }
    add({ kind: 'learning' }, reps.filter((r) => r.status === 'learning'));
    add({ kind: 'to_learn' }, reps.filter((r) => (r.status || 'to_learn') === 'to_learn'));
    // au-delà de `limit` : coupé (une répét' ne fait pas trente morceaux)
    let left = limit;
    const kept = [];
    for (const s of sections) {
        if (left <= 0) break;
        kept.push({ ...s, songs: s.songs.slice(0, left) });
        left -= Math.min(left, s.songs.length);
    }
    const songs = kept.flatMap((s) => s.songs);
    return { sections: kept, songs, more: seen.size - songs.length };
}

const shortDate = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }) : '');
const STATUS_WORD = { to_learn: 'à apprendre', learning: 'en cours' };

export function rehearsalSectionLabel(section) {
    if (section.kind === 'gig') return `Pour ${section.concert.name}${section.concert.date ? ` (${shortDate(section.concert.date)})` : ''}`;
    return section.kind === 'learning' ? 'En cours' : 'À apprendre';
}

// Message à coller dans le groupe WhatsApp : la répét', puis quoi travailler
// rehearsal : { date, start_time, end, title } (end : « 20:00 », déjà calculée)
export function rehearsalText({ groupName, rehearsal, plan, url }) {
    const when = [shortDate(rehearsal.date), rehearsal.start_time && `${rehearsal.start_time.slice(0, 5)}${rehearsal.end ? ` → ${rehearsal.end}` : ''}`].filter(Boolean).join(' · ');
    const head = `${groupName} — ${rehearsal.title && rehearsal.title !== 'Répétition' ? rehearsal.title : 'Répét\''} ${when}`.trim();
    const lines = [head];
    if (plan.songs.length) {
        lines.push('', 'À travailler :');
        for (const s of plan.sections) {
            lines.push('', rehearsalSectionLabel(s));
            for (const r of s.songs) {
                const meta = [playedKey(r, r.transpose || 0), r.capo && `capo ${r.capo}`].filter(Boolean).join(', ');
                const status = s.kind === 'gig' && STATUS_WORD[r.status || 'to_learn'];
                lines.push(`• ${r.title}${meta ? ` (${meta})` : ''}${status ? ` — ${status}` : ''}`);
            }
        }
        if (plan.more > 0) lines.push('', `(+ ${plan.more} autre${plan.more > 1 ? 's' : ''} dans le répertoire)`);
    }
    if (url) lines.push('', url);
    return lines.join('\n');
}

// Durée retenue pour une chanson de setlist : la sienne, sinon 3 min (celle
// qu'on enregistre pour un morceau sans durée connue)
export const DEFAULT_SONG_SECONDS = 180;
export const songSeconds = (s) => s?.duration_seconds || DEFAULT_SONG_SECONDS;

// Remplir le temps qui reste dans un passage : les morceaux proposés dans
// l'ordre donné, chacun pris s'il tient encore (sans jamais dépasser) ; un
// morceau trop long est sauté, un plus court peut encore entrer après.
// → ids choisis, dans l'ordre
export function fillSet(candidates, remainingSeconds) {
    let left = remainingSeconds;
    const ids = [];
    for (const s of candidates || []) {
        const d = songSeconds(s);
        if (d <= left) {
            ids.push(s.id);
            left -= d;
        }
    }
    return ids;
}
