const UA = { 'User-Agent': 'Mozilla/5.0' };

export async function getJson(url, { headers = {}, intentos = 4, permite404 = false } = {}) {
  let ultimo;
  for (let i = 0; i < intentos; i++) {
    try {
      const r = await fetch(url, { headers: { ...UA, ...headers }, signal: AbortSignal.timeout(30000) });
      if (r.status === 404 && permite404) return null;
      if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
      return await r.json();
    } catch (e) {
      ultimo = e;
      await new Promise((res) => setTimeout(res, 800 * (i + 1)));
    }
  }
  throw ultimo;
}
