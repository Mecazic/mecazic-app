import { useCallback, useLayoutEffect, useRef, useState } from 'react';

// Petites animations impératives, sans dépendance.

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Défilement doux, ou instantané si l'utilisateur réduit les animations
export const smoothScroll = () => (reduced() ? 'auto' : 'smooth');

/**
 * Sortie en douceur d'une ligne avant sa suppression : fondu, léger glissement
 * et repli de la hauteur (la suite de la liste remonte au lieu de sauter).
 * Résout avec une fonction `restore()` à appeler si la suppression échoue.
 */
export function collapseOut(el, { duration = 240 } = {}) {
    if (!el || reduced()) return Promise.resolve(() => {});
    const prev = el.getAttribute('style');
    const { height } = el.getBoundingClientRect();
    Object.assign(el.style, { height: `${height}px`, overflow: 'hidden', boxSizing: 'border-box', pointerEvents: 'none' });
    void el.offsetHeight; // fige la hauteur de départ avant la transition
    el.style.transition = ['height', 'margin', 'padding', 'transform'].map((p) => `${p} ${duration}ms cubic-bezier(.4,0,.2,1)`).concat(`opacity ${Math.round(duration * 0.7)}ms ease`).join(', ');
    Object.assign(el.style, {
        height: '0px', opacity: '0', transform: 'translateX(14px)',
        marginTop: '0px', marginBottom: '0px', paddingTop: '0px', paddingBottom: '0px',
    });
    const restore = () => {
        if (prev === null) el.removeAttribute('style');
        else el.setAttribute('style', prev);
    };
    return new Promise((resolve) => setTimeout(() => resolve(restore), duration));
}

/**
 * Fermeture en douceur d'une fenêtre. Nos fenêtres sont retirées par leur parent
 * (`{ouvert && <Modale/>}`) : elles disparaissaient d'un coup. Au retrait, une
 * copie inerte s'efface à leur place. À poser en `ref` sur l'élément.
 */
export function useGhostOut(duration = 140) {
    const last = useRef(null);
    useLayoutEffect(() => () => {
        {
            const node = last.current; // gardé même une fois la ref détachée
            // 'closed' : Radix a déjà joué la sortie
            if (!node || reduced() || node.dataset.state === 'closed') return;
            const ghost = node.cloneNode(true);
            const from = node.querySelectorAll('*');
            const scrolled = [];
            ghost.querySelectorAll('*').forEach((g, i) => {
                g.removeAttribute('id');
                if (from[i].scrollTop || from[i].scrollLeft) scrolled.push([g, from[i].scrollTop, from[i].scrollLeft]);
                if (g.tagName === 'IFRAME') g.removeAttribute('src');
            });
            const top = node.scrollTop;
            queueMicrotask(() => {
                if (node.isConnected) return; // simple re-montage
                ghost.inert = true;
                ghost.removeAttribute('id');
                ghost.removeAttribute('role');
                ghost.setAttribute('aria-hidden', 'true');
                ghost.dataset.state = 'ghost';
                ghost.style.pointerEvents = 'none';
                document.body.appendChild(ghost);
                ghost.scrollTop = top;
                scrolled.forEach(([g, t, l]) => { g.scrollTop = t; g.scrollLeft = l; });
                ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration, easing: 'ease-out', fill: 'forwards' });
                setTimeout(() => ghost.remove(), duration);
            });
        }
    }, [duration]);
    return useCallback((node) => { if (node) last.current = node; }, []);
}

/**
 * Repère qui glisse d'un onglet à l'autre. Le conteneur (relatif) reçoit `ref`,
 * l'élément choisi porte data-current="true", le repère reçoit `style`.
 */
export function useSlider(current) {
    const observer = useRef(null);
    const box = useRef(null);
    const [style, setStyle] = useState({ opacity: 0 });
    const measure = useCallback(() => {
        const on = box.current?.querySelector('[data-current="true"]');
        if (!on) { setStyle({ opacity: 0 }); return; }
        setStyle((prev) => {
            const next = { width: on.offsetWidth, transform: `translateX(${on.offsetLeft}px)` };
            // première pose sans glissement
            if (prev.opacity === 0) next.transition = 'none';
            return prev.width === next.width && prev.transform === next.transform ? prev : next;
        });
    }, []);
    const ref = useCallback((node) => {
        observer.current?.disconnect();
        box.current = node;
        if (!node) return;
        observer.current = new ResizeObserver(measure);
        observer.current.observe(node);
        for (const child of node.children) observer.current.observe(child);
    }, [measure]);
    useLayoutEffect(measure, [measure, current]);
    return [ref, style];
}
