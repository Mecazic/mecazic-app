import { structureLyrics } from './chords.js';
// Recherche de morceaux + paroles, côté navigateur (les trois API acceptent
// les appels directs depuis une page web, sans clé) :
//   - iTunes Search : titre, artiste, album, pochette, durée — la meilleure
//     recherche « floue » (« zombie cranb » trouve le bon morceau)
//   - LRCLIB        : paroles (base ouverte, durée fournie → bonne version)
//   - lyrics.ovh    : paroles, en secours

const ITUNES = 'https://itunes.apple.com/search';
const LRCLIB = 'https://lrclib.net/api';
const OVH = 'https://api.lyrics.ovh/v1';

// fetch avec délai max (l'utilisateur ne doit jamais attendre indéfiniment)
async function fetchJson(url, { signal, timeout = 7000 } = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    const onAbort = () => ctrl.abort();
    signal?.addEventListener('abort', onAbort);
    try {
        const res = await fetch(url, { signal: ctrl.signal });
        if (!res.ok) return null;
        return await res.json();
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
    }
}

// « Zombie (Remastered 2011) - Live » → « zombie » : pour comparer des titres.
export function cleanTitle(title) {
    return (title || '')
        .replace(/\s*[([].*?(remaster|live|version|edit|mix|mono|stereo|feat|ft\.|acoustic|unplugged|deluxe|bonus|demo|radio)[^)\]]*[)\]]/gi, '')
        .replace(/\s+-\s+.*?(remaster|live|version|edit|mix|mono|stereo|acoustic|unplugged|radio).*$/i, '')
        .trim();
}

