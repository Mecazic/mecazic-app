// Données à jour sans recharger : quand on revient sur l'onglet (ou que le
// téléphone se rallume), et doucement tant que la page reste affichée. En
// répét', la grille corrigée par un membre arrive chez les autres.

import { useEffect, useRef, useState } from 'react';

// Nouvelles lignes → on garde les anciens objets quand rien n'a changé : pas de
// re-rendu inutile, pas de fiche ou de formulaire remis à zéro.
export function keepSame(prev, next) {
    if (prev === next) return prev;
    if (Array.isArray(prev) && Array.isArray(next)) {
        const byId = new Map(prev.filter((x) => x && x.id != null).map((x) => [x.id, x]));
        let same = prev.length === next.length;
        const out = next.map((x, i) => {
            const old = x && x.id != null ? byId.get(x.id) : prev[i];
            const kept = old !== undefined && JSON.stringify(old) === JSON.stringify(x) ? old : x;
            if (kept !== prev[i]) same = false;
            return kept;
        });
        return same ? prev : out;
    }
    if (prev && next && typeof prev === 'object' && typeof next === 'object' && JSON.stringify(prev) === JSON.stringify(next)) return prev;
    return next;
}

// Première ligne arrivée ou modifiée d'ailleurs (pour la mettre en évidence)
export function firstChanged(prev, next) {
    if (!prev?.length) return null;
    const before = new Map(prev.map((x) => [x.id, JSON.stringify(x)]));
    return (next || []).find((x) => before.get(x.id) !== JSON.stringify(x)) || null;
}

// refresh() rappelé au retour sur la page (au plus toutes les `minGap` ms) et
// toutes les `every` ms tant qu'elle reste visible ; rien hors ligne.
export function useRefreshOnReturn(refresh, { enabled = true, minGap = 20000, every = 120000 } = {}) {
    const fn = useRef(refresh);
    useEffect(() => { fn.current = refresh; });
    useEffect(() => {
        if (!enabled) return undefined;
        let last = Date.now();
        const run = (force) => {
            if (document.visibilityState !== 'visible' || navigator.onLine === false) return;
            if (!force && Date.now() - last < minGap) return;
            last = Date.now();
            fn.current();
        };
        const onReturn = () => run(false);
        document.addEventListener('visibilitychange', onReturn);
        window.addEventListener('focus', onReturn);
        window.addEventListener('online', onReturn);
        const timer = every ? setInterval(() => { if (Date.now() - last >= every) run(true); }, 15000) : null;
        return () => {
            document.removeEventListener('visibilitychange', onReturn);
            window.removeEventListener('focus', onReturn);
            window.removeEventListener('online', onReturn);
            if (timer) clearInterval(timer);
        };
    }, [enabled, minGap, every]);
}

// Heure courante, rafraîchie toutes les 30 s : une répét' passe à « Fini » sans recharger
export function useNow(every = 30000) {
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        const t = setInterval(() => setNow(new Date()), every);
        return () => clearInterval(t);
    }, [every]);
    return now;
}

// { clé → liste } : chaque liste inchangée garde son objet, la table aussi si rien n'a bougé
export function keepSameMap(prev, next) {
    if (!prev || !next) return next;
    const keys = Object.keys(next);
    let same = keys.length === Object.keys(prev).length;
    const out = {};
    for (const k of keys) {
        out[k] = keepSame(prev[k], next[k]);
        if (out[k] !== prev[k]) same = false;
    }
    return same ? prev : out;
}
