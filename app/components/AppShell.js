'use client';

import { usePathname } from 'next/navigation';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import { usePlayer } from '@/app/contexts/PlayerContext';
import { cn } from '@/lib/utils';

// Layout commun des pages connectées : sidebar console + master strip + contenu
export default function AppShell({ children }) {
    const pathname = usePathname();
    const { current } = usePlayer(); // lecteur ouvert : la page garde sa place en bas
    return (
        <div className="relative min-h-dvh bg-console text-foreground">
            {/* halos de couleur fixes : c'est ce que le verre laisse passer */}
            <div className="console-fx pointer-events-none fixed inset-0" aria-hidden="true" />
            <Sidebar />
            <main className={cn('relative min-h-dvh pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] md:ml-[240px] md:pr-[max(2rem,env(safe-area-inset-right))] md:pl-8', current ? 'pb-40 md:pb-28 corner:pb-10' : 'pb-24 md:pb-10')}>
                <Topbar />
                {/* changement de page : simple fondu, court (on navigue souvent) */}
                <div key={pathname} className="animate-in fade-in duration-200 ease-out">
                    {children}
                </div>
            </main>
        </div>
    );
}
