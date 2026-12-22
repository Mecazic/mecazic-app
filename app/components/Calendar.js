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
    const monthNames = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];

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
                    <h1 className="font-caps text-2xl font-extrabold uppercase tracking-normal text-cream">Salle de répét</h1>
                    <p className="mt-0.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">{weekLabel}</p>
                </div>
                <div className="flex items-center gap-2">
                    {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Chargement des réservations" />}
                    <Button variant="ghost" size="icon-sm" className="glass-control transition hover:bg-transparent hover:brightness-110 active:scale-[0.96]" onClick={() => navigateWeek(-1)} aria-label="Semaine précédente">
                        <ChevronLeft />
                    </Button>
                    <Button variant="ghost" size="sm" className="glass-control transition hover:bg-transparent hover:brightness-110 active:scale-[0.96]" onClick={goToToday}>Aujourd&apos;hui</Button>
                    <Button variant="ghost" size="icon-sm" className="glass-control transition hover:bg-transparent hover:brightness-110 active:scale-[0.96]" onClick={() => navigateWeek(1)} aria-label="Semaine suivante">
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

            {/* Arrangement multipiste — scrollable horizontalement sur mobile
                (7 colonnes écrasées sinon), pleine largeur dès md. */}
            <div ref={stripRef} className="glass-deep animate-in fade-in slide-in-from-bottom-1 overflow-x-auto overflow-y-hidden overscroll-x-contain rounded-xl duration-500">
                {/* La clé sur la semaine force le remontage → rejoue le glissement
                    directionnel à chaque changement de semaine (scrub multipiste). */}
                <div
                    key={formatDate(currentWeekStart)}
                    className={cn(
                        'grid min-w-[760px] grid-cols-[56px_repeat(7,minmax(0,1fr))] animate-in fade-in duration-[250ms] ease-out md:min-w-0',
                        slideDir === 'right' && 'slide-in-from-right-12',
                        slideDir === 'left' && 'slide-in-from-left-12'
                    )}
                >
                    {/* Coin de la réglette (sticky : reste visible au scroll mobile) */}
                    <div className="ruler sticky left-0 z-30 border-b border-r border-border" />
                    {days.map((day, i) => (
                        <div key={i} className={cn('border-b border-border px-1 py-2 text-center', isToday(day) && 'shadow-[inset_2px_0_0_var(--signal)]')}>
                            <div className={cn('text-[10px] font-medium uppercase tracking-[0.12em]', isToday(day) ? 'text-signal' : 'text-muted-foreground')}>
                                {dayNames[i]}
                            </div>
                            <div className={cn('mt-0.5 flex items-center justify-center gap-1 font-mono text-lg font-bold leading-none', isToday(day) ? 'text-signal' : 'text-cream')}>
                                {day.getDate()}
                                {isToday(day) && <span className="h-1.5 w-1.5 rounded-full bg-vu shadow-[0_0_6px_var(--vu)]" />}
                            </div>
                        </div>
                    ))}

                    {/* Lignes horaires */}
                    {hours.map((hour) => (
                        <Fragment key={hour}>
                            <div className="ruler sticky left-0 z-30 flex min-h-[60px] items-start justify-end border-b border-border px-2 pt-1 font-mono text-[11px] tracking-tight text-muted-foreground">
                                {String(hour).padStart(2, '0')}:00
                            </div>
                            {days.map((day, dayIdx) => {
                                const cellReservations = getReservationsForCell(day, hour);
                                const past = isPast(day, hour);
                                const today = isToday(day);
                                const playhead = now.getHours() === hour;

                                return (
                                    <div
                                        key={`${dayIdx}-${hour}`}
                                        onClick={() => !past && handleCellClick(day, hour)}
                                        className={cn(
                                            'relative min-h-[60px] border-b border-r border-border p-0.5 last:border-r-0',
                                            past ? 'slot-blocked cursor-not-allowed' : 'slot-free cursor-pointer',
                                            // Repère « aujourd'hui » = rail vertical ambre (pas un wash de fond
                                            // qui écrasait le contraste du survol). Continu sur toute la colonne.
                                            today && 'shadow-[inset_2px_0_0_var(--signal)]'
                                        )}
                                    >
                                        {playhead && (
                                            <div className="pointer-events-none absolute inset-x-0 z-20" style={{ top: `${now.getMinutes()}px` }}>
                                                <div className={cn('relative', today ? 'h-[2px] bg-vu shadow-[0_0_8px_rgba(232,67,31,0.8)]' : 'h-px bg-vu/30')}>
                                                    {today && (
                                                        <>
                                                            <span className="absolute -left-px -top-1 h-0 w-0 border-y-[5px] border-l-[7px] border-y-transparent border-l-vu" />
                                                            <span className="absolute -top-[8px] right-1 rounded-[3px] bg-vu px-1 font-mono text-[9px] font-semibold leading-[14px] text-cream tabular-nums">
                                                                {String(now.getHours()).padStart(2, '0')}:{String(now.getMinutes()).padStart(2, '0')}
                                                            </span>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                        {cellReservations.map((r) => {
                                            const color = r.groups?.color || '#FFAA2B';
                                            // Créneaux courts (≤30 min ≈ 26 px) : trop bas pour afficher
                                            // groupe + horaire → on les déploie au survol pour tout révéler.
                                            const isShort = r.duration < 60;
                                            return isReservationStart(r, hour) && (
                                                <button
                                                    key={r.id}
                                                    onClick={(e) => handleReservationClick(e, r)}
                                                    className={cn(
                                                        'group/clip absolute inset-x-0.5 z-10 flex flex-col overflow-hidden rounded-sm border-l-[3px] px-1.5 py-1 text-left transition-[height,filter,box-shadow,opacity] hover:z-30 hover:brightness-110 hover:ring-1 hover:ring-cream/25',
                                                        // Révélation intentionnelle des clips quand les données arrivent
                                                        // (sinon ils « poppent » après le slide de la grille).
                                                        !loading && 'animate-in fade-in slide-in-from-bottom-1 duration-200',
                                                        // Réservation passée : atténuée (régression du opacity-40 retiré de la cellule).
                                                        past && 'opacity-45',
                                                        isShort && 'hover:h-[58px]! hover:overflow-visible hover:shadow-lg hover:shadow-black/40'
                                                    )}
                                                    style={{
                                                        top: `${parseInt(r.start_time.split(':')[1]) + 2}px`,
                                                        height: `${(r.duration / 60) * 60 - 4}px`,
                                                        borderLeftColor: color,
                                                        backgroundColor: `color-mix(in srgb, ${color} 33%, #16130F)`,
                                                        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08)',
                                                    }}
                                                >
                                                    {/* Texture waveform en pied de clip */}
                                                    <span
                                                        className="clip-wave pointer-events-none absolute inset-x-0 bottom-0 h-2.5 opacity-45 transition-opacity group-hover/clip:opacity-70"
                                                        style={{ color }}
                                                        aria-hidden="true"
                                                    />
                                                    {/* Créneau court au repos : une seule ligne lisible (groupe + heure).
                                                        Le détail complet apparaît au survol, quand le clip se déploie. */}
                                                    {isShort && (
                                                        <span className="flex items-center gap-1 truncate text-[10px] font-semibold leading-tight text-cream group-hover/clip:hidden">
                                                            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                                                            <span className="truncate">{r.groups?.name || r.title}</span>
                                                            <span className="ml-auto shrink-0 font-mono font-normal text-cream/75 tabular-nums">{r.start_time.slice(0, 5)}</span>
                                                        </span>
                                                    )}
                                                    <span className={cn('flex items-center gap-1 truncate text-[11px] font-semibold leading-tight text-cream', isShort && 'hidden group-hover/clip:flex')}>
                                                        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                                                        <span className="truncate">{r.title}</span>
                                                    </span>
                                                    <span className={cn('truncate text-[10px] leading-tight text-cream/60', isShort && 'hidden group-hover/clip:block')}>{r.groups?.name}</span>
                                                    <span className={cn('relative mt-auto font-mono text-[10px] text-cream/75 tabular-nums', isShort && 'hidden group-hover/clip:block')}>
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

            {/* Légende : pistes (groupes) */}
            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="text-[10px] font-medium uppercase tracking-[0.15em] text-muted-foreground">Pistes</span>
                {groups.map((g) => (
                    <span key={g.id} className="flex items-center gap-2 text-xs text-cream">
                        <span className="h-2.5 w-2.5 rounded-[2px]" style={{ backgroundColor: g.color }} />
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
