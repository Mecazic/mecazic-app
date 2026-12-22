'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/app/contexts/AuthContext';
import AppShell from '@/app/components/AppShell';
import LoginPage from '@/app/login/LoginPage';
import { cn } from '@/lib/utils';
import { Users, Plus, X, AlertTriangle, CheckCircle2, Music, Trash2, Loader2 } from 'lucide-react';
import { Input } from '@/app/components/ui/input';
import { Button } from '@/app/components/ui/button';
import { useConfirm } from '@/app/components/ui/confirm-dialog';
import { SafeImg } from '@/app/components/ui/safe-img';
import { localDay } from '@/lib/when';
import { GroupGridSkeleton } from '@/app/components/ui/skeletons';
import { readCache, writeCache } from '@/lib/pagecache';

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

// changement de compte (déconnexion / reconnexion) : la vue repart de zéro
export default function GroupsPage() {
    const { user } = useAuth();
    return <GroupsView key={user?.id || 'anon'} />;
}

function GroupsView() {
    const router = useRouter();
    const { user, profile, groups, loading: authLoading, fetchGroups, fetchProfile } = useAuth();
    const cacheKey = user ? `groups:${user.id}` : '';
    const [groupMembers, setGroupMembers] = useState(() => readCache(cacheKey)?.members || {});
    const [groupReservations, setGroupReservations] = useState(() => readCache(cacheKey)?.reservations || {});
    const [loading, setLoading] = useState(() => !readCache(cacheKey));
    useEffect(() => {
        if (!loading) writeCache(cacheKey, { members: groupMembers, reservations: groupReservations });
    }, [cacheKey, loading, groupMembers, groupReservations]);
    const isAdmin = profile?.role === 'admin';
    const { confirm, notice, confirmUi } = useConfirm();

    // Create group state
    const [showCreateGroup, setShowCreateGroup] = useState(false);
    const [newGroupName, setNewGroupName] = useState('');
    const [newGroupDesc, setNewGroupDesc] = useState('');
    const [newGroupColor, setNewGroupColor] = useState('#8B5CF6');
    const [creatingGroup, setCreatingGroup] = useState(false);
    const [createError, setCreateError] = useState('');
    const [createSuccess, setCreateSuccess] = useState('');

    // Halo « spotlight » des cartes de groupe : le fond de couleur suit un peu le
    // curseur. On écrit --mx/--my directement sur la carte survolée (aucun re-render
    // React), throttlé en rAF ; l'amortissement spatial (0.42) fait que le halo se
    // déplace moins que la souris, le lissage temporel vient de la transition CSS.
    const rafRef = useRef(0);

    const handleHaloMove = useCallback((e) => {
        if (rafRef.current) return; // au plus une frame en vol
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
        const card = e.currentTarget; // la carte survolée (suivi par carte garanti)
        const halo = card.querySelector('[data-halo]'); // on pose la var SUR le span (set+transition+usage sur le même noeud)
        if (!halo) return;
        const rect = card.getBoundingClientRect();
        const px = ((e.clientX - rect.left) / rect.width) * 100;
        const py = ((e.clientY - rect.top) / rect.height) * 100;
        const DAMP = 0.42; // « un peu » : le halo ne parcourt que 42 % de l'écart au centre
        const mx = 50 + (Math.max(0, Math.min(100, px)) - 50) * DAMP;
        const my = 50 + (Math.max(0, Math.min(100, py)) - 50) * DAMP;
        rafRef.current = requestAnimationFrame(() => {
            rafRef.current = 0;
            halo.style.setProperty('--mx', mx.toFixed(2) + '%');
            halo.style.setProperty('--my', my.toFixed(2) + '%');
        });
    }, []);

    const handleHaloLeave = useCallback((e) => {
        if (rafRef.current) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = 0;
        }
        const halo = e.currentTarget.querySelector('[data-halo]');
        if (halo) {
            // retour au centre : la transition sur --mx/--my recentre en douceur
            halo.style.setProperty('--mx', '50%');
            halo.style.setProperty('--my', '50%');
        }
    }, []);

    useEffect(() => {
        if (user) {
            fetchData();
        }
    }, [user]);

    const fetchData = async () => {
        if (!readCache(cacheKey)) setLoading(true);

        try {
            const { data: groupMembersData, error: gmError } = await supabase
                .from('group_members')
                .select('group_id, role, profiles(id, username)');

            if (gmError) console.error("Error fetching group members:", gmError);

            const members = {};
            (groupMembersData || []).forEach(gm => {
                if (!members[gm.group_id]) members[gm.group_id] = [];
                if (gm.profiles) members[gm.group_id].push(gm.profiles);
            });
            setGroupMembers(members);

            const today = localDay();
            const { data: reservations, error: resError } = await supabase
                .from('reservations')
                .select('*, groups(name, color)')
                .gte('date', today)
                .order('date')
                .order('start_time')
                .limit(50);

            if (resError) console.error("Error fetching reservations:", resError);

            const resMap = {};
            (reservations || []).forEach(r => {
                if (!resMap[r.group_id]) resMap[r.group_id] = [];
                resMap[r.group_id].push(r);
            });
            setGroupReservations(resMap);
        } catch (err) {
            console.error("Error in fetchData:", err);
        } finally {
            setLoading(false);
        }
    };

    const handleCreateGroup = async () => {
        if (!newGroupName.trim()) return;
        setCreatingGroup(true);
        setCreateError('');
        setCreateSuccess('');

        try {
            const { data, error } = await supabase
                .from('groups')
                .insert({
                    name: newGroupName.trim(),
                    description: newGroupDesc.trim(),
                    color: newGroupColor,
                })
                .select()
                .single();

            if (error) throw error;

            // Auto-join the newly created group
            if (user) {
                await supabase
                    .from('group_members')
                    .insert({ user_id: user.id, group_id: data.id, role: 'admin' });

                await supabase
                    .from('profiles')
                    .update({ group_id: data.id })
                    .eq('id', user.id);
                await fetchProfile(user.id);
            }

            await fetchGroups();
            await fetchData();
            setShowCreateGroup(false);
            setNewGroupName('');
            setNewGroupDesc('');
            setCreateSuccess(`Groupe "${data.name}" créé et rejoint.`);
            setTimeout(() => setCreateSuccess(''), 4000);
        } catch (err) {
            if (err.message?.includes('duplicate')) {
                setCreateError('Ce nom de groupe existe déjà.');
            } else {
                setCreateError(err.message);
            }
        } finally {
            setCreatingGroup(false);
        }
    };

    const handleJoinGroup = async (groupId) => {
        try {
            const { error: joinError } = await supabase
                .from('group_members')
                .insert({ user_id: user.id, group_id: groupId, role: 'member' });

            if (joinError) {
                if (joinError.code === '23505') {
                    // Already a member, ignore
                    return;
                }
                console.error('Erreur lors de la jonction:', joinError);
                await notice({ title: 'Impossible de rejoindre le groupe', description: joinError.message });
                return;
            }

            // Legacy field update — non-blocking
            await supabase
                .from('profiles')
                .update({ group_id: groupId })
                .eq('id', user.id);

            await fetchProfile(user.id);
            await fetchGroups();
            await fetchData();
        } catch (err) {
            console.error('Exception handleJoinGroup:', err);
            await notice({ title: 'Impossible de rejoindre le groupe', description: 'Erreur inattendue — réessaie.' });
        }
    };

    const handleLeaveGroup = async (groupId, groupName) => {
        const ok = await confirm({
            title: `Quitter ${groupName || 'ce groupe'} ?`,
            description: 'Tu ne pourras plus réserver la salle pour ce groupe (tu peux le rejoindre à nouveau plus tard).',
            actionLabel: 'Quitter le groupe',
            destructive: true,
        });
        if (!ok) return;
        try {
            const { error: leaveError } = await supabase
                .from('group_members')
                .delete()
                .eq('user_id', user.id)
                .eq('group_id', groupId);

            if (leaveError) {
                console.error('Erreur leave group:', leaveError);
                await notice({ title: 'Impossible de quitter le groupe', description: leaveError.message });
                return;
            }

            if (profile?.group_id === groupId) {
                await supabase
                    .from('profiles')
                    .update({ group_id: null })
                    .eq('id', user.id);
            }
            await fetchProfile(user.id);
            await fetchGroups();
            await fetchData();
        } catch (err) {
            console.error('Exception handleLeaveGroup:', err);
            await notice({ title: 'Impossible de quitter le groupe', description: 'Erreur inattendue — réessaie.' });
        }
    };

    const handleDeleteGroup = async (groupId, groupName) => {
        const ok = await confirm({
            title: `Supprimer ${groupName || 'ce groupe'} ?`,
            description: 'Le groupe, ses membres, son répertoire et toutes ses réservations seront définitivement supprimés.',
            actionLabel: 'Supprimer définitivement',
            destructive: true,
        });
        if (!ok) return;

        try {
            const { error } = await supabase.from('groups').delete().eq('id', groupId);
            if (error) {
                console.error('Erreur suppression groupe:', error);
                await notice({ title: 'La suppression a échoué', description: error.message });
                return;
            }

            await fetchProfile(user.id);
            await fetchGroups();
            await fetchData();
        } catch (err) {
            console.error('Exception handleDeleteGroup:', err);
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

    const labelClass = 'text-[11px] font-medium uppercase tracking-wider text-muted-foreground';

    return (
        <AppShell>
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                <h1 className="flex items-center gap-2.5 font-caps text-2xl font-extrabold uppercase tracking-normal text-cream">
                    <Users className="h-6 w-6 text-signal" />
                    Groupes de musique
                </h1>
                <Button
                    variant={showCreateGroup ? 'outline' : 'default'}
                    onClick={() => setShowCreateGroup(!showCreateGroup)}
                >
                    {showCreateGroup ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                    {showCreateGroup ? 'Annuler' : 'Créer un groupe'}
                </Button>
            </div>

            {/* Avertissement sans groupe */}
            {(!profile?.groups || profile.groups.length === 0) && (
                <div className="mb-5 flex items-center gap-3 rounded-lg border border-signal/30 bg-signal/[0.08] px-4 py-3">
                    <AlertTriangle className="h-5 w-5 shrink-0 text-signal" />
                    <div>
                        <div className="font-semibold text-cream">Tu n&apos;as pas encore de groupe</div>
                        <div className="text-sm text-muted-foreground">
                            Rejoins un groupe existant ou crée le tien pour pouvoir réserver la salle.
                        </div>
                    </div>
                </div>
            )}

            {/* Message de succès */}
            {createSuccess && (
                <div role="status" className="mb-5 flex items-center gap-2 rounded-lg border border-chart-3/30 bg-chart-3/10 px-4 py-3 text-sm text-chart-3">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    {createSuccess}
                </div>
            )}

            {/* Formulaire de création */}
            {showCreateGroup && (
                <div className="glass mb-8 rounded-xl p-6">
                    <h3 className="mb-5 font-display text-lg font-bold tracking-normal text-cream">
                        Créer un nouveau groupe
                    </h3>

                    <div className="flex flex-col gap-4">
                        <div className="flex flex-col gap-1.5">
                            <label htmlFor="new-group-name" className={labelClass}>Nom du groupe *</label>
                            <Input
                                id="new-group-name"
                                name="group-name"
                                type="text"
                                autoComplete="off"
                                placeholder="Ex : Les Amplifiés"
                                value={newGroupName}
                                onChange={(e) => setNewGroupName(e.target.value)}
                            />
                        </div>

                        <div className="flex flex-col gap-1.5">
                            <label htmlFor="new-group-desc" className={labelClass}>Style musical</label>
                            <Input
                                id="new-group-desc"
                                name="group-style"
                                type="text"
                                autoComplete="off"
                                placeholder="Ex : Rock & Metal"
                                value={newGroupDesc}
                                onChange={(e) => setNewGroupDesc(e.target.value)}
                            />
                        </div>

                        <div className="flex flex-col gap-1.5">
                            <span className={labelClass}>Couleur du groupe</span>
                            <div className="flex flex-wrap gap-2" role="group" aria-label="Couleur du groupe">
                                {GROUP_COLORS.map((c) => (
                                    <button
                                        key={c.color}
                                        type="button"
                                        onClick={() => setNewGroupColor(c.color)}
                                        aria-label={c.label}
                                        aria-pressed={newGroupColor === c.color}
                                        className={cn(
                                            'h-10 w-10 rounded-lg ring-2 ring-offset-2 ring-offset-card transition-transform focus-visible:outline-none focus-visible:ring-cream/70',
                                            newGroupColor === c.color
                                                ? 'scale-110 ring-cream'
                                                : 'ring-transparent hover:scale-105'
                                        )}
                                        style={{ backgroundColor: c.color }}
                                        title={c.label}
                                    />
                                ))}
                            </div>
                        </div>

                        {createError && (
                            <div role="alert" className="flex items-center gap-2 rounded-md border border-vu/30 bg-vu/10 px-3 py-2 text-sm text-vu">
                                <AlertTriangle className="h-4 w-4 shrink-0" />
                                {createError}
                            </div>
                        )}

                        <Button
                            className="self-start"
                            onClick={handleCreateGroup}
                            disabled={creatingGroup || !newGroupName.trim()}
                        >
                            {creatingGroup ? (
                                <>
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                    Création…
                                </>
                            ) : (
                                'Créer et rejoindre le groupe'
                            )}
                        </Button>
                    </div>
                </div>
            )}

            {loading ? (
                <GroupGridSkeleton />
            ) : groups.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-16 text-center">
                    <Users className="h-12 w-12 text-muted-foreground/40" />
                    <h3 className="font-semibold text-cream">Aucun groupe pour le moment</h3>
                    <p className="text-sm text-muted-foreground">Crée le premier groupe de musique.</p>
                    <Button className="mt-3" onClick={() => setShowCreateGroup(true)}>
                        <Plus className="h-4 w-4" />
                        Créer un groupe
                    </Button>
                </div>
            ) : (
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                    {groups.map((group) => {
                        const members = groupMembers[group.id] || [];
                        const upcomingCount = (groupReservations[group.id] || []).length;
                        const isMyGroup = profile?.groups?.some(g => g.id === group.id);

                        return (
                            <div
                                key={group.id}
                                onMouseMove={handleHaloMove}
                                onMouseLeave={handleHaloLeave}
                                className="group glass relative overflow-hidden rounded-xl p-5 transition-[translate,box-shadow] hover:-translate-y-0.5 hover:shadow-xl focus-within:-translate-y-0.5 focus-within:shadow-xl"
                            >
                                {/* Halo de la couleur du groupe : son centre suit un peu le curseur
                                    via --mx/--my posées sur ce span (défaut 50%/50% via @property →
                                    centré au repos, tactile & SSR OK ; fallback 50% si @property absent). */}
                                <span
                                    data-halo
                                    aria-hidden="true"
                                    className="halo-spot pointer-events-none absolute inset-0 opacity-60 transition-opacity duration-300 group-hover:opacity-100"
                                    style={{ background: `radial-gradient(120% 90% at var(--mx, 50%) var(--my, 50%), ${group.color}3d, ${group.color}12 46%, transparent 75%)` }}
                                />

                                <div className="flex items-center gap-3">
                                    <div
                                        className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md"
                                        style={{ backgroundColor: group.color + '20', color: group.color }}
                                    >
                                        <SafeImg src={group.avatar_url} className="h-full w-full object-cover" fallback={<Music className="h-5 w-5" />} />
                                    </div>
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2">
                                            {/* Lien étendu : le nom couvre toute la carte via ::after,
                                                les boutons d'action repassent au-dessus (z-10). */}
                                            <button
                                                type="button"
                                                onClick={() => router.push(`/groups/${group.id}`)}
                                                className="min-w-0 truncate text-left font-display text-base font-bold text-cream outline-none after:absolute after:inset-0 after:cursor-pointer after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring/60"
                                            >
                                                {group.name}
                                            </button>
                                            {isMyGroup && (
                                                <span
                                                    className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold text-white"
                                                    style={{ backgroundColor: group.color }}
                                                >
                                                    Mon groupe
                                                </span>
                                            )}
                                        </div>
                                        {group.description && (
                                            <div className="truncate text-sm text-muted-foreground">{group.description}</div>
                                        )}
                                    </div>
                                </div>

                                <div className="mt-4 flex gap-6 border-t border-border pt-4">
                                    <div className="flex flex-col">
                                        <span className="font-mono text-lg font-bold text-cream">{members.length}</span>
                                        <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{members.length > 1 ? 'Membres' : 'Membre'}</span>
                                    </div>
                                    <div className="flex flex-col">
                                        <span className="font-mono text-lg font-bold text-cream">{upcomingCount}</span>
                                        <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Résa à venir</span>
                                    </div>
                                </div>

                                <div className="relative z-10 mt-4 flex gap-2">
                                    {isMyGroup ? (
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="flex-1 border-vu/40 text-vu hover:bg-vu/10 hover:text-vu"
                                            onClick={() => handleLeaveGroup(group.id, group.name)}
                                        >
                                            Quitter le groupe
                                        </Button>
                                    ) : (
                                        <Button
                                            variant="secondary"
                                            size="sm"
                                            className="flex-1"
                                            onClick={() => handleJoinGroup(group.id)}
                                        >
                                            Rejoindre
                                        </Button>
                                    )}

                                    {isAdmin && (
                                        <Button
                                            variant="ghost"
                                            size="icon-sm"
                                            className="text-muted-foreground hover:bg-vu/10 hover:text-vu"
                                            onClick={() => handleDeleteGroup(group.id, group.name)}
                                            title="Supprimer définitivement le groupe"
                                            aria-label={`Supprimer définitivement le groupe ${group.name}`}
                                        >
                                            <Trash2 className="h-4 w-4" />
                                        </Button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
            {confirmUi}
        </AppShell>
    );
}
