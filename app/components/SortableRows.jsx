'use client';

// Liste réordonnable au glisser-déposer, souris ET tactile (Pointer Events, sans
// dépendance). On attrape la poignée, la ligne suit le pointeur, les autres
// s'écartent en douceur ; au lâcher → onMove(from, to).
// renderRow(item, index, { handle, dragging }) : `handle` = props à poser sur la poignée.

import { useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export default function SortableRows({ items, getKey = (it) => it.id, onMove, renderRow, className }) {
    const rowRefs = useRef([]);
    const [drag, setDrag] = useState(null); // { from, to, dy, startY, rects }

    const targetIndex = (from, dy, rects) => {
        const r = rects[from];
        const center = r.top + r.height / 2 + dy;
        let to = 0;
        rects.forEach((rr, j) => {
            if (j !== from && rr.top + rr.height / 2 < center) to += 1;
        });
        return to;
    };

    const handleFor = (index) => ({
        onPointerDown: (e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            if (items.length < 2) return;
            e.preventDefault();
            e.currentTarget.setPointerCapture?.(e.pointerId);
            const rects = items.map((_, i) => rowRefs.current[i]?.getBoundingClientRect() || { top: 0, height: 0 });
            setDrag({ from: index, to: index, dy: 0, startY: e.clientY, rects });
        },
        onPointerMove: (e) => {
            if (!drag) return;
            const dy = e.clientY - drag.startY;
            setDrag((d) => d && { ...d, dy, to: targetIndex(d.from, dy, d.rects) });
        },
        onPointerUp: () => {
            if (!drag) return;
            // onMove met l'ordre à jour dans le même rendu que la fin du glisser : pas de saut
            if (drag.to !== drag.from) onMove(drag.from, drag.to);
            setDrag(null);
        },
        onPointerCancel: () => setDrag(null),
        onKeyDown: (e) => {
            // au clavier : Alt+↑ / Alt+↓ déplace aussi
            if (!e.altKey) return;
            if (e.key === 'ArrowUp' && index > 0) { e.preventDefault(); onMove(index, index - 1); }
            if (e.key === 'ArrowDown' && index < items.length - 1) { e.preventDefault(); onMove(index, index + 1); }
        },
        style: { touchAction: 'none' },
        'aria-roledescription': 'poignée de déplacement',
    });

    const shiftFor = (i) => {
        if (!drag) return 0;
        const { from, to, dy, rects } = drag;
        if (i === from) return dy;
        const h = rects[from].height;
        if (from < to && i > from && i <= to) return -h;
        if (from > to && i >= to && i < from) return h;
        return 0;
    };

    return (
        <div className={cn(drag && 'select-none', className)} data-dragging={drag ? '' : undefined}>
            {/* eslint-disable-next-line react-hooks/refs -- rowRefs n'est lu que dans onPointerDown (événement), jamais au rendu */}
            {items.map((item, i) => {
                const dragging = drag?.from === i;
                return (
                    <div
                        key={getKey(item)}
                        ref={(el) => { rowRefs.current[i] = el; }}
                        className={cn(
                            'relative',
                            dragging && 'z-10 rounded-md bg-panel shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)] ring-1 ring-signal/40',
                            drag && !dragging && 'transition-transform duration-150 ease-out'
                        )}
                        style={drag ? { transform: `translateY(${shiftFor(i)}px)${dragging ? ' scale(1.01)' : ''}` } : undefined}
                    >
                        {renderRow(item, i, { handle: handleFor(i), dragging })}
                    </div>
                );
            })}
        </div>
    );
}
