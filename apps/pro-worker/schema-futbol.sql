-- Fútbol (soccer). Datos de API-Sports fútbol (v3); cuotas de Bet365 (casa 8). Tablas con el prefijo fut_. Idempotente.

CREATE TABLE IF NOT EXISTS fut_competiciones (
  id            integer PRIMARY KEY,           -- id de liga en API-Sports
  nombre        text NOT NULL,
  pais          text,
  tipo          text,                          -- League | Cup
  grupo         text NOT NULL CHECK (grupo IN ('liga','copa','femenino','seleccion','seleccion_f','club_int')),
  logo          text,
  bandera       text,
  temporadas    jsonb NOT NULL DEFAULT '[]'    -- temporadas vigentes o próximas: [{year,start,end}]
);

CREATE TABLE IF NOT EXISTS fut_equipos (
  id            integer PRIMARY KEY,           -- id de equipo en API-Sports
  nombre        text NOT NULL,
  logo          text
);

CREATE TABLE IF NOT EXISTS fut_partidos (
  id            integer PRIMARY KEY,           -- id de partido en API-Sports
  competicion_id integer NOT NULL REFERENCES fut_competiciones(id),
  temporada     integer NOT NULL,
  ronda         text,
  inicio        timestamptz NOT NULL,
  estado        text NOT NULL DEFAULT 'programado' CHECK (estado IN ('programado','en_juego','final','aplazado')),
  estado_api    text,                          -- NS, 1H, HT, 2H, ET, P, FT, AET, PEN, PST...
  minuto        integer,
  local_id      integer NOT NULL REFERENCES fut_equipos(id),
  visitante_id  integer NOT NULL REFERENCES fut_equipos(id),
  goles_local   integer,                       -- marcador actual (incluye prórroga, sin penaltis)
  goles_visitante integer,
  ht_local      integer,                       -- descanso
  ht_visitante  integer,
  ft_local      integer,                       -- 90 minutos
  ft_visitante  integer,
  et_local      integer,                       -- goles de la prórroga
  et_visitante  integer,
  pen_local     integer,
  pen_visitante integer,
  estadisticas_ok boolean NOT NULL DEFAULT false,
  jugadores_ok  boolean NOT NULL DEFAULT false,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  finalizado_en timestamptz
);
CREATE INDEX IF NOT EXISTS fut_partidos_inicio_idx ON fut_partidos (inicio);
CREATE INDEX IF NOT EXISTS fut_partidos_estado_idx ON fut_partidos (estado);
CREATE INDEX IF NOT EXISTS fut_partidos_comp_idx ON fut_partidos (competicion_id, temporada);

CREATE TABLE IF NOT EXISTS fut_estadisticas_equipo (
  partido_id    integer NOT NULL REFERENCES fut_partidos(id) ON DELETE CASCADE,
  equipo_id     integer NOT NULL REFERENCES fut_equipos(id),
  tiros         integer,
  tiros_puerta  integer,
  corners       integer,
  faltas        integer,
  amarillas     integer,
  rojas         integer,
  fueras_juego  integer,
  posesion      integer,
  paradas       integer,
  PRIMARY KEY (partido_id, equipo_id)
);

CREATE TABLE IF NOT EXISTS fut_jugadores (
  id            integer PRIMARY KEY,           -- id de jugador en API-Sports
  nombre        text NOT NULL
);

CREATE TABLE IF NOT EXISTS fut_jugador_partido (
  partido_id    integer NOT NULL REFERENCES fut_partidos(id) ON DELETE CASCADE,
  jugador_id    integer NOT NULL REFERENCES fut_jugadores(id),
  equipo_id     integer NOT NULL REFERENCES fut_equipos(id),
  minutos       integer,
  titular       boolean,
  posicion      text,
  goles         integer,
  asistencias   integer,
  tiros         integer,
  tiros_puerta  integer,
  faltas_cometidas integer,
  entradas      integer,
  faltas_recibidas integer,
  amarillas     integer,
  rojas         integer,
  paradas       integer,
  pen_marcados  integer,
  pen_fallados  integer,
  PRIMARY KEY (partido_id, jugador_id)
);
CREATE INDEX IF NOT EXISTS fut_jugador_partido_jugador_idx ON fut_jugador_partido (jugador_id);

