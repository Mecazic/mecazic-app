import { parseSheet, normalizeSheet } from './chords.js';

// Où trouver la grille d'un morceau. Les conditions d'Ultimate Guitar
// interdisent à une app d'extraire ses grilles : on ouvre la bonne page, et
// c'est la personne qui copie.

export function ugUrl(text) {
    try {
        const u = new URL((text || '').trim());
        const ok = u.protocol === 'https:' && (u.hostname === 'ultimate-guitar.com' || u.hostname.endsWith('.ultimate-guitar.com'));
        return ok && u.pathname.startsWith('/tab/') ? u.origin + u.pathname : null;
    } catch {
        return null;
    }
}

// Page gardée pour ce morceau, sinon la première grille trouvée : « \ » en tête
// demande à DuckDuckGo d'ouvrir directement le premier résultat.
export function chordsPage(song) {
    const kept = ugUrl(song?.chords_link);
    if (kept) return kept;
    const words = `${song?.artist || ''} ${song?.title || ''}`.replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim();
    return `https://duckduckgo.com/?q=${encodeURIComponent(`\\${words} chords site:tabs.ultimate-guitar.com`)}`;
}

// Presse-papiers → { link } (adresse d'une grille), { sheet } (grille prête) ou null
export function readPasted(text) {
    const link = ugUrl(text);
    if (link) return { link };
    if (!text?.trim() || !parseSheet(text).hasChords) return null;
    return { sheet: normalizeSheet(text) };
}
