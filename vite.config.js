import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// Proxy de desarrollo: las APIs públicas no envían cabeceras CORS. En producción
// hace lo mismo el Worker de Cloudflare (worker/proxy.js) con las mismas rutas.
const proxy = (target) => ({
  target,
  changeOrigin: true,
  secure: true,
  headers: { 'User-Agent': 'Mozilla/5.0 (atlas-sp; datos abiertos)' },
  rewrite: (p) => p.replace(/^\/api\/[a-z]+/, ''),
  // las APIs reciben una petición limpia, como la del Worker de producción
  configure: (px) =>
    px.on('proxyReq', (req) => {
      for (const h of req.getHeaderNames()) {
        if (/^(origin|referer|cookie|sec-|accept-language)/i.test(h)) req.removeHeader(h);
      }
    }),
});

export default defineConfig({
  base: './',
  server: {
    // los datos crudos (zips de cientos de MB) y generados no deben vigilarse
    // solo se excluyen las carpetas de datos de la raíz (no src/data)
    watch: { ignored: ['./data', './ingest'].map((d) => fileURLToPath(new URL(d, import.meta.url)).split(String.fromCharCode(92)).join('/') + '/**') },
    proxy: {
      '/api/bdns': proxy('https://www.infosubvenciones.es/bdnstrans/api'),
      '/api/boe': proxy('https://www.boe.es/datosabiertos/api'),
      '/api/ted': proxy('https://api.ted.europa.eu/v3'),
      '/api/placsp': proxy('https://contrataciondelestado.es/sindicacion'),
    },
  },
  optimizeDeps: { exclude: ['@duckdb/duckdb-wasm', 'maplibre-gl'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
