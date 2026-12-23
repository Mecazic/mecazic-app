-- Suppression d'un groupe : réservée à la personne qui l'a créé (23/12/2026)
-- Avant : les admins du groupe et de l'app pouvaient aussi le faire.
DROP POLICY IF EXISTS "groups_delete" ON public.groups;
CREATE POLICY "groups_delete" ON public.groups
  FOR DELETE TO authenticated USING (created_by = auth.uid());

-- Le créateur ne peut pas être changé depuis l'app : sinon, il suffirait de se
-- déclarer créateur pour supprimer. Le reste de la fiche reste modifiable.
REVOKE UPDATE ON public.groups FROM anon, authenticated;
GRANT UPDATE (name, description, color, avatar_url, banner_url) ON public.groups TO authenticated;

NOTIFY pgrst, 'reload schema';
