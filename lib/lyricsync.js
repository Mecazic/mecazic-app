// Paroles synchronisées (format LRC de LRCLIB) → position dans la grille.
// Les lignes minutées sont rapprochées des lignes de la grille par leurs mots :
// la grille peut couper autrement, ajouter des accords, ou n'écrire le refrain
// qu'une fois (on y revient alors à chaque refrain).

const norm = (s) => (s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const wordsOf = (s) => norm(s).split(' ').filter(Boolean);

// « [01:02.35]Today is gonna be the day » → [{ t: 62.35, text }], trié
export function parseLrc(text) {
    const out = [];
    for (const raw of (text || '').split(/\r?\n/)) {
        const stamps = [...raw.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
        if (!stamps.length) continue;
        const words = raw.replace(/\[[^\]]*\]/g, '').trim();
        if (!words) continue;
        for (const m of stamps) {
            const frac = m[3] ? Number(`0.${m[3]}`) : 0;
            out.push({ t: Number(m[1]) * 60 + Number(m[2]) + frac, text: words });
        }
    }
    return out.sort((a, b) => a.t - b.t);
}

// Ressemblance de deux lignes (mots en commun, Dice) : 0 à 1
function similarity(a, b) {
    if (!a.length || !b.length) return 0;
    const pool = new Map();
    for (const w of b) pool.set(w, (pool.get(w) || 0) + 1);
    let common = 0;
    for (const w of a) {
        const n = pool.get(w);
        if (n) { common++; pool.set(w, n - 1); }
    }
    return (2 * common) / (a.length + b.length);
}

// sheetLines : textes des lignes de paroles de la grille, dans l'ordre.
// → [{ t, li }] : à l'instant t, on chante la ligne li de la grille.
export function alignLyrics(sheetLines, synced, { window = 8, min = 0.5 } = {}) {
    const sheet = sheetLines.map(wordsOf);
    const n = sheet.length;
    const out = [];
    let prev = -1;
    for (const s of synced) {
        const w = wordsOf(s.text);
        if (!w.length || !n) continue;
        let best = -1;
        let bestScore = 0;
        // 1. un peu plus loin que la ligne précédente (cas normal)
        for (let j = prev + 1; j < Math.min(n, prev + 1 + window); j++) {
            const sc = similarity(w, sheet[j]);
            if (sc > bestScore + 1e-9) { best = j; bestScore = sc; }
        }
        // ligne chantée deux fois mais écrite une fois
        if (prev >= 0) {
            const sc = similarity(w, sheet[prev]);
            if (sc >= min && sc > bestScore + 1e-9) { best = prev; bestScore = sc; }
        }
        // 2. sinon n'importe où, en partant de la ligne précédente (refrain écrit une fois)
        if (bestScore < min) {
            for (let k = 1; k <= n; k++) {
                const j = (prev + k + n) % n;
                const sc = similarity(w, sheet[j]);
                if (sc > bestScore + 1e-9) { best = j; bestScore = sc; }
            }
        }
        if (bestScore >= min) {
            out.push({ t: s.t, li: best });
            prev = best;
        }
    }
    return out;
}

// Alignement exploitable ? (assez de lignes retrouvées)
export function usableAlignment(map, synced) {
    return map.length >= 4 && map.length >= synced.length * 0.4;
}

// Repère à l'instant `time` : index dans map de la dernière ligne commencée, ou -1
export function indexAt(map, time) {
    let lo = 0;
    let hi = map.length - 1;
    let found = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (map[mid].t <= time) { found = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return found;
}

// Instant où l'on chante la ligne li de la grille. Refrain écrit une fois mais
// chanté plusieurs fois : le passage le plus proche de `near`. Ligne sans
// minutage : celui de la ligne la plus proche.
export function timeOfLine(map, li, near = 0) {
    if (!map?.length) return null;
    const gap = Math.min(...map.map((m) => Math.abs(m.li - li)));
    return map
        .filter((m) => Math.abs(m.li - li) === gap)
        .reduce((a, b) => (Math.abs(b.t - near) < Math.abs(a.t - near) ? b : a)).t;
}
