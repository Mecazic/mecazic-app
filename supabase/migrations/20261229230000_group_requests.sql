-- Rejoindre un groupe sur demande (29/12/2026)
-- Avant : n'importe quel compte entrait dans n'importe quel groupe.
-- Maintenant : on envoie une demande, le créateur du groupe accepte ou refuse.
-- Les membres actuels restent membres. Peut être relancé sans risque.
BEGIN;

CREATE TABLE IF NOT EXISTS public.group_requests (
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  group_id UUID REFERENCES public.groups(id) ON DELETE CASCADE NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  PRIMARY KEY (user_id, group_id)
);
CREATE INDEX IF NOT EXISTS idx_group_requests_group ON public.group_requests(group_id);
ALTER TABLE public.group_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.group_requests FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.group_requests TO authenticated;

-- Une demande est visible par son auteur et par le créateur du groupe
DROP POLICY IF EXISTS "group_requests_select" ON public.group_requests;
CREATE POLICY "group_requests_select" ON public.group_requests
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_group_creator(group_id));

-- On demande pour soi, et seulement si on n'est pas déjà membre
DROP POLICY IF EXISTS "group_requests_insert" ON public.group_requests;
CREATE POLICY "group_requests_insert" ON public.group_requests
  FOR INSERT TO authenticated WITH CHECK (
    user_id = auth.uid()
    AND NOT EXISTS (
      SELECT 1 FROM public.group_members m
      WHERE m.group_id = group_requests.group_id AND m.user_id = auth.uid()
    )
  );

-- L'auteur annule, le créateur refuse
DROP POLICY IF EXISTS "group_requests_delete" ON public.group_requests;
CREATE POLICY "group_requests_delete" ON public.group_requests
  FOR DELETE TO authenticated USING (user_id = auth.uid() OR public.is_group_creator(group_id));

-- Entrer dans un groupe : décidé par le créateur, à partir d'une demande.
-- (toutes les anciennes règles d'ajout sont retirées, quel que soit leur nom)
DO $$
DECLARE p record;
BEGIN
  FOR p IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'group_members' AND cmd IN ('INSERT', 'ALL')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.group_members', p.policyname);
  END LOOP;
END $$;
CREATE POLICY "group_members_insert" ON public.group_members
  FOR INSERT TO authenticated WITH CHECK (
    public.is_group_creator(group_id)
    AND (
      user_id = auth.uid()
      OR (role = 'member' AND EXISTS (
        SELECT 1 FROM public.group_requests r
        WHERE r.group_id = group_members.group_id AND r.user_id = group_members.user_id
      ))
    )
  );

-- Demande acceptée : elle disparaît en même temps que la personne entre
CREATE OR REPLACE FUNCTION public.clear_group_request()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public.group_requests WHERE user_id = NEW.user_id AND group_id = NEW.group_id;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.clear_group_request() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS on_group_member_added ON public.group_members;
CREATE TRIGGER on_group_member_added
  AFTER INSERT ON public.group_members
  FOR EACH ROW EXECUTE FUNCTION public.clear_group_request();

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Contrôle : 4 lignes attendues
SELECT tablename, cmd, policyname FROM pg_policies
WHERE schemaname = 'public'
  AND (tablename = 'group_requests' OR (tablename = 'group_members' AND cmd IN ('INSERT', 'ALL')))
ORDER BY tablename, cmd;
