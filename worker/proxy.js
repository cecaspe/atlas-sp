// Cloudflare Worker (plan gratuito, sin tarjeta): proxy CORS de solo lectura hacia APIs públicas.
// Mismas rutas que el proxy de desarrollo de Vite: /api/bdns, /api/boe, /api/ted, /api/placsp
// Despliegue: npx wrangler deploy (ver README). Después: VITE_API_BASE=https://<worker>.workers.dev/api

const DESTINOS = {
  bdns: 'https://www.infosubvenciones.es/bdnstrans/api',
  boe: 'https://www.boe.es/datosabiertos/api',
  ted: 'https://api.ted.europa.eu/v3',
  placsp: 'https://contrataciondelestado.es/sindicacion',
};
// Orígenes autorizados (ajustar al dominio de GitHub Pages)
const ORIGENES = [/^https:\/\/[a-z0-9-]+\.github\.io$/, /^http:\/\/localhost:\d+$/, /^http:\/\/127\.0\.0\.1:\d+$/];
const CACHE_S = { bdns: 600, boe: 3600, ted: 900, placsp: 600 };

export default {
  async fetch(req, env, ctx) {
    const origin = req.headers.get('Origin') || '';
    const okOrigin = ORIGENES.some((r) => r.test(origin));
    const cors = {
      'Access-Control-Allow-Origin': okOrigin ? origin : 'null',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Accept',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response(null, { status: okOrigin ? 204 : 403, headers: cors });
    if (!okOrigin) return new Response('Origen no autorizado', { status: 403, headers: cors });

    const url = new URL(req.url);
    const m = url.pathname.match(/^\/api\/([a-z]+)(\/.*)?$/);
    if (!m || !DESTINOS[m[1]]) return new Response('Ruta desconocida', { status: 404, headers: cors });
    if (req.method === 'POST' && m[1] !== 'ted') return new Response('Método no permitido', { status: 405, headers: cors });

    const target = DESTINOS[m[1]] + (m[2] || '') + url.search;
    const init = {
      method: req.method,
      headers: { 'User-Agent': 'Mozilla/5.0 (atlas-sp; datos abiertos)', Accept: req.headers.get('Accept') || '*/*' },
    };
    if (req.method === 'POST') {
      init.headers['Content-Type'] = 'application/json';
      init.body = await req.text();
    }
    const cache = caches.default;
    const key = new Request(target + (req.method === 'POST' ? '#' + (await sha(init.body)) : ''), { method: 'GET' });
    let res = await cache.match(key);
    if (!res) {
      const up = await fetch(target, init);
      res = new Response(up.body, up);
      res.headers.set('Cache-Control', `public, max-age=${CACHE_S[m[1]]}`);
      if (up.ok) ctx.waitUntil(cache.put(key, res.clone()));
    }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    return out;
  },
};

async function sha(text) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text || ''));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 16);
}
