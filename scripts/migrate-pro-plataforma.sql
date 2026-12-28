-- PRO como única plataforma: favoritos y combinadas de los usuarios en todos los deportes. Aditiva e idempotente.
BEGIN;
CREATE TABLE IF NOT EXISTS public.pro_favoritos (
  user_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  deporte text NOT NULL,
  partido_id bigint NOT NULL,
  avisos text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, deporte, partido_id)
);
CREATE TABLE IF NOT EXISTS public.pro_combinadas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  nombre text NOT NULL,
  selecciones jsonb NOT NULL,
  cuota double precision NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pro_combinadas_usuario ON public.pro_combinadas (user_id, created_at DESC);
-- Favoritos de fútbol ya guardados: los números de partido son los mismos (API-Sports).
DO $$ BEGIN
  IF to_regclass('public.user_favorites') IS NOT NULL THEN
    INSERT INTO public.pro_favoritos (user_id, deporte, partido_id, avisos, created_at)
    SELECT f.user_id, 'futbol', f.fixture_id,
           ARRAY(SELECT CASE x WHEN 'goals' THEN 'goles' WHEN 'corners' THEN 'corners' WHEN 'shots' THEN 'tiros' WHEN 'shots_on_target' THEN 'tiros_puerta' WHEN 'cards' THEN 'tarjetas'
                             WHEN 'penalties' THEN 'penaltis' WHEN 'substitutions' THEN 'cambios' WHEN 'fouls' THEN 'faltas' END FROM unnest(f.notification_preferences) x),
           COALESCE(f.created_at, now())
    FROM public.user_favorites f JOIN public.user_profiles u ON u.id = f.user_id
    WHERE COALESCE(f.sport, 'football') = 'football' ON CONFLICT DO NOTHING;
  END IF;
END $$;
COMMIT;

-- Telegram: cada partido preparado para un canal, con los picks exactos que se envían, y su resultado.
CREATE TABLE IF NOT EXISTS public.pro_telegram (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  canal text NOT NULL CHECK (canal IN ('apuesta', 'premium')),
  fecha date NOT NULL,
  deporte text NOT NULL,
  partido_id bigint NOT NULL,
  partido jsonb NOT NULL,
  picks jsonb NOT NULL,
  mensaje_id bigint,
  enviado_en timestamptz,
  resultado_reservado timestamptz,
  resultado_en timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (canal, deporte, partido_id)
);
