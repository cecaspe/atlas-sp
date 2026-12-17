// Capa de datos. Hoy: ficheros estáticos (public/data) + APIs públicas en vivo a través de proxy.
// Mañana: sustituir estas funciones por llamadas a un servidor propio sin tocar la interfaz.

const API = (import.meta.env.VITE_API_BASE || '/api').replace(/\/$/, '');
const DATA = new URL('data/', document.baseURI).href;
export const API_BASE = API;
// lotes sin competencia real en precio u ofertas (ver la vista adj)
export const BAJA_MIN = 0.001;
export const PROC_SIN_CONCURRENCIA = ['3', '6', '7', '11', '12', '100', '999'];
const SIN_CONCURRENCIA = `(proc IN (${PROC_SIN_CONCURRENCIA.map((p) => `'${p}'`).join(',')}) OR (baja IS NOT NULL AND baja <= ${BAJA_MIN}))`;

// ---------------------------------------------------------------- estáticos
export async function loadCore() {
  const [graph, posBuf, meta, flujos, bdnsMap] = await Promise.all([
    fetch(DATA + 'graph.json').then((r) => r.json()),
    fetch(DATA + 'pos.bin').then((r) => r.arrayBuffer()),
    fetch(DATA + 'meta.json').then((r) => r.json()),
    fetch(DATA + 'flujos.json').then((r) => r.json()),
    fetch(DATA + 'bdns_map.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
  ]);
  graph.pos = new Float32Array(posBuf);
  graph.index = new Map(graph.ids.map((id, i) => [id, i]));
  graph.children = Array.from({ length: graph.ids.length }, () => []);
  graph.parent.forEach((p, i) => p >= 0 && graph.children[p].push(i));
  return { graph, meta, flujos, bdnsMap };
}

let cpvCache;
export async function loadCpv() {
  cpvCache ??= fetch(DATA + 'cpv.json').then((r) => r.json());
  return cpvCache;
}

// CRC32 idéntico a zlib.crc32 de Python, para localizar el fichero de la ficha
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(str) {
  const b = new TextEncoder().encode(str);
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const shardCache = new Map();
export async function detail(id) {
  const s = String(crc32(id) % 512).padStart(3, '0');
  if (!shardCache.has(s)) shardCache.set(s, fetch(`${DATA}org/${s}.json`).then((r) => r.json()));
  const shard = await shardCache.get(s);
  return shard[id] || {};
}

// ---------------------------------------------------------------- BDNS en vivo
async function getJson(url, opts) {
  const r = await fetch(url, opts);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}
const qs = (o) =>
  Object.entries(o)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');

// BDNS limita las peticiones (HTTP 429): cola con 3 simultáneas, prioridad para búsquedas
// y reintento con espera creciente. Uso respetuoso de una API pública.
const colaBdns = { activos: 0, max: 3, alta: [], baja: [] };
function bdnsGet(url, { prioridad = 'alta' } = {}) {
  return new Promise((resolve, reject) => {
    colaBdns[prioridad].push({ url, resolve, reject, intentos: 0 });
    sigueBdns();
  });
}
function sigueBdns() {
  while (colaBdns.activos < colaBdns.max && (colaBdns.alta.length || colaBdns.baja.length)) {
    const t = colaBdns.alta.shift() || colaBdns.baja.shift();
    colaBdns.activos++;
    fetch(t.url).then(async (r) => {
      if (r.status === 429 && t.intentos < 4) {
        t.intentos++;
        setTimeout(() => { colaBdns.alta.unshift(t); sigueBdns(); }, 900 * 2 ** t.intentos);
        return;
      }
      if (!r.ok) throw new Error(r.status === 429 ? 'BDNS limita las consultas; reintenta en unos segundos' : `${r.status}`);
      t.resolve(await r.json());
    }).catch(t.reject).finally(() => { colaBdns.activos--; setTimeout(sigueBdns, 120); });
  }
}

const catCache = new Map();
const detCache = new Map();
export const bdns = {
  convocatorias: (p = {}, opt) =>
    bdnsGet(`${API}/bdns/convocatorias/busqueda?${qs({ vpd: 'GE', page: 0, pageSize: 25, order: 'fechaRecepcion', direccion: 'desc', ...p })}`, opt),
  // detalle cacheado (presupuesto, plazo, beneficiarios…): prioridad baja
  detalle: (num, opt = { prioridad: 'baja' }) => {
    if (!detCache.has(num)) detCache.set(num, bdnsGet(`${API}/bdns/convocatorias?${qs({ vpd: 'GE', numConv: num })}`, opt).catch((e) => { detCache.delete(num); throw e; }));
    return detCache.get(num);
  },
  // catálogos oficiales: finalidades, beneficiarios, instrumentos, regiones, actividades
  catalogo: (nombre) => {
    if (!catCache.has(nombre)) catCache.set(nombre, bdnsGet(`${API}/bdns/${nombre}?vpd=GE`));
    return catCache.get(nombre);
  },
  convocatoria: (num) => bdns.detalle(num, { prioridad: 'alta' }),
  concesiones: (p = {}) =>
    bdnsGet(`${API}/bdns/concesiones/busqueda?${qs({ vpd: 'GE', page: 0, pageSize: 15, ...p })}`),
  cancelarDetalles: () => { for (const t of colaBdns.baja.splice(0)) { t.reject(new Error('cancelado')); } },
  urlConvocatoria: (num) => `https://www.infosubvenciones.es/bdnstrans/GE/es/convocatorias/${num}`,
};

// ---------------------------------------------------------------- BOE (nombramientos, ceses)
export async function boeSumario(yyyymmdd) {
  return getJson(`${API}/boe/boe/sumario/${yyyymmdd}`, { headers: { Accept: 'application/json' } });
}

// ---------------------------------------------------------------- TED (licitaciones UE)
// Búsqueda de anuncios de compradores españoles en el Diario Oficial de la UE (contratos SARA)
const limpia = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/["\\]/g, '');
export async function tedSearch(texto, { limit = 20, dias = 120 } = {}) {
  const words = limpia(texto).split(/\s+/).filter((w) => w.length > 2).slice(0, 5);
  if (!words.length) return { notices: [] };
  return tedQuery(`${words.map((w) => `FT~"${w}"`).join(' AND ')}`, { limit, dias });
}
// Anuncios que contienen cualquiera de varios términos (mapa semántico de un servicio)
export async function tedQueryOr(terminos, { limit = 50, dias = 60 } = {}) {
  const ts = terminos.map((t) => limpia(t).trim()).filter((t) => t.length > 2).slice(0, 10);
  if (!ts.length) return { notices: [] };
  return tedQuery(`(${ts.map((t) => `FT~"${t}"`).join(' OR ')})`, { limit, dias });
}
// Anuncios de un comprador concreto (por nombre)
export async function tedComprador(nombre, { limit = 15, dias = 730 } = {}) {
  const n = limpia(nombre.replace(/\(.*?\)/g, ' ')).replace(/\s+/g, ' ').trim();
  if (n.length < 4) return { notices: [] };
  return tedQuery(`buyer-name~"${n}"`, { limit, dias });
}
// Últimos anuncios publicados por compradores españoles
export async function tedRecientes({ limit = 12, dias = 3 } = {}) {
  return tedQuery('notice-type IN (cn-standard cn-social cn-desg pin-cfc-standard)', { limit, dias });
}
async function tedQuery(filtro, { limit, dias }) {
  const desde = new Date(Date.now() - dias * 864e5).toISOString().slice(0, 10).replace(/-/g, '');
  const query = `${filtro} AND buyer-country=ESP AND PD>=${desde} SORT BY publication-date DESC`;
  const r = await getJson(`${API}/ted/notices/search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query,
      fields: ['publication-number', 'notice-title', 'buyer-name', 'publication-date', 'classification-cpv',
        'total-value', 'deadline-receipt-tender-date-lot', 'notice-type'],
      limit,
      scope: 'ALL',
    }),
  });
  const pick = (o) => (o ? o.spa || o.eng || Object.values(o)[0] : '');
  r.notices = (r.notices || []).map((n) => ({
    id: n['publication-number'],
    titulo: String(pick(n['notice-title']) || '').replace(/^España\s+–\s+[^–]+–\s+/, ''),
    tipoCpv: (String(pick(n['notice-title']) || '').match(/^España\s+–\s+([^–]+)–/) || [])[1]?.trim(),
    comprador: [].concat(pick(n['buyer-name']) || [])[0] || '',
    publicado: (n['publication-date'] || '').slice(0, 10),
    plazo: ([].concat(n['deadline-receipt-tender-date-lot'] || [])[0] || '').slice(0, 10),
    importe: n['total-value'],
    cpv: [...new Set(n['classification-cpv'] || [])],
    tipo: n['notice-type'],
    url: `https://ted.europa.eu/es/notice/-/detail/${n['publication-number']}`,
  }));
  return r;
}

// ---------------------------------------------------------------- licitaciones (DuckDB-WASM)
let dbPromise;
async function db() {
  dbPromise ??= (async () => {
    const duckdb = await import('@duckdb/duckdb-wasm');
    const mvpWasm = (await import('@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url')).default;
    const mvpWorker = (await import('@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url')).default;
    const ehWasm = (await import('@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url')).default;
    const ehWorker = (await import('@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url')).default;
    const bundle = await duckdb.selectBundle({
      mvp: { mainModule: mvpWasm, mainWorker: mvpWorker },
      eh: { mainModule: ehWasm, mainWorker: ehWorker },
    });
    const worker = new Worker(bundle.mainWorker);
    const inst = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
    await inst.instantiate(bundle.mainModule);
    const conn = await inst.connect();
    const url = DATA + 'licitaciones.parquet';
    await inst.registerFileURL('lic.parquet', url, duckdb.DuckDBDataProtocol.HTTP, false);
    await conn.query(`CREATE VIEW lic AS SELECT * FROM read_parquet('lic.parquet')`);
    await inst.registerFileURL('adj.parquet', DATA + 'adjudicaciones.parquet', duckdb.DuckDBDataProtocol.HTTP, false);
    // Datos de competencia limpios en un único punto (se aplica en todos los análisis):
    //  · baja: solo si es positiva. Una «baja 0» (adjudicado = presupuesto) es un contrato por precios unitarios o
    //    importe máximo, o sin baja posible: no mide la competencia en precio y desvirtúa las medias.
    //  · ofertas: solo en procedimientos con concurrencia (fuera negociado sin publicidad, derivados de acuerdo marco
    //    o de sistema dinámico, normas internas, otros) y nunca en lotes con baja 0, donde el dato no es fiable.
    //  · ofertas, una sola vez por lote: los acuerdos marco y sistemas dinámicos con varios adjudicatarios repiten el
    //    mismo número de ofertas en cada empresa ganadora. Más de 100 ofertas (bolsas, homologaciones) no es competencia.
    await conn.query(`CREATE VIEW adj AS SELECT * EXCLUDE (_r) REPLACE (
        CASE WHEN baja > ${BAJA_MIN} THEN baja END AS baja,
        CASE WHEN baja > ${BAJA_MIN} THEN baja_min END AS baja_min,
        CASE WHEN baja > ${BAJA_MIN} THEN baja_max END AS baja_max,
        CASE WHEN ${SIN_CONCURRENCIA} OR _r > 1 OR ofertas > 100 THEN NULL ELSE ofertas END AS ofertas,
        CASE WHEN ${SIN_CONCURRENCIA} OR _r > 1 OR ofertas > 100 THEN NULL ELSE ofertas_pyme END AS ofertas_pyme)
      FROM (SELECT *, row_number() OVER (PARTITION BY id, coalesce(lote, '')) _r FROM read_parquet('adj.parquet'))`);
    await inst.registerFileURL('venc.parquet', DATA + 'vencimientos.parquet', duckdb.DuckDBDataProtocol.HTTP, false);
    await conn.query(`CREATE VIEW venc AS SELECT * FROM read_parquet('venc.parquet')`);
    // consultas preliminares de mercado (ingest/cpm.py): mismas columnas que lic + contacto
    try {
      await inst.registerFileURL('cpm.parquet', DATA + 'cpm.parquet', duckdb.DuckDBDataProtocol.HTTP, false);
      await conn.query(`CREATE VIEW cpm AS SELECT * FROM read_parquet('cpm.parquet')`);
    } catch { await conn.query(`CREATE VIEW cpm AS SELECT ''::VARCHAR id, ''::VARCHAR titulo, 0::INT org, ''::VARCHAR org_nombre, ''::VARCHAR estado, ''::VARCHAR tipo, NULL::DOUBLE importe, ''::VARCHAR publicado, ''::VARCHAR plazo, []::VARCHAR[] cpv, ''::VARCHAR ca, ''::VARCHAR url, ''::VARCHAR mail, ''::VARCHAR tel, ''::VARCHAR cond WHERE false`); }
    return conn;
  })();
  return dbPromise;
}

// DuckDB-WASM no tolera consultas simultáneas en la misma conexión: se encolan.
let cola = Promise.resolve();
export function sql(q) {
  const run = cola.then(() => sqlNow(q));
  cola = run.catch(() => {});
  return run;
}
async function sqlNow(q) {
  const conn = await db();
  const res = await conn.query(q);
  return res.toArray().map((r) => {
    const o = r.toJSON();
    for (const k in o) {
      const v = o[k];
      if (v && typeof v === 'object' && typeof v.toArray === 'function') o[k] = Array.from(v.toArray());
      else if (typeof v === 'bigint') o[k] = Number(v);
    }
    return o;
  });
}

export const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;

// tabla órgano → tipo de administración (AGE, CCAA, EELL…) para filtrar licitaciones y adjudicaciones; se crea una vez
let orgAdm = null;
export function tablaOrgAdmin(g) {
  // adm: nivel de administración · pag: «organismo pagador» = el ancestro más alto que no es una agrupación
  // (el ministerio, la comunidad autónoma, el ayuntamiento o la diputación), no el órgano convocante concreto
  orgAdm ??= (async () => {
    const N = g.admin.length;
    const SK = new Set([g.tipos.indexOf('GRP'), g.tipos.indexOf('RAIZ')]);
    const pag = new Int32Array(N).fill(-2);
    const sube = (i) => {
      if (pag[i] !== -2) return pag[i];
      const p = g.parent[i];
      const up = p >= 0 ? sube(p) : -1;
      return (pag[i] = up >= 0 ? up : SK.has(g.tipo[i]) ? -1 : i);
    };
    await sql('CREATE TABLE IF NOT EXISTS orgadm (org INTEGER, adm VARCHAR, pag INTEGER)');
    for (let i0 = 0; i0 < N; i0 += 8000) {
      const v = [];
      for (let i = i0; i < Math.min(N, i0 + 8000); i++) v.push(`(${i},'${g.admins[g.admin[i]]}',${sube(i)})`);
      await sql(`INSERT INTO orgadm VALUES ${v.join(',')}`);
    }
  })().catch((e) => { orgAdm = null; throw e; });
  return orgAdm;
}

// ---------------------------------------------------------------- Portal de Financiación y Licitaciones de la UE (SEDIA)
// API pública de búsqueda de la Comisión Europea (clave pública «SEDIA», CORS abierto). Convocatorias abiertas y próximas.
let euCache = null;
export function euConvocatorias() {
  euCache ??= (async () => {
    const url = (p) => `https://api.tech.ec.europa.eu/search-api/prod/rest/search?apiKey=SEDIA&text=***&pageSize=100&pageNumber=${p}`;
    const cuerpo = () => {
      const f = new FormData();
      f.append('query', new Blob([JSON.stringify({ bool: { must: [{ terms: { type: ['1', '2', '8'] } }, { terms: { status: ['31094501', '31094502'] } }] } })], { type: 'application/json' }));
      f.append('languages', new Blob([JSON.stringify(['en'])], { type: 'application/json' }));
      f.append('sort', new Blob([JSON.stringify({ field: 'sortStatus', order: 'ASC' })], { type: 'application/json' }));
      return f;
    };
    const out = new Map();
    for (let p = 1; p <= 16; p++) {
      const r = await fetch(url(p), { method: 'POST', body: cuerpo() }).then((x) => x.json());
      for (const it of r.results || []) {
        const m = it.metadata || {};
        const id = (m.identifier || [])[0];
        if (!id || out.has(id)) continue;
        // el portal mantiene como «próximas» algunas ya vencidas: se toma la última fecha límite y se descartan las pasadas
        const fines = (m.deadlineDate || []).map((d) => String(d).slice(0, 10)).filter(Boolean).sort();
        if (fines.length && fines.at(-1) < new Date().toISOString().slice(0, 10)) continue;
        out.set(id, {
          id, titulo: (m.title || [])[0] || '', convocatoria: (m.callTitle || [])[0] || '', identificador_conv: (m.callIdentifier || [])[0] || '',
          inicio: ((m.startDate || [])[0] || '').slice(0, 10), fin: fines.find((d) => d >= new Date().toISOString().slice(0, 10)) || fines.at(-1) || '',
          estado: (m.status || [])[0] === '31094501' ? 'Abierta' : 'Próxima',
          prefijo: id.split('-')[0].toUpperCase(),
          url: `https://ec.europa.eu/info/funding-tenders/opportunities/portal/screen/opportunities/topic-details/${id.toLowerCase()}`,
        });
      }
      if (p * 100 >= (r.totalResults || 0)) break;
    }
    return [...out.values()];
  })().catch((e) => { euCache = null; throw e; });
  return euCache;
}


// ---------------------------------------------------------------- inteligencia de negocio
// Copia en memoria de licitaciones y adjudicaciones (una sola descarga) para agregar rápido en el cuadro de mando.
let biListo = null;
export function biTablas() {
  biListo ??= (async () => {
    await sql(`CREATE TABLE IF NOT EXISTS bl AS SELECT id, titulo, strip_accents(lower(titulo)) tn, org, estado, tipo, proc, importe, publicado, plazo, cpv, nuts, fondos, adjudicado, ca FROM lic`);
    await sql(`CREATE TABLE IF NOT EXISTS ba AS SELECT *, strip_accents(lower(titulo)) tn, publicado AS pub FROM adj`);
  })();
  return biListo;
}

// TED: contratos adjudicados a una empresa (por NIF o por nombre) en España, histórico eForms desde 2023
export async function tedAdjudicataria({ nif, nombre }, { limit = 100 } = {}) {
  const q = nif ? `winner-identifier="${nif.replace(/"/g, '')}"` : `winner-name~"${String(nombre).replace(/"/g, '')}"`;
  const r = await fetch(`${API}/ted/notices/search`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: `${q} AND place-of-performance IN (ESP) SORT BY publication-date DESC`, limit,
      fields: ['publication-number', 'publication-date', 'buyer-name', 'winner-name', 'result-value-lot', 'notice-title', 'classification-cpv'] }),
  });
  if (!r.ok) throw new Error('TED ' + r.status);
  const d = await r.json();
  const pick = (o) => (o ? o.spa || o.eng || Object.values(o)[0] : null);
  return {
    total: d.totalNoticeCount || 0,
    avisos: (d.notices || []).map((n) => ({
      id: n['publication-number'], fecha: (n['publication-date'] || '').slice(0, 10),
      titulo: String(pick(n['notice-title']) || '').replace(/^[^–]+–[^–]+–\s*/, ''),
      comprador: [].concat(pick(n['buyer-name']) || [])[0] || '',
      ganadores: [].concat(pick(n['winner-name']) || []),
      importe: (n['result-value-lot'] || []).reduce((s, v) => s + (+v || 0), 0) || null,
      url: `https://ted.europa.eu/es/notice/-/detail/${n['publication-number']}`,
    })),
  };
}

