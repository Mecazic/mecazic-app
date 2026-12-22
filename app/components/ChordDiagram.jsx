'use client';

// Diagrammes d'accords (SVG) : guitare ou ukulélé (cordes verticales, grave à
// gauche ; Sol aigu à gauche au ukulélé), piano (clavier de deux octaves) et
// basse (manche à plat, Mi en bas).

import { guitarShape, ukuleleShape, chordNotes, bassShape } from '@/lib/chordShapes';

// label : nom affiché (notation Do Ré Mi possible) ; name sert à trouver le doigté
export default function ChordDiagram({ name, label = name, instrument = 'guitar' }) {
    const uke = instrument === 'ukulele';
    const shape = uke ? ukuleleShape(name) : guitarShape(name);
    const n = uke ? 4 : 6; // cordes
    const sx = 10; // écart entre cordes
    const sy = 13; // hauteur d'une case
    const left = 14;
    const top = 16;
    const rows = 5;
    const width = left + sx * (n - 1) + 8;
    const height = top + sy * rows + 6;

    return (
        <figure className="flex w-[74px] shrink-0 flex-col items-center gap-1">
            <figcaption className="font-mono text-xs font-semibold text-signal">{label}</figcaption>
            {shape ? (
                <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Doigté ${uke ? 'ukulélé' : 'guitare'} de ${label}`}>
                    {/* sillet ou numéro de case */}
                    {shape.base === 1 ? (
                        <rect x={left - 1} y={top - 3} width={sx * (n - 1) + 2} height={3} rx={1} fill="var(--cream)" opacity="0.85" />
                    ) : (
                        <text x={left - 5} y={top + sy * 0.7} textAnchor="end" fontSize="9" fill="var(--muted-foreground)" fontFamily="var(--font-mono)">
                            {shape.base}
                        </text>
                    )}
                    {/* cases */}
                    {Array.from({ length: rows + 1 }, (_, i) => (
                        <line key={`f${i}`} x1={left} x2={left + sx * (n - 1)} y1={top + i * sy} y2={top + i * sy} stroke="rgba(236,231,222,0.22)" strokeWidth="1" />
                    ))}
                    {/* cordes */}
                    {Array.from({ length: n }, (_, i) => (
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

// ------------------------------------------------------------------ piano

const WHITE_IDX = { 0: 0, 2: 1, 4: 2, 5: 3, 7: 4, 9: 5, 11: 6 };
const BLACK_LEFT = { 1: 0, 3: 1, 6: 3, 8: 4, 10: 5 }; // touche blanche à gauche de la noire
const BASS = '#22D3EE';

// Clavier de 2 octaves : notes de l'accord en orange, basse d'un accord « slash » en cyan.
export function PianoDiagram({ name, label = name, noteName = (n) => n }) {
    const info = chordNotes(name);
    const w = 7;
    const h = 40;
    const bw = 4.6;
    const bh = 25;
    const width = w * 14;
    const on = new Set(info?.keys || []);
    const fillFor = (pos, base) => (info?.bass === pos ? BASS : on.has(pos) ? 'var(--signal)' : base);
    const whites = [];
    const blacks = [];
    for (let pos = 0; pos < 24; pos++) {
        const oct = Math.floor(pos / 12);
        const pc = pos % 12;
        if (pc in WHITE_IDX) {
            whites.push(<rect key={pos} x={(oct * 7 + WHITE_IDX[pc]) * w + 0.5} y={0.5} width={w - 1} height={h} rx={1.5} fill={fillFor(pos, 'rgba(236,231,222,0.9)')} stroke="rgba(0,0,0,0.55)" strokeWidth="1" />);
        } else {
            blacks.push(<rect key={pos} x={(oct * 7 + BLACK_LEFT[pc] + 1) * w - bw / 2} y={0.5} width={bw} height={bh} rx={1} fill={fillFor(pos, '#18181c')} stroke="rgba(0,0,0,0.7)" strokeWidth="0.8" />);
        }
    }
    return (
        <figure className="flex w-[108px] shrink-0 flex-col items-center gap-1">
            <figcaption className="font-mono text-xs font-semibold text-signal">{label}</figcaption>
            {info ? (
                <>
                    <svg width={width + 1} height={h + 1} viewBox={`0 0 ${width + 1} ${h + 1}`} role="img" aria-label={`Notes de ${label} : ${info.names.map(noteName).join(', ')}`}>
                        {whites}
                        {blacks}
                    </svg>
                    <span className="font-mono text-[10px] text-muted-foreground">
                        {info.names.map((n, i) => (
                            <span key={i} style={info.bass !== null && i === 0 ? { color: BASS } : undefined}>{i ? ' ' : ''}{noteName(n)}</span>
                        ))}
                    </span>
                </>
            ) : (
                <div className="flex h-[56px] items-center px-1 text-center text-[10px] leading-tight text-muted-foreground">
                    notes non disponibles
                </div>
            )}
        </figure>
    );
}

// ------------------------------------------------------------------ basse

// Manche de basse à plat (Sol en haut, Mi en bas, comme une tablature), cases
// 0 à 7 : note de basse en orange, quinte en cercle creux.
export function BassDiagram({ name, label = name, noteName = (n) => n }) {
    const info = bassShape(name);
    const frets = 7;
    const fw = 11; // largeur d'une case
    const sy = 8; // écart entre cordes
    const nut = 20; // x du sillet (à vide à gauche)
    const top = 5;
    const width = nut + frets * fw + 3;
    const height = top + sy * 3 + 12;
    const y = (string) => top + (3 - string) * sy;
    const x = (fret) => (fret === 0 ? nut - 7 : nut + (fret - 0.5) * fw);
    return (
        <figure className="flex w-[108px] shrink-0 flex-col items-center gap-1">
            <figcaption className="font-mono text-xs font-semibold text-signal">{label}</figcaption>
            {info ? (
                <>
                    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Basse : ${noteName(info.note)}${info.fifth ? `, quinte ${noteName(info.fifth)}` : ''}`}>
                        {['E', 'A', 'D', 'G'].map((s, i) => (
                            <text key={`n${s}`} x={2} y={y(i) + 2.5} fontSize="6.5" fill="var(--muted-foreground)" fontFamily="var(--font-mono)">{noteName(s)}</text>
                        ))}
                        <rect x={nut - 1.5} y={top - 1} width={2.5} height={sy * 3 + 2} rx={1} fill="var(--cream)" opacity="0.85" />
                        {Array.from({ length: frets }, (_, i) => (
                            <line key={`f${i}`} x1={nut + (i + 1) * fw} x2={nut + (i + 1) * fw} y1={top} y2={top + sy * 3} stroke="rgba(236,231,222,0.22)" strokeWidth="1" />
                        ))}
                        {[0, 1, 2, 3].map((i) => (
                            <line key={`s${i}`} x1={nut} x2={nut + frets * fw} y1={y(i)} y2={y(i)} stroke="rgba(236,231,222,0.4)" strokeWidth={1 + (3 - i) * 0.25} />
                        ))}
                        {/* repères de cases 3, 5, 7 */}
                        {[3, 5, 7].map((f) => (
                            <circle key={`m${f}`} cx={x(f)} cy={top + sy * 3 + 6} r={1.3} fill="rgba(236,231,222,0.3)" />
                        ))}
                        {info.dots.map((d) => (d.kind === 'root' ? (
                            <circle key={`${d.string}-${d.fret}`} cx={x(d.fret)} cy={y(d.string)} r={3.4} fill="var(--signal)" />
                        ) : (
                            <circle key={`${d.string}-${d.fret}`} cx={x(d.fret)} cy={y(d.string)} r={3} fill="none" stroke="var(--signal)" strokeWidth="1.2" opacity="0.75" />
                        )))}
                    </svg>
                    <span className="font-mono text-[10px] text-muted-foreground">
                        <span className="text-signal">{noteName(info.note)}</span>
                        {info.fifth ? ` · quinte ${noteName(info.fifth)}` : ' (basse)'}
                    </span>
                </>
            ) : (
                <div className="flex h-[56px] items-center px-1 text-center text-[10px] leading-tight text-muted-foreground">
                    note non disponible
                </div>
            )}
        </figure>
    );
}

// ------------------------------------------------------------------ rangée

// Diagrammes des accords d'un morceau pour un instrument (fiche imprimée, carnet).
// items : [{ name: accord en C D E, label: nom affiché }] ; noteName : notation des notes
export function DiagramStrip({ items, instrument = 'guitar', noteName = (n) => n }) {
    return items.map(({ name, label }) => (
        instrument === 'piano' ? <PianoDiagram key={name} name={name} label={label} noteName={noteName} />
            : instrument === 'bass' ? <BassDiagram key={name} name={name} label={label} noteName={noteName} />
                : <ChordDiagram key={name} name={name} label={label} instrument={instrument === 'ukulele' ? 'ukulele' : 'guitar'} />
    ));
}
