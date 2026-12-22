'use client';

// Éditeur de grille : texte à gauche, aperçu en direct à droite.
// - coller depuis Ultimate Guitar (accords au-dessus des paroles) → converti
//   automatiquement en accords « en ligne » ([Am]paroles)
// - boutons pour insérer les sections (Couplet, Refrain…)
// - récupération des paroles en un clic
// - palette d'accords : on clique dans les paroles, puis sur « Am » → [Am]
//   inséré au curseur (accords déjà utilisés + accords de la tonalité)

import { memo, useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Wand2, Download, Loader2, HelpCircle, Check, ListTree, Undo2 } from 'lucide-react';
import ChordSheet from '@/app/components/ChordSheet';
import { looksLikeChordsOverLyrics, chordsOverLyricsToChordPro, parseSheet, keyChords, sectionLabel, chordName, latinChord, soundingKey, structureLyrics } from '@/lib/chords';
import { readLocal } from '@/lib/repertoire';
import { cn } from '@/lib/utils';

const SECTIONS = ['Intro', 'Couplet', 'Pré-refrain', 'Refrain', 'Pont', 'Solo', 'Outro'];

// Aperçu à côté du texte : seulement sur grand écran (lg), inutile de le
// calculer ailleurs
const WIDE = '(min-width: 1024px)';
const subscribeWide = (cb) => {
    const mq = window.matchMedia(WIDE);
    mq.addEventListener('change', cb);
    return () => mq.removeEventListener('change', cb);
};
const useWide = () => useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => false);

// mémorisé + alimenté par une valeur différée : la frappe passe d'abord, l'aperçu
// (des milliers d'éléments sur une longue grille) suit juste après
const Preview = memo(function Preview({ source, songKey, capo }) {
    return <ChordSheet source={source} songKey={songKey} capo={capo} compact />;
});

