import { supabase } from '@/lib/supabase';
import { clearCache } from '@/lib/pagecache';

// Seule la personne qui a créé le groupe peut le supprimer (la base applique la
// même règle : migration delete_group_creator_only).
export const isCreator = (group, user) => Boolean(user && group?.created_by && group.created_by === user.id);

// Répertoire : le créateur, et les membres qu'il a autorisés (même règle dans la
// base : migration group_roles). role : celui du membre dans ce groupe.
export const canEditSongs = (group, user, role) => isCreator(group, user) || role === 'admin' || role === 'editor';

export const roleLabel = (group, member) => (isCreator(group, member) ? 'Créateur' : canEditSongs(group, member, member?.role) ? 'Éditeur' : 'Membre');

// Autorise (ou non) un membre à modifier le répertoire → message d'erreur, ou null
export async function setCanEditSongs(groupId, userId, allowed) {
    const { data, error } = await supabase
        .from('group_members')
        .update({ role: allowed ? 'editor' : 'member' })
        .eq('group_id', groupId)
        .eq('user_id', userId)
        .select('user_id');
    // 23514 : la base ne connaît pas encore le rôle « editor »
    if (error) return error.code === '23514' ? 'La base de données n\'est pas encore à jour (migration group_roles).' : error.message;
    if (!data?.length) return 'Seule la personne qui a créé ce groupe peut donner cette autorisation.';
    return null;
}

// ---- rejoindre un groupe : sur demande, acceptée par le créateur (migration
// group_requests). Chaque fonction → message d'erreur, ou null si c'est fait.

const requestsChanged = () => window.dispatchEvent(new Event('mz:requests-changed')); // compteur du menu

export async function requestToJoin(groupId, userId) {
    const { error } = await supabase.from('group_requests').insert({ group_id: groupId, user_id: userId });
    return error && error.code !== '23505' ? error.message : null; // 23505 : déjà envoyée
}

// Annulée par son auteur, ou refusée par le créateur
export async function removeRequest(groupId, userId) {
    const { error } = await supabase.from('group_requests').delete().eq('group_id', groupId).eq('user_id', userId);
    if (error) return error.message;
    requestsChanged();
    return null;
}

// La base efface la demande au moment où la personne entre dans le groupe
export async function acceptRequest(groupId, userId) {
    const { error } = await supabase.from('group_members').insert({ group_id: groupId, user_id: userId, role: 'member' });
    if (error && error.code !== '23505') {
        return error.code === '42501' ? 'Cette demande a été annulée entre-temps.' : error.message;
    }
    requestsChanged();
    return null;
}

// Le créateur retire quelqu'un du groupe (migration remove_member)
export async function removeMember(groupId, userId) {
    // select() : quand la base refuse, elle n'efface rien sans signaler d'erreur
    const { data, error } = await supabase.from('group_members').delete().eq('group_id', groupId).eq('user_id', userId).select('user_id');
    if (error) return error.message;
    return data?.length ? null : 'Seule la personne qui a créé ce groupe peut retirer un membre.';
}

// Le créateur qui avait quitté son groupe y revient sans demande
export async function rejoinOwnGroup(groupId, userId) {
    const { error } = await supabase.from('group_members').insert({ group_id: groupId, user_id: userId, role: 'admin' });
    return error && error.code !== '23505' ? error.message : null;
}

export const leaveGroupText = (creator) => (creator
    ? 'Tu ne pourras plus réserver la salle pour ce groupe. Tu en restes le créateur et tu peux y revenir quand tu veux.'
    : 'Tu ne pourras plus réserver la salle pour ce groupe. Pour revenir, il faudra refaire une demande.');

// Texte de confirmation : ce qui disparaît, sans détour.
export const deleteGroupPrompt = (name) => ({
    title: `Supprimer ${name || 'ce groupe'} ?`,
    description: 'Pour tous les membres : le répertoire (paroles, accords), les réservations de la salle et les passages en concert du groupe seront effacés. C\'est définitif.',
    actionLabel: 'Supprimer définitivement',
    destructive: true,
});

// → message d'erreur, ou null si c'est fait
export async function deleteGroup(id) {
    // select() : quand la base refuse, elle n'efface rien sans signaler d'erreur
    const { data, error } = await supabase.from('groups').delete().eq('id', id).select('id');
    if (error) return error.message;
    if (!data?.length) return 'Seule la personne qui a créé ce groupe peut le supprimer.';
    // calendrier, concerts, fiche du groupe : plus rien à montrer de ce groupe
    clearCache();
    return null;
}
