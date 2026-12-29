'use client';

import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { useAuth } from '@/app/contexts/AuthContext';
import { usePlayer } from '@/app/contexts/PlayerContext';
import { supabase } from '@/lib/supabase';
import { readCache, writeCache } from '@/lib/pagecache';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Calendar, Users, Mic2, LogOut } from 'lucide-react';
import { cn } from '@/lib/utils';
import { countdown, localDay } from '@/lib/when';
import Avatar from './Avatar';

const navLinks = [
    { href: '/', icon: Calendar, label: 'Calendrier' },
    { href: '/groups', icon: Users, label: 'Groupes' },
    { href: '/concerts', icon: Mic2, label: 'Concerts' },
];

// la page d'un groupe reste dans « Groupes »
const isActive = (pathname, href) => (href === '/' ? pathname === '/' : pathname.startsWith(href));

const monthNames = ['jan', 'fév', 'mar', 'avr', 'mai', 'juin', 'juil', 'août', 'sep', 'oct', 'nov', 'déc'];

// La barre est recréée à chaque page : on retient où était le repère pour le
// faire glisser jusqu'au nouvel onglet au lieu de sauter.
let lastMark = null;

export default function Sidebar() {
    const { profile, signOut } = useAuth();
    const { current } = usePlayer(); // le mini-lecteur prend la place des prochains concerts
    const pathname = usePathname();
    // la barre est recréée à chaque page : on repart des derniers concerts connus
    const cacheKey = profile?.id ? `sidebar:${profile.id}` : '';
    const [upcomingConcerts, setUpcomingConcerts] = useState(() => readCache(cacheKey) || []);

    useEffect(() => {
        const fetchUpcoming = async () => {
            const today = localDay();
            const { data } = await supabase
                .from('concerts')
                .select('id, name, date, location')
                .gte('date', today)
                .order('date')
                .limit(3);
            setUpcomingConcerts(data || []);
            writeCache(cacheKey, data || []);
        };
        fetchUpcoming();
        // créé / modifié / supprimé ailleurs (page Concerts) : on recharge
        window.addEventListener('mz:concerts-changed', fetchUpcoming);
        return () => window.removeEventListener('mz:concerts-changed', fetchUpcoming);
    }, [pathname, cacheKey]);

    // Demandes reçues par les groupes que j'ai créés (la base ne montre que
    // celles-là et les miennes, qu'on écarte)
    const [pending, setPending] = useState(0);
    const myId = profile?.id;
    useEffect(() => {
        if (!myId) return undefined;
        const count = async () => {
            const { count: n, error } = await supabase
                .from('group_requests')
                .select('user_id', { count: 'exact', head: true })
                .neq('user_id', myId);
            if (!error) setPending(n || 0);
        };
        count();
        window.addEventListener('mz:requests-changed', count);
        return () => window.removeEventListener('mz:requests-changed', count);
    }, [pathname, myId]);
    const pendingLabel = `${pending} demande${pending > 1 ? 's' : ''} pour rejoindre un groupe`;

    const mark = useRef(null);
    useLayoutEffect(() => {
        const el = mark.current;
        if (!el) { lastMark = null; return; }
        const top = el.parentElement.offsetTop;
        if (lastMark !== null && lastMark !== top && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            el.animate([{ transform: `translateY(${lastMark - top}px)` }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
        }
        lastMark = top;
    }, [pathname]);

    return (
        <>
            {/* Sidebar console (desktop) */}
            <aside className="surface-rail fixed left-0 top-0 z-40 hidden h-dvh w-[240px] flex-col border-r border-white/[0.07] pr-3 pb-3 pl-[max(0.75rem,env(safe-area-inset-left))] md:flex">
                {/* Marque : témoin VU + nom */}
                <div className="mb-4 flex h-16 shrink-0 items-center gap-3 px-2">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-panel">
                        <span className="flex h-4 items-end gap-[2px]">
                            <span className="w-[3px] bg-signal" style={{ height: '45%' }} />
                            <span className="w-[3px] bg-signal" style={{ height: '100%' }} />
                            <span className="w-[3px] bg-signal/60" style={{ height: '65%' }} />
                        </span>
                    </span>
                    <div className="leading-tight">
                        <div className="font-caps text-lg font-extrabold uppercase tracking-normal text-cream">Mecazic</div>
                    </div>
                </div>

                {/* Navigation = canaux */}
                <nav className="flex flex-col gap-1">
                    {navLinks.map(({ href, icon: Icon, label }) => {
                        const active = isActive(pathname, href);
                        return (
                            <Link
                                key={href}
                                href={href}
                                className={cn(
                                    'group relative flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring/60',
                                    active ? 'text-cream' : 'text-muted-foreground hover:bg-white/[0.04] hover:text-cream'
                                )}
                            >
                                {active && (
                                    <span ref={mark} className="absolute inset-0 rounded-lg bg-white/[0.08]" />
                                )}
                                <Icon className={cn('relative h-[18px] w-[18px]', active ? 'text-signal' : 'text-muted-foreground group-hover:text-cream')} />
                                <span className="relative">{label}</span>
                                {href === '/groups' && pending > 0 && (
                                    <span title={pendingLabel} aria-label={pendingLabel} className="relative ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-signal px-1.5 text-[11px] font-semibold tabular-nums text-primary-foreground">
                                        {pending}
                                    </span>
                                )}
                            </Link>
                        );
                    })}
                </nav>

                <div className="flex-1" />

                {/* Prochains concerts */}
                {upcomingConcerts.length > 0 && (
                    <div className={cn('pt-4 [@media(max-height:560px)]:hidden', current && 'corner:hidden')}>
                        <div className="mb-1 px-3 text-xs font-medium text-muted-foreground">
                            Prochains concerts
                        </div>
                        <div className="flex flex-col gap-1">
                            {upcomingConcerts.map((c) => {
                                const d = new Date(c.date + 'T00:00:00');
                                return (
                                    <Link key={c.id} href={`/concerts?c=${c.id}`} className="flex items-center gap-3 rounded-lg px-3 py-2 transition-colors duration-150 hover:bg-white/[0.04]">
                                        <span className="flex w-7 shrink-0 flex-col items-center">
                                            <span className="text-base font-semibold leading-none tabular-nums text-cream">{d.getDate()}</span>
                                            <span className="mt-0.5 text-[11px] leading-none text-muted-foreground">{monthNames[d.getMonth()]}</span>
                                        </span>
                                        <span className="flex min-w-0 flex-col">
                                            <span className="truncate text-[13px] font-medium text-cream">{c.name}</span>
                                            <span className="truncate text-[11px] text-muted-foreground">
                                                {[countdown(c.date), c.location].filter(Boolean).join(' · ')}
                                            </span>
                                        </span>
                                    </Link>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* Bloc utilisateur */}
                {profile && (
                    <div className="mt-3 flex items-center gap-3 border-t border-white/[0.07] px-2 pt-3">
                        <Avatar name={profile.username} size={36} />
                        <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold text-cream">{profile.username}</div>
                            <div className="truncate text-[11px] text-muted-foreground">
                                {profile.groups?.length > 0 ? profile.groups.map((g) => g.name).join(', ') : 'Sans groupe'}
                            </div>
                        </div>
                        <button
                            onClick={signOut}
                            title="Déconnexion"
                            aria-label="Déconnexion"
                            className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-panel hover:text-vu"
                        >
                            <LogOut className="h-4 w-4" />
                        </button>
                    </div>
                )}
            </aside>

            {/* Barre de navigation mobile */}
            <nav className="surface-rail fixed bottom-0 left-0 right-0 z-40 flex items-center justify-around border-t border-white/[0.07] px-2 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:hidden">
                {navLinks.map(({ href, icon: Icon, label }) => {
                    const active = isActive(pathname, href);
                    return (
                        <Link
                            key={href}
                            href={href}
                            className={cn('flex min-w-20 flex-col items-center gap-0.5 rounded-lg px-3 py-1 text-[11px] font-medium transition-colors duration-150', active ? 'text-signal' : 'text-muted-foreground')}
                        >
                            <span className="relative">
                                <Icon className="h-5 w-5" />
                                {href === '/groups' && pending > 0 && (
                                    <span aria-label={pendingLabel} className="absolute -right-2.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-signal px-1 text-[10px] font-semibold tabular-nums text-primary-foreground">
                                        {pending}
                                    </span>
                                )}
                            </span>
                            <span>{label}</span>
                        </Link>
                    );
                })}
            </nav>
        </>
    );
}
