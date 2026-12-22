'use client';

import { useState, useEffect, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import SetModal from './SetModal';
import SongModal from './SongModal';
import AddFromRepertoireModal from './AddFromRepertoireModal';
import AddRepertoireSongModal from './AddRepertoireSongModal';
import StageMode from './StageMode';
import PrintSetlist from './PrintSetlist';
import PrintSongbook from './PrintSongbook';
import {
    DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
} from '@/app/components/ui/dropdown-menu';
import { setlistText, playedKey, moveItem, matchRepertoire, readiness, songClock } from '@/lib/setlist';
import SortableRows from './SortableRows';
import { concertIcs, programText, downloadIcs } from '@/lib/ics';
import { cn } from '@/lib/utils';
import { localDay, dayLabel } from '@/lib/when';
import { collapseOut } from '@/lib/motion';
import { ProgrammeSkeleton } from '@/app/components/ui/skeletons';
import Link from 'next/link';
import {
    ArrowLeft, CalendarDays, MapPin, Plus, ChevronUp, ChevronDown,
    Pencil, Trash2, Music, MessageSquare, Mic2, ListMusic, Maximize2, PenLine,
    MoreHorizontal, Printer, Copy, Check, AlertTriangle, GripVertical, CalendarPlus, CalendarClock, BookOpen,
} from 'lucide-react';
import { useRepertoireV2, transposeOf, saveTransposeOf, statusOf, useKeyName } from '@/lib/repertoire';
import { keepSame, keepSameMap, useRefreshOnReturn } from '@/lib/refresh';

import { Button } from '@/app/components/ui/button';
import { useConfirm } from '@/app/components/ui/confirm-dialog';

export default function ConcertDetail({ concert, onBack, onRefresh, groups, user, profile }) {
    const [sets, setSets] = useState([]);
    const [songs, setSongs] = useState({});
    const [loading, setLoading] = useState(true);
    const [expandedSet, setExpandedSet] = useState(null);
    const [showSetModal, setShowSetModal] = useState(false);
    const [editSet, setEditSet] = useState(null);
    const [showSongModal, setShowSongModal] = useState(false);
    const [editSong, setEditSong] = useState(null);
    const [activeSongSetId, setActiveSongSetId] = useState(null);
    const [repertoires, setRepertoires] = useState({}); // group_id → morceaux du répertoire
    const [rehearsals, setRehearsals] = useState({}); // group_id → réservations de salle d'ici le concert
    const [pickerSet, setPickerSet] = useState(null);
    const [stage, setStage] = useState(null); // { songs, index }
    const [printSet, setPrintSet] = useState(null);
    const [bookSet, setBookSet] = useState(null);
    const [repAdd, setRepAdd] = useState(null); // { set, song } : chanson de setlist à ajouter au répertoire
    const [copiedSet, setCopiedSet] = useState(null);
    const [copiedProgram, setCopiedProgram] = useState(false);
    const [, setTick] = useState(0);
    const v2 = useRepertoireV2();
    const keyName = useKeyName();
    const isAdmin = profile?.role === 'admin';
    // Les membres d'un groupe gèrent eux-mêmes son passage et sa setlist (la RLS l'autorise déjà).
    const canManage = (set) => isAdmin || (profile?.groups || []).some((g) => g.id === set?.group_id);
    const { confirm, notice, confirmUi } = useConfirm();

    useEffect(() => {
        fetchSets();
    }, [concert.id]);

    // La roue n'apparaît qu'au premier chargement : ensuite on rafraîchit en silence
    // (sinon tout le programme clignote à chaque déplacement ou suppression).
    // Tout est lu avant d'être affiché : passages et chansons arrivent ensemble.
    // quiet : rafraîchissement en arrière-plan → une erreur réseau ne vide rien.
    const firstLoad = useRef(true);
    const fetchSets = async ({ quiet = false } = {}) => {
        if (firstLoad.current) setLoading(true);
        const failed = (r) => quiet && r.error;
        const setsRes = await supabase
            .from('concert_sets')
            .select('*, groups(name, color)')
            .eq('concert_id', concert.id)
            .order('set_order');
        if (failed(setsRes)) return;
        const setsData = setsRes.data || [];

        // Répertoires des groupes à l'affiche : setlist depuis le répertoire + mode scène
        const groupIds = [...new Set(setsData.map((s) => s.group_id).filter(Boolean))];
        const today = localDay();
        const setIds = setsData.map((s) => s.id);
        const none = Promise.resolve({ data: [] });
        const [repRes, resaRes, songsRes] = await Promise.all([
            groupIds.length ? supabase.from('group_repertoire').select('*').in('group_id', groupIds) : none,
            // Répétitions (réservations de la salle) de chaque groupe d'ici le concert
            groupIds.length && concert.date >= today
                ? supabase
                    .from('reservations')
                    .select('id, group_id, date, start_time, duration')
                    .in('group_id', groupIds)
                    .gte('date', today)
                    .lte('date', concert.date)
                    .order('date')
                    .order('start_time')
                : none,
            setIds.length ? supabase.from('set_songs').select('*').in('set_id', setIds).order('song_order') : none,
        ]);
        if ([repRes, resaRes, songsRes].some(failed)) return;
        const group = (rows, key) => {
            const out = {};
            (rows || []).forEach((r) => { (out[r[key]] ||= []).push(r); });
            return out;
        };

        setSets((list) => keepSame(list, setsData));
        setRepertoires((m) => keepSameMap(m, group(repRes.data, 'group_id')));
        setRehearsals((m) => keepSameMap(m, group(resaRes.data, 'group_id')));
        setSongs((m) => keepSameMap(m, group(songsRes.data, 'set_id')));
        setLoading(false);
        firstLoad.current = false;
    };
    // retour sur l'onglet, ou toutes les 2 min : la setlist modifiée par un autre
    // groupe arrive ; jamais pendant un glisser-déposer ou une fenêtre ouverte
    useRefreshOnReturn(() => {
        if (showSetModal || showSongModal || pickerSet || repAdd || printSet || bookSet || stage) return;
        if (document.querySelector('[data-dragging]')) return;
        fetchSets({ quiet: true });
    }, { enabled: !loading });

    const handleDeleteSet = async (setId, rowEl) => {
        const ok = await confirm({
            title: 'Supprimer ce passage ?',
            description: 'Le passage et toutes ses chansons seront supprimés du programme.',
            actionLabel: 'Supprimer',
            destructive: true,
        });
        if (!ok) return;
        const [restore, { error }] = await Promise.all([
            collapseOut(rowEl),
            supabase.from('concert_sets').delete().eq('id', setId).then((r) => r, (err) => ({ error: err })),
        ]);
        try {
            if (error) {
                restore();
                console.error('Erreur suppression set:', error);
                await notice({ title: 'La suppression a échoué', description: error.message || 'Erreur inattendue — réessaie.' });
                return;
            }
            setSets((list) => list.filter((s) => s.id !== setId));
            fetchSets();
            onRefresh();
        } catch (err) {
            console.error('Exception handleDeleteSet:', err);
            await notice({ title: 'La suppression a échoué', description: 'Erreur inattendue — réessaie.' });
        }
    };

    const handleDeleteSong = async (songId, rowEl) => {
        const ok = await confirm({
            title: 'Supprimer cette chanson ?',
            description: 'Elle sera retirée de la setlist.',
            actionLabel: 'Supprimer',
            destructive: true,
        });
        if (!ok) return;
        // la ligne se replie, puis quitte l'état local ; si la suppression échoue,
        // setSongs(before) la recrée (nouveau nœud, sans les styles de sortie)
        await collapseOut(rowEl);
        const before = songs;
        setSongs((m) => Object.fromEntries(Object.entries(m).map(([k, list]) => [k, list.filter((x) => x.id !== songId)])));
        try {
            const { error } = await supabase.from('set_songs').delete().eq('id', songId);
            if (error) {
                console.error('Erreur suppression chanson:', error);
                setSongs(before);
                await notice({ title: 'La suppression a échoué', description: error.message });
                return;
            }
            fetchSets();
        } catch (err) {
            console.error('Exception handleDeleteSong:', err);
            await notice({ title: 'La suppression a échoué', description: 'Erreur inattendue — réessaie.' });
        }
    };

    // Déplacement : on réordonne localement tout de suite, puis on renumérote
    // toute la liste en base (0, 1, 2…) → plus de doublons d'ordre qui bloquent ↑/↓.
    const reorder = (list, idx, direction, field) => moveItem(list, idx, idx + direction, field);

    const persistOrder = async (table, field, changed) => {
        const results = await Promise.all(changed.map((c) => supabase.from(table).update({ [field]: c.value }).eq('id', c.id)));
        const failed = results.find((r) => r.error);
        if (failed) await notice({ title: 'Le déplacement n\'a pas été enregistré', description: failed.error.message });
        fetchSets();
    };

    const handleMoveSet = async (setId, direction) => {
        const r = reorder(sets, sets.findIndex((s) => s.id === setId), direction, 'set_order');
        if (!r) return;
        setSets(r.renumbered);
        await persistOrder('concert_sets', 'set_order', r.changed);
    };

    const handleMoveSong = async (setId, songId, direction) => {
        const list = songs[setId] || [];
        const r = reorder(list, list.findIndex((s) => s.id === songId), direction, 'song_order');
        if (!r) return;
        setSongs((m) => ({ ...m, [setId]: r.renumbered }));
        await persistOrder('set_songs', 'song_order', r.changed);
    };

    // Glisser-déposer : le morceau `from` va directement à la place `to`
    const handleDropSong = async (setId, from, to) => {
        const r = moveItem(songs[setId] || [], from, to, 'song_order');
        if (!r) return;
        setSongs((m) => ({ ...m, [setId]: r.renumbered }));
        await persistOrder('set_songs', 'song_order', r.changed);
    };

    // Prochain numéro d'ordre libre d'une setlist (après le plus grand, pas « la longueur »)
    const nextSongOrder = (setId) => (songs[setId] || []).reduce((m, s) => Math.max(m, s.song_order ?? -1), -1) + 1;

    // Morceau du répertoire correspondant à une chanson de setlist (même titre).
    const matchSong = (set, song) => matchRepertoire(repertoires[set.group_id], song.title);

    // La setlist d'un passage, prête pour le mode scène (dans l'ordre du passage).
    const stageSongsFor = (set) => (songs[set.id] || []).map((ss) => {
        const r = matchSong(set, ss);
        const extra = [ss.assignments && `Qui joue quoi : ${ss.assignments}`, ss.notes].filter(Boolean).join('\n');
        if (r) return { ...r, notes: [extra, r.notes].filter(Boolean).join('\n') };
        return { id: `set-${ss.id}`, title: ss.title, artist: set.groups?.name || '', lyrics: '', notes: extra, duration_seconds: ss.duration_seconds };
    });

    // Lignes de setlist enrichies du répertoire (tonalité jouée, BPM, capo, statut)
    const itemsFor = (set) => (songs[set.id] || []).map((song) => {
        const rep = matchSong(set, song);
        return { song, rep, key: rep ? playedKey(rep, transposeOf(rep, v2)) : '' };
    });

    // Carnet du set : grilles du répertoire dans l'ordre du passage, tonalité du groupe
    const songbookFor = (set) => (songs[set.id] || []).map((ss) => {
        const r = matchSong(set, ss);
        return {
            id: ss.id,
            title: ss.title,
            artist: r?.artist || '',
            lyrics: r?.lyrics || '',
            song_key: r?.song_key || '',
            capo: r?.capo || 0,
            bpm: r?.bpm || null,
            steps: r ? transposeOf(r, v2) : 0,
            note: [ss.assignments && `Qui joue quoi : ${ss.assignments}`, ss.notes].filter(Boolean).join(' — '),
        };
    });
    // Chanson de setlist ajoutée au répertoire : la ligne s'y rattache tout de suite
    // (titre de la setlist aligné sur celui du répertoire s'il diffère : « Highway
    // to Hel » → « Highway to Hell »), d'où tonalité, statut, grille et mode scène.
    const repertoireAdded = async (created) => {
        const target = repAdd;
        setRepAdd(null);
        if (!created || !target) return;
        const list = Array.isArray(created) ? created : [created];
        setRepertoires((m) => ({ ...m, [target.set.group_id]: [...(m[target.set.group_id] || []), ...list] }));
        if (Array.isArray(created)) return; // liste collée : ajout seulement, pas de renommage
        const rep = created;
        if (matchRepertoire([rep], target.song.title)) return;
        const { error } = await supabase.from('set_songs').update({ title: rep.title }).eq('id', target.song.id);
        if (error) { console.error('Renommage de la chanson de setlist :', error); return; }
        setSongs((m) => ({ ...m, [target.set.id]: (m[target.set.id] || []).map((s) => (s.id === target.song.id ? { ...s, title: rep.title } : s)) }));
    };

    const hasSheets = (set) => (songs[set.id] || []).some((ss) => (matchSong(set, ss)?.lyrics || '').trim());

    const copySetlist = async (set) => {
        const text = setlistText({
            concertName: concert.name,
            date: formattedDate,
            groupName: set.groups?.name || 'Groupe',
            startTime: set.start_time,
            durationMinutes: set.duration_minutes,
            items: itemsFor(set),
        });
        try {
            await navigator.clipboard.writeText(text);
            setCopiedSet(set.id);
            setTimeout(() => setCopiedSet((id) => (id === set.id ? null : id)), 2200);
        } catch {
            await notice({ title: 'Copie impossible', description: 'Le navigateur a refusé l\'accès au presse-papiers.' });
        }
    };

    // ---- Concert entier : agenda (.ics) et programme à partager
    const myGroupIds = (profile?.groups || []).map((g) => g.id);
    const concertUrl = () => `${window.location.origin}/concerts?c=${concert.id}`;

    const addToCalendar = () => {
        const ics = concertIcs(concert, sets, { songsBySet: songs, myGroupIds, url: concertUrl() });
        const slug = (concert.name || 'concert').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
        downloadIcs(`${slug || 'concert'}-${concert.date}.ics`, ics);
    };

    const copyProgram = async () => {
        const text = `${programText(concert, sets, { songsBySet: songs, dateLabel: formattedDate })}\n\n${concertUrl()}`;
        try {
            await navigator.clipboard.writeText(text);
            setCopiedProgram(true);
            setTimeout(() => setCopiedProgram(false), 2200);
        } catch {
            await notice({ title: 'Copie impossible', description: 'Le navigateur a refusé l\'accès au presse-papiers.' });
        }
    };

    const openStage = (set, index = 0) => {
        const list = stageSongsFor(set);
        if (list.length) setStage({ songs: list, index });
    };

    const formatDuration = (seconds) => {
        const m = Math.floor(seconds / 60);
        const s = seconds % 60;
        return `${m}:${String(s).padStart(2, '0')}`;
    };

    const formatTime = (timeStr) => {
        if (!timeStr) return '--:--';
        return timeStr.slice(0, 5);
    };

    const totalDuration = sets.reduce((sum, s) => sum + (s.duration_minutes || 0), 0);
    const totalSongs = Object.values(songs).reduce((sum, arr) => sum + arr.length, 0);

    const getSetSongsDuration = (setId) => {
        return (songs[setId] || []).reduce((sum, s) => sum + (s.duration_seconds || 0), 0);
    };

    const dayNames = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
    const monthNames = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

    const concertDate = new Date(concert.date + 'T00:00:00');
    const formattedDate = `${dayNames[concertDate.getDay()]} ${concertDate.getDate()} ${monthNames[concertDate.getMonth()]} ${concertDate.getFullYear()}`;

    const iconBtn = 'flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-panel hover:text-cream disabled:pointer-events-none disabled:opacity-30';

    return (
        <div className="animate-in fade-in duration-300">
            {/* En-tête */}
            <div className="mb-6">
                <button
                    onClick={onBack}
                    className="mb-3 flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-cream"
                >
                    <ArrowLeft className="h-4 w-4" />
                    Retour
                </button>
                <h1 className="font-caps text-3xl font-extrabold uppercase tracking-normal text-cream">
                    {concert.name}
                </h1>
                <div className="mt-2 flex flex-wrap gap-4 text-sm text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                        <CalendarDays className="h-4 w-4 text-signal" />{formattedDate}
                    </span>
                    {concert.location && (
                        <span className="flex items-center gap-1.5">
                            <MapPin className="h-4 w-4 text-signal" />{concert.location}
                        </span>
                    )}
                </div>
                {concert.description && (
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{concert.description}</p>
                )}
                <div className="mt-4 flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" onClick={addToCalendar} aria-label="Ajouter à mon agenda" title="Télécharge un fichier .ics (Google Agenda, Apple Calendrier, Outlook)">
                        <CalendarPlus className="h-3.5 w-3.5" />
                        <span className="sm:hidden">Agenda</span>
                        <span className="hidden sm:inline">Ajouter à mon agenda</span>
                    </Button>
                    <Button variant="outline" size="sm" onClick={copyProgram} disabled={!sets.length} aria-label={copiedProgram ? 'Programme copié' : 'Copier le programme'} title="Le programme complet, à coller dans WhatsApp">
                        {copiedProgram ? <Check className="h-3.5 w-3.5 text-chart-3" /> : <Copy className="h-3.5 w-3.5" />}
                        {copiedProgram ? (
                            'Copié'
                        ) : (
                            <>
                                <span className="sm:hidden">Programme</span>
                                <span className="hidden sm:inline">Copier le programme</span>
                            </>
                        )}
                    </Button>
                </div>
            </div>

            {/* Barre de stats */}
            <div className="glass mb-5 flex gap-8 rounded-xl px-6 py-4">
                <div className="flex flex-col items-center">
                    <span className="font-mono text-2xl font-extrabold text-signal">{sets.length}</span>
                    <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                        Passage{sets.length !== 1 ? 's' : ''}
                    </span>
                </div>
                <div className="flex flex-col items-center">
                    <span className="font-mono text-2xl font-extrabold text-signal">{totalSongs}</span>
                    <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                        Chanson{totalSongs !== 1 ? 's' : ''}
                    </span>
                </div>
                <div className="flex flex-col items-center">
                    <span className="font-mono text-2xl font-extrabold text-signal">{totalDuration}</span>
                    <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                        min totales
                    </span>
                </div>
            </div>

            {/* Barre de progression (bus de mix) */}
            {sets.length > 0 && (
                <div className="mb-6">
                    <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-panel">
                        {sets.map((set) => {
                            const width = totalDuration > 0
                                ? (set.duration_minutes / totalDuration) * 100
                                : 100 / sets.length;
                            return (
                                <div
                                    key={set.id}
                                    className="h-full rounded-full"
                                    style={{
                                        width: `${width}%`,
                                        backgroundColor: set.groups?.color || '#666',
                                    }}
                                    title={`${set.groups?.name}: ${set.duration_minutes} min`}
                                />
                            );
                        })}
                    </div>
                    <div className="mt-1.5 flex flex-wrap justify-around gap-x-3 text-[11px] font-semibold">
                        {sets.map(set => (
                            <span key={set.id} style={{ color: set.groups?.color || '#666' }}>
                                {set.groups?.name}
                            </span>
                        ))}
                    </div>
                </div>
            )}

            {/* Programme */}
            {loading ? (
                <ProgrammeSkeleton />
            ) : (
                <div className="glass rounded-xl p-6 animate-in fade-in duration-300">
                    <div className="mb-6 flex items-center justify-between">
                        <h2 className="font-display text-lg font-bold tracking-normal text-cream">Programme</h2>
                        <Button
                            size="sm"
                            onClick={() => { setEditSet(null); setShowSetModal(true); }}
                        >
                            <Plus className="h-4 w-4" />
                            Ajouter un passage
                        </Button>
                    </div>

                    {sets.length === 0 ? (
                        <div className="flex flex-col items-center gap-2 py-12 text-center">
                            <Mic2 className="h-10 w-10 text-muted-foreground/40" />
                            <h3 className="font-semibold text-cream">Aucun passage prévu</h3>
                            <p className="text-sm text-muted-foreground">Ajoute le premier groupe au programme.</p>
                        </div>
                    ) : (
                        <div>
                            {sets.map((set, index) => {
                                const setSongs = songs[set.id] || [];
                                const isExpanded = expandedSet === set.id;
                                const songsDuration = getSetSongsDuration(set.id);
                                const fillPercent = set.duration_minutes > 0
                                    ? Math.min(100, (songsDuration / 60 / set.duration_minutes) * 100)
                                    : 0;
                                // setlist plus longue que le passage : de combien
                                const overBy = set.duration_minutes > 0 ? songsDuration - set.duration_minutes * 60 : 0;
                                // heure prévue de chaque morceau (début du passage + durées cumulées)
                                const clock = songClock(set.start_time, setSongs);
                                const color = set.groups?.color || '#666';

                                return (
                                    <div key={set.id} data-row className="flex gap-4">
                                        {/* Connecteur */}
                                        <div className="flex w-6 flex-col items-center pt-1.5">
                                            <div
                                                className="h-3.5 w-3.5 shrink-0 rounded-full"
                                                style={{ backgroundColor: color, boxShadow: `0 0 8px ${color}66` }}
                                            />
                                            {index < sets.length - 1 && (
                                                <div className="mt-1 w-0.5 flex-1 bg-border" />
                                            )}
                                        </div>

                                        {/* Contenu */}
                                        <div className="min-w-0 flex-1 pb-4">
                                            <div
                                                className="cursor-pointer rounded-md border border-border bg-panel p-3 transition-colors hover:border-border/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                                                style={{ borderLeftColor: color, borderLeftWidth: '3px' }}
                                                onClick={() => setExpandedSet(isExpanded ? null : set.id)}
                                                onKeyDown={(e) => {
                                                    if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
                                                        e.preventDefault();
                                                        setExpandedSet(isExpanded ? null : set.id);
                                                    }
                                                }}
                                                role="button"
                                                tabIndex={0}
                                                aria-expanded={isExpanded}
                                                aria-label={`${isExpanded ? 'Replier' : 'Déployer'} la setlist de ${set.groups?.name || 'ce passage'}`}
                                            >
                                                {/* Sur mobile, les actions passent à la ligne au lieu d'écraser le nom du groupe */}
                                                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                                                    <div className="flex min-w-0 flex-1 basis-48 items-center gap-3">
                                                        <div className="min-w-[50px] font-mono text-lg font-bold text-cream">
                                                            {formatTime(set.start_time)}
                                                        </div>
                                                        <div className="min-w-0">
                                                            <div className="flex items-center gap-2 font-bold text-cream">
                                                                <span
                                                                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                                                                    style={{ backgroundColor: color }}
                                                                />
                                                                {set.groups?.name || 'Groupe inconnu'}
                                                            </div>
                                                            <div className="mt-0.5 text-xs text-muted-foreground">
                                                                {set.duration_minutes} min · {setSongs.length} chanson{setSongs.length !== 1 ? 's' : ''}
                                                                {songsDuration > 0 && (
                                                                    <span> · {formatDuration(songsDuration)} de musique</span>
                                                                )}
                                                                {(() => {
                                                                    // Où en est le groupe ? (statuts du répertoire)
                                                                    if (!v2) return null;
                                                                    const r = readiness(setSongs, repertoires[set.group_id]);
                                                                    if (!r.matched) return null;
                                                                    const todo = r.toWork.length;
                                                                    return (
                                                                        <span
                                                                            className="whitespace-nowrap font-medium"
                                                                            style={{ color: statusOf(todo ? 'learning' : 'ready').color }}
                                                                            title={todo ? `Pas encore prêts : ${r.toWork.join(', ')}` : 'Tous les morceaux du répertoire sont prêts'}
                                                                        >
                                                                            {' · '}{todo ? `${todo} à travailler` : 'prêt pour la scène'}
                                                                        </span>
                                                                    );
                                                                })()}
                                                            </div>
                                                            {concert.date >= localDay() && (() => {
                                                                // Prochaine répét' du groupe (réservations de la salle)
                                                                const list = rehearsals[set.group_id] || [];
                                                                const next = list[0];
                                                                return (
                                                                    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                                                                        <CalendarClock className="h-3 w-3 shrink-0" />
                                                                        {next ? (
                                                                            <>
                                                                                <span>
                                                                                    Répét&apos; <span className="font-medium text-cream">{dayLabel(next.date)} · {next.start_time?.slice(0, 5)}</span>
                                                                                </span>
                                                                                {list.length > 1 && <span>· {list.length} d&apos;ici le concert</span>}
                                                                            </>
                                                                        ) : (
                                                                            <>
                                                                                <span>Aucune répét&apos; réservée d&apos;ici là</span>
                                                                                {canManage(set) && (
                                                                                    <Link
                                                                                        href="/"
                                                                                        onClick={(e) => e.stopPropagation()}
                                                                                        className="font-medium text-signal underline-offset-2 hover:underline"
                                                                                    >
                                                                                        · Réserver la salle
                                                                                    </Link>
                                                                                )}
                                                                            </>
                                                                        )}
                                                                    </div>
                                                                );
                                                            })()}
                                                        </div>
                                                    </div>
                                                    <div className="ml-auto flex shrink-0 items-center gap-0.5">
                                                        <button
                                                            className={iconBtn}
                                                            onClick={(e) => { e.stopPropagation(); handleMoveSet(set.id, -1); }}
                                                            disabled={index === 0}
                                                            title="Monter"
                                                            aria-label="Monter le passage"
                                                        ><ChevronUp className="h-4 w-4" /></button>
                                                        <button
                                                            className={iconBtn}
                                                            onClick={(e) => { e.stopPropagation(); handleMoveSet(set.id, 1); }}
                                                            disabled={index === sets.length - 1}
                                                            title="Descendre"
                                                            aria-label="Descendre le passage"
                                                        ><ChevronDown className="h-4 w-4" /></button>
                                                        <button
                                                            className={iconBtn}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setEditSet(set);
                                                                setShowSetModal(true);
                                                            }}
                                                            title="Modifier"
                                                            aria-label="Modifier le passage"
                                                        ><Pencil className="h-3.5 w-3.5" /></button>
                                                        {canManage(set) && (
                                                            <button
                                                                className={cn(iconBtn, 'hover:text-vu')}
                                                                onClick={(e) => { e.stopPropagation(); handleDeleteSet(set.id, e.currentTarget.closest('[data-row]')); }}
                                                                title="Supprimer"
                                                                aria-label="Supprimer le passage"
                                                            ><Trash2 className="h-3.5 w-3.5" /></button>
                                                        )}
                                                        <ChevronDown
                                                            className={cn(
                                                                'ml-1 h-4 w-4 text-muted-foreground transition-transform',
                                                                isExpanded && 'rotate-180'
                                                            )}
                                                        />
                                                    </div>
                                                </div>

                                                {/* Barre de remplissage */}
                                                {set.duration_minutes > 0 && (
                                                    <div className="relative mt-4 h-1.5 rounded-full bg-white/[0.06]">
                                                        <div
                                                            className="h-full rounded-full opacity-60"
                                                            style={{ width: `${fillPercent}%`, backgroundColor: color }}
                                                        />
                                                        <span className={cn('absolute -top-4 right-0 font-mono text-[10px]', overBy > 0 ? 'text-destructive' : 'text-muted-foreground')}>
                                                            {formatDuration(songsDuration)} / {set.duration_minutes}:00
                                                            {overBy > 0 ? ` · dépasse de ${formatDuration(overBy)}` : clock.end ? ` · fin vers ${clock.end}` : ''}
                                                        </span>
                                                    </div>
                                                )}

                                                {set.notes && (
                                                    <div className="mt-3 flex items-start gap-1.5 border-t border-border pt-3 text-xs text-muted-foreground">
                                                        <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                                        {set.notes}
                                                    </div>
                                                )}
                                            </div>

                                            {/* Setlist déployée : toujours montée, la hauteur s'anime (0fr ↔ 1fr)
                                                à l'ouverture comme à la fermeture ; repliée = inerte (ni clic ni Tab) */}
                                            <div
                                                className={cn(
                                                    'grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none',
                                                    isExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                                                )}
                                                inert={!isExpanded}
                                            >
                                            <div className="min-h-0 overflow-hidden">
                                                <div className="mt-2 overflow-hidden rounded-md border border-border bg-card">
                                                    <div className="flex items-center justify-between border-b border-border px-4 py-3">
                                                        <h4 className="flex items-center gap-2 font-display text-sm font-semibold tracking-normal text-cream">
                                                            Setlist
                                                            {copiedSet === set.id && (
                                                                <span className="font-sans text-[11px] font-medium text-chart-3 animate-in fade-in duration-200">copiée</span>
                                                            )}
                                                        </h4>
                                                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                                                            {setSongs.length > 0 && (
                                                                <Button size="sm" variant="ghost" onClick={() => openStage(set, 0)} title="Jouer la setlist en plein écran (paroles, accords)">
                                                                    <Maximize2 className="h-3.5 w-3.5" />
                                                                    <span className="hidden sm:inline">Mode scène</span>
                                                                </Button>
                                                            )}
                                                            <Button
                                                                size="sm"
                                                                variant="outline"
                                                                onClick={() => {
                                                                    setActiveSongSetId(set.id);
                                                                    setEditSong(null);
                                                                    setShowSongModal(true);
                                                                }}
                                                                title="Saisir une chanson à la main"
                                                            >
                                                                <PenLine className="h-3.5 w-3.5" />
                                                                <span className="hidden sm:inline">Saisir</span>
                                                            </Button>
                                                            {setSongs.length > 0 && (
                                                                <DropdownMenu>
                                                                    <DropdownMenuTrigger asChild>
                                                                        <Button size="sm" variant="ghost" aria-label="Partager la setlist" title="Copier ou imprimer la setlist">
                                                                            {copiedSet === set.id ? <Check className="h-3.5 w-3.5 text-chart-3" /> : <MoreHorizontal className="h-4 w-4" />}
                                                                        </Button>
                                                                    </DropdownMenuTrigger>
                                                                    <DropdownMenuContent align="end" className="glass min-w-[220px] rounded-xl border-white/10 p-1">
                                                                        <DropdownMenuItem onSelect={() => copySetlist(set)} className="gap-2 rounded-lg">
                                                                            <Copy className="h-3.5 w-3.5" />
                                                                            Copier en texte (WhatsApp…)
                                                                        </DropdownMenuItem>
                                                                        <DropdownMenuItem onSelect={() => setPrintSet(set)} className="gap-2 rounded-lg">
                                                                            <Printer className="h-3.5 w-3.5" />
                                                                            Imprimer pour la scène
                                                                        </DropdownMenuItem>
                                                                        <DropdownMenuItem onSelect={() => setBookSet(set)} disabled={!hasSheets(set)} className="gap-2 rounded-lg">
                                                                            <BookOpen className="h-3.5 w-3.5" />
                                                                            Imprimer les grilles (carnet)
                                                                        </DropdownMenuItem>
                                                                    </DropdownMenuContent>
                                                                </DropdownMenu>
                                                            )}
                                                            <Button size="sm" onClick={() => setPickerSet(set)}>
                                                                <ListMusic className="h-3.5 w-3.5" />
                                                                Depuis le répertoire
                                                            </Button>
                                                        </div>
                                                    </div>

                                                    {setSongs.length === 0 ? (
                                                        <div className="px-4 py-5 text-center text-sm text-muted-foreground">
                                                            Aucune chanson — ajoute la première.
                                                        </div>
                                                    ) : (
                                                        <SortableRows
                                                            className="py-1"
                                                            items={setSongs}
                                                            onMove={(from, to) => handleDropSong(set.id, from, to)}
                                                            renderRow={(song, songIdx, { handle }) => (
                                                                <div data-row className="group flex flex-wrap items-center gap-x-3 gap-y-1 py-2 pl-2 pr-4 transition-colors hover:bg-panel/60 animate-in fade-in slide-in-from-bottom-1 duration-300">
                                                                    <button
                                                                        type="button"
                                                                        {...handle}
                                                                        aria-label={`Déplacer ${song.title}`}
                                                                        title="Glisser pour changer l'ordre (ou Alt + ↑/↓)"
                                                                        className="-mr-1.5 flex h-7 w-5 shrink-0 cursor-grab items-center justify-center rounded text-muted-foreground/40 transition-colors hover:text-cream focus-visible:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 active:cursor-grabbing max-md:text-muted-foreground/70"
                                                                    >
                                                                        <GripVertical className="h-4 w-4" />
                                                                    </button>
                                                                    <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-panel font-mono text-[11px] font-bold text-muted-foreground">
                                                                        {songIdx + 1}
                                                                    </div>
                                                                    <div className="min-w-0 flex-1 basis-40">
                                                                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                                                            <span className="text-sm font-semibold text-cream">{song.title}</span>
                                                                            {(() => {
                                                                                const rep = matchSong(set, song);
                                                                                if (!rep) {
                                                                                    return canManage(set) ? (
                                                                                        <button
                                                                                            type="button"
                                                                                            onClick={() => setRepAdd({ set, song })}
                                                                                            className="flex h-5 items-center gap-1 rounded-full border border-dashed border-white/20 px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:border-signal/50 hover:text-signal"
                                                                                            title="Pas dans le répertoire du groupe : l'ajouter (paroles, tonalité, mode scène)"
                                                                                            aria-label={`Ajouter ${song.title} au répertoire`}
                                                                                        >
                                                                                            <Plus className="h-3 w-3" />
                                                                                            Répertoire
                                                                                        </button>
                                                                                    ) : null;
                                                                                }
                                                                                const key = playedKey(rep, transposeOf(rep, v2));
                                                                                const st = v2 && rep.status && rep.status !== 'ready' ? statusOf(rep.status) : null;
                                                                                return (
                                                                                    <>
                                                                                        {(key || rep.bpm || rep.capo) ? (
                                                                                            <span className="whitespace-nowrap font-mono text-[11px] text-muted-foreground">
                                                                                                {[keyName(key), rep.bpm && `${rep.bpm} bpm`, rep.capo && `capo ${rep.capo}`].filter(Boolean).join(' · ')}
                                                                                            </span>
                                                                                        ) : null}
                                                                                        {st && (
                                                                                            <span className="flex items-center gap-1 text-[11px] font-medium" style={{ color: st.color }} title="Statut dans le répertoire du groupe">
                                                                                                <AlertTriangle className="h-3 w-3" />
                                                                                                {st.short.toLowerCase()}
                                                                                            </span>
                                                                                        )}
                                                                                    </>
                                                                                );
                                                                            })()}
                                                                        </div>
                                                                        {song.assignments && (
                                                                            <div className="mt-0.5 flex items-center gap-1 text-xs text-signal">
                                                                                <Music className="h-3 w-3 shrink-0" />{song.assignments}
                                                                            </div>
                                                                        )}
                                                                        {song.notes && (
                                                                            <div className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                                                                                <MessageSquare className="h-3 w-3 shrink-0" />{song.notes}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                    <div className="ml-auto flex shrink-0 items-center gap-3">
                                                                        {matchSong(set, song)?.lyrics?.trim() ? (
                                                                            <button
                                                                                type="button"
                                                                                className={cn(iconBtn, 'text-signal/80 hover:text-signal')}
                                                                                onClick={() => openStage(set, songIdx)}
                                                                                title="Paroles et accords en plein écran"
                                                                                aria-label={`Mode scène : ${song.title}`}
                                                                            ><Maximize2 className="h-3.5 w-3.5" /></button>
                                                                        ) : null}
                                                                        {clock.starts[songIdx] && (
                                                                            <div className="hidden shrink-0 font-mono text-[11px] text-muted-foreground/70 tabular-nums sm:block" title="Heure prévue (début du passage + durées des morceaux précédents)">
                                                                                {clock.starts[songIdx]}
                                                                            </div>
                                                                        )}
                                                                        <div className="shrink-0 font-mono text-sm font-semibold text-muted-foreground">
                                                                            {formatDuration(song.duration_seconds)}
                                                                        </div>
                                                                        <div className="flex shrink-0 gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 max-md:opacity-100">
                                                                            <button
                                                                                className={iconBtn}
                                                                                onClick={() => handleMoveSong(set.id, song.id, -1)}
                                                                                disabled={songIdx === 0}
                                                                                title="Monter"
                                                                                aria-label={`Monter ${song.title}`}
                                                                            ><ChevronUp className="h-4 w-4" /></button>
                                                                            <button
                                                                                className={iconBtn}
                                                                                onClick={() => handleMoveSong(set.id, song.id, 1)}
                                                                                disabled={songIdx === setSongs.length - 1}
                                                                                title="Descendre"
                                                                                aria-label={`Descendre ${song.title}`}
                                                                            ><ChevronDown className="h-4 w-4" /></button>
                                                                            <button
                                                                                className={iconBtn}
                                                                                onClick={() => {
                                                                                    setActiveSongSetId(set.id);
                                                                                    setEditSong(song);
                                                                                    setShowSongModal(true);
                                                                                }}
                                                                                title="Modifier"
                                                                                aria-label={`Modifier ${song.title}`}
                                                                            ><Pencil className="h-3.5 w-3.5" /></button>
                                                                            {canManage(set) && (
                                                                                <button
                                                                                    className={cn(iconBtn, 'hover:text-vu')}
                                                                                    onClick={(e) => handleDeleteSong(song.id, e.currentTarget.closest('[data-row]'))}
                                                                                    title="Supprimer la chanson"
                                                                                    aria-label={`Supprimer ${song.title}`}
                                                                                ><Trash2 className="h-3.5 w-3.5" /></button>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            )}
                                                        />
                                                    )}
                                                </div>
                                            </div>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* Modales */}
            {showSetModal && (
                <SetModal
                    concertId={concert.id}
                    set={editSet}
                    groups={groups}
                    currentOrder={sets.reduce((m, x) => Math.max(m, x.set_order ?? -1), -1) + 1}
                    onClose={() => { setShowSetModal(false); setEditSet(null); }}
                    onSaved={() => { setShowSetModal(false); setEditSet(null); fetchSets(); onRefresh(); }}
                />
            )}

            {confirmUi}
            {printSet && (
                <PrintSetlist
                    concertName={concert.name}
                    date={formattedDate}
                    groupName={printSet.groups?.name || 'Groupe'}
                    startTime={printSet.start_time}
                    durationMinutes={printSet.duration_minutes}
                    items={itemsFor(printSet)}
                    onDone={() => setPrintSet(null)}
                />
            )}
            {bookSet && (
                <PrintSongbook
                    groupName={bookSet.groups?.name || 'Groupe'}
                    subtitle={concert.name}
                    songs={songbookFor(bookSet)}
                    onDone={() => setBookSet(null)}
                />
            )}
            {repAdd && (
                <AddRepertoireSongModal
                    groupId={repAdd.set.group_id}
                    existingSongs={repertoires[repAdd.set.group_id] || []}
                    initialQuery={repAdd.song.title}
                    onClose={() => setRepAdd(null)}
                    onSaved={repertoireAdded}
                    onImported={repertoireAdded}
                />
            )}
            {pickerSet && (
                <AddFromRepertoireModal
                    setId={pickerSet.id}
                    groupName={pickerSet.groups?.name || 'ce groupe'}
                    accent={pickerSet.groups?.color || '#FFAA2B'}
                    repertoire={repertoires[pickerSet.group_id] || []}
                    existingSongs={songs[pickerSet.id] || []}
                    setDurationMinutes={pickerSet.duration_minutes}
                    onClose={() => setPickerSet(null)}
                    onSaved={() => { setPickerSet(null); fetchSets(); }}
                />
            )}
            {stage && (
                <StageMode
                    songs={stage.songs}
                    index={stage.index}
                    onIndexChange={(index) => setStage((st) => ({ ...st, index }))}
                    onClose={() => setStage(null)}
                    transposeFor={(song) => transposeOf(song, v2)}
                    onSaveTranspose={async (song, steps) => {
                        if (String(song.id).startsWith('set-')) return;
                        await saveTransposeOf(song, steps, v2);
                        setStage((st) => st && ({ ...st, songs: st.songs.map((x) => (x.id === song.id ? { ...x, transpose: steps } : x)) }));
                        setTick((t) => t + 1);
                    }}
                    saveLabel={v2 ? 'Pour le groupe' : 'Mémoriser'}
                />
            )}
            {showSongModal && (
                <SongModal
                    setId={activeSongSetId}
                    song={editSong}
                    repertoire={repertoires[sets.find((x) => x.id === activeSongSetId)?.group_id] || []}
                    currentOrder={nextSongOrder(activeSongSetId)}
                    onClose={() => { setShowSongModal(false); setEditSong(null); }}
                    onSaved={() => { setShowSongModal(false); setEditSong(null); fetchSets(); }}
                />
            )}
        </div>
    );
}
