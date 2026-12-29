-- Rôles dans un groupe (29/12/2026)
--   créateur (groups.created_by) : tout, dont la fiche du groupe (nom, photo, bannière)
--   editor                       : ajoute et modifie les morceaux, autorisé par le créateur
--   member                       : consulte le répertoire, réserve la salle
-- Aucune donnée supprimée ni modifiée. Peut être relancé sans risque.
BEGIN;

-- 1. Nouveau rôle « editor » (l'ancien contrôle n'acceptait que admin / member)
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.group_members'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE public.group_members DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE public.group_members
  ADD CONSTRAINT group_members_role_check CHECK (role IN ('admin', 'editor', 'member'));

-- 2. Qui est quoi (une seule définition, utilisée par toutes les règles)
CREATE OR REPLACE FUNCTION public.is_group_creator(gid uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.groups g WHERE g.id = gid AND g.created_by = auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.can_edit_songs(gid uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT public.is_group_creator(gid) OR EXISTS (
    SELECT 1 FROM public.group_members m
    WHERE m.group_id = gid AND m.user_id = auth.uid() AND m.role IN ('admin', 'editor')
  );
$$;

-- 3. On retire toutes les anciennes règles d'écriture, quel que soit leur nom :
--    les règles s'additionnent, une seule oubliée laisserait la porte ouverte.
DO $$
DECLARE p record;
BEGIN
  FOR p IN
    SELECT schemaname, tablename, policyname FROM pg_policies
    WHERE (schemaname = 'public' AND tablename = 'group_repertoire' AND cmd <> 'SELECT')
       OR (schemaname = 'public' AND tablename = 'groups' AND cmd IN ('UPDATE', 'DELETE', 'ALL'))
       OR (schemaname = 'public' AND tablename = 'group_members' AND cmd IN ('UPDATE', 'ALL'))
       OR (schemaname = 'storage' AND tablename = 'objects' AND cmd <> 'SELECT'
           AND concat(qual, with_check) LIKE '%group-assets%')
  LOOP
    EXECUTE format('DROP POLICY %I ON %I.%I', p.policyname, p.schemaname, p.tablename);
  END LOOP;
END $$;

-- 4. Répertoire : créateur et membres autorisés
CREATE POLICY "repertoire_insert" ON public.group_repertoire
  FOR INSERT TO authenticated WITH CHECK (public.can_edit_songs(group_id));
CREATE POLICY "repertoire_update" ON public.group_repertoire
  FOR UPDATE TO authenticated USING (public.can_edit_songs(group_id)) WITH CHECK (public.can_edit_songs(group_id));
CREATE POLICY "repertoire_delete" ON public.group_repertoire
  FOR DELETE TO authenticated USING (public.can_edit_songs(group_id));

-- 5. Fiche du groupe et suppression : créateur seulement
CREATE POLICY "groups_update" ON public.groups
  FOR UPDATE TO authenticated USING (created_by = auth.uid()) WITH CHECK (created_by = auth.uid());
CREATE POLICY "groups_delete" ON public.groups
  FOR DELETE TO authenticated USING (created_by = auth.uid());

-- 6. Le créateur donne ou retire l'autorisation aux autres membres
REVOKE UPDATE ON public.group_members FROM anon, authenticated;
GRANT UPDATE (role) ON public.group_members TO authenticated;
CREATE POLICY "group_members_update" ON public.group_members
  FOR UPDATE TO authenticated
  USING (public.is_group_creator(group_id) AND user_id <> auth.uid())
  WITH CHECK (public.is_group_creator(group_id) AND role IN ('editor', 'member'));

-- 7. Images : rangées dans un dossier au nom du groupe, réservées à son créateur
CREATE POLICY "group-assets creator insert" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (
    bucket_id = 'group-assets'
    AND (storage.foldername(name))[1] IN (SELECT g.id::text FROM public.groups g WHERE g.created_by = auth.uid())
  );
CREATE POLICY "group-assets creator update" ON storage.objects
  FOR UPDATE TO authenticated USING (
    bucket_id = 'group-assets'
    AND (storage.foldername(name))[1] IN (SELECT g.id::text FROM public.groups g WHERE g.created_by = auth.uid())
  );
CREATE POLICY "group-assets creator delete" ON storage.objects
  FOR DELETE TO authenticated USING (
    bucket_id = 'group-assets'
    AND (storage.foldername(name))[1] IN (SELECT g.id::text FROM public.groups g WHERE g.created_by = auth.uid())
  );

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Contrôle : les règles d'écriture en place (9 lignes attendues)
SELECT tablename, cmd, policyname FROM pg_policies
WHERE (schemaname = 'public' AND tablename = 'group_repertoire' AND cmd <> 'SELECT')
   OR (schemaname = 'public' AND tablename IN ('groups', 'group_members') AND cmd IN ('UPDATE', 'DELETE', 'ALL') AND policyname <> 'group_members_delete')
   OR (schemaname = 'storage' AND tablename = 'objects' AND cmd <> 'SELECT' AND concat(qual, with_check) LIKE '%group-assets%')
ORDER BY tablename, cmd;
