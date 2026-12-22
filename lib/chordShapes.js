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
    Cadd9: [-1, 3, 2, 0, 3, 0], Gadd9: [3, 0, 0, 2, 0, 3], // Dadd9 : cherché (xx0230 était un Dsus2, sans Fa#)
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
// Doigté d'une forme connue (accords ouverts, barrés de Mi / de La), basse « slash » ignorée.
function knownGuitarShape(chord) {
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

function finish(frets, forcedBarre = null) {
    const played = frets.filter((f) => f > 0);
    const max = played.length ? Math.max(...played) : 0;
    const min = played.length ? Math.min(...played) : 0;
    const base = max > 4 ? min : 1;
    // barré : la case la plus basse est tenue sur au moins 3 cordes depuis la plus grave jouée
    let barre = forcedBarre;
    if (!barre && min > 0) {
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

// ------------------------------------------------------------------ solveur

// Doigté cherché sur le manche quand aucune forme connue ne convient (C6, E7#9,
// Cdim7…) ou pour une basse imposée (D/F#, C/G) : toutes les notes de l'accord
// (la quinte peut sauter s'il y en a trop pour les cordes), la bonne note à la
// basse (guitare), 4 doigts au plus (barré compris), 4 cases au plus d'écart.
// open : hauteur à vide de chaque corde, de gauche à droite sur le diagramme.
const GUITAR = { open: [4, 9, 2, 7, 11, 4], minPlayed: 4, maxNotes: 5, bass: true, muteLow: 3, muteTop: true };
const UKULELE = { open: [7, 0, 4, 9], minPlayed: 4, maxNotes: 4, bass: false, muteLow: 0, muteTop: false };

function chordTones(chord) {
    const m = (chord || '').replace(/♯/g, '#').replace(/♭/g, 'b').match(/^([A-G][#b]?)(.*?)(?:\/([A-G][#b]?))?$/);
    if (!m) return null;
    const root = NOTE[m[1]];
    const intervals = INTERVALS[m[2].replace(/[()]/g, '')];
    if (root === undefined || !intervals) return null;
    const bass = m[3] !== undefined && NOTE[m[3]] !== undefined && NOTE[m[3]] !== root ? NOTE[m[3]] : null;
    const tones = [...new Set(intervals.map((i) => (root + i) % 12))];
    if (bass !== null && !tones.includes(bass)) tones.push(bass);
    return { root, bass, tones, fifth: (root + 7) % 12 };
}

// Doigts nécessaires : un par note appuyée, ou un barré (un doigt à plat sur
// des cordes voisines à la même case, aucune corde à vide ou étouffée dessous,
// les autres doigts plus haut) → { fingers, barre } ; le moins de doigts.
function fingering(frets) {
    const fretted = frets.filter((f) => f > 0).length;
    let best = { fingers: fretted, barre: null };
    for (let a = 0; a < frets.length; a += 1) {
        const v = frets[a];
        if (!(v > 0)) continue;
        for (let z = a + 1; z < frets.length; z += 1) {
            if (!(frets[z] >= v)) break; // à vide, étouffée ou plus bas : le barré s'arrête
            if (frets[z] !== v) continue;
            let inside = 0;
            for (let i = a; i <= z; i += 1) if (frets[i] > v) inside += 1;
            let outside = 0;
            for (let i = 0; i < frets.length; i += 1) if ((i < a || i > z) && frets[i] > 0) outside += 1;
            const fingers = 1 + inside + outside;
            if (fingers < best.fingers) best = { fingers, barre: { fret: v, from: a, to: z } };
        }
    }
    return best;
}

function solveShape(chord, inst) {
    const info = chordTones(chord);
    if (!info) return null;
    const n = inst.open.length;
    const tones = new Set(info.tones);
    // la quinte peut manquer dans un accord de 4 notes et plus (C6 = x32210)
    const optional = info.tones.length >= 4 && info.fifth !== info.bass ? info.fifth : null;
    const required = info.tones.filter((pc) => pc !== optional);
    if (required.length > n) return null;
    const wantBass = inst.bass ? (info.bass ?? info.root) : null;
    let best = null;
    const frets = new Array(n);
    const evaluate = () => {
        const played = [];
        for (let i = 0; i < n; i += 1) if (frets[i] >= 0) played.push(i);
        if (played.length < Math.min(inst.minPlayed, n)) return;
        const pcs = new Set(played.map((i) => (inst.open[i] + frets[i]) % 12));
        if (!required.every((pc) => pcs.has(pc))) return;
        if (wantBass !== null && (inst.open[played[0]] + frets[played[0]]) % 12 !== wantBass) return;
        const fretted = played.filter((i) => frets[i] > 0).map((i) => frets[i]);
        const min = fretted.length ? Math.min(...fretted) : 0;
        const max = fretted.length ? Math.max(...fretted) : 0;
        if (max - min > 3) return;
        // un barré seulement s'il faut plus de 4 doigts sinon (les accords ouverts se jouent sans)
        const f = fretted.length > 4 ? fingering(frets) : { fingers: fretted.length, barre: null };
        if (f.fingers > 4) return;
        const muted = n - played.length;
        const opens = played.length - fretted.length;
        const cost = min * 1 + f.fingers * 0.6 + muted * 0.7
            + (inst.muteTop && frets[n - 1] < 0 ? 0.6 : 0) // corde aiguë étouffée : moins naturel
            + (f.barre ? 1 : 0) + (max - min) * 0.6 - played.length * 0.1 // écart : la main s'étire
            + (min >= 5 ? opens * 0.8 : 0) // cordes à vide en haut du manche : rare dans les recueils
            + (optional !== null && !pcs.has(optional) ? 0.8 : 0);
        if (!best || cost < best.cost - 1e-9) best = { cost, frets: [...frets], barre: f.barre };
    };
    const place = (i, w) => {
        if (i === n) { evaluate(); return; }
        const allMutedSoFar = frets.slice(0, i).every((f) => f < 0);
        if ((i < inst.muteLow && allMutedSoFar) || (inst.muteTop && i === n - 1)) { frets[i] = -1; place(i + 1, w); }
        for (const f of [0, w + 1, w + 2, w + 3, w + 4]) {
            if (!tones.has((inst.open[i] + f) % 12)) continue;
            frets[i] = f;
            place(i + 1, w);
        }
        frets[i] = undefined;
    };
    for (let w = 0; w <= 9; w += 1) place(0, w);
    return best ? finish(best.frets, best.barre) : null;
}

// Doigté guitare : forme connue d'abord ; basse imposée ou accord inhabituel :
// cherché sur le manche. → { frets, base, barre } ou null
export function guitarShape(chord) {
    const slash = /\/[A-G][#b♯♭]?$/.test(chord || '') && chordTones(chord)?.bass != null;
    if (slash) return solveShape(chord, GUITAR) || knownGuitarShape(chord);
    return knownGuitarShape(chord) || solveShape(chord, GUITAR);
}

// Doigtés ukulélé enseignés partout, quand le solveur en trouverait un autre
const UKE_OPEN = { Em: [0, 4, 3, 2], F7: [2, 3, 1, 0], B7: [2, 3, 2, 2] };

// Doigté ukulélé (Sol Do Mi La, Sol aigu) : la basse « slash » ne compte pas.
export function ukuleleShape(chord) {
    const name = (chord || '').replace(/\/[A-G][#b♯♭]?$/, '').replace(/♯/g, '#').replace(/♭/g, 'b');
    if (UKE_OPEN[name]) return finish(UKE_OPEN[name]);
    return solveShape(name, UKULELE);
}
