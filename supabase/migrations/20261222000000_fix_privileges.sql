-- Correctif de sécurité (22/12/2026)
-- La section 5bis de init.sql (« GRANT ALL ... ») s'exécute APRÈS la section 4
-- et annulait ses protections : un membre connecté pouvait se passer admin
-- (UPDATE profiles.role) et les emails étaient lisibles sans compte.
-- On repose les protections, en dernier cette fois.

-- 1. Seuls le pseudo et le groupe sont modifiables par l'utilisateur lui-même
REVOKE INSERT, UPDATE ON public.profiles FROM anon, authenticated;
GRANT INSERT (id, username, email, group_id) ON public.profiles TO authenticated;
GRANT UPDATE (username, group_id) ON public.profiles TO authenticated;

-- 2. Un visiteur sans compte ne voit pas les emails
REVOKE SELECT ON public.profiles FROM anon;
GRANT SELECT (id, username, group_id, role, created_at) ON public.profiles TO anon;

NOTIFY pgrst, 'reload schema';
