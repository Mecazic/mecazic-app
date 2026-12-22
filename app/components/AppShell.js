'use client';

import { usePathname } from 'next/navigation';
import Sidebar from './Sidebar';
import Topbar from './Topbar';

// Layout commun des pages connectées : sidebar console + master strip + contenu
export default function AppShell({ children }) {
    const pathname = usePathname();
    return (
        <div className="relative min-h-dvh bg-console text-foreground">
            {/* Matière : lueur + vignette + grain de rack, derrière tout le contenu */}
            <div className="console-fx pointer-events-none fixed inset-0 z-0" aria-hidden="true" />
            <Sidebar />
            <main className="relative z-10 min-h-dvh px-4 pb-24 md:ml-[260px] md:px-8 md:pb-10">
                <Topbar />
                {/* entrée douce à chaque changement de page */}
                <div key={pathname} className="animate-in fade-in slide-in-from-bottom-2 duration-300 ease-out">
                    {children}
                </div>
            </main>
        </div>
    );
}
