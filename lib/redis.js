// Redis local del VPS: límites de intentos, verificación en dos pasos y enlaces de contraseña.

import IORedis from 'ioredis';
import { safeLogFields, safeLogValue } from './safe-log.js';

let _client = null;

function getClient() {
  if (_client) return _client;
  _client = new IORedis({
    host: process.env.LOCAL_REDIS_HOST || process.env.REDIS_HOST || '127.0.0.1',
    port: parseInt(process.env.LOCAL_REDIS_PORT || process.env.REDIS_PORT || '6379', 10),
    password: process.env.LOCAL_REDIS_PASSWORD || process.env.REDIS_PASSWORD || undefined,
    db: parseInt(process.env.LOCAL_REDIS_DB || process.env.REDIS_DB || '0', 10),
    maxRetriesPerRequest: 3,
    lazyConnect: false,
    enableReadyCheck: true,
  });
  _client.on('error', (err) =>
    console.error('[REDIS] connection error:', safeLogValue(err)),
  );
  return _client;
}

/** GET key. Devuelve null si no existe o si Redis falla. */
export async function redisGet(key) {
  try {
    const client = getClient();
    const val = await client.get(key);
    if (val == null) return null;
    // ioredis devuelve strings — intentamos parsear JSON, sino crudo
    try { return JSON.parse(val); } catch { return val; }
  } catch (e) {
    console.error('[REDIS] GET error:', safeLogFields({ key, error: e?.message }));
    return null;
  }
}

/** GET + DEL atómico para credenciales de un solo uso. */
export async function redisTake(key) {
  try {
    const val = await getClient().getdel(key);
    if (val == null) return null;
    try { return JSON.parse(val); } catch { return val; }
  } catch (e) {
    console.error('[REDIS] GETDEL error:', safeLogFields({ key, error: e?.message }));
    return null;
  }
}

/** SET key con TTL en segundos. Devuelve true si exito. */
export async function redisSet(key, value, ttlSeconds) {
  try {
    const client = getClient();
    const serialized = typeof value === 'string' ? value : JSON.stringify(value);
    await client.set(key, serialized, 'EX', ttlSeconds);
    return true;
  } catch (e) {
    console.error('[REDIS] SET error:', safeLogFields({ key, error: e?.message }));
    return false;
  }
}

/** Atomic INCR. Set TTL on first increment. */
export async function redisIncr(key, ttlSeconds) {
  try {
    const client = getClient();
    const count = await client.incr(key);
    if (count === 1 && ttlSeconds) await client.expire(key, ttlSeconds);
    return count;
  } catch (e) {
    console.error('[REDIS] INCR error:', safeLogFields({ key, error: e?.message }));
    return null;
  }
}

/** DEL key. */
export async function redisDel(key) {
  try {
    const client = getClient();
    await client.del(key);
    return true;
  } catch (e) {
    console.error('[REDIS] DEL error:', safeLogFields({ key, error: e?.message }));
    return false;
  }
}
