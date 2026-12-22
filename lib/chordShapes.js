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

// ------------------------------------------------------------------ piano

// Intervalles (demi-tons depuis la fondamentale) par qualité d'accord
const INTERVALS = {
    '': [0, 4, 7], M: [0, 4, 7], maj: [0, 4, 7],
    m: [0, 3, 7], min: [0, 3, 7], mi: [0, 3, 7], '-': [0, 3, 7],
    5: [0, 7],
    6: [0, 4, 7, 9], m6: [0, 3, 7, 9], 69: [0, 4, 7, 9, 14],
    7: [0, 4, 7, 10], m7: [0, 3, 7, 10], min7: [0, 3, 7, 10], '-7': [0, 3, 7, 10],
    maj7: [0, 4, 7, 11], M7: [0, 4, 7, 11], 'Δ': [0, 4, 7, 11], 'Δ7': [0, 4, 7, 11], ma7: [0, 4, 7, 11],
    mmaj7: [0, 3, 7, 11], mM7: [0, 3, 7, 11], minmaj7: [0, 3, 7, 11],
    9: [0, 4, 7, 10, 14], m9: [0, 3, 7, 10, 14], maj9: [0, 4, 7, 11, 14], M9: [0, 4, 7, 11, 14],
    add9: [0, 4, 7, 14], add2: [0, 2, 4, 7], madd9: [0, 3, 7, 14],
    11: [0, 4, 7, 10, 17], m11: [0, 3, 7, 10, 17], 13: [0, 4, 7, 10, 21], m13: [0, 3, 7, 10, 21], maj13: [0, 4, 7, 11, 21],
    sus2: [0, 2, 7], 2: [0, 2, 7], sus4: [0, 5, 7], sus: [0, 5, 7], '7sus4': [0, 5, 7, 10], '7sus': [0, 5, 7, 10], '7sus2': [0, 2, 7, 10],
    dim: [0, 3, 6], '°': [0, 3, 6], o: [0, 3, 6], dim7: [0, 3, 6, 9], '°7': [0, 3, 6, 9], o7: [0, 3, 6, 9],
    m7b5: [0, 3, 6, 10], 'ø': [0, 3, 6, 10], 'ø7': [0, 3, 6, 10], 'm7-5': [0, 3, 6, 10],
    aug: [0, 4, 8], '+': [0, 4, 8], '7#5': [0, 4, 8, 10], '7+5': [0, 4, 8, 10],
    '7b9': [0, 4, 7, 10, 13], '7#9': [0, 4, 7, 10, 15], '7b5': [0, 4, 6, 10],
};

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

// Notes d'un accord pour un clavier de 2 octaves (0 = do grave … 23 = si aigu) :
// → { keys: [positions croissantes], bass: position de la basse | null, names: [noms] }
// La basse d'un accord « slash » (C/G) est jouée sous l'accord.
export function chordNotes(chord) {
    const m = (chord || '').replace(/♯/g, '#').replace(/♭/g, 'b').match(/^([A-G][#b]?)(.*?)(?:\/([A-G][#b]?))?$/);
    if (!m) return null;
    const rootPc = NOTE[m[1]];
    const rest = m[2].replace(/[()]/g, '');
    const intervals = INTERVALS[rest];
    if (rootPc === undefined || !intervals) return null;
    const bassPc = m[3] !== undefined ? NOTE[m[3]] : undefined;
    const names = /b/.test(`${m[1]}${m[3] || ''}`) || ['F', 'Dm', 'Gm', 'Cm', 'Fm'].includes(`${m[1]}${rest}`) ? FLAT_NAMES : SHARP_NAMES;

    let bass = null;
    let rootPos = rootPc;
    if (bassPc !== undefined && bassPc !== rootPc) {
        bass = bassPc;
        rootPos = rootPc > bassPc ? rootPc : rootPc + 12; // la fondamentale au-dessus de la basse
    }
    const set = new Set(bass === null ? [] : [bass]);
    for (const i of intervals) {
        let pos = rootPos + i;
        while (pos > 23) pos -= 12; // pas de touche hors du clavier
        set.add(pos);
    }
    const keys = [...set].sort((a, b) => a - b);
    return { keys, bass, names: keys.map((k) => names[k % 12]) };
}

// ------------------------------------------------------------------ basse

// Basse 4 cordes (Mi La Ré Sol, de la grave à l'aiguë) : où jouer la note de
// basse d'un accord (sa fondamentale, ou la basse d'un accord « slash » :
// G/B → B) et sa quinte, repère du jeu fondamentale-quinte. Cases 0 à `frets`.
// → { note, fifth: nom | null, dots: [{ string, fret, kind: 'root' | 'fifth' }] } ou null
const BASS_OPEN = [4, 9, 2, 7]; // E A D G

export function bassShape(chord, { frets = 7 } = {}) {
    const m = (chord || '').replace(/♯/g, '#').replace(/♭/g, 'b').match(/^([A-G][#b]?)(.*?)(?:\/([A-G][#b]?))?$/);
    if (!m) return null;
    const rootPc = NOTE[m[1]];
    if (rootPc === undefined) return null;
    const slash = m[3] !== undefined && NOTE[m[3]] !== undefined && NOTE[m[3]] !== rootPc;
    const notePc = slash ? NOTE[m[3]] : rootPc;
    const note = slash ? m[3] : m[1];
    // quinte juste, diminuée (dim, m7b5) ou augmentée (aug) ; aucune pour un « slash »
    const rest = m[2];
    const step = /^(dim|°|o|ø|m7b5|m7-5|mi7b5|min7b5)/.test(rest) || /b5|-5/.test(rest) ? 6 : /^(aug|\+)|#5|\+5/.test(rest) ? 8 : 7;
    const fifthPc = slash ? null : (rootPc + step) % 12;
    const names = /b/.test(note) || note === 'F' ? FLAT_NAMES : SHARP_NAMES;
    const dots = [];
    BASS_OPEN.forEach((open, string) => {
        for (let fret = 0; fret <= frets; fret += 1) {
            const pc = (open + fret) % 12;
            if (pc === notePc) dots.push({ string, fret, kind: 'root' });
            else if (pc === fifthPc) dots.push({ string, fret, kind: 'fifth' });
        }
    });
    return { note, fifth: fifthPc === null ? null : names[fifthPc], dots };
}
