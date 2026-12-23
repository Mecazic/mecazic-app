import { supabase } from '@/lib/supabase';
import { clearCache } from '@/lib/pagecache';

// Seule la personne qui a créé le groupe peut le supprimer (la base applique la
// même règle : migration delete_group_creator_only).
export const isCreator = (group, user) => Boolean(user && group?.created_by && group.created_by === user.id);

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
