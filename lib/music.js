import { structureLyrics } from './chords.js';
import { parseLrc } from './lyricsync.js';
// Recherche de morceaux + paroles, côté navigateur (les trois API acceptent
// les appels directs depuis une page web, sans clé) :
//   - iTunes Search : titre, artiste, album, pochette, durée — la meilleure
//     recherche « floue » (« zombie cranb » trouve le bon morceau)
//   - LRCLIB        : paroles (base ouverte, durée fournie → bonne version)
//   - lyrics.ovh    : paroles, en secours

const ITUNES = 'https://itunes.apple.com/search';
const LRCLIB = 'https://lrclib.net/api';
const OVH = 'https://api.lyrics.ovh/v1';

// Service saturé (trop de requêtes d'un coup) ou injoignable : « réessayer
// plus tard », à ne pas confondre avec « rien trouvé ».
export class BusyError extends Error {
    constructor(message) {
        super(message);
        this.busy = true;
    }
}

// pause interrompue si l'appelant annule
function wait(ms, signal) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) { reject(signal.reason ?? new DOMException('Annulé', 'AbortError')); return; }
        const onAbort = () => { clearTimeout(id); reject(signal.reason ?? new DOMException('Annulé', 'AbortError')); };
        const id = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
        signal?.addEventListener('abort', onAbort, { once: true });
    });
}

