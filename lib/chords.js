// Moteur de grilles d'accords — logique pure (aucun React), réutilisée par
// la grille (ChordSheet), l'éditeur et la fiche morceau.
//
// Formats acceptés :
//   - ChordPro         : « [Am]Twinkle [C]twinkle », sections [Refrain], {c: Pont}, {soc}…{eoc}
//   - Ultimate Guitar  : accords sur une ligne AU-DESSUS des paroles (copier-coller du site)
//   - Texte simple     : paroles seules
// Tout est ramené au ChordPro, puis découpé en sections → lignes → segments.

// ------------------------------------------------------------------ notes

const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const NOTE_INDEX = {
    C: 0, 'B#': 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, Fb: 4, 'E#': 5, F: 5,
    'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11,
};

// Tonalités qui s'écrivent avec des bémols / des dièses (majeur et mineur).
const FLAT_KEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm']);
const SHARP_KEYS = new Set(['G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'Em', 'Bm', 'F#m', 'C#m', 'G#m', 'D#m']);

const normAccidentals = (s) => s.replace(/♯/g, '#').replace(/♭/g, 'b');

// ------------------------------------------------------------------ accords

// Racine + qualité + extensions + basse. Couvre Am, C#m7, Bbmaj7, Dsus4, G/B,
// Cadd9, E7#9, F#m7b5, Asus2(add9), C°, Gø, N.C. (pas d'accord).
const CHORD_RE = /^[A-G][#b♯♭]?(?:maj|min|mi|m|M|dim|aug|sus|add|\+|°|ø|Δ|-)?(?:\d{1,2})?(?:(?:maj|min|sus|add|dim|aug|no|b|#|♯|♭|\+|-|\/(?=\d))\d{0,2})*(?:\([^)\s]{1,12}\))?(?:\/[A-G][#b♯♭]?)?\*?$/;

export function isChord(token) {
    if (!token) return false;
    const t = token.trim();
    if (t === 'N.C.' || t === 'NC' || t === 'N.C') return true;
    return CHORD_RE.test(t);
}

// ------------------------------------------------------------------ notation française
// Do Ré Mi Fa Sol La Si : à l'affichage (latinChord) et à la saisie
// (fromLatinChord : « Lam » → « Am »). En interne tout reste en notation
// anglaise : transposition, capo, diagrammes et tonalité marchent pareil.

const TO_LATIN = { C: 'Do', D: 'Ré', E: 'Mi', F: 'Fa', G: 'Sol', A: 'La', B: 'Si' };
const FROM_LATIN = { do: 'C', re: 'D', 'ré': 'D', mi: 'E', fa: 'F', sol: 'G', la: 'A', si: 'B' };
const LATIN_NOTE = '(do|r[eé]|mi|fa|sol|la|si)';
const LATIN_RE = new RegExp(`^${LATIN_NOTE}([#b]?)(.*)$`, 'i');
const LATIN_BASS_RE = new RegExp(`/${LATIN_NOTE}([#b]?)$`, 'i');
const LATIN_BARE_RE = new RegExp(`^${LATIN_NOTE}$`, 'i');

// « Lam » → « Am », « Ré7 » → « D7 », « Sib/Fa » → « Bb/F », « Fa#m » → « F#m » ;
// null si ce n'est pas un accord. Majuscule exigée : « la », « si » sont des mots.
export function fromLatinChord(token) {
    const t = normAccidentals((token || '').trim());
    if (!/^[A-ZÉ]/.test(t)) return null;
    const m = t.match(LATIN_RE);
    if (!m) return null;
    const note = (n) => FROM_LATIN[n.toLowerCase()];
    const rest = m[3].replace(LATIN_BASS_RE, (_, n, acc) => `/${note(n)}${acc}`);
    const out = `${note(m[1])}${m[2]}${rest}`;
    return isChord(out) ? out : null;
}

// Accord en notation anglaise, qu'il soit écrit « Am » ou « Lam » ; null sinon
export function chordName(token) {
    const t = (token || '').trim();
    if (!t) return null;
    return isChord(t) ? t : fromLatinChord(t);
}

// « Am7 » → « Lam7 », « Bb/F » → « Sib/Fa », « F#m » → « Fa#m » (affichage)
export function latinChord(chord) {
    if (!chord || !isChord(chord) || /^N\.?C\.?$/.test(chord)) return chord;
    const p = parseChord(chord);
    if (!p) return chord;
    const note = (n) => TO_LATIN[n[0]] + n.slice(1);
    return `${note(p.root)}${p.rest}${p.bass ? `/${note(p.bass)}` : ''}`;
}

// Jetons tolérés dans une ligne d'accords sans être des accords.
const CHORD_LINE_FILLER = /^(?:\||\|\||-+|\/|x\d+|\(x\d+\)|\d+x|\(\d+x\)|%|\.+|:\|\|?|\|\|?:)$/i;

// Ligne de tablature : « e|---0---3-| », « G|--5--7--| » (basse), « D:--2--| ».
// Nom de corde, barre, puis cases, tirets et techniques (h p b r / \\ ~ x).
const TAB_RE = /^[A-Ga-g][#b]?\s?[|:][-–0-9|hpbrxs/\\~^().*<>=\s]*$/;
export function isTabLine(line) {
    const t = (line || '').trim();
    return TAB_RE.test(t) && (t.match(/[-–]/g) || []).length >= 3;
}

// Une ligne « d'accords » (format Ultimate Guitar) : que des accords et des barres.
export function isChordLine(line) {
    if (!line || !line.trim()) return false;
    const tokens = line.trim().split(/\s+/);
    let chords = 0;
    const latin = [];
    for (const tok of tokens) {
        if (isChord(tok)) chords += 1;
        else if (fromLatinChord(tok)) { chords += 1; latin.push(tok); }
        else if (!CHORD_LINE_FILLER.test(tok)) return false;
    }
    // « La La La », « Si » seul : des paroles, pas des accords
    if (latin.length === chords && LATIN_BARE_RE.test(latin[0] || '') && latin.every((t) => t === latin[0])) return false;
    return chords > 0;
}

function parseChord(chord) {
    const c = normAccidentals(chord.trim());
    const m = c.match(/^([A-G][#b]?)(.*)$/);
    if (!m) return null;
    const [mainRest, bass] = splitBass(m[2]);
    return { root: m[1], rest: mainRest, bass };
}

function splitBass(rest) {
    // « m7/G » → ['m7', 'G'] ; « 6/9 » n'est pas une basse.
    const i = rest.lastIndexOf('/');
    if (i === -1) return [rest, null];
    const bass = rest.slice(i + 1);
    if (/^[A-G][#b]?$/.test(bass)) return [rest.slice(0, i), bass];
    return [rest, null];
}

function shiftNote(note, steps, useFlats) {
    const idx = NOTE_INDEX[note];
    if (idx === undefined) return note;
    const n = (((idx + steps) % 12) + 12) % 12;
    return (useFlats ? FLATS : SHARPS)[n];
}

// Transpose un accord (« F#m7/C# », « Bb ») de `steps` demi-tons.
export function transposeChord(chord, steps, useFlats = false) {
    if (!steps || !isChord(chord) || /^N\.?C\.?$/.test(chord)) return chord;
    const p = parseChord(chord);
    if (!p) return chord;
    const root = shiftNote(p.root, steps, useFlats);
    const bass = p.bass ? `/${shiftNote(p.bass, steps, useFlats)}` : '';
    return `${root}${p.rest}${bass}`;
}

// « Am » → { idx: 9, minor: true }
function keyInfo(key) {
    const p = key && parseChord(key);
    if (!p || NOTE_INDEX[p.root] === undefined) return null;
    const minor = /^(m(?!aj)|min|mi|-)/.test(p.rest);
    return { idx: NOTE_INDEX[p.root], minor };
}

// Nom de tonalité transposée, ex. transposeKey('Am', 2) → 'Bm'.
export function transposeKey(key, steps) {
    if (!key || !isChord(key)) return key || '';
    const useFlats = preferFlats({ key, steps, chords: [key] });
    return transposeChord(key, steps, useFlats);
}

// Faut-il écrire en bémols ? D'abord la tonalité d'arrivée (F → bémols,
// G → dièses), sinon l'habitude du morceau d'origine.
export function preferFlats({ key, steps = 0, chords = [] }) {
    const info = keyInfo(key || chords[0]);
    if (info) {
        const n = (((info.idx + steps) % 12) + 12) % 12;
        const flatName = FLATS[n] + (info.minor ? 'm' : '');
        const sharpName = SHARPS[n] + (info.minor ? 'm' : '');
        if (FLAT_KEYS.has(flatName)) return true;
        if (SHARP_KEYS.has(sharpName)) return false;
    }
    let flats = 0;
    let sharps = 0;
    for (const c of chords) {
        const r = parseChord(c)?.root || '';
        if (r.endsWith('b')) flats += 1;
        if (r.endsWith('#')) sharps += 1;
    }
    return flats > sharps;
}

// Accord simplifié pour débuter : fondamentale + majeur / mineur.
// Am7 → Am, Cmaj7 → C, Cadd9 → C, Dsus4 → D, G/B → G, E7#9 → E,
// F#m7b5 → F#dim ; N.C. inchangé.
export function simplifyChord(chord) {
    if (!isChord(chord) || /^N\.?C\.?$/.test(chord)) return chord;
    const p = parseChord(chord);
    if (!p) return chord;
    const r = p.rest.replace(/\*$/, '');
    if (/^(dim|°|ø|m7b5|m7-5|mi7b5|min7b5)/.test(r)) return `${p.root}dim`;
    if (/^(aug|\+)/.test(r)) return `${p.root}aug`;
    if (/^(m(?!aj)|min|mi|-)/.test(r)) return `${p.root}m`;
    return p.root;
}

// Accords de la tonalité (degrés diatoniques), pour la palette de l'éditeur.
// G → G Am Bm C D Em ; Am → Am C Dm Em E F G (V majeur inclus, très courant).
export function keyChords(key) {
    const info = keyInfo(key);
    if (!info) return [];
    const names = preferFlats({ key }) ? FLATS : SHARPS;
    const degrees = info.minor
        ? [[0, 'm'], [3, ''], [5, 'm'], [7, 'm'], [7, ''], [8, ''], [10, '']]
        : [[0, ''], [2, 'm'], [4, 'm'], [5, ''], [7, ''], [9, 'm']];
    return degrees.map(([i, q]) => names[(info.idx + i) % 12] + q);
}

// ------------------------------------------------------------------ conversion

// « [ch]Am[/ch] » et « [tab] » viennent du code source d'Ultimate Guitar.
function stripUgMarkup(text) {
    return text
        .replace(/\[\/?tab\]/gi, '')
        .replace(/\[ch\]([^[]*?)\[\/ch\]/gi, '$1');
}

const SECTION_WORDS = /^(?:intro|outro|verse|couplet|chorus|refrain|pre-?chorus|pr[ée]-?refrain|bridge|pont|solo|interlude|instrumental|break|coda|tag|hook|post-?chorus|riff|fin|end|ending|theme|thème)\b/i;

// Ligne qui annonce une section : « [Refrain] », « Chorus: », « [Verse 2] »…
export function sectionLabel(line) {
    const t = line.trim();
    const bracket = t.match(/^\[([^\]]{1,40})\]$/);
    if (bracket && !chordName(bracket[1])) return bracket[1].trim(); // [Am] / [Lam] seul = un accord
    const colon = t.match(/^([A-Za-zÀ-ÿ][\wÀ-ÿ .'-]{0,30}?)\s*(?:\d+)?\s*:\s*$/);
    if (colon && SECTION_WORDS.test(colon[1])) return t.replace(/:\s*$/, '').trim();
    const paren = t.match(/^\(([^)]{1,30})\)$/);
    if (paren && SECTION_WORDS.test(paren[1])) return paren[1].trim();
    return null;
}

// Fusionne une ligne d'accords avec la ligne de paroles juste en dessous :
// chaque accord est inséré en ChordPro à sa colonne.
function mergeChordLine(chordLine, lyricLine) {
    const positions = [];
    const re = /\S+/g;
    let m;
    while ((m = re.exec(chordLine)) !== null) {
        if (chordName(m[0])) positions.push({ col: m.index, chord: m[0] });
    }
    let out = lyricLine ?? '';
    for (let i = positions.length - 1; i >= 0; i -= 1) {
        let { col } = positions[i];
        const { chord } = positions[i];
        // Accord tombé sur l'espace juste avant un mot : on l'accroche au mot.
        if (out[col] === ' ' && out[col + 1] && out[col + 1] !== ' ' && out[col + 1] !== '[') col += 1;
        if (out.length < col) out = out.padEnd(col, ' ');
        out = `${out.slice(0, col)}[${chord}]${out.slice(col)}`;
    }
    return out.replace(/\s+$/, '');
}

// Y a-t-il des lignes « accords au-dessus » à convertir ?
export function looksLikeChordsOverLyrics(text) {
    if (!text) return false;
    const lines = stripUgMarkup(text).split(/\r?\n/);
    let chordLines = 0;
    for (const l of lines) if (isChordLine(l)) chordLines += 1;
    const inline = (text.match(/\[[A-G][^\]\s]{0,10}\]/g) || []).filter((c) => isChord(c.slice(1, -1))).length;
    return chordLines >= 2 && chordLines >= inline;
}

// En-tête d'un copier-coller (Ultimate Guitar, sites français) → directives
// ChordPro : « Capo: 2nd fret » → {capo: 2}, « Key: F#m » / « Tonalité : Lam »
// → {key: …}, accordage non standard → indication ; la ligne « Wonderwall
// Chords by Oasis » et « Difficulty: … » disparaissent. Seulement avant la
// première section ou ligne d'accords : les paroles ne sont jamais touchées.
const STANDARD_TUNING = /^e\s*a\s*d\s*g\s*b\s*e$/i;
function headerToDirectives(text) {
    const lines = text.split('\n');
    const has = (name) => new RegExp(`^\\{\\s*${name}\\s*:`, 'im').test(text);
    let firstContent = true;
    for (let i = 0; i < lines.length && i < 15; i += 1) {
        const t = lines[i].trim();
        if (!t) continue;
        if (sectionLabel(t) || isChordLine(t) || isTabLine(t) || /\[[^\]]+\]/.test(t)) break;
        let m;
        if ((m = t.match(/^(?:capo(?:dastre)?)\s*[:\-–]?\s*(\d{1,2})\s*(?:st|nd|rd|th|e|ème|è)?\s*(?:fret|case)?\s*$/i))) {
            lines[i] = has('capo') ? null : `{capo: ${Number(m[1])}}`;
        } else if (/^(?:no capo|sans capo|capo\s*:\s*(?:none|no|aucun|sans|0))$/i.test(t)) {
            lines[i] = null;
        } else if ((m = t.match(/^(?:key|tonalit[ée])\s*:\s*(\S+)\s*$/i)) && chordName(m[1])) {
            lines[i] = has('key') ? null : `{key: ${chordName(m[1])}}`;
        } else if ((m = t.match(/^(?:tuning|accordage)\s*:\s*(.+)$/i))) {
            lines[i] = STANDARD_TUNING.test(m[1].replace(/[^a-g#b]/gi, ' ').trim()) || /standard/i.test(m[1]) ? null : `{c: Accordage : ${m[1].trim()}}`;
        } else if (/^(?:difficulty|difficult[ée]|author|auteur|tabbed by|transcribed by|strumming)\b.*$/i.test(t)) {
            lines[i] = null;
        } else if (firstContent && /\s(?:chords|tab|tabs|ukulele chords|bass tab|accords)\s+(?:by|de|par)\s+\S/i.test(t)) {
            lines[i] = null; // « Wonderwall Chords by Oasis » : titre de la page
        }
        firstContent = false;
    }
    return lines.filter((l) => l !== null).join('\n').replace(/^\n+/, '');
}

// Convertit un copier-coller Ultimate Guitar (accords au-dessus) en ChordPro.
export function chordsOverLyricsToChordPro(text) {
    const lines = headerToDirectives(stripUgMarkup(text || '').replace(/\r\n?/g, '\n')).replace(/\t/g, '    ').split('\n');
    const out = [];
    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        if (isChordLine(line)) {
            const next = lines[i + 1];
            const nextIsLyrics = next !== undefined && next.trim() !== '' && !isChordLine(next) && !sectionLabel(next) && !isTabLine(next);
            if (nextIsLyrics) {
                out.push(mergeChordLine(line, next));
                i += 1;
            } else {
                out.push(mergeChordLine(line, ''));
            }
        } else {
            out.push(line.replace(/\s+$/, ''));
        }
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// Prépare n'importe quel texte collé : convertit le format UG si besoin.
export function normalizeSheet(text) {
    const clean = (text || '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
    return looksLikeChordsOverLyrics(clean) ? chordsOverLyricsToChordPro(clean) : headerToDirectives(stripUgMarkup(clean));
}

// ------------------------------------------------------------------ analyse

// Accords lus en notation française / anglaise pendant l'analyse en cours
const latinSeen = { n: 0, en: 0 };

function parseInline(line) {
    // → [{ chord, text }] ; le 1er segment peut ne pas avoir d'accord.
    const segments = [];
    let text = '';
    let chord = null;
    let i = 0;
    while (i < line.length) {
        if (line[i] === '[') {
            const end = line.indexOf(']', i);
            const inner = end !== -1 ? line.slice(i + 1, end) : '';
            const name = end !== -1 ? chordName(inner) : null;
            if (name) {
                if (text || chord) segments.push({ chord, text });
                chord = name;
                if (name !== inner.trim()) latinSeen.n += 1; // écrit en Do Ré Mi
                else latinSeen.en += 1;
                text = '';
                i = end + 1;
                continue;
            }
        }
        text += line[i];
        i += 1;
    }
    if (text || chord) segments.push({ chord, text });
    return segments;
}

const DIRECTIVE_RE = /^\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}$/i;
const CHORUS_RE = /^(?:chorus|refrain)/i;

// Découpe une grille en sections. Chaque ligne = segments { chord, text }.
// Renvoie { sections, chords (uniques, dans l'ordre), meta, hasChords }.
export function parseSheet(source) {
    const lines = normalizeSheet(source).split('\n');
    latinSeen.n = 0;
    latinSeen.en = 0;
    const sections = [];
    const meta = {};
    const seen = new Set();
    const chords = [];
    let current = { label: null, chorus: false, lines: [] };
    let inChorusBlock = false;
    let inTabBlock = false;
    let hasTab = false;
    // Tablature : les lignes qui se suivent forment un seul bloc (défilement commun,
    // colonnes alignées). chordOnly : jamais une ligne chantée, masquée en « paroles seules ».
    const pushTab = (text) => {
        hasTab = true;
        const last = current.lines[current.lines.length - 1];
        if (last?.tab) last.tab.push(text);
        else current.lines.push({ tab: [text], segments: [], chordOnly: true });
    };

    const flush = () => {
        // retire les lignes vides de fin
        while (current.lines.length && current.lines[current.lines.length - 1].empty) current.lines.pop();
        if (current.label || current.lines.length) sections.push(current);
    };
    const open = (label, chorus) => {
        flush();
        current = { label, chorus, lines: [] };
    };

    for (const raw of lines) {
        const line = raw.replace(/\s+$/, '');
        const dir = line.trim().match(DIRECTIVE_RE);
        if (dir) {
            const name = dir[1].toLowerCase();
            const value = dir[2] || '';
            if (['soc', 'start_of_chorus'].includes(name)) { open(value || 'Refrain', true); inChorusBlock = true; continue; }
            if (['eoc', 'end_of_chorus', 'eov', 'end_of_verse', 'eob', 'end_of_bridge'].includes(name)) {
                inChorusBlock = false; open(null, false); continue;
            }
            if (['sov', 'start_of_verse'].includes(name)) { open(value || 'Couplet', false); continue; }
            if (['sob', 'start_of_bridge'].includes(name)) { open(value || 'Pont', false); continue; }
            if (['sot', 'start_of_tab'].includes(name)) { inTabBlock = true; if (value) current.lines.push({ comment: value }); continue; }
            if (['eot', 'end_of_tab'].includes(name)) { inTabBlock = false; continue; }
            if (['c', 'comment', 'ci', 'comment_italic', 'cb', 'comment_box'].includes(name)) {
                current.lines.push({ comment: value });
                continue;
            }
            if (['t', 'title', 'st', 'subtitle', 'artist', 'key', 'capo', 'tempo', 'time', 'album', 'year'].includes(name)) {
                meta[name === 't' ? 'title' : name === 'st' ? 'subtitle' : name] = value;
                continue;
            }
            continue; // directive inconnue : ignorée
        }

        if (inTabBlock) { pushTab(line); continue; } // {sot} … {eot} : tel quel

        const label = sectionLabel(line);
        if (label) { open(label, CHORUS_RE.test(label) || inChorusBlock); continue; }
        if (isTabLine(line)) { pushTab(line); continue; }

        if (!line.trim()) {
            // une ligne vide sépare les strophes (pas les sections)
            if (current.lines.length && !current.lines[current.lines.length - 1].empty) current.lines.push({ empty: true });
            continue;
        }

        // Ligne d'accords nus au milieu d'une grille ChordPro (« Em C G D/F# » en intro) :
        // ce sont des accords, pas des paroles.
        const segments = !line.includes('[') && isChordLine(line)
            ? line.trim().split(/\s+/).map((tok) => {
                const chord = chordName(tok);
                if (chord) latinSeen[chord === tok ? 'en' : 'n'] += 1;
                return chord && { chord, text: '' };
            }).filter(Boolean)
            : parseInline(line);
        for (const s of segments) {
            if (s.chord && !seen.has(s.chord) && !/^N\.?C\.?$/.test(s.chord)) {
                seen.add(s.chord);
                chords.push(s.chord);
            }
        }
        const hasLyrics = segments.some((s) => s.text.trim());
        current.lines.push({ segments, chordOnly: !hasLyrics });
    }
    flush();

    // latin : grille écrite surtout en Do Ré Mi (affichée ainsi par défaut)
    return { sections, chords, meta, hasChords: chords.length > 0, hasTab, latin: latinSeen.n > 0 && latinSeen.n >= latinSeen.en };
}

// ------------------------------------------------------------------ tonalité

// Degrés diatoniques : [intervalle depuis la tonique, qualité]
// (M majeur, m mineur ; en mineur, V majeur = mineur harmonique)
const MAJOR_DEGREES = [[0, 'M'], [2, 'm'], [4, 'm'], [5, 'M'], [7, 'M'], [9, 'm']];
const MINOR_DEGREES = [[0, 'm'], [3, 'M'], [5, 'm'], [7, 'm'], [7, 'M'], [8, 'M'], [10, 'M']];

// Qualité d'un accord pour la tonalité : 'm', 'M', ou '?' (sus, 5 : ni l'un ni l'autre)
function chordQuality(rest) {
    if (/^(m(?!aj)|min|mi|-)/.test(rest)) return 'm';
    if (/^(dim|°|ø)/.test(rest)) return 'd';
    if (/^(sus|5$|5\b)/.test(rest)) return '?';
    return 'M';
}

// Tonalité probable d'une grille : { key: 'Em', confidence: 0.92 } ou null.
// Toutes les occurrences comptent (un accord joué 20 fois pèse plus qu'un passage).
export function guessKey(source) {
    const sheet = typeof source === 'string' ? parseSheet(source) : source;
    const seq = [];
    for (const sec of sheet?.sections || []) {
        for (const line of sec.lines) {
            for (const seg of line.segments || []) {
                if (!seg.chord || /^N\.?C\.?$/.test(seg.chord)) continue;
                const p = parseChord(seg.chord);
                const idx = p && NOTE_INDEX[p.root];
                if (idx !== undefined) seq.push({ idx, q: chordQuality(p.rest), root: p.root });
            }
        }
    }
    if (seq.length < 3) return null;

    const first = seq[0];
    const last = seq[seq.length - 1];
    let best = null;
    for (let t = 0; t < 12; t += 1) {
        for (const minor of [false, true]) {
            const degrees = minor ? MINOR_DEGREES : MAJOR_DEGREES;
            const tonicQ = minor ? 'm' : 'M';
            let score = 0;
            let inKey = 0;
            for (const c of seq) {
                const iv = (c.idx - t + 12) % 12;
                const fits = degrees.filter(([d]) => d === iv);
                if (fits.some(([, q]) => q === c.q || c.q === '?')) { score += 1; inKey += 1; }
                else if (fits.length) score += 0.3;
                else score -= 0.5;
            }
            const isTonic = (c) => c.idx === t && (c.q === tonicQ || c.q === '?');
            if (isTonic(first)) score += 3;
            if (isTonic(last)) score += 2;
            if (!best || score > best.score) best = { t, minor, score, inKey };
        }
    }
    const confidence = best.inKey / seq.length;
    if (confidence < 0.6) return null;

    // Orthographe : celle du morceau si la tonique y apparaît, sinon l'usage (F → Bb, G → F#)
    const spelled = seq.find((c) => c.idx === best.t)?.root;
    const suffix = best.minor ? 'm' : '';
    let root = spelled;
    if (!root) root = FLAT_KEYS.has(FLATS[best.t] + suffix) ? FLATS[best.t] : SHARPS[best.t];
    return { key: root + suffix, confidence: Math.round(confidence * 100) / 100 };
}

// ------------------------------------------------------------------ capodastre

// Formes ouvertes faciles à la guitare (pas de barré). Clé : racine + qualité simplifiée.
const EASY_SHAPES = new Set([
    'C', 'D', 'E', 'G', 'A',
    'Am', 'Dm', 'Em',
    'A7', 'B7', 'C7', 'D7', 'E7', 'G7',
    'Am7', 'Dm7', 'Em7',
    'Cmaj7', 'Dmaj7', 'Fmaj7', 'Gmaj7', 'Amaj7', 'Emaj7',
    'Asus2', 'Asus4', 'Dsus2', 'Dsus4', 'Esus4', 'Gsus4', 'Cadd9', 'Gadd9',
]);

// Difficulté d'une forme : 0 forme ouverte, 1 presque (F, forme ouverte enrichie), 2 barré
function shapeCost(chord) {
    const p = parseChord(chord);
    if (!p || NOTE_INDEX[p.root] === undefined) return 0;
    const q = p.rest
        .replace(/^(min|mi|-)(?!\d*maj)/, 'm')
        .replace(/\(.*\)$/, '')
        .replace(/^M7$/, 'maj7')
        .replace(/^Δ7?$/, 'maj7');
    const name = p.root + q;
    if (EASY_SHAPES.has(name)) return p.bass ? 0.3 : 0;
    if (name === 'F' || name === 'Fmaj7') return 1;
    // forme ouverte connue + extension (C6, G6, Em9…) : jouable sans barré
    const simple = p.root + (q.startsWith('m') && !q.startsWith('maj') ? 'm' : '');
    if (['C', 'D', 'E', 'G', 'A', 'Am', 'Dm', 'Em'].includes(simple)) return 0.5;
    return 2;
}

/**
 * Capo qui donne les formes les plus faciles.
 * chords : accords écrits (distincts) ; capo : capo déjà indiqué par la grille ;
 * steps : transposition en cours. Renvoie { capo, shapes, gain } ou null.
 */
export function capoSuggestion(chords, { capo = 0, steps = 0 } = {}) {
    const list = (chords || []).filter((c) => isChord(c) && !/^N\.?C\.?$/.test(c));
    if (list.length < 2) return null;
    // un capo haut (5 et plus) sonne aigu et gêne la main : pénalité croissante
    const costAt = (total) => {
        const shapes = list.map((c) => transposeChord(c, steps + capo - total, false));
        const penalty = total >= 5 ? (total - 4) * 0.75 : 0;
        return { total, shapes, cost: shapes.reduce((n, c) => n + shapeCost(c), 0) + penalty };
    };
    const current = costAt(capo);
    let best = current;
    for (let t = 0; t <= 7; t += 1) {
        const r = costAt(t);
        if (r.cost < best.cost - 0.01) best = r;
    }
    const gain = current.cost - best.cost;
    if (best.total === capo || gain < 1.5) return null;
    return { capo: best.total, shapes: best.shapes, gain };
}

// Regroupe les segments d'une ligne en « mots » insécables : un accord posé au
// milieu d'un mot (« lit[G]tle ») ne doit jamais provoquer de retour à la ligne.
export function wordsOf(segments) {
    const words = [];
    let word = [];
    for (const seg of segments) {
        const parts = seg.text.split(/(?<=\s)/); // garde l'espace en fin de morceau
        parts.forEach((part, k) => {
            word.push({ chord: k === 0 ? seg.chord : null, text: part });
            if (/\s$/.test(part)) { words.push(word); word = []; }
        });
    }
    if (word.length) words.push(word);
    return words;
}

// Premier accord de la grille : sert d'indice de tonalité si on ne la connaît pas.
export function firstChord(source) {
    return parseSheet(source).chords[0] || '';
}

// ------------------------------------------------------------------ structure des paroles
// Paroles brutes (LRCLIB…) → sections : les strophes qui reviennent sont le
// refrain, les autres strophes de 2 lignes et plus sont des couplets numérotés.
// Ne touche à rien s'il y a déjà des sections ou des accords, ou si aucune
// strophe ne se répète (impossible alors de distinguer couplet et refrain).

const normLine = (l) => l.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

function similar(a, b) {
    const A = new Set(a);
    const B = new Set(b);
    let inter = 0;
    for (const x of A) if (B.has(x)) inter += 1;
    return inter / Math.max(1, Math.min(A.size, B.size));
}

export function structureLyrics(text) {
    const src = (text || '').replace(/\r\n?/g, '\n').trim();
    if (!src) return src;
    const lines = src.split('\n');
    if (lines.some((l) => sectionLabel(l) || /\[[^\]]+\]/.test(l) || isChordLine(l) || DIRECTIVE_RE.test(l.trim()))) return src;

    const blocks = src.split(/\n\s*\n/).map((b) => b.split('\n').filter((l) => l.trim()));
    if (blocks.length < 3) return src;
    const keys = blocks.map((b) => b.map(normLine).filter(Boolean));

    // groupes de strophes semblables (≥ 70 % de lignes communes)
    const group = new Array(blocks.length).fill(-1);
    let g = 0;
    for (let i = 0; i < blocks.length; i += 1) {
        if (group[i] !== -1 || blocks[i].length < 2) continue;
        group[i] = g;
        for (let j = i + 1; j < blocks.length; j += 1) {
            if (group[j] === -1 && blocks[j].length >= 2 && similar(keys[i], keys[j]) >= 0.7) group[j] = g;
        }
        g += 1;
    }
    const sizes = {};
    group.forEach((x) => { if (x >= 0) sizes[x] = (sizes[x] || 0) + 1; });
    const repeated = Object.keys(sizes).filter((k) => sizes[k] >= 2).map(Number);
    if (!repeated.length) return src;
    // le refrain = le groupe répété le plus souvent (puis le plus tôt)
    const chorus = repeated.sort((a, b) => sizes[b] - sizes[a] || a - b)[0];

    // un couplet commence au début ou après un refrain ; les strophes qui suivent
    // (LRCLIB coupe souvent un couplet en deux) restent dans la même section
    let verse = 0;
    let open = false;
    return blocks.map((b, i) => {
        if (group[i] === chorus) { open = false; return ['[Refrain]', ...b].join('\n'); }
        if (!open) { open = true; verse += 1; return [`[Couplet ${verse}]`, ...b].join('\n'); }
        return b.join('\n');
    }).join('\n\n');
}

// ------------------------------------------------------------------ texte

// Grille → texte « accords au-dessus des paroles », à coller dans WhatsApp,
// Discord ou une note. tx : accord tel qu'affiché (transposé, capo, Do Ré Mi) ;
// showChords false = paroles seules. Les accords alignés demandent une police à
// chasse fixe : le corps passe entre ``` (bloc de code de WhatsApp, Discord, Slack).
export function sheetText(sheet, { tx = (c) => c, showChords = true, title = '', artist = '', info = '' } = {}) {
    const out = [];
    const blank = () => { if (out.length && out[out.length - 1] !== '') out.push(''); };
    const sections = sheet.sections.filter((sec) => showChords || sec.lines.some((l) => l.comment || (!l.empty && !l.chordOnly)));
    for (const sec of sections) {
        blank();
        if (sec.label) out.push(`[${sec.label}]`);
        for (const line of sec.lines) {
            if (line.empty) { blank(); continue; }
            if (line.comment) { out.push(/^\(.*\)$/.test(line.comment) ? line.comment : `(${line.comment})`); continue; }
            if (line.tab) {
                if (showChords) out.push(...line.tab);
                continue;
            }
            if (line.chordOnly) {
                if (showChords) out.push(line.segments.filter((s) => s.chord).map((s) => tx(s.chord)).join('  '));
                continue;
            }
            if (!showChords || !line.segments.some((s) => s.chord)) {
                out.push(line.segments.map((s) => s.text).join('').trimEnd());
                continue;
            }
            // chaque accord au-dessus de sa syllabe ; s'il touche le précédent, il glisse d'un cran
            let chords = '';
            let words = '';
            for (const s of line.segments) {
                if (s.chord) {
                    const col = Math.max(words.length, chords.length ? chords.length + 1 : 0);
                    chords = chords.padEnd(col) + tx(s.chord);
                }
                words += s.text;
            }
            out.push(chords.trimEnd());
            if (words.trim()) out.push(words.trimEnd());
        }
    }
    while (out.length && out[out.length - 1] === '') out.pop();
    const head = [[title, artist].filter(Boolean).join(' — '), info].filter(Boolean);
    const body = out.join('\n');
    const block = showChords && (sheet.hasChords || sheet.hasTab) ? `\`\`\`\n${body}\n\`\`\`` : body;
    return [...head, ...(head.length ? [''] : []), block].join('\n');
}

// Tonalité d'un morceau, toujours celle qui SONNE (comme la tonalité saisie
// dans la fiche) : saisie, sinon {key:} de la grille, sinon déduite des accords
// écrits, sinon le 1er accord. Avec un capo, les accords écrits sont des formes :
// capo 2 + formes en Em → sonne en F#m.
// → { key: qui sonne, shape: des formes écrites, source: 'declared' | 'guessed' | 'first' | '' }
export function soundingKey(sheet, { songKey = '', capo = 0 } = {}) {
    const c = Number(capo || sheet.meta.capo || 0);
    const up = (k) => (k && c ? transposeKey(k, c) : k);
    const down = (k) => (k && c ? transposeKey(k, -c) : k);
    const declared = chordName(songKey) || chordName(sheet.meta.key);
    if (declared) return { key: declared, shape: down(declared), source: 'declared' };
    const guessed = guessKey(sheet)?.key;
    if (guessed) return { key: up(guessed), shape: guessed, source: 'guessed' };
    const first = sheet.chords[0];
    if (first) return { key: up(first), shape: first, source: 'first' };
    return { key: '', shape: '', source: '' };
}

// Grille prête à afficher sans réglage interactif (carnet imprimé) : mêmes
// règles que la fiche (soundingKey) ; accords transposés de `steps` avec la
// bonne orthographe.
export function sheetView(source, { songKey = '', capo = 0, steps = 0, latin = null } = {}) {
    const sheet = parseSheet(source);
    const capoValue = Number(capo || sheet.meta.capo || 0);
    const k = soundingKey(sheet, { songKey, capo: capoValue });
    const flats = preferFlats({ key: k.shape, steps, chords: sheet.chords }); // formes écrites
    const latinOn = latin ?? sheet.latin; // préférence (Do Ré Mi / C D E), sinon l'écriture de la grille
    const name = (c) => (latinOn ? latinChord(c) : c);
    // raw : forme à jouer (guitare), sound : accord qui sonne (piano, basse, ukulélé),
    // en C D E pour trouver les doigtés ; tx : le nom à afficher
    const raw = (c) => (steps ? transposeChord(c, steps, flats) : c);
    const soundFlats = preferFlats({ key: k.shape, steps: steps + capoValue, chords: sheet.chords });
    const sound = (c) => (steps + capoValue ? transposeChord(c, steps + capoValue, soundFlats) : c);
    const tx = (c) => name(raw(c));
    const key = k.key ? name(steps ? transposeKey(k.key, steps) : k.key) : '';
    const lineCount = sheet.sections.reduce((t, sec) => t + sec.lines.length + 1, 0);
    return { sheet, tx, raw, sound, name, key, capo: capoValue, lineCount };
}

// ------------------------------------------------------------------ recherche

// Lignes chantées d'une grille, en texte seul (sans accords, tablature,
// sections ni commentaires) : pour chercher un morceau par ses paroles.
export function lyricLines(source) {
    if (!source?.trim()) return [];
    const out = [];
    for (const sec of parseSheet(source).sections) {
        for (const ln of sec.lines) {
            if (ln.empty || ln.comment || ln.chordOnly) continue;
            const text = ln.segments.map((s) => s.text).join('').replace(/\s+/g, ' ').trim();
            if (text) out.push(text);
        }
    }
    return out;
}

// Texte replié pour chercher : minuscules, sans accents, ponctuation et
// apostrophes = espace, espaces fusionnés (« Tu sais, je n’ai » → « tu sais je n ai »).
// map[i] : position, dans le texte d'origine, du i-ème caractère replié.
function foldText(text) {
    let out = '';
    const map = [];
    for (let i = 0; i < text.length; i += 1) {
        let c = text[i].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (!c) continue;
        if (!/[\p{L}\p{N}]/u.test(c)) c = ' ';
        if (c === ' ' && (!out || out.endsWith(' '))) continue;
        out += c;
        map.push(i);
    }
    return { out, map };
}

// Passage des paroles qui contient `query` (casse, accents, ponctuation
// ignorés ; peut chevaucher deux lignes, jointes par « / »). → { before,
// match, after } prêt à surligner, raccourci autour du passage, ou null.
export function lyricsMatch(lines, query, { width = 80 } = {}) {
    const q = foldText(query || '').out.trim();
    if (q.length < 3 || !lines?.length) return null;
    const raw = lines.join(' / ');
    const { out, map } = foldText(raw);
    const at = out.indexOf(q);
    if (at < 0) return null;
    const rawStart = map[at];
    const rawEnd = map[at + q.length - 1] + 1;
    // lignes où commence et finit le passage
    const starts = [];
    let o = 0;
    for (const l of lines) { starts.push(o); o += l.length + 3; }
    const lineOf = (pos) => { let k = 0; while (k + 1 < starts.length && starts[k + 1] <= pos) k += 1; return k; };
    const a = lineOf(rawStart);
    const z = lineOf(rawEnd - 1);
    const text = raw.slice(starts[a], starts[z] + lines[z].length);
    const pos = rawStart - starts[a];
    const len = rawEnd - rawStart;
    let from = 0;
    let to = text.length;
    if (text.length > width) {
        from = Math.max(0, Math.min(pos - Math.round(Math.max(0, width - len) / 3), text.length - width));
        to = Math.max(Math.min(text.length, from + width), pos + len);
    }
    return {
        before: (from > 0 ? '…' : '') + text.slice(from, pos),
        match: text.slice(pos, pos + len),
        after: text.slice(pos + len, to) + (to < text.length ? '…' : ''),
    };
}
