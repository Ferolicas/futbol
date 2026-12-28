-- Deportes con datos de ESPN (espn.mjs): NFL, NCAAF, NHL y MLB. Los ids de ESPN se repiten entre deportes: la clave siempre lleva el deporte. Idempotente.
CREATE TABLE IF NOT EXISTS dep_equipos (
  deporte text NOT NULL, id integer NOT NULL, nombre text NOT NULL, ubicacion text, corto text, abreviatura text, logo text, color text, color_alt text, PRIMARY KEY (deporte, id)
);
CREATE TABLE IF NOT EXISTS dep_partidos (
  deporte text NOT NULL, id integer NOT NULL, temporada integer NOT NULL, inicio timestamptz NOT NULL,
  estado text NOT NULL DEFAULT 'programado' CHECK (estado IN ('programado','en_juego','final','aplazado')),
  periodo integer, reloj text, local_id integer NOT NULL, visitante_id integer NOT NULL, puntos_local integer, puntos_visitante integer,
  con_caja boolean NOT NULL DEFAULT false, casa_id integer, finalizado_en timestamptz, PRIMARY KEY (deporte, id),
  FOREIGN KEY (deporte, local_id) REFERENCES dep_equipos(deporte, id), FOREIGN KEY (deporte, visitante_id) REFERENCES dep_equipos(deporte, id)
);
CREATE INDEX IF NOT EXISTS dep_partidos_inicio ON dep_partidos (deporte, inicio);
CREATE TABLE IF NOT EXISTS dep_partido_periodos (
  deporte text NOT NULL, partido_id integer NOT NULL, equipo_id integer NOT NULL, periodo integer NOT NULL, puntos integer NOT NULL,
  PRIMARY KEY (deporte, partido_id, equipo_id, periodo), FOREIGN KEY (deporte, partido_id) REFERENCES dep_partidos(deporte, id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS dep_jugadores (deporte text NOT NULL, id integer NOT NULL, nombre text NOT NULL, equipo_id integer, PRIMARY KEY (deporte, id));
-- Solo los jugadores que jugaron. stats: lo que define cada deporte en espn-deportes.mjs.
CREATE TABLE IF NOT EXISTS dep_jugador_partido (
  deporte text NOT NULL, partido_id integer NOT NULL, jugador_id integer NOT NULL, equipo_id integer NOT NULL, titular boolean NOT NULL DEFAULT false, stats jsonb NOT NULL,
  PRIMARY KEY (deporte, partido_id, jugador_id), FOREIGN KEY (deporte, partido_id) REFERENCES dep_partidos(deporte, id) ON DELETE CASCADE,
  FOREIGN KEY (deporte, jugador_id) REFERENCES dep_jugadores(deporte, id)
);
CREATE INDEX IF NOT EXISTS dep_jugador_partido_jugador ON dep_jugador_partido (deporte, jugador_id);
-- Primera cuota de cada línea. No se modifica ni se borra.
CREATE TABLE IF NOT EXISTS dep_cuotas (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, capturada_en timestamptz NOT NULL DEFAULT now(), deporte text NOT NULL, partido_id integer NOT NULL,
  mercado text NOT NULL, jugador_id integer NOT NULL, linea integer NOT NULL, cuota numeric NOT NULL,
  UNIQUE (deporte, partido_id, mercado, jugador_id, linea), FOREIGN KEY (deporte, partido_id) REFERENCES dep_partidos(deporte, id)
);
DROP TRIGGER IF EXISTS dep_cuotas_no_update_delete ON dep_cuotas;
CREATE TRIGGER dep_cuotas_no_update_delete BEFORE UPDATE OR DELETE ON dep_cuotas FOR EACH ROW EXECUTE FUNCTION cuotas_inmutables();
DROP TRIGGER IF EXISTS dep_cuotas_no_truncate ON dep_cuotas;
CREATE TRIGGER dep_cuotas_no_truncate BEFORE TRUNCATE ON dep_cuotas FOR EACH STATEMENT EXECUTE FUNCTION cuotas_inmutables();
CREATE TABLE IF NOT EXISTS dep_recomendaciones (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, deporte text NOT NULL, partido_id integer NOT NULL, jugador_id integer NOT NULL, mercado text NOT NULL, escalon integer NOT NULL,
  partidos_previos integer NOT NULL, cumplidos integer NOT NULL, frecuencia numeric NOT NULL, cuota_id bigint NOT NULL REFERENCES dep_cuotas(id), cuota numeric NOT NULL, valor numeric NOT NULL,
  estado text NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa','acierto','fallo','anulada')), valor_real integer, creada_en timestamptz NOT NULL DEFAULT now(), liquidada_en timestamptz,
  UNIQUE (deporte, partido_id, jugador_id, mercado, escalon), FOREIGN KEY (deporte, partido_id) REFERENCES dep_partidos(deporte, id), FOREIGN KEY (deporte, jugador_id) REFERENCES dep_jugadores(deporte, id)
);
-- Lo que se espera hoy del jugador (nba-calculo.mjs, nivel), para la holgura.
ALTER TABLE dep_recomendaciones ADD COLUMN IF NOT EXISTS esperado numeric;

-- Líneas de cada jugador (espn-deportes.mjs, lineasEspn): la que queda justo debajo de lo que se espera de él hoy; escalon, lo que tiene que hacer para cumplirla. Sin probabilidad; la cuota, solo si la casa da esa misma línea. 'sin_valor': dejó de ser su línea antes de empezar.
-- Rachas, en partidos seguidos cumpliéndola; promedio de la temporada y ahora (lo que se espera hoy), con un decimal.
ALTER TABLE dep_recomendaciones ALTER COLUMN frecuencia DROP NOT NULL, ALTER COLUMN cuota_id DROP NOT NULL, ALTER COLUMN cuota DROP NOT NULL, ALTER COLUMN valor DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS fija boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS racha_max integer, ADD COLUMN IF NOT EXISTS racha_fallo integer, ADD COLUMN IF NOT EXISTS racha integer, ADD COLUMN IF NOT EXISTS promedio real, ADD COLUMN IF NOT EXISTS ahora real,
  DROP CONSTRAINT IF EXISTS dep_recomendaciones_estado_check, ADD CONSTRAINT dep_recomendaciones_estado_check CHECK (estado IN ('sin_valor','activa','acierto','fallo','anulada'));
-- Cuotas de los mercados de equipo y partido. Primera cuota de cada línea en cada casa: no se modifica ni se borra. equipo_id: NULL en las del partido.
CREATE TABLE IF NOT EXISTS dep_cuotas_equipo (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, capturada_en timestamptz NOT NULL DEFAULT now(), deporte text NOT NULL, partido_id integer NOT NULL, casa text NOT NULL,
  mercado text NOT NULL, ambito text NOT NULL, equipo_id integer, lado text NOT NULL, linea numeric, cuota numeric NOT NULL, FOREIGN KEY (deporte, partido_id) REFERENCES dep_partidos(deporte, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS dep_cuotas_equipo_uq ON dep_cuotas_equipo (deporte, partido_id, casa, mercado, ambito, COALESCE(equipo_id, 0), lado, COALESCE(linea, -9999));
DROP TRIGGER IF EXISTS dep_cuotas_equipo_no_update_delete ON dep_cuotas_equipo;
CREATE TRIGGER dep_cuotas_equipo_no_update_delete BEFORE UPDATE OR DELETE ON dep_cuotas_equipo FOR EACH ROW EXECUTE FUNCTION cuotas_inmutables();
DROP TRIGGER IF EXISTS dep_cuotas_equipo_no_truncate ON dep_cuotas_equipo;
CREATE TRIGGER dep_cuotas_equipo_no_truncate BEFORE TRUNCATE ON dep_cuotas_equipo FOR EACH STATEMENT EXECUTE FUNCTION cuotas_inmutables();
-- Líneas de los equipos (equipos-calculo.mjs), con la misma forma que recomendaciones_equipo.
CREATE TABLE IF NOT EXISTS dep_recomendaciones_equipo (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, deporte text NOT NULL, partido_id integer NOT NULL, equipo_id integer NOT NULL, mercado text NOT NULL CHECK (mercado IN ('ganador','total_equipo','total_partido','handicap','ambos')), ambito text NOT NULL, lado text NOT NULL, linea numeric,
  partidos_previos integer NOT NULL, cumplidos integer NOT NULL, racha_max integer, racha_fallo integer, racha integer, promedio real, ahora real, fija boolean NOT NULL DEFAULT true, cuota_id bigint REFERENCES dep_cuotas_equipo(id), cuota numeric,
  estado text NOT NULL DEFAULT 'activa' CHECK (estado IN ('sin_valor','activa','acierto','fallo','anulada')), valor_real integer, creada_en timestamptz NOT NULL DEFAULT now(), liquidada_en timestamptz,
  FOREIGN KEY (deporte, partido_id) REFERENCES dep_partidos(deporte, id), FOREIGN KEY (deporte, equipo_id) REFERENCES dep_equipos(deporte, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS dep_recomendaciones_equipo_uq ON dep_recomendaciones_equipo (deporte, partido_id, mercado, ambito, equipo_id, lado, COALESCE(linea, -9999));
-- El partido en la casa: con el local y el visitante al revés que en ESPN (campo neutral).
ALTER TABLE dep_partidos ADD COLUMN IF NOT EXISTS casa_invertida boolean NOT NULL DEFAULT false;
ALTER TABLE dep_partidos ADD COLUMN IF NOT EXISTS neutral boolean NOT NULL DEFAULT false; -- campo neutral: ninguno juega en casa
ALTER TABLE dep_partidos ADD COLUMN IF NOT EXISTS abridores jsonb; -- los lanzadores (béisbol) o porteros (NHL) anunciados, [{ id, nombre } o null del local, del visitante]

ALTER TABLE dep_partidos ADD COLUMN IF NOT EXISTS aparte boolean NOT NULL DEFAULT false; -- béisbol universitario: un partido que ESPN no tiene; cuenta en los promedios, pero no sale en la web

-- O/U (ou.mjs), como en la NBA.
ALTER TABLE dep_recomendaciones ADD COLUMN IF NOT EXISTS ou text, ADD COLUMN IF NOT EXISTS ou_linea numeric, ADD COLUMN IF NOT EXISTS ou_cuota numeric;
ALTER TABLE dep_recomendaciones_equipo ADD COLUMN IF NOT EXISTS ou text, ADD COLUMN IF NOT EXISTS ou_linea numeric, ADD COLUMN IF NOT EXISTS ou_cuota numeric;

-- Lesionados de ESPN: cuándo se vio por última vez a cada jugador en la lista de los que están fuera. Quien acaba de salir de ella vuelve (bajasDe, equipos-picks.mjs).
CREATE TABLE IF NOT EXISTS dep_bajas (deporte text NOT NULL, jugador_id integer NOT NULL, nombre text NOT NULL, equipo_id integer NOT NULL, visto timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (deporte, jugador_id));
