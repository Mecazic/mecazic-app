'use client';

// Setlist à imprimer : grosses lettres noires sur blanc, lisibles posées au sol
// de la scène. Rendue dans un portail .print-root (seul élément imprimé), puis
// la boîte d'impression du navigateur s'ouvre.

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fmt } from '@/lib/setlist';

export default function PrintSetlist({ concertName, date, groupName, startTime, durationMinutes, items, auto = true, onDone }) {
    // ref : l'impression ne doit partir qu'une fois, même si le parent se re-rend
    const [mounted, setMounted] = useState(false);
    useEffect(() => setMounted(true), []);
    const doneRef = useRef(onDone);
    doneRef.current = onDone;
    useEffect(() => {
        if (!auto || !mounted) return undefined;
        const done = () => doneRef.current?.();
        window.addEventListener('afterprint', done, { once: true });
        // laisse le temps au portail d'être peint avant d'ouvrir l'impression
        const t = setTimeout(() => window.print(), 60);
        return () => { clearTimeout(t); window.removeEventListener('afterprint', done); };
    }, [auto, mounted]);

    const total = items.reduce((t, it) => t + (it.song.duration_seconds || 0), 0);
    // plus il y a de morceaux, plus on resserre (une seule page A4)
    const big = items.length <= 10 ? 30 : items.length <= 15 ? 24 : 19;

    if (!mounted) return null; // portail seulement côté navigateur (pas d'écart d'hydratation)
    return createPortal(
        <div className="print-root" aria-hidden={auto ? 'true' : undefined}>
            <div className="print-sheet">
                <header className="print-head">
                    <div className="print-group">{groupName}</div>
                    <div className="print-meta">
                        {[concertName, date, startTime && startTime.slice(0, 5), durationMinutes && `${durationMinutes} min`].filter(Boolean).join('  ·  ')}
                    </div>
                </header>
                <ol className="print-list" style={{ fontSize: `${big}pt` }}>
                    {items.map((it, i) => (
                        <li key={it.song.id ?? i} className="print-item">
                            <span className="print-num">{i + 1}</span>
                            <span className="print-main">
                                <span className="print-title">{it.song.title}</span>
                                {(it.song.assignments || it.song.notes) && (
                                    <span className="print-sub">{[it.song.assignments, it.song.notes].filter(Boolean).join(' — ')}</span>
                                )}
                            </span>
                            <span className="print-side">
                                {it.key && <span className="print-key">{it.key}</span>}
                                {it.rep?.bpm ? <span>{it.rep.bpm}</span> : null}
                                {it.rep?.capo ? <span>capo {it.rep.capo}</span> : null}
                                <span>{fmt(it.song.duration_seconds)}</span>
                            </span>
                        </li>
                    ))}
                </ol>
                <footer className="print-foot">
                    {items.length} morceau{items.length > 1 ? 'x' : ''} · {fmt(total)}{durationMinutes ? ` / ${durationMinutes}:00` : ''}
                    <span>Mecazic</span>
                </footer>
            </div>
        </div>,
        document.body
    );
}
