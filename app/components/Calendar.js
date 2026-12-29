'use client';

import { Fragment, useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/app/contexts/AuthContext';
import { ChevronLeft, ChevronRight, Plus, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/app/components/ui/button';
import ReservationModal from './ReservationModal';
import ReservationDetail from './ReservationDetail';
import { readCache, writeCache, clearCache } from '@/lib/pagecache';
import { smoothScroll } from '@/lib/motion';
import { isOver } from '@/lib/when';

// Réservations d'une semaine (lundi → dimanche), pour le cache et le préchargement
const weekKey = (monday) => `resa:${ymd(monday)}`;
function ymd(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
async function loadWeek(monday) {
    const end = new Date(monday);
    end.setDate(end.getDate() + 6);
    return supabase
        .from('reservations')
        .select('*, groups(name, color), profiles(username)')
        .gte('date', ymd(monday))
        .lte('date', ymd(end))
        .order('start_time');
}

export default function Calendar() {
    const { groups } = useAuth();
    const [currentWeekStart, setCurrentWeekStart] = useState(() => getMonday(new Date()));
    // semaine déjà vue ou préchargée : affichée tout de suite
    const [reservations, setReservations] = useState(() => readCache(weekKey(getMonday(new Date()))) || []);
    const shownWeek = useRef('');
    const stripRef = useRef(null); // grille qui défile horizontalement sur téléphone
    const [showModal, setShowModal] = useState(false);
    const [showDetail, setShowDetail] = useState(null);
    const [selectedSlot, setSelectedSlot] = useState(null);
    const [loading, setLoading] = useState(true);
    const [fetchError, setFetchError] = useState(null);
    const [now, setNow] = useState(() => new Date());
    const [slideDir, setSlideDir] = useState(null);

    // Horloge interne : fait avancer la tête de lecture (re-render toutes les 30 s)
    useEffect(() => {
        const t = setInterval(() => setNow(new Date()), 30000);
        return () => clearInterval(t);
    }, []);

    const hours = [];
    for (let h = 8; h <= 22; h++) {
        hours.push(h);
    }

    const days = [];
    for (let i = 0; i < 7; i++) {
        const d = new Date(currentWeekStart);
        d.setDate(currentWeekStart.getDate() + i);
        days.push(d);
    }

    const fetchReservations = useCallback(async () => {
        const key = weekKey(currentWeekStart);
        shownWeek.current = key;
        if (!readCache(key)) setLoading(true);

        try {
            const { data, error } = await loadWeek(currentWeekStart);
            // réponse d'une semaine qu'on a déjà quittée : ignorée
            if (shownWeek.current !== key) return;

            if (error) {
                setFetchError(error.message);
                console.error('Error fetching reservations:', error);
            } else {
                setFetchError(null);
                setReservations(data || []);
                writeCache(key, data || []);
                // semaines voisines préchargées : flèches instantanées
                for (const step of [-1, 1]) {
                    const m = new Date(currentWeekStart);
                    m.setDate(m.getDate() + step * 7);
                    if (!readCache(weekKey(m))) {
                        loadWeek(m).then((r) => { if (!r.error) writeCache(weekKey(m), r.data || []); });
                    }
                }
            }
        } catch (err) {
            console.error('Exception in fetchReservations:', err);
            setFetchError('Erreur de chargement');
        } finally {
            if (shownWeek.current === key) setLoading(false);
        }
    }, [currentWeekStart]);

    useEffect(() => {
        fetchReservations();
    }, [fetchReservations]);

    // Téléphone (grille plus large que l'écran) : la semaine en cours s'ouvre sur
    // la colonne d'aujourd'hui, les autres semaines sur le lundi.
    useEffect(() => {
        const el = stripRef.current;
        if (!el) return undefined;
        const raf = requestAnimationFrame(() => {
            if (el.scrollWidth <= el.clientWidth + 1) return;
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const idx = Math.round((today - currentWeekStart) / 86400000); // arrondi : sans souci au changement d'heure
            const ruler = 56;
            const col = (el.scrollWidth - ruler) / 7;
            const left = idx >= 0 && idx < 7 ? Math.max(0, idx * col - col * 0.25) : 0;
            el.scrollTo({ left, behavior: el.scrollLeft === 0 && left === 0 ? 'auto' : smoothScroll() });
        });
        return () => cancelAnimationFrame(raf);
    }, [currentWeekStart]);

    // Ouverture : une heure avant maintenant (la matinée passée n'intéresse plus)
    useEffect(() => {
        const el = stripRef.current;
        if (el) el.scrollTop = Math.max(0, new Date().getHours() - 9) * 60;
    }, []);

    function getMonday(d) {
        const date = new Date(d);
        const day = date.getDay();
        const diff = date.getDate() - day + (day === 0 ? -6 : 1);
        date.setDate(diff);
        date.setHours(0, 0, 0, 0);
        return date;
    }

    function formatDate(d) {
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    // Change de semaine en mémorisant le sens (pour l'animation de glissement).
    function changeWeek(newStart) {
        setSlideDir(newStart > currentWeekStart ? 'right' : newStart < currentWeekStart ? 'left' : null);
        setCurrentWeekStart(newStart);
        const cached = readCache(weekKey(newStart));
        if (cached) setReservations(cached);
    }

    function navigateWeek(direction) {
        const newStart = new Date(currentWeekStart);
        newStart.setDate(newStart.getDate() + direction * 7);
        changeWeek(newStart);
    }

    function goToToday() {
        changeWeek(getMonday(new Date()));
    }

    function handleCellClick(day, hour) {
        const now = new Date();
        const slotDate = new Date(day);
        slotDate.setHours(hour, 0, 0, 0);
        if (slotDate < now) return;

        setSelectedSlot({
            date: formatDate(day),
            startTime: `${String(hour).padStart(2, '0')}:00`,
            hour,
        });
        setShowModal(true);
    }

    function handleReservationClick(e, reservation) {
        e.stopPropagation();
        setShowDetail(reservation);
    }

    function getReservationsForCell(day, hour) {
        const dateStr = formatDate(day);
        return reservations.filter((r) => {
            if (r.date !== dateStr) return false;
            const startHour = parseInt(r.start_time.split(':')[0]);
            const startMin = parseInt(r.start_time.split(':')[1]);
            const startInMinutes = startHour * 60 + startMin;
            const endInMinutes = startInMinutes + r.duration;
            const cellStart = hour * 60;
            const cellEnd = cellStart + 60;
            return startInMinutes < cellEnd && endInMinutes > cellStart;
        });
    }

    function isReservationStart(reservation, hour) {
        const startHour = parseInt(reservation.start_time.split(':')[0]);
        return startHour === hour;
    }

    function isToday(date) {
        const today = new Date();
        return date.toDateString() === today.toDateString();
    }

    function isPast(day, hour) {
        const now = new Date();
        const slotDate = new Date(day);
        slotDate.setHours(hour, 0, 0, 0);
        return slotDate < now;
    }

    const dayNames = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
    const monthNames = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

    const weekLabel = (() => {
        const start = days[0];
        const end = days[6];
        if (start.getMonth() === end.getMonth()) {
            return `${start.getDate()} – ${end.getDate()} ${monthNames[start.getMonth()]} ${start.getFullYear()}`;
        }
        return `${start.getDate()} ${monthNames[start.getMonth()]} – ${end.getDate()} ${monthNames[end.getMonth()]} ${end.getFullYear()}`;
    })();

    return (
        <div>
            {/* En-tête : transport */}
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="font-caps text-3xl uppercase tracking-normal text-cream">Salle de répét</h1>
                    <p className="mt-1 text-sm text-muted-foreground">{weekLabel}</p>
                </div>
                <div className="flex items-center gap-2">
                    {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Chargement des réservations" />}
                    <Button variant="ghost" size="icon-sm" className="surface-control" onClick={() => navigateWeek(-1)} aria-label="Semaine précédente">
                        <ChevronLeft />
                    </Button>
                    <Button variant="ghost" size="sm" className="surface-control" onClick={goToToday}>Aujourd&apos;hui</Button>
                    <Button variant="ghost" size="icon-sm" className="surface-control" onClick={() => navigateWeek(1)} aria-label="Semaine suivante">
                        <ChevronRight />
                    </Button>
                    <Button size="sm" className="ml-1" onClick={() => { setSelectedSlot(null); setShowModal(true); }}>
                        <Plus />Réserver
                    </Button>
                </div>
            </div>

            {fetchError && (
                <div className="mb-4 rounded-md border border-vu/40 bg-vu/10 px-4 py-2 text-sm text-vu">
                    {fetchError}
                </div>
            )}

            {/* La grille défile dans son cadre : les jours (en haut) et les heures
                (à gauche) restent toujours visibles. */}
            <div ref={stripRef} className="surface max-h-[calc(100dvh-20.5rem)] min-h-[320px] overflow-auto overscroll-x-contain rounded-xl md:max-h-[calc(100dvh-13.5rem)]">
                {/* La clé sur la semaine force le remontage → rejoue le glissement
                    directionnel à chaque changement de semaine (scrub multipiste). */}
                <div
                    key={formatDate(currentWeekStart)}
                    className={cn(
                        'grid min-w-[760px] grid-cols-[56px_repeat(7,minmax(0,1fr))] animate-in fade-in duration-200 ease-out md:min-w-0',
                        slideDir === 'right' && 'slide-in-from-right-4',
                        slideDir === 'left' && 'slide-in-from-left-4'
                    )}
                >
                    {/* Coin de la réglette (sticky : reste visible au scroll mobile) */}
                    <div className="sticky left-0 top-0 z-30 border-b border-r border-border surface-head" />
                    {days.map((day, i) => (
                        <div key={i} className={'sticky top-0 z-[25] border-b border-border surface-head px-1 py-2 text-center'}>
                            <div className={cn('text-xs', isToday(day) ? 'font-medium text-signal' : 'text-muted-foreground')}>
                                {dayNames[i]}
                            </div>
                            <div className={cn('mx-auto mt-1 flex h-7 w-7 items-center justify-center rounded-full text-base font-semibold leading-none tabular-nums', isToday(day) ? 'bg-signal text-primary-foreground' : 'text-cream')}>
                                {day.getDate()}
                            </div>
                        </div>
                    ))}

                    {/* Lignes horaires */}
                    {hours.map((hour) => (
                        <Fragment key={hour}>
                            <div className="sticky left-0 z-[22] flex min-h-[60px] items-start justify-end border-r border-border surface-head px-2 pt-1 text-xs tabular-nums text-muted-foreground">
                                {String(hour).padStart(2, '0')}:00
                            </div>
                            {days.map((day, dayIdx) => {
                                const cellReservations = getReservationsForCell(day, hour);
                                const past = isPast(day, hour);
                                // heure entièrement prise (par une ou plusieurs réservations) :
                                // rien à réserver, même sur le bord
                                const taken = cellReservations.reduce((total, r) => {
                                    const [h, m] = r.start_time.split(':').map(Number);
                                    const start = h * 60 + m;
                                    return total + Math.max(0, Math.min(start + r.duration, (hour + 1) * 60) - Math.max(start, hour * 60));
                                }, 0) >= 60;
                                const today = isToday(day);
                                const playhead = now.getHours() === hour;

                                return (
                                    <div
                                        key={`${dayIdx}-${hour}`}
                                        onClick={() => !past && !taken && handleCellClick(day, hour)}
                                        className={cn(
                                            'relative min-h-[60px] border-border p-0.5',
                                            dayIdx < 6 && 'border-r',
                                            hour < 22 && 'border-b',
                                            past ? 'slot-blocked cursor-not-allowed' : !taken && 'slot-free cursor-pointer'
                                        )}
                                    >
                                        {playhead && (
                                            <div className="pointer-events-none absolute inset-x-0 z-20" style={{ top: `${now.getMinutes()}px` }}>
                                                <div className={cn('relative', today ? 'h-[2px] bg-vu' : 'h-px bg-vu/25')}>
                                                    {today && <span className="absolute -left-1 -top-[3px] h-2 w-2 rounded-full bg-vu" />}
                                                </div>
                                            </div>
                                        )}
                                        {cellReservations.map((r) => {
                                            const color = r.groups?.color || '#FFAA2B';
                                            // Créneaux courts (≤30 min ≈ 26 px) : trop bas pour afficher
                                            // groupe + horaire → on les déploie au survol pour tout révéler.
                                            const isShort = r.duration < 60;
                                            const over = isOver(r, now);
                                            return isReservationStart(r, hour) && (
                                                <button
                                                    key={r.id}
                                                    onClick={(e) => handleReservationClick(e, r)}
                                                    className={cn(
                                                        'group/clip absolute inset-x-0.5 z-10 flex flex-col overflow-hidden rounded-md border-l-[3px] px-1.5 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/60 text-left transition-[height,filter,box-shadow,opacity] hover:z-20 hover:brightness-110',
                                                        // Révélation intentionnelle des clips quand les données arrivent
                                                        // (sinon ils « poppent » après le slide de la grille).
                                                        !loading && 'animate-in fade-in duration-200',
                                                        // Réservation passée : atténuée (régression du opacity-40 retiré de la cellule).
                                                        over && 'opacity-55',
                                                        isShort && 'hover:h-[58px]! hover:overflow-visible hover:shadow-lg hover:shadow-black/40'
                                                    )}
                                                    style={{
                                                        top: `${parseInt(r.start_time.split(':')[1]) + 2}px`,
                                                        height: `${(r.duration / 60) * 60 - 4}px`,
                                                        borderLeftColor: color,
                                                        backgroundColor: `color-mix(in srgb, ${color} 30%, #191816)`,
                                                    }}
                                                >
                                                    {/* Créneau court au repos : une seule ligne lisible (groupe + heure).
                                                        Le détail complet apparaît au survol, quand le clip se déploie. */}
                                                    {isShort && (
                                                        <span className="flex items-center gap-1 truncate text-[10px] font-semibold leading-tight text-cream group-hover/clip:hidden">
                                                            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                                                            <span className="truncate">{r.groups?.name || r.title}</span>
                                                            <span className="ml-auto shrink-0 font-normal text-cream/75 tabular-nums">{over ? 'Fini' : r.start_time.slice(0, 5)}</span>
                                                        </span>
                                                    )}
                                                    <span className={cn('flex items-center gap-1 truncate text-[11px] font-semibold leading-tight text-cream', isShort && 'hidden group-hover/clip:flex')}>
                                                        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                                                        <span className="truncate">{r.title}</span>
                                                        {over && <span className="ml-auto shrink-0 font-medium">Fini</span>}
                                                    </span>
                                                    <span className={cn('truncate text-[11px] leading-tight text-cream/70', isShort && 'hidden group-hover/clip:block')}>{r.groups?.name}</span>
                                                    <span className={cn('relative mt-auto text-[11px] text-cream/75 tabular-nums', isShort && 'hidden group-hover/clip:block')}>
                                                        {r.start_time.slice(0, 5)}–{getEndTime(r.start_time, r.duration)}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                );
                            })}
                        </Fragment>
                    ))}
                </div>
            </div>

            {/* Légende des couleurs */}
            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
                {groups.map((g) => (
                    <span key={g.id} className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: g.color }} />
                        {g.name}
                    </span>
                ))}
            </div>

            {/* Modales */}
            {showModal && (
                <ReservationModal
                    slot={selectedSlot}
                    onClose={() => {
                        setShowModal(false);
                        setSelectedSlot(null);
                    }}
                    onCreated={() => {
                        setShowModal(false);
                        setSelectedSlot(null);
                        clearCache('resa:'); // une série touche plusieurs semaines
                        fetchReservations();
                    }}
                />
            )}

            {showDetail && (
                <ReservationDetail
                    reservation={showDetail}
                    onClose={() => setShowDetail(null)}
                    onDeleted={() => {
                        setShowDetail(null);
                        clearCache('resa:');
                        fetchReservations();
                    }}
                />
            )}
        </div>
    );
}

function getEndTime(startTime, duration) {
    const [h, m] = startTime.split(':').map(Number);
    const totalMinutes = h * 60 + m + duration;
    const endH = Math.floor(totalMinutes / 60);
    const endM = totalMinutes % 60;
    return `${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`;
}
