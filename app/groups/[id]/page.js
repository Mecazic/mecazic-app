'use client';

import { useState, useEffect, useCallback, useMemo, useRef, Suspense } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { readCache, writeCache } from '@/lib/pagecache';
import { keepSame, firstChanged, useNow, useRefreshOnReturn } from '@/lib/refresh';
import { useAuth } from '@/app/contexts/AuthContext';
import AppShell from '@/app/components/AppShell';
import LoginPage from '@/app/login/LoginPage';
import Avatar from '@/app/components/Avatar';
import AddRepertoireSongModal from '@/app/components/AddRepertoireSongModal';
import SongDetailsModal from '@/app/components/SongDetailsModal';
import RepertoirePanel from '@/app/components/RepertoirePanel';
import StageMode from '@/app/components/StageMode';
import { cn } from '@/lib/utils';
import {
    Music, Users, CalendarDays, Pencil, ArrowLeft, Loader2, AlertTriangle, Mic2, ChevronRight, CalendarPlus, WifiOff, RotateCw,
    Copy, Check, Clock, Maximize2, Trash2, X,
} from 'lucide-react';
import { reservationsIcs, downloadIcs } from '@/lib/ics';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/app/components/ui/dialog';
import { Input } from '@/app/components/ui/input';
import { Button } from '@/app/components/ui/button';
import { ImageUpload } from '@/app/components/ui/image-upload';
import { SafeImg } from '@/app/components/ui/safe-img';
import { usePlayer } from '@/app/contexts/PlayerContext';
import { useConfirm } from '@/app/components/ui/confirm-dialog';
import { useRepertoireV2, updateSong, deleteSong, readLocal, writeLocal, statusOf } from '@/lib/repertoire';
import { readiness, rehearsalPlan, rehearsalText, rehearsalSectionLabel } from '@/lib/setlist';
import { formatDuration } from '@/lib/music';
import { localDay, isOver } from '@/lib/when';
import { collapseOut } from '@/lib/motion';
import { 
    isCreator, canEditSongs, roleLabel, setCanEditSongs, deleteGroup, deleteGroupPrompt,
    requestToJoin, removeRequest, acceptRequest, removeMember, rejoinOwnGroup, leaveGroupText,
} from '@/lib/groups';

const GROUP_COLORS = [
    { color: '#8B5CF6', label: 'Violet' },
    { color: '#F59E0B', label: 'Ambre' },
    { color: '#10B981', label: 'Émeraude' },
    { color: '#EF4444', label: 'Rouge' },
    { color: '#3B82F6', label: 'Bleu' },
    { color: '#EC4899', label: 'Rose' },
    { color: '#F97316', label: 'Orange' },
    { color: '#06B6D4', label: 'Cyan' },
];

// Squelette pendant le chargement : la page garde sa forme, pas de saut.
function GroupSkeleton() {
    const block = 'animate-pulse rounded-lg bg-white/[0.05]';
    return (
        <div aria-busy="true" aria-label="Chargement du groupe">
            <div className="surface mb-6 overflow-hidden rounded-xl">
                <div className={`${block} h-28 rounded-none`} />
                <div className="flex items-center gap-4 p-5">
                    <div className={`${block} h-16 w-16 rounded-xl`} />
                    <div className="flex flex-1 flex-col gap-2">
                        <div className={`${block} h-6 w-48`} />
                        <div className={`${block} h-3.5 w-72 max-w-full`} />
                    </div>
                </div>
            </div>
            <div className="grid gap-6 lg:grid-cols-3">
                <div className="surface flex flex-col gap-3 rounded-xl p-5 lg:col-span-2">
                    <div className={`${block} h-6 w-40`} />
                    {[0, 1, 2, 3, 4].map((i) => (
                        <div key={i} className="flex items-center gap-3" style={{ opacity: 1 - i * 0.15 }}>
                            <div className={`${block} h-11 w-11`} />
                            <div className="flex flex-1 flex-col gap-1.5">
                                <div className={`${block} h-3.5 w-1/3`} />
                                <div className={`${block} h-3 w-1/4`} />
                            </div>
                            <div className={`${block} h-6 w-20`} />
                        </div>
                    ))}
                </div>
                <div className="flex flex-col gap-6">
                    <div className={`surface ${block} h-40 rounded-xl`} />
                    <div className={`surface ${block} h-56 rounded-xl`} />
                </div>
            </div>
        </div>
    );
}

// changement de compte (déconnexion / reconnexion) : la vue repart de zéro
export default function GroupPage() {
    const { user } = useAuth();
    return (
        <Suspense fallback={null}>
            <GroupView key={user?.id || 'anon'} />
        </Suspense>
    );
}