const norm = (s) => (s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, 'and')
    .replace(/^the\s+/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

function artwork(url, size = 300) {
    return url ? url.replace(/\/\d+x\d+bb\./, `/${size}x${size}bb.`) : '';
}

// Suggestions pendant la saisie. → [{ title, artist, album, duration, cover }]
export async function searchTracks(query, { signal, limit = 8 } = {}) {
    const q = (query || '').trim();
    if (q.length < 2) return [];
    const data = await fetchJson(
        `${ITUNES}?term=${encodeURIComponent(q)}&entity=song&limit=${limit * 3}&country=FR`,
        { signal }
    );
    // Une seule version par morceau : la version studio plutôt que le live ou
    // l'acoustique quand iTunes renvoie les deux.
    const byKey = new Map();
    for (const r of data?.results || []) {
        if (!r.trackName || !r.artistName) continue;
        if (/karaok|tribute|made famous|in the style of/i.test(`${r.artistName} ${r.collectionName}`)) continue;
        const title = cleanTitle(r.trackName) || r.trackName;
        const key = `${norm(title)}|${norm(r.artistName)}`;
        const item = {
            title,
            artist: r.artistName,
            album: r.collectionName || '',
            duration: r.trackTimeMillis ? Math.round(r.trackTimeMillis / 1000) : null,
            cover: artwork(r.artworkUrl100, 300),
            variant: title !== r.trackName.trim() || /live|acoustic|unplugged/i.test(r.collectionName || ''),
            order: byKey.size,
        };
        const prev = byKey.get(key);
        if (!prev) byKey.set(key, item);
        else if (prev.variant && !item.variant) byKey.set(key, { ...item, order: prev.order });
    }

    // Classement : les morceaux qui collent à TOUS les mots tapés d'abord
    // (« zombie cranb » → The Cranberries avant Bad Wolves).
    const tokens = norm(q).split(' ').filter(Boolean);
    const relevance = (it) => {
        const words = norm(`${it.title} ${it.artist}`).split(' ');
        return tokens.filter((t) => words.some((w) => w.startsWith(t))).length;
    };
    return [...byKey.values()]
        .map((it) => ({ it, r: relevance(it) }))
        .sort((a, b) => b.r - a.r || a.it.order - b.it.order)
        .slice(0, limit)
        .map(({ it }) => {
            const { variant, order, ...rest } = it;
            return rest;
        });
}

// Pochette d'un morceau déjà au répertoire (pour les anciens morceaux sans image).
export async function findCover({ title, artist }, { signal } = {}) {
    const res = await searchTracks(`${artist} ${title}`, { signal, limit: 4 });
    const best = res.find((r) => norm(r.title) === norm(cleanTitle(title)) && norm(r.artist) === norm(artist)) || res[0];
    return best || null;
}

function cleanLyrics(text) {
    return structureLyrics(cleanRaw(text));
}

function cleanRaw(text) {
    return (text || '')
        .replace(/\r\n?/g, '\n')
        .replace(/^Paroles de la chanson .*\n/i, '') // préfixe ajouté par lyrics.ovh
        .replace(/[ \t]+$/gm, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function score(c, { title, artist, duration }) {
    let s = 0;
    if (norm(c.trackName) === norm(title)) s += 4;
    else if (norm(c.trackName).includes(norm(title))) s += 2;
    if (norm(c.artistName) === norm(artist)) s += 4;
    else if (norm(c.artistName).includes(norm(artist)) || norm(artist).includes(norm(c.artistName))) s += 2;
    if (duration && c.duration) {
        const d = Math.abs(c.duration - duration);
        s += d <= 3 ? 3 : d <= 10 ? 2 : d <= 30 ? 1 : 0;
    }
    if (c.syncedLyrics) s += 0.5;
    return s;
}

// Paroles d'un morceau. → { lyrics, source, duration } ou null
export async function findLyrics({ title, artist, duration }, { signal } = {}) {
    const t = cleanTitle(title);
    const a = (artist || '').trim();
    if (!t) return null;

    // 1. LRCLIB, recherche par champs puis recherche libre
    const queries = [
        `${LRCLIB}/search?track_name=${encodeURIComponent(t)}&artist_name=${encodeURIComponent(a)}`,
        `${LRCLIB}/search?q=${encodeURIComponent(`${a} ${t}`.trim())}`,
    ];
    for (const url of queries) {
        try {
            const list = await fetchJson(url, { signal });
            const candidates = (list || []).filter((c) => !c.instrumental && c.plainLyrics);
            if (candidates.length) {
                const best = candidates
                    .map((c) => ({ c, s: score(c, { title: t, artist: a, duration }) }))
                    .sort((x, y) => y.s - x.s)[0];
                if (best.s >= 4) {
                    return { lyrics: cleanLyrics(best.c.plainLyrics), source: 'LRCLIB', duration: best.c.duration ? Math.round(best.c.duration) : null };
                }
            }
        } catch (err) {
            if (signal?.aborted) throw err;
        }
    }

    // 2. lyrics.ovh
    if (a) {
        try {
            const data = await fetchJson(`${OVH}/${encodeURIComponent(a)}/${encodeURIComponent(t)}`, { signal, timeout: 6000 });
            if (data?.lyrics) return { lyrics: cleanLyrics(data.lyrics), source: 'lyrics.ovh', duration: null };
        } catch (err) {
            if (signal?.aborted) throw err;
        }
    }
    return null;
}

export function formatDuration(seconds) {
    if (seconds == null || Number.isNaN(seconds)) return '–:––';
    const s = Math.max(0, Math.round(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// « 3:45 » / « 3'45 » / « 225 » → secondes (ou null)
export function parseDuration(text) {
    const t = String(text || '').trim();
    if (!t) return null;
    const m = t.match(/^(\d{1,2})\s*[:'.,h]\s*(\d{1,2})$/);
    if (m) return Number(m[1]) * 60 + Math.min(59, Number(m[2]));
    if (/^\d+$/.test(t)) {
        const n = Number(t);
        return n < 30 ? n * 60 : n; // « 4 » = 4 min, « 225 » = 225 s
    }
    return null;
}
