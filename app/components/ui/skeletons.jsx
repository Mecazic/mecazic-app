// Squelettes de chargement : la page garde sa forme pendant que les données
// arrivent (pas de roue au milieu de l'écran, pas de saut quand ça s'affiche).

const block = 'animate-pulse rounded-md bg-white/[0.05]';

// Liste des concerts : un titre de section + cartes date / nom / infos
export function ConcertListSkeleton({ count = 4 }) {
    return (
        <div aria-busy="true" aria-label="Chargement des concerts">
            <div className={`${block} mb-3 h-4 w-24`} />
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {Array.from({ length: count }, (_, i) => (
                    <div key={i} className="surface flex gap-4 rounded-xl p-5" style={{ opacity: 1 - i * 0.18 }}>
                        <div className={`${block} h-14 w-14 shrink-0`} />
                        <div className="flex flex-1 flex-col gap-2">
                            <div className={`${block} h-4 w-2/3`} />
                            <div className={`${block} h-3 w-1/3`} />
                            <div className={`${block} mt-1 h-3 w-1/2`} />
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

// Grille des groupes : icône + nom, chiffres, bouton
export function GroupGridSkeleton({ count = 6 }) {
    return (
        <div aria-busy="true" aria-label="Chargement des groupes" className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: count }, (_, i) => (
                <div key={i} className="surface flex flex-col gap-4 rounded-xl p-5" style={{ opacity: 1 - i * 0.12 }}>
                    <div className="flex items-center gap-3">
                        <div className={`${block} h-10 w-10 rounded-lg`} />
                        <div className="flex flex-1 flex-col gap-1.5">
                            <div className={`${block} h-4 w-1/2`} />
                            <div className={`${block} h-3 w-1/3`} />
                        </div>
                    </div>
                    <div className="flex gap-6 border-t border-white/[0.06] pt-4">
                        <div className={`${block} h-8 w-12`} />
                        <div className={`${block} h-8 w-16`} />
                    </div>
                    <div className={`${block} h-9 w-full`} />
                </div>
            ))}
        </div>
    );
}

// Programme d'un concert : frise + cartes de passage
export function ProgrammeSkeleton({ count = 3 }) {
    return (
        <div aria-busy="true" aria-label="Chargement du programme" className="surface rounded-xl p-6">
            <div className="mb-6 flex items-center justify-between">
                <div className={`${block} h-5 w-28`} />
                <div className={`${block} h-8 w-36`} />
            </div>
            {Array.from({ length: count }, (_, i) => (
                <div key={i} className="flex gap-4 pb-4" style={{ opacity: 1 - i * 0.22 }}>
                    <div className="flex w-6 justify-center pt-1.5">
                        <div className={`${block} h-3.5 w-3.5 rounded-full`} />
                    </div>
                    <div className="flex min-w-0 flex-1 items-center gap-3 rounded-md border border-white/[0.06] p-4">
                        <div className={`${block} h-6 w-14 shrink-0`} />
                        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                            <div className={`${block} h-4 w-40 max-w-full`} />
                            <div className={`${block} h-3 w-56 max-w-full`} />
                        </div>
                    </div>
                </div>
            ))}
        </div>
    );
}