-- Plantilla actual de cada club según API-Sports (plantillas.mjs, una vez al día). Sin referencia a fut_jugadores: hay jugadores de la plantilla que aún no han jugado.
CREATE TABLE IF NOT EXISTS fut_plantillas (
  equipo_id     integer NOT NULL REFERENCES fut_equipos(id),
  jugador_id    integer NOT NULL,
  PRIMARY KEY (equipo_id, jugador_id)
);
CREATE INDEX IF NOT EXISTS fut_plantillas_jugador_idx ON fut_plantillas (jugador_id);

-- Cuotas de Bet365: una fila por partido y mercado con todas sus selecciones. Se guardan una vez al día y NUNCA se modifican ni se borran.
CREATE TABLE IF NOT EXISTS fut_cuotas (
  id            bigserial PRIMARY KEY,
  capturada_en  timestamptz NOT NULL DEFAULT now(),
  partido_id    integer NOT NULL REFERENCES fut_partidos(id),
  mercado_id    integer NOT NULL,              -- id del mercado en Bet365/API-Sports
  mercado       text NOT NULL,
  valores       jsonb NOT NULL,                -- [{ "v": "Over 2.5", "o": 1.9 }, ...]
  UNIQUE (partido_id, mercado_id)
);
DROP TRIGGER IF EXISTS fut_cuotas_no_update_delete ON fut_cuotas;
CREATE TRIGGER fut_cuotas_no_update_delete BEFORE UPDATE OR DELETE ON fut_cuotas
  FOR EACH ROW EXECUTE FUNCTION cuotas_inmutables();
DROP TRIGGER IF EXISTS fut_cuotas_no_truncate ON fut_cuotas;
CREATE TRIGGER fut_cuotas_no_truncate BEFORE TRUNCATE ON fut_cuotas
  FOR EACH STATEMENT EXECUTE FUNCTION cuotas_inmutables();

-- Peticiones diarias a API-Sports fútbol (la suscripción se comparte con otra aplicación).
CREATE TABLE IF NOT EXISTS fut_uso_api (
  fecha         date PRIMARY KEY,
  llamadas      integer NOT NULL DEFAULT 0
);

-- Reintentos de estadísticas: hay competiciones sin estadísticas en la fuente; se reintenta con espacio y se deja de insistir.
ALTER TABLE fut_partidos ADD COLUMN IF NOT EXISTS stats_intentos integer NOT NULL DEFAULT 0;
ALTER TABLE fut_partidos ADD COLUMN IF NOT EXISTS stats_ultimo timestamptz;

-- Eventos del partido (goles, tarjetas, cambios) para mercados de primer/último gol y similares.
ALTER TABLE fut_partidos ADD COLUMN IF NOT EXISTS eventos_ok boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS fut_eventos (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  partido_id bigint NOT NULL REFERENCES fut_partidos(id) ON DELETE CASCADE,
  minuto integer NOT NULL,
  extra integer,
  equipo_id integer,
  jugador_id integer,
  jugador text,
  asistente_id integer,
  asistente text,
  tipo text NOT NULL,
  detalle text
);
CREATE INDEX IF NOT EXISTS fut_eventos_partido ON fut_eventos (partido_id);

-- Recomendaciones de equipo y partido de fútbol. Una por partido, mercado, selección y equipo (fut_recomendaciones_equipo_uq).
CREATE TABLE IF NOT EXISTS fut_recomendaciones (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  partido_id bigint NOT NULL REFERENCES fut_partidos(id),
  mercado_id integer NOT NULL,
  mercado text NOT NULL,
  ambito text NOT NULL CHECK (ambito IN ('total','h1','h2')),
  seleccion text NOT NULL,
  orientacion smallint,
  linea numeric,
  tipo text NOT NULL CHECK (tipo IN ('frecuencia','casa','temporada','modelo')),
  partidos_previos integer,
  cumplidos integer,
  frecuencia numeric,
  probabilidad numeric NOT NULL,
  cuota numeric NOT NULL,
  valor numeric,
  estado text NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa','acierto','fallo','anulada')),
  creada_en timestamptz NOT NULL DEFAULT now(),
  liquidada_en timestamptz
);
CREATE INDEX IF NOT EXISTS fut_recomendaciones_partido ON fut_recomendaciones (partido_id);

