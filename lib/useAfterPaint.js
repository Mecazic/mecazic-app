'use client';

import { startTransition, useEffect, useState } from 'react';

// false au premier rendu, true juste après la première image affichée.
// Sert à ouvrir une fenêtre tout de suite (son animation démarre) et à n'y
// dessiner le contenu lourd (longue grille) qu'ensuite, sans bloquer.
export function useAfterPaint() {
    const [ready, setReady] = useState(false);
    useEffect(() => {
        let second = 0;
        const first = requestAnimationFrame(() => {
            second = requestAnimationFrame(() => startTransition(() => setReady(true)));
        });
        return () => {
            cancelAnimationFrame(first);
            cancelAnimationFrame(second);
        };
    }, []);
    return ready;
}
