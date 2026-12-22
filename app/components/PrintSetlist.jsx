'use client';

// Setlist à imprimer : grosses lettres noires sur blanc, lisibles posées au sol
// de la scène. Rendue dans un portail .print-root (seul élément imprimé), puis
// la boîte d'impression du navigateur s'ouvre.

import PrintPortal from '@/app/components/PrintPortal';
import { fmt, songClock } from '@/lib/setlist';
import { useKeyName } from '@/lib/repertoire';

export default function PrintSetlist({ concertName, date, groupName, startTime, durationMinutes, items, auto = true, onDone }) {
    const keyName = useKeyName();
    const total = items.reduce((t, it) => t + (it.song.duration_seconds || 0), 0);
    const clock = songClock(startTime, items.map((it) => it.song)); // heure prévue de chaque morceau
    // plus il y a de morceaux, plus on resserre (une seule page A4)
    const big = items.length <= 10 ? 30 : items.length <= 15 ? 24 : 19;

    return (
        <PrintPortal auto={auto} onDone={onDone}>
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
                                {it.key && <span className="print-key">{keyName(it.key)}</span>}
                                {it.rep?.bpm ? <span>{it.rep.bpm}</span> : null}
                                {it.rep?.capo ? <span>capo {it.rep.capo}</span> : null}
                                <span>{fmt(it.song.duration_seconds)}</span>
                                {clock.starts[i] && <span className="print-clock">{clock.starts[i]}</span>}
                            </span>
                        </li>
                    ))}
                </ol>
                <footer className="print-foot">
                    {items.length} morceau{items.length > 1 ? 'x' : ''} · {fmt(total)}{durationMinutes ? ` / ${durationMinutes}:00` : ''}{clock.end ? ` · fin vers ${clock.end}` : ''}
                    <span>Mecazic</span>
                </footer>
            </div>
        </PrintPortal>
    );
}
