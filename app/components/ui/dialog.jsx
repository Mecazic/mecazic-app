"use client"

import * as React from "react"
import { XIcon } from "lucide-react"
import { Dialog as DialogPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"
import { useGhostOut } from "@/lib/motion"
import { Button } from "@/app/components/ui/button"

function Dialog({
  ...props
}) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogTrigger({
  ...props
}) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({
  ...props
}) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({
  ...props
}) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
  className,
  ...props
}) {
  const ghost = useGhostOut();
  return (
    <DialogPrimitive.Overlay
      ref={ghost}
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-black/50 duration-200 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0",
        className
      )}
      {...props} />
  );
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  onInteractOutside,
  ...props
}) {
  const ghost = useGhostOut();
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={ghost}
        data-slot="dialog-content"
        // Nos modales décrivent leur contenu dans le corps, pas via
        // DialogDescription — sans ceci Radix log un warning à chaque ouverture.
        aria-describedby={undefined}
        // Se servir du mini-lecteur ne ferme pas la fenêtre
        onInteractOutside={(e) => {
          if (e.target?.closest?.('[data-mini-player]')) e.preventDefault();
          onInteractOutside?.(e);
        }}
        // Premier élément = champ : on y va directement. Sinon le focus va à la
        // fenêtre, pas au premier bouton (qui s'ouvrait entouré sans raison).
        onOpenAutoFocus={(e) => {
          const box = e.currentTarget;
          const first = box?.querySelector('input:not([type=hidden]):not([type=file]), textarea, select, button, a[href]');
          if (first && !first.matches('input, textarea, select')) {
            e.preventDefault();
            box.focus({ preventScroll: true });
          }
        }}
        className={cn(
          "surface-raised fixed top-[calc(50%-var(--player-h)/2)] left-[50%] z-50 grid max-h-[calc(100dvh-2rem-var(--player-h))] w-full max-w-[calc(100%-2rem)] overflow-y-auto overscroll-contain *:min-w-0 translate-x-[-50%] translate-y-[-50%] gap-4 rounded-2xl p-6 duration-200 ease-out max-sm:top-auto max-sm:bottom-(--player-h) max-sm:max-w-full max-sm:translate-y-0 max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 max-sm:data-[state=open]:slide-in-from-bottom-10 outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 sm:data-[state=closed]:zoom-out-[0.97] data-[state=open]:animate-in data-[state=open]:fade-in-0 sm:data-[state=open]:zoom-in-[0.97] sm:max-w-lg",
          className
        )}
        {...props}>
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            className="absolute top-4 right-4 after:absolute after:-inset-3 after:content-[''] rounded-xs opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4">
            <XIcon />
            <span className="sr-only">Fermer</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}

function DialogHeader({
  className,
  ...props
}) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2 pr-6 text-left", className)}
      {...props} />
  );
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)}
      {...props}>
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">Fermer</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  );
}

function DialogTitle({
  className,
  ...props
}) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-lg leading-none font-semibold", className)}
      {...props} />
  );
}

function DialogDescription({
  className,
  ...props
}) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props} />
  );
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
