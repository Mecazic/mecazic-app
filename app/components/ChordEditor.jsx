'use client';

// Éditeur de grille : texte à gauche, aperçu en direct à droite.
// - coller depuis Ultimate Guitar (accords au-dessus des paroles) → converti
//   automatiquement en accords « en ligne » ([Am]paroles)
// - boutons pour insérer les sections (Couplet, Refrain…)
// - récupération des paroles en un clic

import { useRef, useState } from 'react';
import { Wand2, Download, Loader2, HelpCircle, Check } from 'lucide-react';
import ChordSheet from '@/app/components/ChordSheet';
import { looksLikeChordsOverLyrics, chordsOverLyricsToChordPro } from '@/lib/chords';
import { cn } from '@/lib/utils';

const SECTIONS = ['Intro', 'Couplet', 'Pré-refrain', 'Refrain', 'Pont', 'Solo', 'Outro'];

export default function ChordEditor({ value, onChange, onFetchLyrics, songKey, capo }) {
    const ref = useRef(null);
    const [notice, setNotice] = useState('');
    const [fetching, setFetching] = useState(false);
    const [showHelp, setShowHelp] = useState(false);
    const canConvert = looksLikeChordsOverLyrics(value);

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

    const convertAll = () => {
        onChange(chordsOverLyricsToChordPro(value));
        flash('Accords convertis.');
    };

    const fetchLyrics = async () => {
        if (!onFetchLyrics) return;
        setFetching(true);
        try {
            const res = await onFetchLyrics();
            if (res?.lyrics) {
                onChange(value.trim() ? `${value.trim()}\n\n${res.lyrics}` : res.lyrics);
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

            {showHelp && (
                <div className="grid gap-3 rounded-xl border border-white/10 bg-black/25 p-4 text-xs leading-relaxed text-muted-foreground animate-in fade-in slide-in-from-top-1 duration-200 sm:grid-cols-2">
                    <div>
                        <div className="mb-1 font-semibold text-cream">Le plus simple</div>
                        Copie la grille sur Ultimate Guitar (accords au-dessus des paroles) et colle-la ici : elle est convertie toute seule.
                    </div>
                    <div>
                        <div className="mb-1 font-semibold text-cream">À la main</div>
                        Accord entre crochets juste avant la syllabe :{' '}
                        <code className="rounded bg-white/[0.06] px-1 font-mono text-cream"><span className="text-signal">[Am]</span>Zom<span className="text-signal">[C]</span>bie</code>.
                        Une section : <code className="rounded bg-white/[0.06] px-1 font-mono text-cream">[Refrain]</code> seul sur sa ligne.
                    </div>
                </div>
            )}

            <div className="grid min-h-0 gap-3 lg:grid-cols-2">
                <textarea
                    ref={ref}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    onPaste={onPaste}
                    spellCheck={false}
                    rows={18}
                    placeholder={'[Couplet]\n[Am]Another head hangs [C]lowly\n[G]Child is slowly [F]taken\n\n…ou colle directement une grille d\'Ultimate Guitar'}
                    className="min-h-[320px] w-full resize-y rounded-xl border border-white/10 bg-black/30 p-4 font-mono text-[13px] leading-relaxed text-cream outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground/60 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40"
                    aria-label="Paroles et accords"
                />
                <div className="hidden min-h-0 flex-col gap-1.5 lg:flex">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Aperçu</span>
                    <div className="max-h-[440px] min-h-[300px] overflow-y-auto rounded-xl border border-white/10 bg-black/20 p-4">
                        {value.trim() ? (
                            <ChordSheet source={value} songKey={songKey} capo={capo} compact />
                        ) : (
                            <p className="text-sm italic text-muted-foreground">L&apos;aperçu s&apos;affiche ici pendant que tu écris.</p>
                        )}
                    </div>
                </div>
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
