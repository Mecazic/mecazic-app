'use client';

// Remplace les confirm()/alert() natifs par une AlertDialog Radix cohérente
// avec le design console. Usage :
//   const { confirm, notice, confirmUi } = useConfirm();
//   if (!(await confirm({ title: 'Supprimer ?', description: '…', actionLabel: 'Supprimer', destructive: true }))) return;
//   await notice({ title: 'Erreur', description: err.message });
//   … et rendre {confirmUi} dans le JSX.

import { useCallback, useRef, useState } from 'react';
import { AlertDialog as AlertDialogPrimitive } from 'radix-ui';
import { Button } from '@/app/components/ui/button';
import { useGhostOut } from '@/lib/motion';

function ConfirmDialogUI({ state, onResolve }) {
    const { title, description, actionLabel, cancelLabel, destructive, noticeOnly } = state;
    const overlayGhost = useGhostOut();
    const ghost = useGhostOut();
    return (
        <AlertDialogPrimitive.Root open onOpenChange={(o) => !o && onResolve(false)}>
            <AlertDialogPrimitive.Portal>
                <AlertDialogPrimitive.Overlay ref={overlayGhost} className="fixed inset-0 z-50 bg-black/65 duration-150 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
                <AlertDialogPrimitive.Content ref={ghost} className="surface-raised fixed left-[50%] top-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-2xl p-6 outline-none duration-200 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.97] sm:max-w-md">
                    <AlertDialogPrimitive.Title className="font-display text-lg font-semibold leading-snug text-cream">
                        {/* le « ? » ne part jamais seul à la ligne */}
                        {typeof title === 'string' ? title.replace(/ ([?!:»])/g, '\u00a0$1') : title}
                    </AlertDialogPrimitive.Title>
                    {description && (
                        <AlertDialogPrimitive.Description className="text-sm text-muted-foreground">
                            {description}
                        </AlertDialogPrimitive.Description>
                    )}
                    <div className="mt-2 flex justify-end gap-2">
                        {!noticeOnly && (
                            <AlertDialogPrimitive.Cancel asChild>
                                <Button variant="outline" onClick={() => onResolve(false)}>
                                    {cancelLabel || 'Annuler'}
                                </Button>
                            </AlertDialogPrimitive.Cancel>
                        )}
                        <AlertDialogPrimitive.Action asChild>
                            <Button
                                variant={destructive ? 'destructive' : 'default'}
                                onClick={() => onResolve(true)}
                            >
                                {actionLabel || (noticeOnly ? 'OK' : 'Confirmer')}
                            </Button>
                        </AlertDialogPrimitive.Action>
                    </div>
                </AlertDialogPrimitive.Content>
            </AlertDialogPrimitive.Portal>
        </AlertDialogPrimitive.Root>
    );
}

export function useConfirm() {
    const [state, setState] = useState(null);
    const resolver = useRef(null);

    const open = useCallback((opts) => {
        return new Promise((resolve) => {
            resolver.current = resolve;
            setState(opts);
        });
    }, []);

    const confirm = useCallback((opts) => open({ ...opts, noticeOnly: false }), [open]);
    const notice = useCallback((opts) => open({ ...opts, noticeOnly: true }), [open]);

    const onResolve = (ok) => {
        resolver.current?.(ok);
        resolver.current = null;
        setState(null);
    };

    const confirmUi = state ? <ConfirmDialogUI state={state} onResolve={onResolve} /> : null;

    return { confirm, notice, confirmUi };
}
