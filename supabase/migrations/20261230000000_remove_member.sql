-- Retirer un membre d'un groupe (30/12/2026)
-- Avant : chacun ne pouvait que quitter le groupe lui-même.
-- Maintenant : le créateur du groupe peut aussi retirer quelqu'un.
-- Aucune donnée supprimée. Peut être relancé sans risque.
BEGIN;
DO $$
DECLARE p record;
BEGIN
  FOR p IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'group_members' AND cmd = 'DELETE'
  LOOP
    EXECUTE format('DROP POLICY %I ON public.group_members', p.policyname);
  END LOOP;
END $$;
CREATE POLICY "group_members_delete" ON public.group_members
  FOR DELETE TO authenticated USING (user_id = auth.uid() OR public.is_group_creator(group_id));
COMMIT;

-- Contrôle : 1 ligne attendue
SELECT tablename, cmd, policyname, qual FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'group_members' AND cmd = 'DELETE';
