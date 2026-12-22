'use client';

// Impression d'un contenu choisi : rendu dans un portail .print-root (seul
// élément imprimé, cf. globals.css), puis la boîte d'impression s'ouvre.
// onDone est appelé quand elle se ferme.

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export default function PrintPortal({ children, auto = true, onDone }) {
    const [mounted, setMounted] = useState(false);
    useEffect(() => setMounted(true), []);
    // ref : l'impression ne part qu'une fois, même si le parent se re-rend
    const doneRef = useRef(onDone);
    useEffect(() => { doneRef.current = onDone; }, [onDone]);

    useEffect(() => {
        if (!auto || !mounted) return undefined;
        const done = () => doneRef.current?.();
        window.addEventListener('afterprint', done, { once: true });
        // laisse le portail se peindre (et les polices se charger) avant d'imprimer
        let cancelled = false;
        const t = setTimeout(async () => {
            try { await document.fonts?.ready; } catch { /* rien */ }
            if (!cancelled) window.print();
        }, 60);
        return () => { cancelled = true; clearTimeout(t); window.removeEventListener('afterprint', done); };
    }, [auto, mounted]);

    if (!mounted) return null;
    return createPortal(
        <div className="print-root" aria-hidden={auto ? 'true' : undefined}>{children}</div>,
        document.body
    );
}
