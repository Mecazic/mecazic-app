'use client';

// Où en est le groupe sur un morceau : À apprendre → En cours → Prêt.
// Cliquable pour les membres (menu), simple étiquette sinon.

import { Check, ChevronDown } from 'lucide-react';
import {
    DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
} from '@/app/components/ui/dropdown-menu';
import { STATUSES, statusOf } from '@/lib/repertoire';
import { cn } from '@/lib/utils';

function Badge({ status, interactive, className, size = 'sm' }) {
    return (
        <span
            className={cn(
                'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border font-semibold transition-colors duration-300',
                size === 'sm' ? 'h-6 px-2 text-[11px]' : 'h-7 px-2.5 text-xs',
                interactive && 'cursor-pointer hover:brightness-125',
                className
            )}
            style={{
                color: status.color,
                borderColor: `${status.color}55`,
                backgroundColor: `${status.color}18`,
            }}
        >
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: status.color, boxShadow: `0 0 8px ${status.color}` }} />
            {status.short}
            {interactive && <ChevronDown className="h-3 w-3 opacity-70" />}
        </span>
    );
}

export default function StatusPill({ value, onChange, size = 'sm', className }) {
    const status = statusOf(value);
    if (!onChange) return <Badge status={status} size={size} className={className} />;
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                aria-label={`Statut : ${status.label}. Changer`}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
            >
                <Badge status={status} interactive size={size} className={className} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="glass min-w-[190px] rounded-xl border-white/10 p-1" onClick={(e) => e.stopPropagation()}>
                {STATUSES.map((s) => (
                    <DropdownMenuItem
                        key={s.value}
                        onSelect={() => s.value !== value && onChange(s.value)}
                        className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm"
                    >
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
                        <span className="flex-1 text-cream">{s.label}</span>
                        {s.value === value && <Check className="h-3.5 w-3.5 text-muted-foreground" />}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
