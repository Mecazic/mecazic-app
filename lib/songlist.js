// Import d'une liste de morceaux collée (note, message, tableur…) :
// une ligne = un morceau. On nettoie la numérotation, les puces et les durées,
// et on devine titre / artiste pour le cas où la recherche ne trouve rien.

export const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const BULLETS = /^\s*(?:[-*•·▪►–—]\s*|\[[ xX]?\]\s*)+/;
const NUMBERING = /^\s*\d{1,3}(?:\s*[.)]|\s+[-–—]\s+)\s*/;
const DURATION = /\s*[([]?\s*\d{1,2}:\d{2}\s*[)\]]?\s*$/;

export function parseSongLine(input) {
    let line = (input || '')
        .replace(BULLETS, '')
        .replace(NUMBERING, '')
        .replace(DURATION, '')
        .replace(/\s+/g, ' ')
        .trim();
    // tableur : colonnes séparées par des tabulations (Titre, Artiste)
    const cols = (input || '').split('\t').map((c) => c.trim()).filter(Boolean);
    if (cols.length >= 2) {
        const title = cols[0].replace(BULLETS, '').replace(NUMBERING, '').trim();
        return title.length < 2 ? null : { raw: `${title} — ${cols[1]}`, query: `${title} ${cols[1]}`, title, artist: cols[1] };
    }
    if (line.length < 2 || line.endsWith(':')) return null; // vide ou intitulé (« Setlist : »)
    // « Zombie by The Cranberries » / « Zombie par … » : titre d'abord
    const by = line.split(/\s+(?:by|par)\s+/i);
    if (by.length === 2 && by[0] && by[1]) {
        return { raw: line, query: `${by[0]} ${by[1]}`, title: by[0].trim(), artist: by[1].trim() };
    }
    // « The Cranberries - Zombie » : l'ordre le plus courant des playlists
    const parts = line.split(/\s+[-–—|/]\s+/);
    if (parts.length >= 2) {
        const artist = parts[0].trim();
        const title = parts.slice(1).join(' - ').trim();
        return { raw: line, query: `${artist} ${title}`, title, artist };
    }
    return { raw: line, query: line, title: line, artist: '' };
}

export function parseSongList(text, max = 40) {
    const out = [];
    const seen = new Set();
    for (const raw of (text || '').split(/\r?\n/)) {
        const item = parseSongLine(raw);
        if (!item) continue;
        const key = norm(item.query);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        out.push(item);
        if (out.length >= max) break;
    }
    return out;
}

// Même morceau ? Titre sans parenthèses (« Sweet Dreams (Are Made of This) » =
// « Sweet Dreams ») ; artiste comparé seulement s'il est connu des deux côtés.
const baseTitle = (t) => norm((t || '').replace(/\s*[([][^)\]]*[)\]]/g, ''));
const baseArtist = (a) => norm(a).replace(/^the /, '');
export function sameSong(a, b) {
    const ta = baseTitle(a.title);
    if (!ta || ta !== baseTitle(b.title)) return false;
    const aa = baseArtist(a.artist);
    const ab = baseArtist(b.artist);
    return !aa || !ab || aa === ab;
}

// Part des mots tapés retrouvés (début de mot) dans le titre + artiste trouvés.
export function matchScore(query, { title, artist }) {
    const tokens = norm(query).split(' ').filter((t) => t.length > 1 || /\d/.test(t));
    if (!tokens.length) return 0;
    const words = norm(`${title} ${artist}`).split(' ');
    return tokens.filter((t) => words.some((w) => w.startsWith(t))).length / tokens.length;
}

// Meilleure proposition acceptable parmi les résultats (déjà triés), ou -1.
export function bestMatch(query, results, threshold = 0.6) {
    return results.findIndex((r) => matchScore(query, r) >= threshold);
}
