'use client';

// Diagramme d'accord guitare (SVG) : cordes verticales, grave à gauche.

import { guitarShape } from '@/lib/chordShapes';

export default function ChordDiagram({ name }) {
    const shape = guitarShape(name);
    const sx = 10; // écart entre cordes
    const sy = 13; // hauteur d'une case
    const left = 14;
    const top = 16;
    const rows = 5;
    const width = left + sx * 5 + 8;
    const height = top + sy * rows + 6;

    return (
        <figure className="flex w-[74px] shrink-0 flex-col items-center gap-1">
            <figcaption className="font-mono text-xs font-semibold text-signal">{name}</figcaption>
            {shape ? (
                <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Doigté de ${name}`}>
                    {/* sillet ou numéro de case */}
                    {shape.base === 1 ? (
                        <rect x={left - 1} y={top - 3} width={sx * 5 + 2} height={3} rx={1} fill="var(--cream)" opacity="0.85" />
                    ) : (
                        <text x={left - 5} y={top + sy * 0.7} textAnchor="end" fontSize="9" fill="var(--muted-foreground)" fontFamily="var(--font-mono)">
                            {shape.base}
                        </text>
                    )}
                    {/* cases */}
                    {Array.from({ length: rows + 1 }, (_, i) => (
                        <line key={`f${i}`} x1={left} x2={left + sx * 5} y1={top + i * sy} y2={top + i * sy} stroke="rgba(236,231,222,0.22)" strokeWidth="1" />
                    ))}
                    {/* cordes */}
                    {Array.from({ length: 6 }, (_, i) => (
                        <line key={`s${i}`} x1={left + i * sx} x2={left + i * sx} y1={top} y2={top + rows * sy} stroke="rgba(236,231,222,0.4)" strokeWidth="1" />
                    ))}
                    {/* à vide / non jouée */}
                    {shape.frets.map((f, i) => (f <= 0 ? (
                        <text key={`o${i}`} x={left + i * sx} y={top - 6} textAnchor="middle" fontSize="8" fill={f < 0 ? 'var(--muted-foreground)' : 'var(--cream)'} fontFamily="var(--font-mono)">
                            {f < 0 ? '×' : '○'}
                        </text>
                    ) : null))}
                    {/* barré */}
                    {shape.barre && (
                        <rect
                            x={left + shape.barre.from * sx - 4}
                            y={top + (shape.barre.fret - shape.base + 0.5) * sy - 4}
                            width={(shape.barre.to - shape.barre.from) * sx + 8}
                            height={8}
                            rx={4}
                            fill="var(--signal)"
                        />
                    )}
                    {/* doigts */}
                    {shape.frets.map((f, i) => (f > 0 && !(shape.barre && f === shape.barre.fret && i >= shape.barre.from && i <= shape.barre.to) ? (
                        <circle key={`d${i}`} cx={left + i * sx} cy={top + (f - shape.base + 0.5) * sy} r={4} fill="var(--signal)" />
                    ) : null))}
                </svg>
            ) : (
                <div className="flex h-[87px] items-center px-1 text-center text-[10px] leading-tight text-muted-foreground">
                    doigté non disponible
                </div>
            )}
        </figure>
    );
}