// Ejecución de la política de cohesión 2021-2027 en España: pagos de la UE frente a lo planificado, por programa.
// Plataforma de datos abiertos de Cohesión (Comisión Europea, Socrata, CORS abierto, actualización diaria).
let cohCache = null;
export function ejecucionCohesion() {
  cohCache ??= (async () => {
    const q = new URLSearchParams({ $where: "ms='ES' AND is_latest_period='Y'", $limit: '500' });
    const r = await fetch('https://cohesiondata.ec.europa.eu/resource/pbbz-hmfu.json?' + q);
    if (!r.ok) throw new Error('Cohesión ' + r.status);
    const filas = await r.json();
    const prog = new Map();
    for (const f of filas) {
      const k = f.cci;
      const p = prog.get(k) || { cci: k, titulo: f.title.replace(/\s+/g, ' ').trim(), fondo: f.fund, plan: 0, pagado: 0, anio: f.year };
      p.plan += +f.actual_plan_eu_amt_latest_adop || 0;
      p.pagado += +f.total_net_payments || 0;
      prog.set(k, p);
    }
    return [...prog.values()].map((p) => ({ ...p, tasa: p.plan ? p.pagado / p.plan : 0 }));
  })();
  cohCache.catch(() => (cohCache = null));
  return cohCache;
}

// TED: anuncios de licitación publicados en 12 meses por país (comparativa europea, en directo)
export async function tedPorPais(paises = ['ESP', 'FRA', 'DEU', 'ITA', 'POL', 'PRT', 'NLD']) {
  const desde = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10).replace(/-/g, '');
  const out = [];
  for (const c of paises) {
    const r = await fetch(`${API}/ted/notices/search`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: `buyer-country=${c} AND notice-type IN (cn-standard cn-social cn-desg) AND PD>=${desde}`, fields: ['publication-number'], limit: 1 }),
    }).then((x) => x.json()).catch(() => null);
    out.push({ k: c, v: r?.totalNoticeCount ?? null });
  }
  return out;
}

// BDNS: convocatorias publicadas cada mes (últimos n meses, en directo)
export async function bdnsPorMes(n = 12) {
  const out = [];
  const hoy = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d0 = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1), d1 = new Date(hoy.getFullYear(), hoy.getMonth() - i + 1, 0);
    const f = (d) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    const r = await bdns.convocatorias({ pageSize: 1, fechaDesde: f(d0), fechaHasta: f(d1) }, { prioridad: 'baja' }).catch(() => null);
    out.push({ k: `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}`, v: r?.totalElements ?? null });
  }
  return out;
}
