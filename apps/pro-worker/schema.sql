-- Base de datos picks_pro (PostgreSQL 17). Idempotente.

CREATE TABLE IF NOT EXISTS equipos (
  id            integer PRIMARY KEY,           -- id de equipo en ESPN
  nombre        text NOT NULL,
  abreviatura   text NOT NULL
);

ALTER TABLE equipos ADD COLUMN IF NOT EXISTS logo text;
ALTER TABLE equipos ADD COLUMN IF NOT EXISTS color text;
ALTER TABLE equipos ADD COLUMN IF NOT EXISTS color_alt text;

CREATE TABLE IF NOT EXISTS jugadores (
  id            integer PRIMARY KEY,           -- id de jugador en ESPN
  nombre        text NOT NULL,
  equipo_id     integer REFERENCES equipos(id),
  excluido_fijo boolean NOT NULL DEFAULT false,  -- eliminado del sistema por decisión
  conservado_fijo boolean NOT NULL DEFAULT false, -- conservado aunque promedie menos de 20 min
  creado_en     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS partidos (
  id                integer PRIMARY KEY,       -- id de evento en ESPN
  temporada         text NOT NULL,
  inicio            timestamptz NOT NULL,
  estado            text NOT NULL DEFAULT 'programado'
                    CHECK (estado IN ('programado','en_juego','final','aplazado')),
  periodo           integer,
  reloj             text,
  local_id          integer NOT NULL REFERENCES equipos(id),
  visitante_id      integer NOT NULL REFERENCES equipos(id),
  puntos_local      integer,
  puntos_visitante  integer,
  api_sports_id     integer,
  actualizado_en    timestamptz NOT NULL DEFAULT now(),
  finalizado_en     timestamptz
);
CREATE INDEX IF NOT EXISTS partidos_inicio_idx ON partidos (inicio);
CREATE INDEX IF NOT EXISTS partidos_estado_idx ON partidos (estado);

CREATE TABLE IF NOT EXISTS partido_cuartos (
  partido_id    integer NOT NULL REFERENCES partidos(id) ON DELETE CASCADE,
  equipo_id     integer NOT NULL REFERENCES equipos(id),
  periodo       integer NOT NULL,              -- 1-4 cuartos, 5+ prórrogas
  puntos        integer NOT NULL,
  PRIMARY KEY (partido_id, equipo_id, periodo)
);

CREATE TABLE IF NOT EXISTS jugador_partido (
  partido_id    integer NOT NULL REFERENCES partidos(id) ON DELETE CASCADE,
  jugador_id    integer NOT NULL REFERENCES jugadores(id),
  equipo_id     integer NOT NULL REFERENCES equipos(id),
  jugo          boolean NOT NULL,
  titular       boolean NOT NULL DEFAULT false,
  minutos       integer NOT NULL DEFAULT 0,
  pts           integer NOT NULL DEFAULT 0,
  reb           integer NOT NULL DEFAULT 0,
  ast           integer NOT NULL DEFAULT 0,
  stl           integer NOT NULL DEFAULT 0,
  blk           integer NOT NULL DEFAULT 0,
  tpm           integer NOT NULL DEFAULT 0,
  tpa           integer NOT NULL DEFAULT 0,
  fgm           integer NOT NULL DEFAULT 0,
  fga           integer NOT NULL DEFAULT 0,
  ftm           integer NOT NULL DEFAULT 0,
  fta           integer NOT NULL DEFAULT 0,
  tov           integer NOT NULL DEFAULT 0,
  pf            integer NOT NULL DEFAULT 0,
  oreb          integer NOT NULL DEFAULT 0,
  dreb          integer NOT NULL DEFAULT 0,
  mas_menos     integer,
  motivo_no_juega text,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (partido_id, jugador_id)
);
CREATE INDEX IF NOT EXISTS jugador_partido_jugador_idx ON jugador_partido (jugador_id);

CREATE TABLE IF NOT EXISTS jugador_cuarto (
  partido_id    integer NOT NULL REFERENCES partidos(id) ON DELETE CASCADE,
  jugador_id    integer NOT NULL REFERENCES jugadores(id),
  periodo       integer NOT NULL,
  pts           integer NOT NULL DEFAULT 0,
  reb           integer NOT NULL DEFAULT 0,
  ast           integer NOT NULL DEFAULT 0,
  stl           integer NOT NULL DEFAULT 0,
  blk           integer NOT NULL DEFAULT 0,
  tpm           integer NOT NULL DEFAULT 0,
  PRIMARY KEY (partido_id, jugador_id, periodo)
);

-- Cuotas: se guardan una vez al día y NUNCA se modifican ni se borran.
CREATE TABLE IF NOT EXISTS cuotas (
  id            bigserial PRIMARY KEY,
  capturada_en  timestamptz NOT NULL DEFAULT now(),
  origen        text NOT NULL CHECK (origen IN ('captura','comprobador')),
  fuente        text NOT NULL CHECK (fuente IN ('draftkings','bet365')),
  partido_id    integer NOT NULL REFERENCES partidos(id),
  mercado       text NOT NULL,
  jugador_id    integer,
  equipo_id     integer,
  linea         numeric,
  seleccion     text,
  indice        integer NOT NULL DEFAULT 0,
  cuota         numeric NOT NULL,
  americana     text,
  actualizada_fuente timestamptz,
  crudo         jsonb NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS cuotas_unica_idx ON cuotas
  (fuente, partido_id, mercado, COALESCE(jugador_id, 0), COALESCE(equipo_id, 0),
   COALESCE(linea, -999999), COALESCE(seleccion, ''), indice);
CREATE INDEX IF NOT EXISTS cuotas_jugador_idx ON cuotas (partido_id, jugador_id, mercado);

CREATE OR REPLACE FUNCTION cuotas_inmutables() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'La tabla cuotas no admite UPDATE ni DELETE';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS cuotas_no_update_delete ON cuotas;
CREATE TRIGGER cuotas_no_update_delete BEFORE UPDATE OR DELETE ON cuotas
  FOR EACH ROW EXECUTE FUNCTION cuotas_inmutables();
DROP TRIGGER IF EXISTS cuotas_no_truncate ON cuotas;
CREATE TRIGGER cuotas_no_truncate BEFORE TRUNCATE ON cuotas
  FOR EACH STATEMENT EXECUTE FUNCTION cuotas_inmutables();

-- Recomendaciones (picks). La cuota se fija una sola vez. 'activa' sin cuota: espera la de la casa o es de un mercado que la casa no da.
-- 'sin_valor': se guardó sin cuota y al llegar la cuota su línea no es la elegida (o el jugador es baja). 'sin_cuota': de la regla anterior.
CREATE TABLE IF NOT EXISTS recomendaciones (
  id            bigserial PRIMARY KEY,
  partido_id    integer NOT NULL REFERENCES partidos(id),
  jugador_id    integer NOT NULL REFERENCES jugadores(id),
  mercado       text NOT NULL CHECK (mercado IN ('pts','reb','ast','tpm','pra','pr','pa','ar','stl','blk','sb','q1pts','q1reb','q1ast','q2pts','q2reb','q2ast','q3pts','q3reb','q3ast','q4pts','q4reb','q4ast','h1pts','h1reb','h1ast','h2pts','h2reb','h2ast','dd','td')),
  escalon       integer NOT NULL,
  partidos_previos integer NOT NULL,
  cumplidos     integer NOT NULL,
  frecuencia    numeric NOT NULL,
  probabilidad  numeric,                      -- la del cálculo (nba-calculo.mjs); NULL en los picks de la regla anterior
  estado        text NOT NULL DEFAULT 'sin_cuota'
                CHECK (estado IN ('sin_cuota','sin_valor','activa','acierto','fallo','anulada')),
  cuota_id      bigint REFERENCES cuotas(id),
  cuota         numeric,
  valor         numeric,
  mostrar       boolean NOT NULL DEFAULT false,
  valor_real    integer,                      -- lo que hizo el jugador al liquidar
  creada_en     timestamptz NOT NULL DEFAULT now(),
  cuota_fijada_en timestamptz,
  liquidada_en  timestamptz,
  UNIQUE (partido_id, jugador_id, mercado, escalon)
);
ALTER TABLE recomendaciones ADD COLUMN IF NOT EXISTS probabilidad numeric,
  DROP COLUMN IF EXISTS under_linea, DROP COLUMN IF EXISTS under_probabilidad,
  ADD COLUMN IF NOT EXISTS motivo text; -- por qué sube o baja hoy: compañeros que faltan o vuelven y tiros que genera
ALTER TABLE recomendaciones DROP CONSTRAINT IF EXISTS recomendaciones_mercado_check,
  ADD CONSTRAINT recomendaciones_mercado_check CHECK (mercado IN ('pts','reb','ast','tpm','pra','pr','pa','ar','stl','blk','sb','q1pts','q1reb','q1ast','q2pts','q2reb','q2ast','q3pts','q3reb','q3ast','q4pts','q4reb','q4ast','h1pts','h1reb','h1ast','h2pts','h2reb','h2ast','dd','td'));
-- U de los jugadores de la NBA: la línea n,5 que no debería pasar, en todos los mercados, haya o no pick. Sin cuota.
CREATE TABLE IF NOT EXISTS nba_menos (
  partido_id    integer NOT NULL REFERENCES partidos(id) ON DELETE CASCADE,
  jugador_id    integer NOT NULL REFERENCES jugadores(id),
  mercado       text NOT NULL,
  linea         numeric NOT NULL,
  probabilidad  numeric NOT NULL,
  motivo        text,
  estado        text NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa','acierto','fallo','anulada')),
  valor_real    integer,
  creada_en     timestamptz NOT NULL DEFAULT now(),
  liquidada_en  timestamptz,
  PRIMARY KEY (partido_id, jugador_id, mercado, linea)
);
CREATE INDEX IF NOT EXISTS recomendaciones_estado_idx ON recomendaciones (estado);
CREATE INDEX IF NOT EXISTS recomendaciones_partido_idx ON recomendaciones (partido_id);

CREATE TABLE IF NOT EXISTS tareas (
  clave         text PRIMARY KEY,              -- p. ej. analisis-nba:2026-12-20-05
  ejecutada_en  timestamptz NOT NULL DEFAULT now(),
  detalle       jsonb
);

-- Recomendaciones de equipo y partido (cuotas de Bet365). La frecuencia y la cuota se fijan una sola vez.
--   ganador: el favorito de la casa (sin frecuencia ni valor). total_equipo y total_partido: solo under. handicap: partido completo.
CREATE TABLE IF NOT EXISTS recomendaciones_equipo (
  id            bigserial PRIMARY KEY,
  partido_id    integer NOT NULL REFERENCES partidos(id),
  equipo_id     integer REFERENCES equipos(id),          -- equipo de la recomendación (NULL en total del partido)
  mercado       text NOT NULL CHECK (mercado IN ('ganador','total_equipo','total_partido','handicap')),
  ambito        text NOT NULL CHECK (ambito IN ('FG','H1','Q1')),   -- partido completo, 1ª mitad, 1.er cuarto
  lado          text NOT NULL,                            -- favorito | under | local | visitante
  linea         numeric,                                  -- línea del under o hándicap del equipo; NULL en ganador
  partidos_previos integer,
  cumplidos     integer,
  frecuencia    numeric,
  probabilidad  numeric NOT NULL,                         -- frecuencia (under, hándicap) o probabilidad implícita de la casa (ganador)
  cuota_id      bigint REFERENCES cuotas(id),
  cuota         numeric NOT NULL,
  valor         numeric,
  estado        text NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa','acierto','fallo','anulada')),
  valor_real    integer,                                  -- puntos del equipo/partido o margen real al liquidar
  creada_en     timestamptz NOT NULL DEFAULT now(),
  liquidada_en  timestamptz
);
CREATE INDEX IF NOT EXISTS recomendaciones_equipo_partido_idx ON recomendaciones_equipo (partido_id);
-- Más de y menos de, todos los cuartos y mitades, ambos equipos anotan, y picks sin cuota. probabilidad: la corregida; probabilidad_base: la del cálculo, sin corregir (NULL en los de la regla anterior).
-- esperado: puntos (o margen) que da el cálculo. jugaron_ayer: equipos que jugaron el día anterior. 'sin_valor': dejó de ser la línea recomendada antes de empezar.
ALTER TABLE recomendaciones_equipo ALTER COLUMN cuota DROP NOT NULL, ADD COLUMN IF NOT EXISTS probabilidad_base numeric, ADD COLUMN IF NOT EXISTS esperado numeric, ADD COLUMN IF NOT EXISTS jugaron_ayer integer[],
  DROP CONSTRAINT IF EXISTS recomendaciones_equipo_mercado_check, DROP CONSTRAINT IF EXISTS recomendaciones_equipo_ambito_check, DROP CONSTRAINT IF EXISTS recomendaciones_equipo_estado_check,
  ADD CONSTRAINT recomendaciones_equipo_mercado_check CHECK (mercado IN ('ganador','total_equipo','total_partido','handicap','ambos')),
  ADD CONSTRAINT recomendaciones_equipo_ambito_check CHECK (ambito IN ('FG','H1','H2','Q1','Q2','Q3','Q4')),
  ADD CONSTRAINT recomendaciones_equipo_estado_check CHECK (estado IN ('sin_valor','activa','acierto','fallo','anulada'));
DROP INDEX IF EXISTS recomendaciones_equipo_uq;
CREATE UNIQUE INDEX IF NOT EXISTS recomendaciones_equipo_lado_uq ON recomendaciones_equipo (partido_id, mercado, ambito, COALESCE(equipo_id, 0), lado, COALESCE(linea, -9999));

-- Corrección automática de los picks de baloncesto (correccion.mjs): la exigencia de cada jugador y equipo en cada mercado, parte, lado y nivel, y lo que ha ido cumpliendo ('1' acierto, '0' fallo).
CREATE TABLE IF NOT EXISTS correccion (
  deporte text NOT NULL, tipo text NOT NULL CHECK (tipo IN ('jugador','equipo')), sujeto_id integer NOT NULL, mercado text NOT NULL, ambito text NOT NULL, lado text NOT NULL, nivel smallint NOT NULL,
  umbral numeric NOT NULL, resultados text NOT NULL, actualizada_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (deporte, tipo, sujeto_id, mercado, ambito, lado, nivel)
);
ALTER TABLE partidos ADD COLUMN IF NOT EXISTS corregido boolean NOT NULL DEFAULT false; -- ya repasado por la corrección
ALTER TABLE recomendaciones ADD COLUMN IF NOT EXISTS probabilidad_base numeric;
ALTER TABLE nba_menos ADD COLUMN IF NOT EXISTS probabilidad_base numeric;
-- Las cuotas de equipo pueden ser de cualquier casa.
ALTER TABLE cuotas DROP CONSTRAINT IF EXISTS cuotas_fuente_check, ADD CONSTRAINT cuotas_fuente_check CHECK (fuente IN ('draftkings','bet365','williamhill','betvictor','marathonbet','1xbet','pinnacle'));

-- Última lectura de cada partido favorito: los avisos salen de compararla con la siguiente.
CREATE TABLE IF NOT EXISTS avisos_estado (
  deporte text NOT NULL,
  partido_id bigint NOT NULL,
  lectura jsonb NOT NULL,
  actualizado timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (deporte, partido_id)
);

-- Estado del motor para el panel /ferney: última vuelta de cada ciclo y errores de los últimos 7 días.
CREATE TABLE IF NOT EXISTS motor_ciclos (
  nombre text PRIMARY KEY,
  ultima timestamptz NOT NULL DEFAULT now(),
  ms integer NOT NULL,
  error text
);
CREATE TABLE IF NOT EXISTS motor_errores (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  creado timestamptz NOT NULL DEFAULT now(),
  mensaje text NOT NULL
);
CREATE INDEX IF NOT EXISTS motor_errores_creado ON motor_errores (creado DESC);

-- Posición y fuerte de cada jugador, de todos los deportes (roles.mjs; nombres en roles-texto.mjs).
CREATE TABLE IF NOT EXISTS jugador_rol (deporte text NOT NULL, jugador_id integer NOT NULL, posicion text, rol text, PRIMARY KEY (deporte, jugador_id));
-- nivel: 1 estrella, 2 titular habitual, 3 suplente. peso: cuánto rinde frente a los titulares habituales, de 0 a 1. Solo ordenan a los jugadores. minutos: los que juega por partido esta temporada.
ALTER TABLE jugador_rol ADD COLUMN IF NOT EXISTS nivel smallint, ADD COLUMN IF NOT EXISTS peso real, ADD COLUMN IF NOT EXISTS minutos real;

-- Lo que se enseña en la tarjeta del partido (casa.mjs): hándicap principal de la casa, visto desde el local, y posición y balance de cada equipo. competicion_id: 0 salvo en fútbol.
CREATE TABLE IF NOT EXISTS partido_handicap (deporte text NOT NULL, partido_id bigint NOT NULL, linea numeric NOT NULL, casa text NOT NULL, PRIMARY KEY (deporte, partido_id));
CREATE TABLE IF NOT EXISTS equipo_tabla (deporte text NOT NULL, competicion_id integer NOT NULL DEFAULT 0, equipo_id integer NOT NULL, puesto integer, grupo text, balance text NOT NULL, PRIMARY KEY (deporte, competicion_id, equipo_id));

-- Holgura de los jugadores: lo que se espera de él hoy (nba-calculo.mjs, nivel). En las U, además, en cuántos partidos de la temporada no llegó a esa línea.
ALTER TABLE recomendaciones ADD COLUMN IF NOT EXISTS esperado numeric;
ALTER TABLE nba_menos ADD COLUMN IF NOT EXISTS esperado numeric, ADD COLUMN IF NOT EXISTS cumplidos integer, ADD COLUMN IF NOT EXISTS partidos_previos integer;

-- Líneas fijas de cada jugador de la NBA (nba-calculo.mjs, ESCALONES): mercado → el escalón que ya supera su promedio de la temporada. Falta el mercado en el que no llega al primero.
-- En recomendaciones, fija = una línea fija de ese partido: sin probabilidad ni frecuencia.
ALTER TABLE jugadores DROP COLUMN IF EXISTS linea_puntos, ADD COLUMN IF NOT EXISTS lineas jsonb;
ALTER TABLE recomendaciones ADD COLUMN IF NOT EXISTS fija boolean NOT NULL DEFAULT false, ALTER COLUMN frecuencia DROP NOT NULL;
-- Rachas de esa línea antes del partido (nba-calculo.mjs, rachas), en partidos seguidos cumpliéndola: la más larga de la temporada, en cuántos suele fallar y cuántos lleva ahora.
ALTER TABLE recomendaciones ADD COLUMN IF NOT EXISTS racha_max integer, ADD COLUMN IF NOT EXISTS racha_fallo integer, ADD COLUMN IF NOT EXISTS racha integer;
-- Su promedio de la temporada en ese mercado y su media de los últimos 5 partidos (nba-calculo.mjs, lineasDe), con un decimal.
ALTER TABLE recomendaciones DROP COLUMN IF EXISTS bajo, DROP COLUMN IF EXISTS distancia, ADD COLUMN IF NOT EXISTS promedio real, ADD COLUMN IF NOT EXISTS ahora real;

-- Líneas fijas de los equipos (equipos-calculo.mjs): el .5 que queda justo debajo de su promedio en cada mercado y parte. Sin probabilidad. Rachas, promedio y ahora, como en los jugadores; todas son de un equipo, también las del partido.
ALTER TABLE recomendaciones_equipo ALTER COLUMN probabilidad DROP NOT NULL, ADD COLUMN IF NOT EXISTS fija boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS racha_max integer, ADD COLUMN IF NOT EXISTS racha_fallo integer, ADD COLUMN IF NOT EXISTS racha integer,
  ADD COLUMN IF NOT EXISTS promedio real, ADD COLUMN IF NOT EXISTS ahora real;

-- Indicadores avanzados de la NBA (nba-abiertos.mjs). nba_avanzado: lo que hizo cada jugador en cada partido. nba_totales: sus totales de la temporada cuando llevaba gp partidos; restando dos se sabe lo que hizo entre ellos.
CREATE TABLE IF NOT EXISTS nba_avanzado (partido_id integer NOT NULL REFERENCES partidos(id), jugador_id integer NOT NULL REFERENCES jugadores(id), datos jsonb NOT NULL, PRIMARY KEY (partido_id, jugador_id));
CREATE TABLE IF NOT EXISTS nba_totales (temporada text NOT NULL, jugador_id integer NOT NULL REFERENCES jugadores(id), gp integer NOT NULL, tomada_en timestamptz NOT NULL DEFAULT now(), datos jsonb NOT NULL, PRIMARY KEY (temporada, jugador_id, gp));
-- Cuánto cuenta el cambio de cada indicador en cada mercado (indicadores-baloncesto.mjs), medido con todos los partidos de la temporada. mercados: { pts: { pesos: { MIN: [últ. 5, últ. 10] }, error, castigo } }.
CREATE TABLE IF NOT EXISTS tendencia_pesos (deporte text PRIMARY KEY, creado timestamptz NOT NULL DEFAULT now(), casos integer NOT NULL, mercados jsonb NOT NULL);

-- O/U (ou.mjs): la última línea de más o menos que da la casa a cada jugador, y en cada línea fija el lado que se elige (ou: O o U), esa línea y su cuota. Se liquida con valor_real; en el fútbol, que no lo guarda, con ou_estado.
CREATE TABLE IF NOT EXISTS lineas_casa (deporte text NOT NULL, partido_id integer NOT NULL, jugador_id integer NOT NULL, mercado text NOT NULL, linea numeric NOT NULL, over numeric, under numeric, tomada_en timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (deporte, partido_id, jugador_id, mercado));
ALTER TABLE recomendaciones ADD COLUMN IF NOT EXISTS ou text, ADD COLUMN IF NOT EXISTS ou_linea numeric, ADD COLUMN IF NOT EXISTS ou_cuota numeric;
ALTER TABLE recomendaciones_equipo ADD COLUMN IF NOT EXISTS ou text, ADD COLUMN IF NOT EXISTS ou_linea numeric, ADD COLUMN IF NOT EXISTS ou_cuota numeric;

-- Lo que hizo cada equipo de NBA y NCAA en cada partido (indicadores-equipo.mjs): su caja y los puntos en la pintura, de contraataque, tras pérdida y de segunda oportunidad. Al acabar el partido se guarda lo de ESPN y una vez al día lo completa nba-abiertos.mjs.
CREATE TABLE IF NOT EXISTS equipo_partido (deporte text NOT NULL, partido_id integer NOT NULL, equipo_id integer NOT NULL, datos jsonb NOT NULL, PRIMARY KEY (deporte, partido_id, equipo_id));
-- En tendencia_pesos, nba-rival y ncaab-rival guardan lo que hace falta para calcular el partido de hoy contando el rival (rival.mjs). Los pesos de equipo anteriores ya no se usan.
DELETE FROM tendencia_pesos WHERE deporte IN ('nba-equipos', 'ncaab-equipos');

-- Historial de la NBA para medir con lo que se sabía antes de cada partido. No entra en ningún cálculo y no se borra. historico_bajas (picks.mjs): la lista de lesionados de ESPN entera, al empezar cada día y cada vez que cambia: [{ id, nombre, equipo, estado, lesion, vuelve, fecha }].
CREATE TABLE IF NOT EXISTS historico_bajas (deporte text NOT NULL, tomada_en timestamptz NOT NULL DEFAULT now(), lista jsonb NOT NULL, PRIMARY KEY (deporte, tomada_en));
-- historico_lineas (odds.mjs): lo que da la casa en cada análisis en puntos del partido (total_partido) y en ambos equipos anotan (ambos), con todas sus líneas: [{ seleccion, cuota }].
CREATE TABLE IF NOT EXISTS historico_lineas (partido_id integer NOT NULL REFERENCES partidos(id), casa text NOT NULL, mercado text NOT NULL, tomada_en timestamptz NOT NULL DEFAULT now(), lineas jsonb NOT NULL, PRIMARY KEY (partido_id, casa, mercado, tomada_en));