-- Recomendaciones de jugador de fútbol. Una por partido, jugador, mercado y línea.
CREATE TABLE IF NOT EXISTS fut_recomendaciones_jugador (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  partido_id bigint NOT NULL REFERENCES fut_partidos(id),
  jugador_id integer NOT NULL REFERENCES fut_jugadores(id),
  equipo_id integer NOT NULL REFERENCES fut_equipos(id),
  mercado_id integer NOT NULL,
  mercado text NOT NULL,
  seleccion text NOT NULL,
  linea integer NOT NULL,
  partidos_previos integer NOT NULL,
  cumplidos integer NOT NULL,
  frecuencia numeric NOT NULL,
  probabilidad numeric NOT NULL,
  cuota numeric NOT NULL,
  valor numeric NOT NULL,
  estado text NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa','acierto','fallo','anulada')),
  valor_real integer,
  creada_en timestamptz NOT NULL DEFAULT now(),
  liquidada_en timestamptz,
  UNIQUE (partido_id, jugador_id, mercado_id, linea)
);
CREATE INDEX IF NOT EXISTS fut_recomendaciones_jugador_partido ON fut_recomendaciones_jugador (partido_id);

-- Calibraciones diarias del cálculo anterior a las líneas fijas (ya no se escribe ni se lee). control: lo dicho frente a lo acertado en los últimos 30 días.
CREATE TABLE IF NOT EXISTS fut_calibracion (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  creada_en timestamptz NOT NULL DEFAULT now(),
  equipos jsonb NOT NULL,
  jugadores jsonb NOT NULL,
  control jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS fut_calibracion_creada ON fut_calibracion (creada_en DESC);
ALTER TABLE fut_jugador_partido ADD COLUMN IF NOT EXISTS entradas integer;
-- Picks de equipo con modelo: de cuántos partidos del equipo son los cumplidos (partidos_previos es el menor de los dos equipos).
ALTER TABLE fut_recomendaciones ADD COLUMN IF NOT EXISTS cumplidos_de integer;

-- Lo que hace falta para saber si un jugador crea juego. creacion_ok: el partido ya lo tiene pedido (futbol.mjs, rellenarCreacion).
ALTER TABLE fut_jugador_partido ADD COLUMN IF NOT EXISTS pases_clave integer, ADD COLUMN IF NOT EXISTS regates integer, ADD COLUMN IF NOT EXISTS intercepciones integer;
ALTER TABLE fut_partidos ADD COLUMN IF NOT EXISTS creacion_ok boolean NOT NULL DEFAULT false;
-- Nota que le ponen a cada jugador en cada partido (de 0 a 10): dice quién es la estrella. nota_ok: el partido ya la tiene pedida (futbol.mjs, rellenarCreacion).
ALTER TABLE fut_jugador_partido ADD COLUMN IF NOT EXISTS nota numeric;
ALTER TABLE fut_partidos ADD COLUMN IF NOT EXISTS nota_ok boolean NOT NULL DEFAULT false;

-- Lo que se espera hoy, para la holgura: en los de equipo, los goles (córners, tarjetas…) del pronóstico, o su diferencia en los hándicaps; en los de jugador, su nivel (nba-calculo.mjs, nivel).
ALTER TABLE fut_recomendaciones ADD COLUMN IF NOT EXISTS esperado numeric;
ALTER TABLE fut_recomendaciones_jugador ADD COLUMN IF NOT EXISTS esperado numeric, ALTER COLUMN linea TYPE numeric;

-- fija: líneas de futbol-lineas.mjs, en cada mercado la que queda justo debajo de lo que se espera hoy (ahora). Sin probabilidad ni cuota. 'sin_valor': dejó de ser su línea antes de empezar.
-- Rachas, en partidos seguidos cumpliéndola; promedio de la temporada en esa competición y ahora (lo que se espera hoy), con un decimal. equipo_id: de quién es la línea, también las del partido.
ALTER TABLE fut_recomendaciones ALTER COLUMN probabilidad DROP NOT NULL, ALTER COLUMN cuota DROP NOT NULL, ADD COLUMN IF NOT EXISTS equipo_id integer REFERENCES fut_equipos(id),
  ADD COLUMN IF NOT EXISTS fija boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS racha_max integer, ADD COLUMN IF NOT EXISTS racha_fallo integer, ADD COLUMN IF NOT EXISTS racha integer, ADD COLUMN IF NOT EXISTS promedio real, ADD COLUMN IF NOT EXISTS ahora real,
  DROP CONSTRAINT IF EXISTS fut_recomendaciones_tipo_check, ADD CONSTRAINT fut_recomendaciones_tipo_check CHECK (tipo IN ('frecuencia','casa','temporada','modelo','fija')),
  DROP CONSTRAINT IF EXISTS fut_recomendaciones_estado_check, ADD CONSTRAINT fut_recomendaciones_estado_check CHECK (estado IN ('sin_valor','activa','acierto','fallo','anulada'));
-- Los dos equipos pueden tener la misma línea del partido.
ALTER TABLE fut_recomendaciones DROP CONSTRAINT IF EXISTS fut_recomendaciones_partido_id_mercado_id_seleccion_key;
CREATE UNIQUE INDEX IF NOT EXISTS fut_recomendaciones_equipo_uq ON fut_recomendaciones (partido_id, mercado_id, seleccion, COALESCE(equipo_id, 0));
ALTER TABLE fut_recomendaciones_jugador ALTER COLUMN frecuencia DROP NOT NULL, ALTER COLUMN probabilidad DROP NOT NULL, ALTER COLUMN cuota DROP NOT NULL, ALTER COLUMN valor DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS fija boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS racha_max integer, ADD COLUMN IF NOT EXISTS racha_fallo integer, ADD COLUMN IF NOT EXISTS racha integer, ADD COLUMN IF NOT EXISTS promedio real, ADD COLUMN IF NOT EXISTS ahora real,
  DROP CONSTRAINT IF EXISTS fut_recomendaciones_jugador_estado_check, ADD CONSTRAINT fut_recomendaciones_jugador_estado_check CHECK (estado IN ('sin_valor','activa','acierto','fallo','anulada'));

-- O/U (ou.mjs) de los goles, córners y tarjetas de cada equipo. ou_estado: acierto o fallo del lado elegido, al terminar.
ALTER TABLE fut_recomendaciones ADD COLUMN IF NOT EXISTS ou text, ADD COLUMN IF NOT EXISTS ou_linea numeric, ADD COLUMN IF NOT EXISTS ou_cuota numeric, ADD COLUMN IF NOT EXISTS ou_estado text;

-- El partido de hoy (futbol-rival.mjs). Los pesos van en tendencia_pesos (futbol-rival). fut_equipo_hoy: cómo está cada equipo en cada competición; se rehace cuando terminan partidos. fut_bajas: los que no juegan cada partido y los que son duda.
CREATE TABLE IF NOT EXISTS fut_equipo_hoy (competicion_id integer NOT NULL, temporada integer NOT NULL, equipo_id integer NOT NULL, datos jsonb NOT NULL, PRIMARY KEY (equipo_id, competicion_id, temporada));
CREATE TABLE IF NOT EXISTS fut_bajas (partido_id integer NOT NULL, jugador_id integer NOT NULL, equipo_id integer NOT NULL, fuera boolean NOT NULL, motivo text, fecha date NOT NULL, PRIMARY KEY (partido_id, jugador_id));
CREATE INDEX IF NOT EXISTS fut_bajas_equipo_idx ON fut_bajas (equipo_id, fecha);

-- Las competiciones que tiene ESPN salen de allí (futbol-espn.mjs). espn_id: su número allí; el de casa sigue siendo el de siempre. Indicadores de cada equipo y de cada jugador en cada partido: sin dato (NULL) donde la fuente no los publica. xGA y xGOTA de un equipo son el xG y el xGOT de su rival.
ALTER TABLE fut_equipos ADD COLUMN IF NOT EXISTS espn_id integer; ALTER TABLE fut_jugadores ADD COLUMN IF NOT EXISTS espn_id integer;
-- indicadores_ok: ya tiene las cifras definitivas de ESPN, y si esa competición publica los goles esperados (NULL: aún no se han pedido). repasado: pedidas otra vez al día siguiente, por si las corrige.
ALTER TABLE fut_partidos ADD COLUMN IF NOT EXISTS espn_id integer, ADD COLUMN IF NOT EXISTS indicadores_ok boolean, ADD COLUMN IF NOT EXISTS repasado boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS fut_equipos_espn_uq ON fut_equipos (espn_id); CREATE UNIQUE INDEX IF NOT EXISTS fut_jugadores_espn_uq ON fut_jugadores (espn_id); CREATE UNIQUE INDEX IF NOT EXISTS fut_partidos_espn_uq ON fut_partidos (espn_id);
ALTER TABLE fut_estadisticas_equipo ADD COLUMN IF NOT EXISTS xg real, ADD COLUMN IF NOT EXISTS xgot real, ADD COLUMN IF NOT EXISTS xa real, ADD COLUMN IF NOT EXISTS asistencias integer, ADD COLUMN IF NOT EXISTS ocasiones integer, ADD COLUMN IF NOT EXISTS pases integer, ADD COLUMN IF NOT EXISTS pases_ok integer,
  ADD COLUMN IF NOT EXISTS intercepciones integer, ADD COLUMN IF NOT EXISTS entradas integer, ADD COLUMN IF NOT EXISTS despejes integer;
ALTER TABLE fut_jugador_partido ADD COLUMN IF NOT EXISTS xg real, ADD COLUMN IF NOT EXISTS xgot real, ADD COLUMN IF NOT EXISTS xa real, ADD COLUMN IF NOT EXISTS pases integer, ADD COLUMN IF NOT EXISTS pases_ok integer, ADD COLUMN IF NOT EXISTS claras_creadas integer, ADD COLUMN IF NOT EXISTS claras_falladas integer,
  ADD COLUMN IF NOT EXISTS duelos integer, ADD COLUMN IF NOT EXISTS duelos_ganados integer, ADD COLUMN IF NOT EXISTS perdidas integer, ADD COLUMN IF NOT EXISTS toques integer, ADD COLUMN IF NOT EXISTS toques_area integer, ADD COLUMN IF NOT EXISTS encajados integer, ADD COLUMN IF NOT EXISTS xga real, ADD COLUMN IF NOT EXISTS xgota real;
-- La alineación oficial de cada partido, desde que se publica (cerca de una hora antes): los titulares y el banquillo.
CREATE TABLE IF NOT EXISTS fut_alineaciones (partido_id integer NOT NULL REFERENCES fut_partidos(id) ON DELETE CASCADE, jugador_id integer NOT NULL, equipo_id integer NOT NULL, titular boolean NOT NULL, PRIMARY KEY (partido_id, jugador_id));
-- El instante en que el reloj del partido marcaba 0:00 (ceroReloj, futbol-espn.mjs): la web lo hace correr con segundos. NULL si no corre.
ALTER TABLE fut_partidos ADD COLUMN IF NOT EXISTS reloj_cero timestamptz;
-- Entradas ganadas de cada equipo, aparte de las totales.
ALTER TABLE fut_estadisticas_equipo ADD COLUMN IF NOT EXISTS entradas_ganadas integer;
-- El directo rápido (futbol-rapido.mjs): lo último que han dicho PAF y 365Scores de cada partido en juego. Va por encima de lo de ESPN solo mientras se juega.
CREATE TABLE IF NOT EXISTS fut_rapido (partido_id integer PRIMARY KEY REFERENCES fut_partidos(id) ON DELETE CASCADE, datos jsonb NOT NULL, actualizado timestamptz NOT NULL DEFAULT now());
