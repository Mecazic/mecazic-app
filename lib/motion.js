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