function GroupView() {
    const { id } = useParams();
    const router = useRouter();
    const { user, profile, loading: authLoading, fetchProfile, fetchGroups } = useAuth();
    const { play } = usePlayer();

    // retour sur un groupe déjà vu : affiché tout de suite, rafraîchi ensuite
    const cacheKey = user && id ? `group:${user.id}:${id}` : '';
    const cached = readCache(cacheKey);
    const [group, setGroup] = useState(() => cached?.group || null);
    const [members, setMembers] = useState(() => cached?.members || []);
    const [requests, setRequests] = useState(() => cached?.requests || []); // demandes : la mienne, ou toutes pour le créateur
    const [answering, setAnswering] = useState(null);
    const [reservations, setReservations] = useState(() => cached?.reservations || []);
    const [gigs, setGigs] = useState(() => cached?.gigs || []); // prochains passages du groupe en concert
    const [repertoire, setRepertoire] = useState(() => cached?.repertoire || []);
    const [loading, setLoading] = useState(() => !cached);
    useEffect(() => {
        if (!loading && group?.id === id) writeCache(cacheKey, { group, members, requests, reservations, gigs, repertoire });
    }, [cacheKey, loading, id, group, members, requests, reservations, gigs, repertoire]);
    const [notFound, setNotFound] = useState(false);
    const [loadError, setLoadError] = useState(false); // réseau coupé au chargement (≠ groupe supprimé)

    const [showAddSong, setShowAddSong] = useState(false);
    const [selectedSong, setSelectedSong] = useState(null);
    const [stage, setStage] = useState(null); // { songs, index }
    const [highlightId, setHighlightId] = useState(null);

    // Toutes les répét' à venir du groupe (pas seulement les 10 affichées) → un .ics
    const exportRehearsals = async () => {
        const { data, error } = await supabase
            .from('reservations')
            .select('*, profiles(username)')
            .eq('group_id', id)
            .gte('date', localDay(new Date()))
            .order('date')
            .order('start_time')
            .limit(200);
        if (error) { console.error('Export agenda :', error); return; }
        const upcoming = (data || []).filter((r) => !isOver(r));
        if (!upcoming.length) return;
        const slug = (group?.name || 'groupe').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
        const list = upcoming.map((r) => ({ ...r, groups: { name: group?.name } }));
        downloadIcs(`repets-${slug}.ics`, reservationsIcs(list, { url: `${window.location.origin}/groups/${id}` }));
    };
    // /groups/<id>?song=<id> (recherche du haut) : la fiche du morceau s'ouvre
    // directement, le morceau est mis en évidence dans la liste
    const songParam = useSearchParams().get('song');
    useEffect(() => {
        if (!songParam || !repertoire.length) return;
        const song = repertoire.find((s) => s.id === songParam);
        window.history.replaceState(null, '', `/groups/${id}`); // pas de réouverture au rechargement
        if (!song) return;
        setSelectedSong(song);
        setHighlightId(song.id);
        setTimeout(() => setHighlightId((h) => (h === song.id ? null : h)), 2600);
    }, [songParam, repertoire, id]);
    const v2 = useRepertoireV2();
    const [showEdit, setShowEdit] = useState(false);
    const [editName, setEditName] = useState('');
    const [editDesc, setEditDesc] = useState('');
    const [editColor, setEditColor] = useState('#8B5CF6');
    const [editAvatar, setEditAvatar] = useState('');
    const [editBanner, setEditBanner] = useState('');
    const [editError, setEditError] = useState('');
    const [saving, setSaving] = useState(false);
    const { confirm, notice, confirmUi } = useConfirm();

    // quiet : rafraîchissement en arrière-plan (retour sur l'onglet) → une erreur
    // réseau ne change rien à l'écran (jamais « groupe introuvable » pour une coupure)
    const repRef = useRef(repertoire);
    useEffect(() => { repRef.current = repertoire; }, [repertoire]);
    const fetchAll = useCallback(async ({ quiet = false } = {}) => {
        if (!id) return;
        try {
            const today = localDay();
            const [groupRes, membersRes, resaRes, repRes, gigsRes, requestsRes] = await Promise.all([
                supabase.from('groups').select('*').eq('id', id).single(),
                supabase.from('group_members').select('role, profiles(id, username)').eq('group_id', id),
                supabase.from('reservations').select('*').eq('group_id', id).gte('date', today).order('date').order('start_time').limit(10),
                supabase.from('group_repertoire').select('*').eq('group_id', id).order('title'),
                supabase.from('concert_sets')
                    .select('id, start_time, duration_minutes, concerts(id, name, date, location), set_songs(id, title, duration_seconds, song_order)')
                    .eq('group_id', id),
                supabase.from('group_requests').select('user_id, profiles(username)').eq('group_id', id).order('created_at'),
            ]);

            if (quiet && [groupRes, membersRes, resaRes, repRes, gigsRes].some((r) => r.error)) return;
            if (groupRes.error || !groupRes.data) {
                // erreur sans code = la requête n'est pas partie (réseau) : on garde ce
                // qu'on a, sans annoncer un « groupe introuvable » qui n'est pas vrai
                if (groupRes.error && !groupRes.error.code) setLoadError(true);
                else setNotFound(true);
                return;
            }
            setLoadError(false);
            if (quiet) {
                // morceau ajouté ou modifié par un autre membre : mis en évidence
                const changed = firstChanged(repRef.current, repRes.data);
                if (changed) {
                    setHighlightId(changed.id);
                    setTimeout(() => setHighlightId((h) => (h === changed.id ? null : h)), 2600);
                }
            }
            setGroup((g) => keepSame(g, groupRes.data));
            setMembers((list) => keepSame(list, (membersRes.data || []).filter(m => m.profiles).map(m => ({ ...m.profiles, role: m.role }))));
            if (!requestsRes.error) setRequests((list) => keepSame(list, requestsRes.data || []));
            setReservations((list) => keepSame(list, resaRes.data || []));
            setRepertoire((list) => keepSame(list, repRes.data || []));
            setGigs((list) => keepSame(list, (gigsRes.data || [])
                    .filter((g) => g.concerts?.date && g.concerts.date >= today)
                    .sort((a, b) => a.concerts.date.localeCompare(b.concerts.date) || (a.start_time || '').localeCompare(b.start_time || ''))
                    .slice(0, 5)));
        } catch (err) {
            if (quiet) return;
            setLoadError(true);
            console.error('Erreur chargement groupe:', err);
        } finally {
            setLoading(false);
        }
    }, [id]);

    useEffect(() => {
        if (user) fetchAll();
    }, [user, fetchAll]);
    // retour sur l'onglet, téléphone rallumé, ou toutes les 2 min en répét'
    useRefreshOnReturn(() => fetchAll({ quiet: true }), { enabled: Boolean(user) && !loading && !notFound });

    // Demande acceptée pendant que la page est ouverte : le profil suit (réservation, menu)
    const joined = Boolean(user && profile?.groups && members.some((m) => m.id === user.id) && !profile.groups.some((g) => g.id === id));
    useEffect(() => {
        if (joined) fetchProfile(user.id);
    }, [joined]); // eslint-disable-line react-hooks/exhaustive-deps

    // Prochaine répét' : quoi travailler (morceaux pas prêts des prochains
    // concerts, puis en cours, puis à apprendre)
    const now = useNow();
    // à venir (en cours comprise), puis celles d'aujourd'hui déjà passées
    const upcoming = useMemo(() => reservations.filter((r) => !isOver(r, now)), [reservations, now]);
    const finished = useMemo(() => reservations.filter((r) => isOver(r, now)), [reservations, now]);
    const nextRehearsal = upcoming[0] || null;
    const plan = useMemo(
        () => (v2 && nextRehearsal ? rehearsalPlan({ date: nextRehearsal.date, gigs, repertoire }) : null),
        [v2, nextRehearsal, gigs, repertoire]
    );
    const [planCopied, setPlanCopied] = useState(false);

    if (authLoading) {
        return (
            <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-console">
                <Loader2 className="h-8 w-8 animate-spin text-signal" />
                <p className="text-sm text-muted-foreground">Chargement…</p>
            </div>
        );
    }

    if (!user) return <LoginPage />;

    const isMyGroup = members.some((m) => m.id === user.id);
    const creator = isCreator(group, user);
    const requested = requests.some((r) => r.user_id === user.id);
    // rôle lu dans la liste des membres : rafraîchie avec la page, l'autorisation
    // donnée par le créateur arrive sans se reconnecter
    const canSongs = canEditSongs(group, user, members.find((m) => m.id === user.id)?.role);

    const handleRemoveMember = async (member) => {
        const ok = await confirm({
            title: `Retirer ${member.username} du groupe ?`,
            description: 'Cette personne ne pourra plus réserver la salle pour ce groupe ni modifier ses morceaux. Pour revenir, elle devra refaire une demande.',
            actionLabel: 'Retirer',
            destructive: true,
        });
        if (!ok) return;
        const failure = await removeMember(id, member.id).catch(() => 'Erreur inattendue — réessaie.');
        if (failure) await notice({ title: 'Le membre n\'a pas été retiré', description: failure });
        await fetchAll();
    };

    const toggleSongs = async (member) => {
        const allowed = !canEditSongs(group, member, member.role);
        const setRole = (role) => setMembers((list) => list.map((m) => (m.id === member.id ? { ...m, role } : m)));
        setRole(allowed ? 'editor' : 'member');
        const failure = await setCanEditSongs(id, member.id, allowed).catch(() => 'Erreur inattendue — réessaie.');
        if (failure) {
            setRole(member.role);
            await notice({ title: 'Autorisation non enregistrée', description: failure });
        }
    };

    const handleJoin = async () => {
        const failure = await (creator ? rejoinOwnGroup(id, user.id) : requestToJoin(id, user.id))
            .catch(() => 'Erreur inattendue — réessaie.');
        if (failure) {
            await notice({ title: creator ? 'Impossible de rejoindre le groupe' : 'Demande non envoyée', description: failure });
            return;
        }
        if (creator) await fetchProfile(user.id);
        await fetchAll();
    };

    // Annuler sa demande, accepter ou refuser celle d'un autre
    const answerRequest = async (action, userId) => {
        setAnswering(userId);
        const failure = await action(id, userId).catch(() => 'Erreur inattendue — réessaie.');
        await fetchAll();
        setAnswering(null);
        if (failure) await notice({ title: 'Demande non traitée', description: failure });
    };

    const handleLeave = async () => {
        const ok = await confirm({
            title: `Quitter ${group?.name || 'ce groupe'} ?`,
            description: leaveGroupText(creator),
            actionLabel: 'Quitter le groupe',
            destructive: true,
        });
        if (!ok) return;
        try {
            const { error } = await supabase
                .from('group_members')
                .delete()
                .eq('user_id', user.id)
                .eq('group_id', id);
            if (error) {
                await notice({ title: 'Impossible de quitter le groupe', description: error.message });
                return;
            }
            if (profile?.group_id === id) {
                await supabase.from('profiles').update({ group_id: null }).eq('id', user.id);
            }
            await fetchProfile(user.id);
            await fetchAll();
        } catch (err) {
            console.error('Erreur leave:', err);
        }
    };

    const handleDeleteGroup = async () => {
        if (!(await confirm(deleteGroupPrompt(group?.name)))) return;
        const failure = await deleteGroup(id).catch(() => 'Erreur inattendue — réessaie.');
        if (failure) {
            await notice({ title: 'La suppression a échoué', description: failure });
            return;
        }
        await Promise.all([fetchProfile(user.id), fetchGroups()]);
        router.replace('/groups'); // la page de ce groupe n'existe plus
    };

    const openEdit = () => {
        setEditName(group.name);
        setEditDesc(group.description || '');
        setEditColor(group.color);
        setEditAvatar(group.avatar_url || '');
        setEditBanner(group.banner_url || '');
        setEditError('');
        setShowEdit(true);
    };

    const handleSaveEdit = async () => {
        if (!editName.trim()) return;
        setSaving(true);
        setEditError('');
        try {
            const { error } = await supabase
                .from('groups')
                .update({ name: editName.trim(), description: editDesc.trim(), color: editColor, avatar_url: editAvatar || null, banner_url: editBanner || null })
                .eq('id', id);
            if (error) throw error;
            await fetchGroups();
            await fetchProfile(user.id);
            await fetchAll();
            setShowEdit(false);
        } catch (err) {
            setEditError(err.message?.includes('duplicate') ? 'Ce nom de groupe existe déjà.' : err.message);
        } finally {
            setSaving(false);
        }
    };

    // ---- répertoire
    const patchSong = (next) => setRepertoire((list) => list.map((x) => (x.id === next.id ? { ...x, ...next } : x)));

    const handleDeleteSong = async (song, rowEl) => {
        const ok = await confirm({
            title: `Supprimer « ${song.title} » ?`,
            description: 'Le morceau sera retiré du répertoire du groupe (avec ses paroles et accords).',
            actionLabel: 'Supprimer',
            destructive: true,
        });
        if (!ok) return;
        // la ligne se replie pendant la requête
        const [restore, { error }] = await Promise.all([collapseOut(rowEl), deleteSong(song.id)]);
        if (error) {
            restore();
            await notice({ title: 'La suppression a échoué', description: error.message });
            return;
        }
        setRepertoire((list) => list.filter((x) => x.id !== song.id));
    };

    const handleStatusChange = async (song, status) => {
        patchSong({ ...song, status });
        const { error } = await updateSong(song.id, { status });
        if (error) {
            patchSong(song);
            await notice({ title: 'Statut non enregistré', description: error.message });
        }
    };

    // Tonalité choisie : pour tout le groupe si la base le permet, sinon mémorisée sur cet appareil.
    const transposeFor = (song) => (v2 ? song.transpose || 0 : readLocal(`transpose:${song.id}`, 0));
    const saveTranspose = async (song, steps) => {
        if (v2) {
            const { error } = await updateSong(song.id, { transpose: steps });
            if (error) throw error;
            patchSong({ ...song, transpose: steps });
        } else {
            writeLocal(`transpose:${song.id}`, steps);
            setRepertoire((list) => [...list]); // re-rendu
        }
    };

    const saveBpm = async (song, bpm) => {
        const { error } = await updateSong(song.id, { bpm });
        if (error) { await notice({ title: 'Tempo non enregistré', description: error.message }); return; }
        patchSong({ id: song.id, bpm });
    };

    const openStage = (songs, index = 0) => {
        if (!songs?.length) return;
        setSelectedSong(null);
        setStage({ songs, index: Math.max(0, index) });
    };

    const getEndTime = (startTime, duration) => {
        const [h, m] = startTime.split(':').map(Number);
        const total = h * 60 + m + duration;
        return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    };

    const copyPlan = async () => {
        const r = nextRehearsal;
        const text = rehearsalText({
            groupName: group.name,
            rehearsal: { ...r, end: getEndTime(r.start_time, r.duration) },
            plan,
            url: `${window.location.origin}/groups/${id}`,
        });
        try {
            await navigator.clipboard.writeText(text);
            setPlanCopied(true);
            setTimeout(() => setPlanCopied(false), 2200);
        } catch {
            await notice({ title: 'Copie impossible', description: 'Le navigateur a refusé l\'accès au presse-papiers.' });
        }
    };

    const dayNames = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
    const monthNames = ['JAN', 'FÉV', 'MAR', 'AVR', 'MAI', 'JUIN', 'JUIL', 'AOÛT', 'SEP', 'OCT', 'NOV', 'DÉC'];

    const labelClass = 'text-xs font-medium text-muted-foreground';

    return (
        <AppShell>
            {loading ? (
                <GroupSkeleton />
            ) : loadError && !group ? (
                <div className="flex flex-col items-center gap-2 py-16 text-center" role="alert">
                    <WifiOff className="h-12 w-12 text-muted-foreground/40" />
                    <h3 className="font-semibold text-cream">Connexion impossible</h3>
                    <p className="text-sm text-muted-foreground">Le groupe n&apos;a pas pu être chargé. Vérifie ta connexion.</p>
                    <Button className="mt-3" onClick={() => { setLoadError(false); setLoading(true); fetchAll(); }}>
                        <RotateCw className="h-4 w-4" />
                        Réessayer
                    </Button>
                </div>
            ) : notFound || !group ? (
                <div className="flex flex-col items-center gap-2 py-16 text-center">
                    <Users className="h-12 w-12 text-muted-foreground/40" />
                    <h3 className="font-semibold text-cream">Groupe introuvable</h3>
                    <p className="text-sm text-muted-foreground">Ce groupe n&apos;existe plus.</p>
                    <Button className="mt-3" onClick={() => router.push('/groups')}>
                        <ArrowLeft className="h-4 w-4" />
                        Retour aux groupes
                    </Button>
                </div>
            ) : (
                <>
                    {/* Hero */}
                    <div className="surface mb-6 overflow-hidden rounded-xl">
                        <div className="relative h-28 overflow-hidden">
                            <SafeImg
                                src={group.banner_url}
                                className="h-full w-full object-cover"
                                fallback={<div className="h-full w-full" style={{ background: `linear-gradient(120deg, ${group.color}55 0%, ${group.color}22 45%, var(--card) 100%)` }} />}
                            />
                            {group.banner_url && (
                                <div className="pointer-events-none absolute inset-0" style={{ background: `linear-gradient(120deg, ${group.color}40, transparent 65%)` }} />
                            )}
                        </div>
                        {/* Seule la photo remonte sur la bannière ; le texte commence dessous. */}
                        <div className="relative flex flex-wrap items-start gap-x-5 gap-y-3 px-5 pb-5 sm:px-6">
                            <div
                                className="-mt-10 flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl ring-4 ring-card"
                                style={{ backgroundColor: `color-mix(in srgb, ${group.color} 28%, var(--card))`, color: group.color }}
                            >
                                <SafeImg src={group.avatar_url} className="h-full w-full object-cover" fallback={<Music className="h-9 w-9" />} />
                            </div>
                            <div className="min-w-0 flex-1 basis-60 pt-3">
                                <h1 className="font-caps text-3xl uppercase leading-tight tracking-normal text-cream [overflow-wrap:anywhere]">{group.name}</h1>
                                {group.description && <p className="mt-1 text-sm text-cream/85">{group.description}</p>}
                                <p className="mt-1 text-sm text-muted-foreground">
                                    {members.length} membre{members.length > 1 ? 's' : ''}, {repertoire.length} morceau{repertoire.length > 1 ? 'x' : ''}, {upcoming.length} répétition{upcoming.length > 1 ? 's' : ''} à venir
                                </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 pt-3 sm:ml-auto">
                                {creator && (
                                    <Button variant="outline" onClick={openEdit}>
                                        <Pencil className="h-4 w-4" />
                                        Modifier
                                    </Button>
                                )}
                                {isMyGroup ? (
                                    <Button
                                        variant="ghost"
                                        className="text-muted-foreground hover:bg-vu/10 hover:text-vu"
                                        onClick={handleLeave}
                                    >
                                        Quitter le groupe
                                    </Button>
                                ) : requested ? (
                                    <Button
                                        variant="outline"
                                        onClick={() => answerRequest(removeRequest, user.id)}
                                        disabled={answering === user.id}
                                        title="Le créateur du groupe doit accepter ta demande"
                                    >
                                        <Clock className="h-4 w-4" />
                                        Demande envoyée · Annuler
                                    </Button>
                                ) : (
                                    <Button
                                        className="text-white hover:opacity-90"
                                        style={{ backgroundColor: group.color }}
                                        onClick={handleJoin}
                                    >
                                        {creator ? 'Rejoindre ce groupe' : 'Demander à rejoindre'}
                                    </Button>
                                )}
                                {creator && (
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="text-muted-foreground hover:bg-vu/10 hover:text-vu"
                                        onClick={handleDeleteGroup}
                                        title="Supprimer définitivement le groupe"
                                        aria-label={`Supprimer définitivement le groupe ${group.name}`}
                                    >
                                        <Trash2 className="h-4 w-4" />
                                    </Button>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Contenu deux colonnes */}
                    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-3">
                        <div className="flex flex-col gap-5 lg:col-span-2">
                            <RepertoirePanel
                                songs={repertoire}
                                groupName={group.name}
                                accent={group.color}
                                v2={v2}
                                canAdd={canSongs}
                                canModify={canSongs}
                                canDelete={canSongs}
                                highlightId={highlightId}
                                onAdd={() => setShowAddSong(true)}
                                onOpen={setSelectedSong}
                                onStage={openStage}
                                onPlay={(song, videoId) => play({ videoId, title: song.title, artist: song.artist })}
                                onStatusChange={handleStatusChange}
                                onDelete={handleDeleteSong}
                                onSaveLyrics={async (song, fields) => {
                                    const { data, error } = await updateSong(song.id, fields);
                                    if (error) throw error;
                                    patchSong(data || { id: song.id, ...fields });
                                }}
                            />
                        </div>

                        <div className="flex flex-col gap-5">
                            {/* Prochains concerts du groupe (affiché seulement s'il y en a) */}
                            {gigs.length > 0 && (
                                <div className="surface rounded-xl p-5">
                                    <div className="mb-4 flex items-center justify-between">
                                        <h2 className="flex items-center gap-2 font-display text-base font-bold tracking-normal text-cream">
                                            <Mic2 className="h-4 w-4 text-signal" />
                                            Prochains concerts
                                        </h2>
                                    </div>
                                    <div className="flex flex-col gap-2">
                                        {gigs.map((g) => {
                                            const c = g.concerts;
                                            const d = new Date(c.date + 'T00:00:00');
                                            const list = g.set_songs || [];
                                            const music = list.reduce((t, x) => t + (x.duration_seconds || 0), 0);
                                            const r = v2 ? readiness(list, repertoire) : { matched: 0, toWork: [] };
                                            const todo = r.toWork.length;
                                            return (
                                                <Link
                                                    key={g.id}
                                                    href={`/concerts?c=${c.id}`}
                                                    className="group flex items-center gap-3 rounded-lg bg-panel px-3 py-2.5 transition-colors duration-150 hover:bg-accent"
                                                >
                                                    <span
                                                        className="flex w-9 shrink-0 flex-col items-center"
                                                    >
                                                        <span className="text-lg font-semibold leading-none tabular-nums text-cream">{d.getDate()}</span>
                                                        <span className="mt-1 text-xs lowercase leading-none text-muted-foreground">{monthNames[d.getMonth()]}</span>
                                                    </span>
                                                    <span className="flex min-w-0 flex-1 flex-col">
                                                        <span className="truncate font-semibold text-cream">{c.name}</span>
                                                        <span className="truncate text-xs tabular-nums text-muted-foreground">
                                                            {dayNames[d.getDay()]}
                                                            {g.start_time ? ` · ${g.start_time.slice(0, 5)}` : ''}
                                                            {g.duration_minutes ? ` · ${g.duration_minutes} min` : ''}
                                                            {c.location ? ` · ${c.location}` : ''}
                                                        </span>
                                                        <span className="mt-0.5 text-xs text-muted-foreground">
                                                            <span className="whitespace-nowrap">
                                                                {list.length
                                                                    ? `${list.length} morceau${list.length > 1 ? 'x' : ''} · ${formatDuration(music)}`
                                                                    : 'Setlist à faire'}
                                                            </span>
                                                            {/* espace hors du bloc insécable : il peut passer à la ligne */}
                                                            {r.matched > 0 && ' '}
                                                            {r.matched > 0 && (
                                                                <span className="whitespace-nowrap font-medium" style={{ color: statusOf(todo ? 'learning' : 'ready').color }}>
                                                                    · {todo ? `${todo} à travailler` : 'prêt'}
                                                                </span>
                                                            )}
                                                        </span>
                                                    </span>
                                                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                                                </Link>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {/* Prochaines réservations */}
                            <div className="surface rounded-xl p-5">
                                <div className="mb-4 flex items-center justify-between">
                                    <h2 className="flex items-center gap-2 font-display text-base font-bold tracking-normal text-cream">
                                        <CalendarDays className="h-4 w-4 text-signal" />
                                        Répétitions
                                    </h2>
                                    {upcoming.length > 0 && (
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            onClick={exportRehearsals}
                                            title="Toutes les répét' à venir du groupe dans ton agenda (fichier .ics : Google Agenda, Apple Calendrier, Outlook)"
                                        >
                                            <CalendarPlus className="h-3.5 w-3.5" />
                                            Agenda
                                        </Button>
                                    )}
                                </div>
                                {reservations.length > 0 ? (
                                    <div className="flex flex-col gap-2">
                                        {[...upcoming, ...finished].map((r) => {
                                            const d = new Date(r.date + 'T00:00:00');
                                            const over = isOver(r, now);
                                            const withPlan = r === nextRehearsal && plan?.songs.length > 0;
                                            const row = (
                                                <div key={r.id} className={cn('flex items-center gap-3 rounded-lg bg-panel px-3 py-2.5', withPlan && 'rounded-b-none', over && 'opacity-60')}>
                                                    <span
                                                        className="flex w-9 shrink-0 flex-col items-center"
                                                    >
                                                        <span className="text-lg font-semibold leading-none tabular-nums text-cream">{d.getDate()}</span>
                                                        <span className="mt-1 text-xs lowercase leading-none text-muted-foreground">{monthNames[d.getMonth()]}</span>
                                                    </span>
                                                    <span className="flex min-w-0 flex-col">
                                                        <span className="truncate font-semibold text-cream">{r.title || 'Répétition'}</span>
                                                        <span className="text-xs tabular-nums text-muted-foreground">
                                                            {dayNames[d.getDay()]} · {r.start_time.slice(0, 5)} → {getEndTime(r.start_time, r.duration)}
                                                        </span>
                                                    </span>
                                                    {over && <span className="ml-auto shrink-0 rounded-full bg-white/[0.07] px-2 py-0.5 text-xs font-medium text-muted-foreground">Fini</span>}
                                                </div>
                                            );
                                            if (!withPlan) return row;
                                            return (
                                                <div key={r.id}>
                                                    {row}
                                                    <div className="rounded-b-lg border-t border-white/[0.07] bg-panel px-3 pb-3 pt-2.5 animate-in fade-in duration-300">
                                                        <div className="mb-2 flex items-center justify-between gap-2">
                                                            <span className={cn(labelClass, 'whitespace-nowrap')}>
                                                                À travailler · {plan.songs.length + plan.more}
                                                            </span>
                                                            <span className="-mr-1.5 flex shrink-0 items-center">
                                                                <Button
                                                                    size="sm"
                                                                    variant="ghost"
                                                                    className="h-7 px-1.5 text-xs"
                                                                    onClick={() => openStage(plan.songs, 0)}
                                                                    title="Enchaîner ces morceaux en mode scène, dans cet ordre"
                                                                >
                                                                    <Maximize2 className="h-3.5 w-3.5" />
                                                                    Séance
                                                                </Button>
                                                                <Button
                                                                    size="sm"
                                                                    variant="ghost"
                                                                    className="h-7 px-1.5 text-xs"
                                                                    onClick={copyPlan}
                                                                    title="La répét' et ce qu'il y a à travailler, en texte à coller dans le groupe"
                                                                >
                                                                    {planCopied ? <Check className="h-3.5 w-3.5 text-chart-3" /> : <Copy className="h-3.5 w-3.5" />}
                                                                    {planCopied ? 'Copié' : 'Copier'}
                                                                </Button>
                                                            </span>
                                                        </div>
                                                        <div className="flex flex-col gap-2.5">
                                                            {plan.sections.map((s) => (
                                                                <div key={s.kind + (s.concert?.id || '')}>
                                                                    <span className="mb-1.5 block text-xs text-muted-foreground">{rehearsalSectionLabel(s)}</span>
                                                                    <div className="flex flex-wrap gap-1.5">
                                                                        {s.songs.map((song) => {
                                                                            const st = statusOf(song.status);
                                                                            return (
                                                                                <button
                                                                                    key={song.id}
                                                                                    type="button"
                                                                                    onClick={() => setSelectedSong(song)}
                                                                                    aria-label={`${song.title} (${st.short}) : ouvrir la fiche`}
                                                                                    className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-xs text-cream transition-[background-color,border-color,transform] duration-150 hover:border-white/25 hover:bg-white/[0.08] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                                                                                >
                                                                                    <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: st.color }} aria-hidden="true" />
                                                                                    <span className="truncate">{song.title}</span>
                                                                                </button>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                </div>
                                                            ))}
                                                            {plan.more > 0 && (
                                                                <span className="text-xs text-muted-foreground">
                                                                    + {plan.more} autre{plan.more > 1 ? 's' : ''} dans le répertoire
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <p className="py-2 text-sm text-muted-foreground">Rien de prévu. Réserve la salle depuis le calendrier.</p>
                                )}
                            </div>

                            {/* Membres */}
                            <div className="surface rounded-xl p-5">
                                <div className="mb-4 flex items-center justify-between">
                                    <h2 className="flex items-center gap-2 font-display text-base font-bold tracking-normal text-cream">
                                        <Users className="h-4 w-4 text-signal" />
                                        Membres
                                        <span className="text-sm font-normal text-muted-foreground">
                                            {members.length}
                                        </span>
                                    </h2>
                                </div>
                                {creator && requests.length > 0 && (
                                    <div className="mb-4 flex flex-col gap-1 rounded-lg bg-panel px-3 py-2.5">
                                        <span className={labelClass}>
                                            {requests.length > 1 ? `${requests.length} demandes pour rejoindre` : 'Demande pour rejoindre'}
                                        </span>
                                        {requests.map((r) => {
                                            const name = r.profiles?.username || 'Inconnu';
                                            return (
                                                <div key={r.user_id} className="flex items-center gap-3 py-1">
                                                    <Avatar name={name} size={30} />
                                                    <span className="min-w-0 flex-1 truncate font-medium text-cream" title={name}>{name}</span>
                                                    <Button
                                                        size="sm"
                                                        onClick={() => answerRequest(acceptRequest, r.user_id)}
                                                        disabled={Boolean(answering)}
                                                        aria-label={`Accepter ${name}`}
                                                    >
                                                        Accepter
                                                    </Button>
                                                    <Button
                                                        size="icon-sm"
                                                        variant="ghost"
                                                        className="-ml-1.5 text-muted-foreground hover:bg-vu/10 hover:text-vu"
                                                        onClick={() => answerRequest(removeRequest, r.user_id)}
                                                        disabled={Boolean(answering)}
                                                        title="Refuser"
                                                        aria-label={`Refuser ${name}`}
                                                    >
                                                        <X className="h-4 w-4" />
                                                    </Button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                                {members.length > 0 ? (
                                    <div className="flex flex-col gap-1">
                                        {members.map(m => (
                                            <div key={m.id} className="flex items-center gap-3 py-1.5">
                                                <Avatar name={m.username} size={34} />
                                                <span className="min-w-0 truncate font-medium text-cream">{m.username}</span>
                                                {creator && m.id !== user.id ? (
                                                    <>
                                                    <button
                                                        type="button"
                                                        role="switch"
                                                        aria-checked={canEditSongs(group, m, m.role)}
                                                        aria-label={`${m.username} peut modifier les morceaux`}
                                                        title="Autoriser à ajouter et modifier les morceaux du groupe"
                                                        onClick={() => toggleSongs(m)}
                                                        className="group/sw ml-auto flex shrink-0 items-center gap-2 rounded-md py-1 text-xs text-muted-foreground outline-none transition-colors hover:text-cream focus-visible:ring-2 focus-visible:ring-ring/60"
                                                    >
                                                        Peut modifier
                                                        <span className="flex h-5 w-9 items-center rounded-full bg-white/15 p-0.5 transition-colors duration-150 group-aria-checked/sw:bg-signal">
                                                            <span className="h-4 w-4 rounded-full bg-cream transition-transform duration-150 group-aria-checked/sw:translate-x-4" />
                                                        </span>
                                                    </button>
                                                    <Button
                                                        size="icon-sm"
                                                        variant="ghost"
                                                        className="-mx-1.5 shrink-0 text-muted-foreground hover:bg-vu/10 hover:text-vu"
                                                        onClick={() => handleRemoveMember(m)}
                                                        title="Retirer du groupe"
                                                        aria-label={`Retirer ${m.username} du groupe`}
                                                    >
                                                        <X className="h-4 w-4" />
                                                    </Button>
                                                    </>
                                                ) : (
                                                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">{roleLabel(group, m)}</span>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <p className="py-2 text-sm text-muted-foreground">Personne pour le moment.</p>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Modale édition */}
                    {showEdit && (
                        <Dialog open onOpenChange={(o) => !o && setShowEdit(false)}>
                            <DialogContent className="sm:max-w-md">
                                <DialogHeader>
                                    <DialogTitle className="font-display tracking-normal text-cream">
                                        Modifier le groupe
                                    </DialogTitle>
                                </DialogHeader>
                                <div className="flex flex-col gap-4">
                                    <ImageUpload groupId={id} kind="banner" value={editBanner} onChange={setEditBanner} label="Bannière" />
                                    <ImageUpload groupId={id} kind="avatar" value={editAvatar} onChange={setEditAvatar} label="Photo du groupe" />
                                    <div className="flex flex-col gap-1.5">
                                        <label htmlFor="edit-group-name" className={labelClass}>Nom du groupe *</label>
                                        <Input
                                            id="edit-group-name"
                                            type="text"
                                            autoComplete="off"
                                            value={editName}
                                            onChange={(e) => setEditName(e.target.value)}
                                        />
                                    </div>
                                    <div className="flex flex-col gap-1.5">
                                        <label htmlFor="edit-group-desc" className={labelClass}>Style musical</label>
                                        <Input
                                            id="edit-group-desc"
                                            type="text"
                                            autoComplete="off"
                                            value={editDesc}
                                            onChange={(e) => setEditDesc(e.target.value)}
                                        />
                                    </div>
                                    <div className="flex flex-col gap-1.5">
                                        <span className={labelClass}>Couleur</span>
                                        <div className="flex flex-wrap gap-2" role="group" aria-label="Couleur du groupe">
                                            {GROUP_COLORS.map((c) => (
                                                <button
                                                    key={c.color}
                                                    type="button"
                                                    onClick={() => setEditColor(c.color)}
                                                    aria-label={c.label}
                                                    aria-pressed={editColor === c.color}
                                                    className={cn(
                                                        'h-9 w-9 rounded-lg ring-2 ring-offset-2 ring-offset-[#211F1D] transition-transform focus-visible:outline-none focus-visible:ring-cream/70',
                                                        editColor === c.color ? 'scale-110 ring-cream' : 'ring-transparent hover:scale-105'
                                                    )}
                                                    style={{ backgroundColor: c.color }}
                                                    title={c.label}
                                                />
                                            ))}
                                        </div>
                                    </div>
                                    {editError && (
                                        <div role="alert" className="flex items-center gap-2 rounded-md border border-vu/30 bg-vu/10 px-3 py-2 text-sm text-vu">
                                            <AlertTriangle className="h-4 w-4 shrink-0" />
                                            {editError}
                                        </div>
                                    )}
                                    <div className="mt-2 flex justify-end gap-2">
                                        <Button variant="outline" onClick={() => setShowEdit(false)}>Annuler</Button>
                                        <Button onClick={handleSaveEdit} disabled={saving || !editName.trim()}>
                                            {saving ? (
                                                <>
                                                    <Loader2 className="h-4 w-4 animate-spin" />
                                                    Enregistrement…
                                                </>
                                            ) : (
                                                'Enregistrer'
                                            )}
                                        </Button>
                                    </div>
                                </div>
                            </DialogContent>
                        </Dialog>
                    )}

                    {/* Modales répertoire (réutilisées) */}
                    {showAddSong && (
                        <AddRepertoireSongModal
                            groupId={group.id}
                            existingSongs={repertoire}
                            onClose={() => setShowAddSong(false)}
                            onImported={(created) => {
                                setShowAddSong(false);
                                if (!created.length) return;
                                setRepertoire((list) => [...list, ...created]);
                                setHighlightId(created[0].id);
                                setTimeout(() => setHighlightId((h) => (h === created[0].id ? null : h)), 2600);
                            }}
                            onSaved={(created) => {
                                setShowAddSong(false);
                                if (created) {
                                    setRepertoire((list) => [...list, created]);
                                    setHighlightId(created.id);
                                    setTimeout(() => setHighlightId((h) => (h === created.id ? null : h)), 2600);
                                } else {
                                    fetchAll();
                                }
                            }}
                        />
                    )}
                    {selectedSong && (
                        <SongDetailsModal
                            song={selectedSong}
                            accent={group.color}
                            v2={v2}
                            canModify={canSongs}
                            canDelete={canSongs}
                            transposeFor={transposeFor}
                            onSaveTranspose={canSongs || !v2 ? saveTranspose : undefined}
                            saveLabel={v2 ? 'Pour le groupe' : 'Mémoriser'}
                            onUpdated={patchSong}
                            onDeleted={(songId) => setRepertoire((list) => list.filter((x) => x.id !== songId))}
                            onStage={(song) => {
                                const list = [...repertoire].sort((a, b) => (a.title || '').localeCompare(b.title || '', 'fr', { sensitivity: 'base' }));
                                openStage(list, list.findIndex((x) => x.id === song.id));
                            }}
                            onClose={() => setSelectedSong(null)}
                        />
                    )}
                    {stage && (
                        <StageMode
                            songs={stage.songs.map((s) => repertoire.find((x) => x.id === s.id) || s)}
                            index={stage.index}
                            onIndexChange={(index) => setStage((st) => ({ ...st, index }))}
                            onClose={() => setStage(null)}
                            transposeFor={transposeFor}
                            onSaveTranspose={canSongs || !v2 ? saveTranspose : undefined}
                            onSaveBpm={canSongs && v2 ? saveBpm : undefined}
                            saveLabel={v2 ? 'Pour le groupe' : 'Mémoriser'}
                            accent={group.color}
                        />
                    )}
                    {confirmUi}
                </>
            )}
        </AppShell>
    );
}
