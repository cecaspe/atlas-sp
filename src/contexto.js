import { normalize } from './util.js';
// Contexto legible de un organismo: de quién depende y dónde está.
// «Consejería de Sanidad» sola no dice nada; «Castilla y León · Junta de Castilla y León › Consejería de Sanidad» sí.
const SALTA = new Set(['GRP', 'RAIZ']);
let PROV = null;

// nombres de provincia a partir de los grupos «Entidades locales — Valencia» del grafo
function provincias(g) {
  if (PROV) return PROV;
  PROV = {};
  g.names.forEach((n, i) => {
    const gg = g.geo?.[i];
    if (gg?.startsWith('p') && g.tipos[g.tipo[i]] === 'GRP' && !PROV[gg]) PROV[gg] = n.replace(/^Entidades locales\s*[—–-]\s*/i, '');
  });
  return PROV;
}

// ascendientes con significado (sin agrupadores ni la raíz), del más alto al más cercano
export function ascendientes(g, i) {
  const out = [];
  for (let p = g.parent[i]; p >= 0; p = g.parent[p]) {
    if (g.ids[p] === 'ES' || SALTA.has(g.tipos[g.tipo[p]])) continue;
    out.unshift(p);
  }
  return out;
}

// comunidad autónoma de un organismo: la suya, la de un ascendiente o la que nombra su gobierno («Junta de Extremadura»)
const CA_CACHE = new Map();
export function caDe(g, meta, i) {
  if (g.ca[i]) return g.ca[i];
  if (CA_CACHE.has(i)) return CA_CACHE.get(i);
  let ca = '';
  const asc = ascendientes(g, i);
  for (const p of [...asc].reverse()) if (g.ca[p]) { ca = g.ca[p]; break; }
  if (!ca && g.admins[g.admin[i]] === 'CCAA') {
    const norm = normalize;
    const nombres = [...asc.map((k) => g.names[k]), g.names[i]].map(norm).join(' | ');
    const hit = Object.entries(meta?.ccaa || {}).find(([, n]) => nombres.includes(norm(n).replace(/^(comunidad de|comunidad foral de|region de|principado de|illes|comunitat) /, '')));
    if (hit) ca = hit[0];
  }
  CA_CACHE.set(i, ca);
  return ca;
}

// { lugar: 'Castilla y León' | 'Valencia (Comunitat Valenciana)' | 'Estado', ruta: [índices de ascendientes] }
export function contexto(g, meta, i) {
  const adm = g.admins[g.admin[i]];
  const ca = meta?.ccaa?.[caDe(g, meta, i)] || '';
  let lugar = '';
  if (adm === 'AGE') lugar = 'Administración del Estado';
  else if (adm === 'EELL') {
    const geo = g.geo?.[i] || '';
    const pc = geo.startsWith('p') ? geo : geo.startsWith('m') ? 'p' + geo.slice(1, 3) : '';
    const p = pc ? provincias(g)[pc] : '';
    lugar = [p, ca].filter(Boolean).join(' · ');
  } else lugar = ca;
  return { lugar, ruta: ascendientes(g, i) };
}

// texto corto de una línea: «Castilla y León › Consejería de Sanidad»
export function contextoCorto(g, meta, i, max = 2) {
  const { lugar, ruta } = contexto(g, meta, i);
  const nombres = ruta.slice(-max).map((k) => g.names[k]).filter((n) => !lugar || !n.includes(lugar));
  return [lugar, ...nombres].filter(Boolean).join(' › ');
}
