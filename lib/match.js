// « Est-ce le même morceau ? » — comparaison mot à mot, tolérante aux fautes
// de frappe mais pas aux homonymes : « Wonderwal » = « Wonderwall », alors que
// « Here Comes the Rain » ≠ « Here Comes the Sun ».

// Minuscules, sans accents ni ponctuation. Garde tous les alphabets (géorgien,
// cyrillique, japonais…) : les réduire à a-z viderait le titre.
export const normText = (s) => (s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const LINKS = new Set(['the', 'and', 'n', 'et', 'feat', 'ft', 'featuring', 'with']);

// « Guns N' Roses » → [guns, roses] ; « The The » garde ses mots
function wordsOf(s) {
    const all = normText((s || '').replace(/[’'`]/g, '').replace(/&/g, ' and ')).split(' ').filter(Boolean);
    const main = all.filter((w) => !LINKS.has(w));
    return main.length ? main : all;
}

function distance(a, b) {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i += 1) {
        const next = [i];
        for (let j = 1; j <= b.length; j += 1) {
            next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        }
        row = next;
    }
    return row[b.length];
}

// Une faute à partir de 5 lettres, deux à partir de 8 ; les mots courts
// doivent être identiques (« love » ≠ « live »).
function sameWord(a, b) {
    if (a === b) return true;
    const long = Math.max(a.length, b.length);
    const allowed = long >= 8 ? 2 : long >= 5 ? 1 : 0;
    return Math.abs(a.length - b.length) <= allowed && distance(a, b) <= allowed;
}

const sameList = (a, b) => a.length === b.length && a.every((w, i) => sameWord(w, b[i]));

// a (2 mots au moins) se retrouve d'un bloc dans b
function insideOf(a, b) {
    if (a.length < 2) return false;
    for (let i = 0; i + a.length <= b.length; i += 1) {
        if (a.every((w, k) => sameWord(w, b[i + k]))) return true;
    }
    return false;
}

const withoutParens = (s) => (s || '').replace(/\s*[([][^)\]]*[)\]]/g, ' ');

export function sameTitle(found, wanted) {
    const f = wordsOf(found);
    const w = wordsOf(wanted);
    if (!f.length || !w.length) return false;
    if (sameList(f, w) || f.join('') === w.join('')) return true;
    // « Sweet Dreams (Are Made of This) » = « Sweet Dreams »
    const bf = wordsOf(withoutParens(found));
    const bw = wordsOf(withoutParens(wanted));
    if (bf.length && bw.length && sameList(bf, bw)) return true;
    return insideOf(f, w) || insideOf(w, f);
}

// L'ordre ne compte pas (« Queen & David Bowie »), un nom partiel suffit
// (« Bob Marley » = « Bob Marley & The Wailers »).
export function sameArtist(found, wanted) {
    const f = wordsOf(found);
    const w = wordsOf(wanted);
    if (!f.length || !w.length) return false;
    if (f.join('') === w.join('')) return true; // « ACDC » = « AC/DC »
    const [few, many] = f.length <= w.length ? [f, w] : [w, f];
    return few.every((x) => many.some((y) => sameWord(x, y)));
}
