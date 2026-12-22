// Doigtés guitare (accordage standard E A D G B E) pour afficher des diagrammes.
// Accords ouverts courants en dur, sinon barrés calculés (forme de Mi sur la
// 6e corde, forme de La sur la 5e), en gardant la position la plus basse.
// frets : 6 nombres de la corde grave à l'aiguë, -1 = corde non jouée, 0 = à vide.

const NOTE = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11 };

const OPEN = {
    C: [-1, 3, 2, 0, 1, 0], D: [-1, -1, 0, 2, 3, 2], E: [0, 2, 2, 1, 0, 0], G: [3, 2, 0, 0, 0, 3], A: [-1, 0, 2, 2, 2, 0],
    Am: [-1, 0, 2, 2, 1, 0], Dm: [-1, -1, 0, 2, 3, 1], Em: [0, 2, 2, 0, 0, 0],
    C7: [-1, 3, 2, 3, 1, 0], D7: [-1, -1, 0, 2, 1, 2], E7: [0, 2, 0, 1, 0, 0], G7: [3, 2, 0, 0, 0, 1], A7: [-1, 0, 2, 0, 2, 0], B7: [-1, 2, 1, 2, 0, 2],
    Am7: [-1, 0, 2, 0, 1, 0], Dm7: [-1, -1, 0, 2, 1, 1], Em7: [0, 2, 0, 0, 0, 0],
    Cmaj7: [-1, 3, 2, 0, 0, 0], Dmaj7: [-1, -1, 0, 2, 2, 2], Fmaj7: [-1, -1, 3, 2, 1, 0], Gmaj7: [3, 2, 0, 0, 0, 2], Amaj7: [-1, 0, 2, 1, 2, 0], Emaj7: [0, 2, 1, 1, 0, 0],
    Asus2: [-1, 0, 2, 2, 0, 0], Asus4: [-1, 0, 2, 2, 3, 0], Dsus2: [-1, -1, 0, 2, 3, 0], Dsus4: [-1, -1, 0, 2, 3, 3], Esus4: [0, 2, 2, 2, 0, 0],
    Cadd9: [-1, 3, 2, 0, 3, 0], Gadd9: [3, 0, 0, 2, 0, 3], Dadd9: [-1, -1, 0, 2, 3, 0],
    E5: [0, 2, 2, -1, -1, -1], A5: [-1, 0, 2, 2, -1, -1], D5: [-1, -1, 0, 2, 3, -1],
};

// Formes de barré, décalées de la case de la fondamentale.
const E_SHAPE = {
    '': [0, 2, 2, 1, 0, 0], m: [0, 2, 2, 0, 0, 0], 7: [0, 2, 0, 1, 0, 0], m7: [0, 2, 0, 0, 0, 0],
    maj7: [0, -1, 1, 1, 0, -1], sus4: [0, 2, 2, 2, 0, 0], 5: [0, 2, 2, -1, -1, -1],
};
const A_SHAPE = {
    '': [-1, 0, 2, 2, 2, 0], m: [-1, 0, 2, 2, 1, 0], 7: [-1, 0, 2, 0, 2, 0], m7: [-1, 0, 2, 0, 1, 0],
    maj7: [-1, 0, 2, 1, 2, 0], sus2: [-1, 0, 2, 2, 0, 0], sus4: [-1, 0, 2, 2, 3, 0], 5: [-1, 0, 2, 2, -1, -1],
    dim: [-1, 0, 1, 2, 1, -1], m7b5: [-1, 0, 1, 0, 1, -1],
};

function quality(rest) {
    const r = rest.replace(/\(.*\)$/, '');
    if (r === '' || r === 'M') return '';
    if (/^(m|min|mi|-)$/.test(r)) return 'm';
    if (r === '7') return '7';
    if (/^(m7|min7|-7)$/.test(r)) return 'm7';
    if (/^(maj7|M7|Δ|Δ7|ma7)$/.test(r)) return 'maj7';
    if (r === 'sus2' || r === '2') return 'sus2';
    if (r === 'sus4' || r === 'sus') return 'sus4';
    if (r === '5') return '5';
    if (r === 'dim' || r === '°') return 'dim';
    if (/^(m7b5|ø|ø7|m7-5)$/.test(r)) return 'm7b5';
    if (r === 'add9') return 'add9';
    return null;
}

function shift(shape, fret) {
    return shape.map((f) => (f < 0 ? -1 : f + fret));
}

// → { frets, base, barre } ou null si le doigté n'est pas connu
export function guitarShape(chord) {
    const m = (chord || '').replace(/♯/g, '#').replace(/♭/g, 'b').match(/^([A-G][#b]?)(.*?)(?:\/[A-G][#b]?)?$/);
    if (!m) return null;
    const root = m[1];
    const q = quality(m[2]);
    if (q === null) return null;
    const idx = NOTE[root];
    if (idx === undefined) return null;

    // 1. accord ouvert connu (en essayant aussi le nom enharmonique « simple »)
    const names = [`${root}${q}`, `${Object.keys(NOTE).find((k) => NOTE[k] === idx && k.length === 1) || root}${q}`];
    for (const n of names) if (OPEN[n]) return finish(OPEN[n]);
    if (q === 'add9') return null;

    // 2. barrés : forme de Mi (6e corde) ou de La (5e corde), la plus basse
    const candidates = [];
    if (E_SHAPE[q]) { const f = ((idx - 4) % 12 + 12) % 12 || 12; candidates.push(shift(E_SHAPE[q], f)); }
    if (A_SHAPE[q]) { const f = ((idx - 9) % 12 + 12) % 12 || 12; candidates.push(shift(A_SHAPE[q], f)); }
    if (!candidates.length) return null;
    const low = (fr) => Math.min(...fr.filter((x) => x > 0));
    candidates.sort((a, b) => low(a) - low(b));
    return finish(candidates[0]);
}

function finish(frets) {
    const played = frets.filter((f) => f > 0);
    const max = played.length ? Math.max(...played) : 0;
    const min = played.length ? Math.min(...played) : 0;
    const base = max > 4 ? min : 1;
    // barré : la case la plus basse est tenue sur au moins 3 cordes depuis la plus grave jouée
    let barre = null;
    if (min > 0) {
        const strings = frets.map((f, i) => (f === min ? i : -1)).filter((i) => i >= 0);
        const first = frets.findIndex((f) => f >= 0);
        if (strings.length >= 2 && strings[0] === first && frets.slice(first).every((f) => f === -1 || f >= min)) {
            barre = { fret: min, from: strings[0], to: strings[strings.length - 1] };
        }
    }
    return { frets, base, barre };
}
