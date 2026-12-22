'use client';

import { useState, useEffect, useRef, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { countdown } from '@/lib/when';
import { collapseOut } from '@/lib/motion';
import { ConcertListSkeleton } from '@/app/components/ui/skeletons';
import { readCache, writeCache } from '@/lib/pagecache';
import { keepSame, keepSameMap, useRefreshOnReturn } from '@/lib/refresh';
import { useAuth } from '@/app/contexts/AuthContext';
import AppShell from '@/app/components/AppShell';
import LoginPage from '@/app/login/LoginPage';
import ConcertDetail from '@/app/components/ConcertDetail';
import ConcertModal from '@/app/components/ConcertModal';
import { cn } from '@/lib/utils';
import { Mic2, Plus, MapPin, Users, Clock, Pencil, Trash2, Loader2 } from 'lucide-react';
import { Button } from '@/app/components/ui/button';
import { useConfirm } from '@/app/components/ui/confirm-dialog';

// useSearchParams demande une frontière Suspense (rendu statique de la page)
export default function ConcertsPage() {
    // changement de compte (déconnexion / reconnexion) : la vue repart de zéro
    const { user } = useAuth();
    return (
        <Suspense fallback={null}>
            <ConcertsView key={user?.id || 'anon'} />
        </Suspense>
    );
}

function ConcertsView() {
    const { user, profile, groups, loading: authLoading } = useAuth();
    // retour sur la page : derniers concerts connus tout de suite, rafraîchis ensuite
    const cacheKey = user ? `concerts:${user.id}` : '';
    const [concerts, setConcerts] = useState(() => readCache(cacheKey)?.concerts || []);
    const [concertSets, setConcertSets] = useState(() => readCache(cacheKey)?.sets || {});
    const [loading, setLoading] = useState(() => !readCache(cacheKey));
    useEffect(() => {
        if (!loading) writeCache(cacheKey, { concerts, sets: concertSets });
    }, [cacheKey, loading, concerts, concertSets]);
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [selectedConcert, setSelectedConcert] = useState(null);
    const [editConcert, setEditConcert] = useState(null);
    const isAdmin = profile?.role === 'admin';
    const { confirm, notice, confirmUi } = useConfirm();

    useEffect(() => {
        if (user) fetchConcerts();
    }, [user]);
    // retour sur l'onglet, ou toutes les 2 min (pas pendant la création ou la modification d'un concert)
    useRefreshOnReturn(() => {
        if (showCreateModal || editConcert) return;
        fetchConcerts({ quiet: true });
    }, { enabled: Boolean(user) && !loading });

    // ---- Concert ouvert = dans l'URL (/concerts?c=<id>) : lien direct depuis la
    // page d'un groupe ou la barre latérale, et le bouton « retour » du navigateur
    // (ou du téléphone) revient à la liste au lieu de quitter la page.
    const urlConcertId = () => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('c'));
    const pushedRef = useRef(false); // l'entrée ?c= a été ajoutée par nous depuis la liste
    const cParam = useSearchParams().get('c');

    const openConcert = (concert) => {
        setSelectedConcert(concert);
        if (urlConcertId() !== concert.id) {
            window.history.pushState(null, '', `/concerts?c=${concert.id}`);
            pushedRef.current = true;
        }
        window.scrollTo({ top: 0 });
    };

    const closeConcert = () => {
        setSelectedConcert(null);
        if (!urlConcertId()) return;
        if (pushedRef.current) {
            pushedRef.current = false;
            window.history.back();
        } else {
            window.history.replaceState(null, '', '/concerts');
        }
    };

    // L'URL fait foi : lien direct, lien de la barre latérale, précédent / suivant
    useEffect(() => {
        if (!cParam) {
            pushedRef.current = false;
            setSelectedConcert(null);
            return;
        }
        const c = concerts.find((x) => x.id === cParam);
        if (c) setSelectedConcert(c);
    }, [cParam, concerts]);

    // quiet : rafraîchissement en arrière-plan → une erreur réseau ne vide pas la liste
    const fetchConcerts = async ({ quiet = false } = {}) => {
        if (!quiet && !readCache(cacheKey)) setLoading(true);

        try {
            const { data: concertsData, error: concertError } = await supabase
                .from('concerts')
                .select('*')
                .order('date', { ascending: false });

            if (concertError && quiet) return;
            if (concertError) console.error("Error fetching concerts:", concertError);

            // Fetch sets for all concerts
            const { data: setsData, error: setsError } = await supabase
                .from('concert_sets')
                .select('*, groups(name, color)')
                .order('set_order');

            if (setsError && quiet) return;
            if (setsError) console.error("Error fetching sets:", setsError);

            const setsMap = {};
            (setsData || []).forEach(s => {
                if (!setsMap[s.concert_id]) setsMap[s.concert_id] = [];
                setsMap[s.concert_id].push(s);
            });
            // concerts et passages ensemble : pas de cartes affichées sans leurs passages
            setConcerts((list) => keepSame(list, concertsData || []));
            setConcertSets((m) => keepSameMap(m, setsMap));
        } catch (err) {
            if (quiet) return;
            console.error("Exception in fetchConcerts:", err);
        } finally {
            setLoading(false);
        }
    };

    const handleDelete = async (concertId, cardEl) => {
        const ok = await confirm({
            title: 'Supprimer ce concert ?',
            description: 'Le concert et tous ses passages seront définitivement supprimés.',
            actionLabel: 'Supprimer',
            destructive: true,
        });
        if (!ok) return;
        try {
            const [restore, { error }] = await Promise.all([
                collapseOut(cardEl),
                supabase.from('concerts').delete().eq('id', concertId).then((r) => r, (err) => ({ error: err })),
            ]);
            if (error) {
                restore();
                console.error('Erreur suppression concert:', error);
                await notice({ title: 'La suppression a échoué', description: error.message });
                return;
            }
            if (selectedConcert?.id === concertId) {
                setSelectedConcert(null);
                window.history.replaceState(null, '', '/concerts');
            }
            setConcerts((list) => list.filter((c) => c.id !== concertId));
            fetchConcerts();
            window.dispatchEvent(new Event('mz:concerts-changed'));
        } catch (err) {
            console.error('Exception handleDelete concert:', err);
            await notice({ title: 'La suppression a échoué', description: 'Erreur inattendue — réessaie.' });
        }
    };

    if (authLoading) {
        return (
            <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-console">
                <Loader2 className="h-8 w-8 animate-spin text-signal" />
                <p className="text-sm text-muted-foreground">Chargement…</p>
            </div>
        );
    }

    if (!user) return <LoginPage />;

    const dayNames = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
    const monthNames = ['jan', 'fév', 'mar', 'avr', 'mai', 'juin', 'juil', 'août', 'sep', 'oct', 'nov', 'déc'];

    const isUpcoming = (dateStr) => {
        return new Date(dateStr + 'T23:59:59') >= new Date();
    };

    const getTotalDuration = (sets) => {
        return (sets || []).reduce((sum, s) => sum + (s.duration_minutes || 0), 0);
    };

    // La requête trie du plus récent au plus ancien (bon ordre pour « Passés ») ;
    // « À venir » doit montrer le prochain concert en premier.
    const upcomingConcerts = concerts.filter(c => isUpcoming(c.date)).sort((a, b) => a.date.localeCompare(b.date));
    const pastConcerts = concerts.filter(c => !isUpcoming(c.date));

    const myGroupIds = (profile?.groups || []).map((g) => g.id);

    // Fonction de rendu (pas un composant déclaré dans le rendu : sinon chaque rendu
    // de la page recrée un nouveau type et React remonte toutes les cartes)
    const renderConcertCard = (concert, past) => {
        const sets = concertSets[concert.id] || [];
        const d = new Date(concert.date + 'T00:00:00');
        const soon = past ? null : countdown(concert.date);
        // Mes passages, dans l'ordre de la soirée
        const mine = past ? [] : sets
            .filter((s) => myGroupIds.includes(s.group_id))
            .sort((a, b) => (a.start_time || '99').localeCompare(b.start_time || '99'));
        return (
            <div
                key={concert.id}
                data-row
                className={cn(
                    'group glass relative flex gap-4 rounded-xl p-5 transition-[translate,box-shadow,opacity] hover:-translate-y-0.5 hover:shadow-xl focus-within:-translate-y-0.5 focus-within:shadow-xl',
                    past && 'opacity-60 hover:opacity-90 focus-within:opacity-90'
                )}
            >
                {/* Bloc date */}
                <div className={cn(
                    'flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-md border',
                    past ? 'border-border bg-panel' : 'border-signal/30 bg-signal/15'
                )}>
                    <span className={cn('font-mono text-xl font-extrabold leading-none', past ? 'text-cream' : 'text-signal')}>
                        {d.getDate()}
                    </span>
                    <span className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {monthNames[d.getMonth()]}
                    </span>
                </div>

                {/* Corps */}
                <div className="min-w-0 flex-1">
                    {/* Lien étendu : le titre est un vrai bouton (clavier OK) dont la
                        zone cliquable couvre toute la carte via ::after ; les actions
                        repassent au-dessus avec z-10. */}
                    <h3 className={cn('truncate font-display text-base font-bold text-cream', !past && (isAdmin ? 'max-md:pr-[4.5rem]' : 'max-md:pr-9'))}>
                        <button
                            type="button"
                            onClick={() => openConcert(concert)}
                            className="text-left outline-none after:absolute after:inset-0 after:cursor-pointer after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring/60"
                        >
                            {concert.name}
                        </button>
                    </h3>
                    {concert.location && (
                        <div className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                            <MapPin className="h-3 w-3 shrink-0" />{concert.location}
                        </div>
                    )}
                    {mine.length > 0 && (
                        <ul className="mt-2 space-y-0.5 text-xs font-medium text-cream">
                            {mine.map((s) => (
                                <li key={s.id} className="flex gap-1.5">
                                    <span className="mt-[0.3em] h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: s.groups?.color || '#666' }} />
                                    <span>
                                        {s.start_time ? `Tu joues à ${s.start_time.slice(0, 5)}` : 'Tu joues'}{' '}
                                        <span className="font-normal text-muted-foreground">avec {s.groups?.name || 'ton groupe'}</span>
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        {soon && (
                            <span className="font-semibold text-signal">
                                {dayNames[d.getDay()]} · {soon}
                            </span>
                        )}
                        <span className="flex items-center gap-1">
                            <Users className="h-3 w-3" />{sets.length} groupe{sets.length !== 1 ? 's' : ''}
                        </span>
                        <span className="flex items-center gap-1">
                            <Clock className="h-3 w-3" />{getTotalDuration(sets)} min
                        </span>
                    </div>
                    {!past && sets.length > 0 && (
                        <div className="mt-2 flex gap-1">
                            {sets.map(s => (
                                <span
                                    key={s.id}
                                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                                    style={{ backgroundColor: s.groups?.color || '#666' }}
                                    title={s.groups?.name}
                                />
                            ))}
                        </div>
                    )}
                </div>

                {/* Actions — visibles au survol, au focus clavier et sur tactile */}
                {!past && (
                    <div className="absolute right-3 top-3 z-10 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 max-md:opacity-100">
                        <button
                            className="flex h-8 w-8 items-center justify-center rounded-md bg-panel text-muted-foreground transition-colors hover:text-cream focus-visible:ring-2 focus-visible:ring-ring/60"
                            onClick={() => { setEditConcert(concert); setShowCreateModal(true); }}
                            title="Modifier"
                            aria-label={`Modifier le concert ${concert.name}`}
                        ><Pencil className="h-3.5 w-3.5" /></button>
                        {isAdmin && (
                            <button
                                className="flex h-8 w-8 items-center justify-center rounded-md bg-panel text-muted-foreground transition-colors hover:text-vu focus-visible:ring-2 focus-visible:ring-ring/60"
                                onClick={(e) => handleDelete(concert.id, e.currentTarget.closest('[data-row]'))}
                                title="Supprimer"
                                aria-label={`Supprimer le concert ${concert.name}`}
                            ><Trash2 className="h-3.5 w-3.5" /></button>
                        )}
                    </div>
                )}
            </div>
        );
    };

    return (
        <AppShell>
            {selectedConcert ? (
                <ConcertDetail
                    concert={selectedConcert}
                    onBack={closeConcert}
                    onRefresh={fetchConcerts}
                    groups={groups}
                    user={user}
                    profile={profile}
                />
            ) : (
                <div className="animate-in fade-in slide-in-from-bottom-1 duration-300">
                    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                        <h1 className="flex items-center gap-2.5 font-caps text-2xl font-extrabold uppercase tracking-normal text-cream">
                            <Mic2 className="h-6 w-6 text-signal" />
                            Concerts
                        </h1>
                        <Button onClick={() => { setEditConcert(null); setShowCreateModal(true); }}>
                            <Plus className="h-4 w-4" />
                            Nouveau concert
                        </Button>
                    </div>

                    {loading ? (
                        <ConcertListSkeleton />
                    ) : concerts.length === 0 ? (
                        <div className="flex flex-col items-center gap-2 py-16 text-center">
                            <Mic2 className="h-12 w-12 text-muted-foreground/40" />
                            <h3 className="font-semibold text-cream">Aucun concert organisé</h3>
                            <p className="text-sm text-muted-foreground">Crée ton premier concert pour commencer à planifier.</p>
                            <Button className="mt-3" onClick={() => { setEditConcert(null); setShowCreateModal(true); }}>
                                <Plus className="h-4 w-4" />
                                Nouveau concert
                            </Button>
                        </div>
                    ) : (
                        <>
                            {upcomingConcerts.length > 0 && (
                                <div className="mb-10">
                                    <h2 className="mb-4 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-cream">
                                        <span className="h-2.5 w-2.5 rounded-full bg-chart-3 shadow-[0_0_8px_var(--chart-3)]" />
                                        À venir
                                    </h2>
                                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                                        {upcomingConcerts.map(concert => (
                                            renderConcertCard(concert, false)
                                        ))}
                                    </div>
                                </div>
                            )}

                            {pastConcerts.length > 0 && (
                                <div className="mb-10">
                                    <h2 className="mb-4 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-cream">
                                        <span className="h-2.5 w-2.5 rounded-full bg-muted-foreground" />
                                        Passés
                                    </h2>
                                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                                        {pastConcerts.map(concert => (
                                            renderConcertCard(concert, true)
                                        ))}
                                    </div>
                                </div>
                            )}
                        </>
                    )}
                </div>
            )}

            {confirmUi}
            {showCreateModal && (
                <ConcertModal
                    concert={editConcert}
                    onClose={() => { setShowCreateModal(false); setEditConcert(null); }}
                    onSaved={() => { setShowCreateModal(false); setEditConcert(null); fetchConcerts(); window.dispatchEvent(new Event('mz:concerts-changed')); }}
                    userId={user.id}
                />
            )}
        </AppShell>
    );
}
