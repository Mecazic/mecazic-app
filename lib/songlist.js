// Import d'une liste de morceaux collée (note, message, tableur…) :
// une ligne = un morceau. On nettoie la numérotation, les puces et les durées,
// et on devine titre / artiste pour le cas où la recherche ne trouve rien.

export const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Ce qui n'est pas le titre : mentions de version (iTunes) et de vidéo (YouTube).
const TITLE_NOISE = /\b(?:remaster\w*|live|en (?:concert|live|public)|version|versi[oó]n|edit|(?:re)?mix(?:ed)?|mono|st[eé]r[eé]o|stereo|feat|ft|featuring|acoustic|acoustique|unplugged|deluxe|bonus|demo|radio|official|officiel(?:le)?|vid[eé]o|clip|lyrics?|paroles?|audio|visuali[sz]er|hd|hq|4k|1080p|720p|explicit|clean|mv|m\/v|soundtrack|ost|bande originale|from)\b/i;

// « Zombie (Remastered 2011) - Live », « Wonderwall (Official Video) [4K] »,
// « Get Lucky feat. Pharrell » → le titre seul, pour chercher et comparer.
// Un vrai sous-titre reste : « Sweet Dreams (Are Made of This) ».
export function cleanTitle(title) {
    const raw = (title || '').replace(/\s+/g, ' ').trim();
    let t = raw
        // (…) ou […] qui ne parle que de version / vidéo
        .replace(/\s*[([]([^)\]]*)[)\]]/g, (m, inner) => (TITLE_NOISE.test(inner) ? '' : m))
        // « feat. X » sans parenthèses, en fin de titre
        .replace(/\s+(?:feat\.?|ft\.|featuring)\s+\S.*$/i, '');
    // « - Remastered 2011 », « - Official Video », « - Version acoustique » en fin
    const parts = t.split(/\s+[-–—]\s+/);
    while (parts.length > 1 && TITLE_NOISE.test(parts[parts.length - 1])) parts.pop();
    t = parts.join(' - ').trim();
    return t || raw;
}

const BULLETS = /^\s*(?:[-*•·▪►–—]\s*|\[[ xX]?\]\s*)+/;
const NUMBERING = /^\s*\d{1,3}(?:\s*[.)]|\s+[-–—]\s+)\s*/;
const DURATION = /\s*[([]?\s*\d{1,2}:\d{2}\s*[)\]]?\s*$/;

export function parseSongLine(input) {
    const item = parseSongLineRaw(input);
    if (!item || !item.title) return item;
    // playlist YouTube : « Oasis - Wonderwall (Official Video) » → Wonderwall
    const title = cleanTitle(item.title);
    if (title === item.title) return item;
    return { ...item, title, query: `${item.artist} ${title}`.trim() };
}

function parseSongLineRaw(input) {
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
