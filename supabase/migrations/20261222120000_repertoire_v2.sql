-- Répertoire v2 (22/12/2026) : les infos dont un groupe a besoin en répét.
-- Uniquement des AJOUTS de colonnes (aucune donnée supprimée ni modifiée).
--
--   song_key  : tonalité d'origine (« Am », « F#m »…), texte libre
--   transpose : décalage en demi-tons choisi par le groupe (ex. -2 pour le chanteur)
--   capo      : case du capodastre (0 = sans)
--   bpm       : tempo
--   status    : où en est le groupe — to_learn (à apprendre) / learning (en cours) / ready (prêt)
--   notes     : structure, qui chante quoi, rappels
--   album, cover_url : remplis automatiquement par la recherche de morceau (iTunes)

ALTER TABLE public.group_repertoire
  ADD COLUMN IF NOT EXISTS song_key  TEXT    DEFAULT '',
  ADD COLUMN IF NOT EXISTS transpose INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS capo      INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bpm       INTEGER,
  ADD COLUMN IF NOT EXISTS status    TEXT    DEFAULT 'to_learn',
  ADD COLUMN IF NOT EXISTS notes     TEXT    DEFAULT '',
  ADD COLUMN IF NOT EXISTS album     TEXT    DEFAULT '',
  ADD COLUMN IF NOT EXISTS cover_url TEXT    DEFAULT '';

-- Garde-fous (ajoutés seulement s'ils n'existent pas encore)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'group_repertoire_status_check') THEN
    ALTER TABLE public.group_repertoire
      ADD CONSTRAINT group_repertoire_status_check CHECK (status IN ('to_learn', 'learning', 'ready'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'group_repertoire_bpm_check') THEN
    ALTER TABLE public.group_repertoire
      ADD CONSTRAINT group_repertoire_bpm_check CHECK (bpm IS NULL OR bpm BETWEEN 20 AND 400);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'group_repertoire_transpose_check') THEN
    ALTER TABLE public.group_repertoire
      ADD CONSTRAINT group_repertoire_transpose_check CHECK (transpose BETWEEN -11 AND 11);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'group_repertoire_capo_check') THEN
    ALTER TABLE public.group_repertoire
      ADD CONSTRAINT group_repertoire_capo_check CHECK (capo BETWEEN 0 AND 12);
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