export default function ChordEditor({ value, onChange, onFetchLyrics, songKey, capo }) {
    const ref = useRef(null);
    const [notice, setNotice] = useState('');
    const [fetching, setFetching] = useState(false);
    const [showHelp, setShowHelp] = useState(false);
    const canConvert = looksLikeChordsOverLyrics(value);
    // paroles brutes sans sections (collées, ou récupérées avant le rangement
    // automatique) : proposer de les ranger en Couplet / Refrain…
    const structured = useMemo(() => (value && !canConvert ? structureLyrics(value) : ''), [value, canConvert]);
    const canStructure = Boolean(structured) && structured !== value.replace(/\r\n?/g, '\n').trim();
    const [undo, setUndo] = useState(null); // { before, after } : « Défaire » tant que rien n'a bougé
    const wide = useWide();
    const previewSource = useDeferredValue(value);

    // ---- palette : accords de la grille (dans l'ordre), puis ceux de la tonalité
    const caret = useRef(null); // dernière position du curseur dans le texte
    const [custom, setCustom] = useState('');
    const palette = useMemo(() => {
        const sheet = parseSheet(value || '');
        const used = [...new Set(sheet.chords.filter((c) => !/^N\.?C\.?$/.test(c)))];
        // même tonalité de référence que la fiche : saisie, {key:}, déduite, sinon 1er accord
        // on écrit des formes : avec un capo, la tonalité des formes (F#m capo 2 → Em)
        const key = soundingKey(sheet, { songKey, capo }).shape || used[0] || '';
        // rien pour se repérer : les accords ouverts les plus joués
        const base = key ? keyChords(key) : ['C', 'G', 'D', 'A', 'E', 'Am', 'Em', 'Dm', 'F'];
        const fromKey = base.filter((c) => !used.includes(c));
        // grille écrite en Do Ré Mi (ou vide, avec la notation française choisie) :
        // la palette propose et insère « Lam », « Fa »…
        const latin = sheet.latin || (!used.length && readLocal('sheet:latin', null) === true);
        return { used: used.slice(0, 16), fromKey, key, latin };
    }, [value, songKey, capo]);

    const nameOf = (c) => (palette.latin ? latinChord(c) : c);
    const rememberCaret = (e) => { caret.current = e.currentTarget.selectionStart; };
    const insertChord = (chord) => {
        const el = ref.current;
        if (!el) return;
        let pos = Math.min(caret.current ?? value.length, value.length);
        let token = `[${chord}]`;
        const lineStart = value.lastIndexOf('\n', pos - 1) + 1;
        const lineEndRaw = value.indexOf('\n', pos);
        const lineEnd = lineEndRaw === -1 ? value.length : lineEndRaw;
        const line = value.slice(lineStart, lineEnd);
        if (sectionLabel(line) || /^\s*\{.*\}\s*$/.test(line)) {
            // ligne de section ([Refrain]) ou directive : l'accord ouvre la ligne suivante
            if (lineEndRaw === -1) { pos = value.length; token = `\n${token}`; } else pos = lineEnd + 1;
        } else {
            // curseur à l'intérieur d'un [accord] : on insère juste après
            const open = value.lastIndexOf('[', pos - 1);
            const close = value.lastIndexOf(']', pos - 1);
            const nextClose = value.indexOf(']', pos);
            if (open >= lineStart && open > close && nextClose !== -1 && nextClose < lineEnd) pos = nextClose + 1;
        }
        el.focus({ preventScroll: true });
        el.setSelectionRange(pos, pos);
        // insertText garde l'annulation (Ctrl+Z) du navigateur ; sinon, repli
        const ok = typeof document.execCommand === 'function' && document.execCommand('insertText', false, token);
        if (!ok) {
            onChange(value.slice(0, pos) + token + value.slice(pos));
            requestAnimationFrame(() => el.setSelectionRange(pos + token.length, pos + token.length));
        }
        caret.current = pos + token.length;
    };
    const addCustom = () => {
        const c = custom.trim();
        if (!c) return;
        const name = chordName(c);
        if (!name) { flash(`« ${c} » n'est pas un accord reconnu (ex. Am, F#m7, G/B ou Lam, Fa#m7, Sol/Si).`); return; }
        insertChord(nameOf(name));
        setCustom('');
    };

    const flash = (msg) => {
        setNotice(msg);
        setTimeout(() => setNotice((m) => (m === msg ? '' : m)), 3500);
    };

    const insertAtLineStart = (text) => {
        const el = ref.current;
        if (!el) return;
        const pos = el.selectionStart ?? value.length;
        const lineStart = value.lastIndexOf('\n', pos - 1) + 1;
        const before = value.slice(0, lineStart);
        const after = value.slice(lineStart);
        const glue = before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : '';
        const insert = `${glue}${text}\n`;
        const next = before + insert + after;
        onChange(next);
        requestAnimationFrame(() => {
            el.focus();
            const c = (before + insert).length;
            el.setSelectionRange(c, c);
        });
    };

    const onPaste = (e) => {
        const pasted = e.clipboardData?.getData('text/plain');
        if (!pasted || !looksLikeChordsOverLyrics(pasted)) return;
        e.preventDefault();
        const converted = chordsOverLyricsToChordPro(pasted);
        const el = e.currentTarget;
        const start = el.selectionStart ?? value.length;
        const end = el.selectionEnd ?? value.length;
        const next = value.slice(0, start) + converted + value.slice(end);
        onChange(next);
        flash('Format Ultimate Guitar détecté : accords convertis.');
        requestAnimationFrame(() => {
            const c = start + converted.length;
            el.setSelectionRange(c, c);
        });
    };

    const structureAll = () => {
        setUndo({ before: value, after: structured });
        onChange(structured);
        flash('Paroles rangées en sections : vérifie l\'aperçu, corrige si besoin.');
    };

    const convertAll = () => {
        onChange(chordsOverLyricsToChordPro(value));
        flash('Accords convertis.');
    };

    // texte à jour à l'arrivée des paroles (ce qui a été tapé pendant la recherche est gardé)
    const latest = useRef(value);
    useEffect(() => { latest.current = value; }, [value]);
    const fetchLyrics = async () => {
        if (!onFetchLyrics) return;
        setFetching(true);
        try {
            const res = await onFetchLyrics();
            if (res?.lyrics) {
                const now = latest.current;
                onChange(now.trim() ? `${now.trim()}\n\n${res.lyrics}` : res.lyrics);
                flash(`Paroles trouvées (${res.source}).`);
            } else {
                flash('Aucune parole trouvée pour ce titre. Tu peux les coller à la main.');
            }
        } catch {
            flash('Recherche impossible pour le moment (connexion ?).');
        } finally {
            setFetching(false);
        }
    };

    const chip = 'h-7 rounded-md border border-white/10 bg-white/[0.04] px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-cream';

    return (
        <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Insérer</span>
                {SECTIONS.map((s) => (
                    <button key={s} type="button" className={chip} onClick={() => insertAtLineStart(`[${s}]`)}>
                        {s}
                    </button>
                ))}
                <div className="ml-auto flex flex-wrap items-center gap-1.5">
                    {canConvert && (
                        <button type="button" className={cn(chip, 'border-signal/40 text-signal hover:text-signal')} onClick={convertAll}>
                            <Wand2 className="mr-1 inline h-3 w-3" />
                            Convertir les accords
                        </button>
                    )}
                    {canStructure && (
                        <button type="button" className={cn(chip, 'border-signal/40 text-signal hover:text-signal')} onClick={structureAll} title="Repère les refrains qui reviennent, les couplets, le pont…">
                            <ListTree className="mr-1 inline h-3 w-3" />
                            Ranger en sections
                        </button>
                    )}
                    {undo && undo.after === value && (
                        <button type="button" className={chip} onClick={() => { onChange(undo.before); setUndo(null); }}>
                            <Undo2 className="mr-1 inline h-3 w-3" />
                            Défaire
                        </button>
                    )}
                    {onFetchLyrics && (
                        <button type="button" className={chip} onClick={fetchLyrics} disabled={fetching}>
                            {fetching ? <Loader2 className="mr-1 inline h-3 w-3 animate-spin" /> : <Download className="mr-1 inline h-3 w-3" />}
                            {fetching ? 'Recherche…' : 'Récupérer les paroles'}
                        </button>
                    )}
                    <button type="button" className={chip} onClick={() => setShowHelp((h) => !h)} aria-expanded={showHelp}>
                        <HelpCircle className="mr-1 inline h-3 w-3" />
                        Aide
                    </button>
                </div>
            </div>

            {/* Palette : mousedown annulé → le texte garde le focus et le curseur */}
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Insérer un accord au curseur">
                <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground" title="Clique dans les paroles, puis sur un accord : il est posé à cet endroit">
                    Accords
                </span>
                {palette.used.map((c) => (
                    <button key={`u-${c}`} type="button" className={cn(chip, 'font-mono text-signal hover:text-signal')} onMouseDown={(e) => e.preventDefault()} onClick={() => insertChord(nameOf(c))} aria-label={`Insérer ${nameOf(c)}`}>
                        {nameOf(c)}
                    </button>
                ))}
                {palette.fromKey.length > 0 && (
                    <>
                        {palette.used.length > 0 && <span className="mx-0.5 h-4 w-px bg-white/10" aria-hidden="true" />}
                        {palette.fromKey.map((c) => (
                            <button key={`k-${c}`} type="button" className={cn(chip, 'font-mono')} onMouseDown={(e) => e.preventDefault()} onClick={() => insertChord(nameOf(c))} aria-label={`Insérer ${nameOf(c)}`} title={palette.key ? `Accord de la tonalité (${nameOf(palette.key)})` : 'Accord courant'}>
                                {nameOf(c)}
                            </button>
                        ))}
                    </>
                )}
                <input
                    value={custom}
                    onChange={(e) => setCustom(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } }}
                    placeholder="Autre…"
                    aria-label="Autre accord à insérer (Entrée)"
                    spellCheck={false}
                    autoCapitalize="off"
                    className="h-7 w-20 rounded-md border border-white/10 bg-white/[0.04] px-2 font-mono text-[11px] text-cream outline-none placeholder:font-sans placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
                />
            </div>

            {showHelp && (
                <div className="grid gap-3 rounded-xl border border-white/10 bg-black/25 p-4 text-xs leading-relaxed text-muted-foreground animate-in fade-in slide-in-from-top-1 duration-200 sm:grid-cols-2">
                    <div>
                        <div className="mb-1 font-semibold text-cream">Le plus simple</div>
                        Copie la grille sur Ultimate Guitar (accords au-dessus des paroles) et colle-la ici : elle est convertie toute seule.
                    </div>
                    <div>
                        <div className="mb-1 font-semibold text-cream">À la main</div>
                        Clique dans les paroles juste avant la syllabe, puis sur un accord de la palette. Ou tape-le entre crochets :{' '}
                        <code className="rounded bg-white/[0.06] px-1 font-mono text-cream"><span className="text-signal">[Am]</span>Zom<span className="text-signal">[C]</span>bie</code>.
                        En notation française, ça marche aussi : <code className="rounded bg-white/[0.06] px-1 font-mono text-cream"><span className="text-signal">[Lam]</span></code>.
                        Une section : <code className="rounded bg-white/[0.06] px-1 font-mono text-cream">[Refrain]</code> seul sur sa ligne.
                        Les lignes de tablature (<code className="rounded bg-white/[0.06] px-1 font-mono text-cream">e|--0--3--|</code>) restent alignées.
                    </div>
                </div>
            )}

            <div className="grid min-h-0 gap-3 lg:grid-cols-2">
                <textarea
                    ref={ref}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    onSelect={rememberCaret}
                    onPaste={onPaste}
                    spellCheck={false}
                    rows={18}
                    placeholder={'[Couplet]\n[Am]Another head hangs [C]lowly\n[G]Child is slowly [F]taken\n\n…ou colle directement une grille d\'Ultimate Guitar'}
                    className="min-h-[320px] w-full resize-y rounded-xl border border-white/10 bg-black/30 p-4 font-mono text-[13px] leading-relaxed text-cream outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground/60 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40"
                    aria-label="Paroles et accords"
                />
                {wide && <div className="flex min-h-0 flex-col gap-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Aperçu</span>
                    <div className={cn('max-h-[440px] min-h-[300px] overflow-y-auto rounded-xl border border-white/10 bg-black/20 p-4 transition-opacity duration-150', previewSource !== value && 'opacity-80')}>
                        {previewSource.trim() ? (
                            <Preview source={previewSource} songKey={songKey} capo={capo} />
                        ) : (
                            <p className="text-sm italic text-muted-foreground">L&apos;aperçu s&apos;affiche ici pendant que tu écris.</p>
                        )}
                    </div>
                </div>}
            </div>

            <div aria-live="polite" className="min-h-[1.25rem]">
                {notice && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-chart-3 animate-in fade-in duration-200">
                        <Check className="h-3.5 w-3.5" />
                        {notice}
                    </span>
                )}
            </div>
        </div>
    );
}
