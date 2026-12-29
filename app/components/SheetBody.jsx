'use client';

// Corps d'une grille (sections, accords posés sur les syllabes, refrains
// marqués) : partagé par la fiche (ChordSheet) et le carnet imprimé
// (PrintSongbook), pour que l'impression soit exactement la grille affichée.
//
// - tx(accord) : accord tel qu'il doit s'afficher (transposé / forme capo)
// - lineIndex : Map ligne → numéro de ligne chantée (paroles synchronisées),
//   posé en data-li ; facultatif

import { cn } from '@/lib/utils';
import { wordsOf, sectionKind } from '@/lib/chords';

// Chaque partie a sa teinte ; seul le refrain (ambre) doit ressortir de loin.
const KIND = {
    chorus: { box: 'border-signal/60 bg-signal/[0.045]', text: 'text-signal', dot: 'bg-signal' },
    verse: { box: 'border-[#8299B0]/40 bg-[#8299B0]/[0.045]', text: 'text-[#9DB0C3]', dot: 'bg-[#8299B0]' },
    pre: { box: 'border-[#8CAA8A]/40 bg-[#8CAA8A]/[0.045]', text: 'text-[#A3BDA1]', dot: 'bg-[#8CAA8A]' },
    bridge: { box: 'border-[#A08FC0]/45 bg-[#A08FC0]/[0.055]', text: 'text-[#B7A9D2]', dot: 'bg-[#A08FC0]' },
    other: { box: 'border-white/15 bg-white/[0.02]', text: 'text-muted-foreground', dot: 'bg-muted-foreground/60' },
};

export default function SheetBody({ sheet, tx = (c) => c, showChords = true, lineIndex = null, fontSize }) {
    const renderLine = (line, key) => {
        if (line.empty) return <div key={key} style={{ height: '0.75em' }} aria-hidden="true" />;
        if (line.comment) {
            return (
                <div key={key} className="my-[0.3em] text-[0.85em] italic text-muted-foreground">
                    {line.comment}
                </div>
            );
        }
        if (line.tab) {
            // tablature : chasse fixe, un seul défilement pour tout le bloc (colonnes alignées) ;
            // ce sont des cases, pas des accords : jamais transposée
            if (!showChords) return null;
            return (
                <pre
                    key={key}
                    tabIndex={0}
                    aria-label="Tablature"
                    title="Tablature (cases, non transposée)"
                    className="my-[0.4em] overflow-x-auto whitespace-pre rounded-md border border-white/[0.06] bg-white/[0.03] px-[0.6em] py-[0.45em] font-mono text-[0.78em] leading-[1.3] text-cream/85 outline-none focus-visible:ring-2 focus-visible:ring-signal/50 print:overflow-visible print:border-black/20 print:bg-transparent print:text-black"
                >
                    {line.tab.join('\n')}
                </pre>
            );
        }
        if (line.chordOnly) {
            if (!showChords) return null;
            return (
                <div key={key} className="mb-[0.45em] flex flex-wrap gap-x-[1.1em] gap-y-1 font-mono text-[0.9em] font-semibold text-signal">
                    {line.segments.filter((s) => s.chord).map((s, i) => <span key={i}>{tx(s.chord)}</span>)}
                </div>
            );
        }
        const hasChords = showChords && line.segments.some((s) => s.chord);
        // repère des paroles synchronisées ; la ligne chantée reçoit data-current
        const li = lineIndex?.get(line);
        const sung = '-mx-[0.35em] rounded-md px-[0.35em] transition-[background-color,box-shadow] duration-150 data-[current]:bg-white/[0.07] data-[current]:shadow-[inset_3px_0_0_var(--signal)]';
        if (!hasChords) {
            return (
                <div key={key} data-li={li} className={cn('mb-[0.2em] whitespace-pre-wrap leading-[1.45] text-cream/95', sung)}>
                    {line.segments.map((s) => s.text).join('')}
                </div>
            );
        }
        return (
            <div key={key} data-li={li} className={cn('mb-[0.35em] leading-[1.3]', sung)}>
                {wordsOf(line.segments).map((word, wi) => (!word.some((p) => p.chord) ? (
                    // mot sans accord : pas de place réservée au-dessus (sinon un trou
                    // apparaît quand la fin de la ligne passe dessous, sur téléphone)
                    <span key={wi} className="inline-block whitespace-pre align-bottom text-cream/95">{word.map((p) => p.text).join('') || ' '}</span>
                ) : (
                    <span key={wi} className="inline-flex items-end align-bottom">
                        {word.map((p, pi) => (
                            <span key={pi} className="inline-flex flex-col">
                                {/* marge seulement si l'accord est plus large que sa syllabe
                                    (sinon deux accords se colleraient ; ailleurs elle créerait un trou) */}
                                <span className={cn('h-[1.3em] whitespace-pre font-mono text-[0.86em] font-semibold leading-[1.5] text-signal', p.chord && p.text.length <= tx(p.chord).length && 'pr-[0.4em]')}>
                                    {p.chord ? tx(p.chord) : ' '}
                                </span>
                                <span className="whitespace-pre text-cream/95">{p.text || ' '}</span>
                            </span>
                        ))}
                    </span>
                )))}
            </div>
        );
    };

    return (
        <div style={{ fontSize }} className="select-text">
            {sheet.sections
                .map((sec, i) => [sec, i])
                // paroles seules : une section faite uniquement d'accords (intro, solo) disparaît
                .filter(([sec]) => showChords || sec.lines.some((l) => l.comment || (!l.empty && !l.chordOnly)))
                .map(([sec, i], si) => {
                const kind = KIND[sectionKind(sec)];
                return (
                <section
                    key={i}
                    data-sec={i} // repère pour la navigation par section
                    className={cn(
                        si > 0 && 'mt-[1.05em]',
                        kind && cn('rounded-r-lg border-l-2 py-[0.45em] pl-[0.85em] pr-2', kind.box)
                    )}
                >
                    {sec.label && (
                        <div className={cn(
                            'mb-[0.45em] flex items-center gap-2 text-[0.62em] font-semibold uppercase tracking-[0.16em]',
                            kind?.text
                        )}>
                            <span className={cn('h-1.5 w-1.5 rounded-full', kind?.dot)} />
                            {sec.label}
                        </div>
                    )}
                    {sec.lines.map((ln, li) => renderLine(ln, li))}
                </section>
                );
            })}
        </div>
    );
}