// fetch avec délai max (l'utilisateur ne doit jamais attendre indéfiniment).
// HTTP 429 (« Compléter les paroles » sur 30 morceaux) : on patiente comme le
// demande le service (Retry-After, 4 s au plus), puis on réessaie deux fois.
async function fetchJson(url, { signal, timeout = 7000, strict = false, retries = 2 } = {}) {
    for (let attempt = 0; ; attempt += 1) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeout);
        const onAbort = () => ctrl.abort();
        signal?.addEventListener('abort', onAbort);
        let res;
        try {
            res = await fetch(url, { signal: ctrl.signal });
            if (res.ok) return await res.json();
        } finally {
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
        }
        if (res.status === 429 && attempt < retries) {
            const after = Number(res.headers.get('retry-after'));
            await wait(Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 4000) : 900 * (attempt + 1), signal);
            continue;
        }
        // strict : l'appelant distingue « rien trouvé » de « service indisponible » (quota iTunes)
        if (res.status === 429) {
            if (strict) throw new BusyError('HTTP 429');
            return null;
        }
        if (strict) throw new Error(`HTTP ${res.status}`);
        return null;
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
export async function searchTracks(query, { signal, limit = 8, strict = false } = {}) {
    const q = (query || '').trim();
    if (q.length < 2) return [];
    const data = await fetchJson(
        `${ITUNES}?term=${encodeURIComponent(q)}&entity=song&limit=${limit * 3}&country=FR`,
        { signal, strict }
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

// « cranbery » ≈ « cranberries » : deux mots qui partagent un long début
function closeWords(a, b) {
    const wa = norm(a).split(' ').filter((w) => w.length >= 4);
    const wb = norm(b).split(' ').filter((w) => w.length >= 4);
    return wa.some((x) => wb.some((y) => {
        let i = 0;
        while (i < x.length && i < y.length && x[i] === y[i]) i += 1;
        return i >= Math.min(5, x.length, y.length);
    }));
}

function sameArtist(found, wanted) {
    const f = norm(found);
    const w = norm(wanted);
    if (!w) return false;
    // « ACDC » = « AC/DC », « Ben E King » = « Ben E. King »
    const cf = f.replace(/ /g, '');
    const cw = w.replace(/ /g, '');
    const inside = (x, y) => y.length >= 3 && x.includes(y);
    return f === w || f.includes(w) || w.includes(f) || cf === cw || inside(cf, cw) || inside(cw, cf) || closeWords(found, wanted);
}

// Le titre trouvé est-il bien celui cherché ? (« Wonderwal » ≈ « Wonderwall »,
// « Dont stop me now » ≈ « Don't Stop Me Now », « Sweet Dreams (Are Made of
// This) » ≈ « Sweet Dreams »)
function sameTitle(found, wanted) {
    const f = norm(found);
    const w = norm(wanted);
    if (!f || !w) return false;
    const cf = f.replace(/ /g, '');
    const cw = w.replace(/ /g, '');
    return f === w || cf === cw || f.includes(w) || w.includes(f) || closeWords(found, wanted);
}

function score(c, { title, artist, duration }) {
    let s = 0;
    const ct = norm(c.trackName);
    const wt = norm(title);
    if (ct === wt || ct.replace(/ /g, '') === wt.replace(/ /g, '')) s += 4;
    else if (ct.includes(wt) || wt.includes(ct)) s += 2;
    if (norm(c.artistName) === norm(artist)) s += 4;
    else if (norm(c.artistName).includes(norm(artist)) || norm(artist).includes(norm(c.artistName))) s += 2;
    else if (artist && closeWords(c.artistName, artist)) s += 1.5;
    if (duration && c.duration) {
        const d = Math.abs(c.duration - duration);
        s += d <= 3 ? 3 : d <= 10 ? 2 : d <= 30 ? 1 : 0;
    }
    if (c.syncedLyrics) s += 0.5;
    return s;
}

// Paroles d'un morceau. → { lyrics, source, duration } ou null
// Meilleure version LRCLIB d'un morceau : recherche par champs, puis libre,
// puis par titre seul (rattrape une faute dans l'artiste : « Cranberies »).
// Le titre doit correspondre, et l'artiste aussi quand on le connaît : jamais
// le « Wish You Were Here » d'un autre groupe pour celui de Pink Floyd.
// has(c) : la version a ce qu'on cherche (paroles simples ou synchronisées).
async function bestLrclib({ t, a, duration, has, min, signal, timeout }) {
    const urls = [
        `${LRCLIB}/search?track_name=${encodeURIComponent(t)}&artist_name=${encodeURIComponent(a)}`,
        `${LRCLIB}/search?q=${encodeURIComponent(`${a} ${t}`.trim())}`,
        ...(a ? [`${LRCLIB}/search?track_name=${encodeURIComponent(t)}`] : []),
    ];
    let failed = 0;
    for (const url of urls) {
        let list;
        try {
            list = await fetchJson(url, { signal, timeout, strict: true });
        } catch (err) {
            if (signal?.aborted || err.busy) throw err; // saturé : les requêtes suivantes le seraient aussi
            failed += 1;
            continue;
        }
        const candidates = (list || []).filter((c) => !c.instrumental && has(c)
            && sameTitle(c.trackName, t) && (!a || sameArtist(c.artistName, a)));
        if (!candidates.length) continue;
        const best = candidates
            .map((c) => ({ c, s: score(c, { title: t, artist: a, duration }) }))
            .sort((x, y) => y.s - x.s)[0];
        if (best.s >= min) return best.c;
    }
    // tout a échoué côté réseau : « injoignable », pas « introuvable »
    if (failed === urls.length) throw new BusyError('LRCLIB injoignable');
    return null;
}

export async function findLyrics({ title, artist, duration }, { signal } = {}) {
    const t = cleanTitle(title);
    const a = (artist || '').trim();
    if (!t) return null;

    // 1. LRCLIB
    let down = null;
    const found = await bestLrclib({ t, a, duration, has: (c) => c.plainLyrics, min: 4, signal }).catch((err) => {
        if (signal?.aborted) throw err;
        down = err; // saturé ou injoignable : lyrics.ovh prend le relais
        return null;
    });
    if (found) {
        return { lyrics: cleanLyrics(found.plainLyrics), source: 'LRCLIB', duration: found.duration ? Math.round(found.duration) : null };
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
    // LRCLIB n'a pas pu répondre : « impossible de chercher », pas « introuvable »
    if (down) throw down.busy ? down : new BusyError(down.message);
    return null;
}

// Paroles synchronisées (minutage ligne par ligne) d'un morceau, pour caler la
// grille sur la vidéo qui joue. → { lines: [{ t, text }], duration } ou null.
// Mises en cache : on ne les cherche qu'une fois par morceau.
const syncedCache = new Map();
export function findSyncedLyrics({ title, artist, duration }) {
    const t = cleanTitle(title);
    const a = (artist || '').trim();
    if (!t || !a) return Promise.resolve(null);
    const key = `${norm(a)}|${norm(t)}|${Math.round((duration || 0) / 10)}`;
    if (syncedCache.has(key)) return syncedCache.get(key);
    const p = (async () => {
        // titre exact et bon artiste (même mal orthographié) ; la durée départage les versions
        const best = await bestLrclib({ t, a, duration, has: (c) => c.syncedLyrics, min: 5.5, timeout: 8000 });
        const lines = best ? parseLrc(best.syncedLyrics) : [];
        return lines.length >= 4 ? { lines, duration: best.duration || null } : null;
    })().catch(() => {
        syncedCache.delete(key); // erreur réseau : on pourra réessayer
        return null;
    });
    syncedCache.set(key, p);
    return p;
}

// Toutes les versions de paroles trouvées, pour choisir quand la première
// n'est pas la bonne (version live, homonyme, autre langue…).
//   - { title, artist, duration } : recherche à partir du morceau
//   - { query }                   : recherche libre (« titre artiste » retapé)
// → [{ id, title, artist, album, duration, lyrics, preview, source }]
// Les doublons (même texte publié plusieurs fois) sont fusionnés.
export async function findLyricsVersions({ title, artist, duration, query } = {}, { signal, limit = 8 } = {}) {
    const t = cleanTitle(title || '');
    const a = (artist || '').trim();
    const free = (query || '').trim();
    if (!t && !free) return [];

    const urls = free
        ? [`${LRCLIB}/search?q=${encodeURIComponent(free)}`]
        : [
            `${LRCLIB}/search?track_name=${encodeURIComponent(t)}&artist_name=${encodeURIComponent(a)}`,
            `${LRCLIB}/search?q=${encodeURIComponent(`${a} ${t}`.trim())}`,
            // titre seul : rattrape une faute dans le nom de l'artiste
            `${LRCLIB}/search?track_name=${encodeURIComponent(t)}`,
        ];
    let failed = 0;
    const lists = await Promise.all(urls.map((url) => fetchJson(url, { signal, strict: true }).catch((err) => {
        if (signal?.aborted) throw err;
        failed += 1;
        return [];
    })));
    // aucune recherche n'a abouti (service saturé) : erreur, pas « aucune version »
    if (failed === urls.length) throw new BusyError('LRCLIB injoignable');

    // pour le score d'une recherche libre, on compare aux mots tapés
    const target = free ? { title: free, artist: '', duration: null } : { title: t, artist: a, duration };
    const seen = new Map();
    for (const c of lists.flat()) {
        if (!c || c.instrumental || !c.plainLyrics?.trim()) continue;
        const text = cleanRaw(c.plainLyrics);
        const key = norm(text).slice(0, 240);
        const s = free
            ? norm(`${c.trackName} ${c.artistName}`).split(' ').filter((w) => norm(free).split(' ').some((q) => w.startsWith(q))).length
            : score(c, target);
        const am = !free && a ? sameArtist(c.artistName, a) : true;
        const prev = seen.get(key);
        if (prev && prev.s >= s) continue;
        seen.set(key, {
            s,
            am,
            v: {
                id: String(c.id ?? key),
                title: c.trackName || '',
                artist: c.artistName || '',
                album: c.albumName || '',
                duration: c.duration ? Math.round(c.duration) : null,
                lyrics: cleanLyrics(c.plainLyrics),
                preview: text.split('\n').filter((l) => l.trim()).slice(0, 2),
                source: 'LRCLIB',
            },
        });
    }
    // Artiste connu : on écarte les homonymes (« Zombie » de Fela Kuti…) s'il
    // reste au moins une version du bon artiste.
    let all = [...seen.values()];
    if (all.some((x) => x.am)) all = all.filter((x) => x.am);
    const out = all.sort((x, y) => y.s - x.s).slice(0, limit).map((x) => x.v);

    // lyrics.ovh en dernier recours, seulement si LRCLIB n'a rien
    if (!out.length && !free && a) {
        try {
            const data = await fetchJson(`${OVH}/${encodeURIComponent(a)}/${encodeURIComponent(t)}`, { signal, timeout: 6000 });
            if (data?.lyrics) {
                const text = cleanRaw(data.lyrics);
                out.push({
                    id: 'ovh', title: t, artist: a, album: '', duration: null,
                    lyrics: cleanLyrics(data.lyrics),
                    preview: text.split('\n').filter((l) => l.trim()).slice(0, 2),
                    source: 'lyrics.ovh',
                });
            }
        } catch (err) {
            if (signal?.aborted) throw err;
        }
    }
    return out;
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
