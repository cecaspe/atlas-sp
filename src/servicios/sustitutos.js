// Términos sustituibles para los campos semánticos (modelo precalculado en ingest/sustitutos.py, sin IA):
// expresiones que aparecen en los mismos huecos de los títulos reales, con los mismos CPV y casi nunca juntas.
// Aquí se combinan las alternativas de todos los términos del campo y se mide su aporte real en la base:
// licitaciones NUEVAS que añadiría cada una y qué parte encaja con los CPV habituales del campo (precisión).
import { sql } from '../data/provider.js';
import { normalize } from '../util.js';
import { condTermino, frase } from './modelo.js';

export const AYUDA_SUSTITUTOS = 'Primero, los términos del mapa semántico: los que se asocian en los títulos reales con varios términos de tu campo. Si dan poco (p. ej. un solo término), se completan con el modelo de sustituibles, calculado también con los títulos reales (sin IA): expresiones que aparecen en los mismos huecos que tus términos («redacción del …», «asistencia técnica para …»), en el mismo tipo de contrato y casi nunca juntas en el mismo título; también siglas y su desarrollo (EDAR ↔ estación depuradora de aguas residuales). '
  + '«+N»: licitaciones que el campo aún no encuentra y que añadiría el término. «Encaje»: cuántas de esas son del mismo tipo de contrato (CPV) que lo que ya encuentra el campo; si es bajo, el término amplía pero mete ruido.';

// fórmulas administrativas que no definen ningún tema
const ADMIN = /\b(articulo|apartado|previst[oa]s?|dispuesto|conforme|decreto|ley|clausula|pliegos?|anexo|resolucion)\b/;

let D = null;
export function cargaSustitutos() {
  D ??= fetch(new URL('data/sustitutos.json', document.baseURI)).then((r) => r.json()).then(async (d) => {
    const stop = new Set(d.stop);
    d.clave = (t) => normalize(t).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !stop.has(w)).join(' ');
    d.idx = new Map();
    d.t.forEach((t, i) => { const k = d.clave(t); if (!d.idx.has(k)) d.idx.set(k, i); });
    // vectores temáticos (64 dimensiones, int8): «¿es del mismo universo?»
    if (d.tema) {
      const buf = await fetch(new URL('data/' + d.tema.f, document.baseURI)).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
      if (buf && buf.byteLength === d.t.length * d.tema.k) d.tema.v = new Int8Array(buf);
      else d.tema = null;
    }
    return d;
  }).catch((e) => { D = null; throw e; });
  return D;
}

// Candidatos para un conjunto de términos (síncrono, con el modelo ya cargado)
export function candidatos(d, terms, { excl = [], max = 30, reciproco = false } = {}) {
  if (!d || !terms.length) return [];
  const ya = terms.map(frase).filter(Boolean);
  const ex = excl.map(frase).filter(Boolean);
  const agg = new Map();
  for (const t of terms) {
    const k = d.clave(t);
    // si la expresión exacta no está en el modelo, se usan sus palabras (con menos peso)
    // si no está: las expresiones del modelo que la contienen («auditoría energética de edificios») y sus palabras
    let fuentes = d.idx.has(k) ? [[d.idx.get(k), 1]] : [];
    if (!fuentes.length && k) {
      const kb = ` ${k} `; // las claves solo tienen letras, números y espacios
      const cont = [];
      for (const [kk, i] of d.idx) if (kk !== k && ` ${kk} `.includes(kb)) cont.push(i);
      cont.sort((a, b) => d.df[b] - d.df[a]);
      fuentes = [...cont.slice(0, 5).map((i) => [i, 0.7]), ...k.split(' ').filter((w) => d.idx.has(w)).map((w) => [d.idx.get(w), 0.4])];
    }
    for (const [i, w] of fuentes) {
      for (const [j, s, tipo] of d.n[i] || []) {
        const a = agg.get(j) || { s: 0, de: new Set(), sigla: false, rec: false };
        a.s += (w * s) / 100;
        // recíproco: el candidato también propone el término (relación en los dos sentidos = mucho más fiable)
        if (!a.rec && (d.n[j] || []).some(([k]) => k === i)) a.rec = true;
        a.de.add(t);
        if (tipo) a.sigla = true;
        agg.set(j, a);
      }
    }
  }
  return [...agg.entries()].filter(([, a]) => !reciproco || a.rec || a.sigla).map(([j, a]) => ({ t: d.t[j], df: d.df[j], s: a.s * (1 + 0.35 * (a.de.size - 1)), de: [...a.de], sigla: a.sigla, rec: a.rec }))
    .filter((c) => {
      const f = frase(c.t);
      // ya cubierto: si contiene un término del campo, cualquier título que lo tenga ya pasa el filtro
      return f && !ya.some((y) => f.includes(y) || y === f) && !ex.some((e) => f.includes(e)) && !ADMIN.test(f);
    })
    .sort((a, b) => b.s - a.s).slice(0, max);
}

// Títulos normalizados y frecuencia global de cada palabra: se calculan una vez por sesión
let PREP = null;
const prepara = () => (PREP ??= (async () => {
  await sql(`CREATE TEMP TABLE IF NOT EXISTS ltn AS SELECT strip_accents(lower(titulo)) tn, substr(cpv[1], 1, 2) d FROM lic`);
  await sql(`CREATE TEMP TABLE IF NOT EXISTS wdf AS SELECT w, count(*) n FROM (SELECT unnest(string_split_regex(tn, '[^a-z0-9]+')) w FROM ltn) WHERE length(w) > 3 GROUP BY 1`);
  const [r] = await sql('SELECT count(*) n FROM ltn');
  return Number(r.n);
})().catch((e) => { PREP = null; throw e; }));

// palabras que no definen un tema aunque abunden en un campo
const VACIAS = new Set('servicio servicios contrato suministro mantenimiento redaccion proyecto obras obra para entre sobre como desde segun municipal municipio ayuntamiento provincia general publica publico centro gestion plan anual lote lotes'.split(' '));

// Aporte real en la base de licitaciones:
//  nuevas: títulos que añadiría el término y que el campo aún no encuentra
//  encaje: de esas, cuántas son del tema del campo = media de (mismo tipo de contrato, CPV) y (comparten su vocabulario
//          característico: palabras con más «lift» en los títulos que ya encuentra el campo)
export async function aporte(cands, terms) {
  if (!cands.length) return cands;
  const N = await prepara();
  const cond = (t) => condTermino(frase(t), 'tn');
  const ya = terms.length ? `(${terms.map(cond).join(' OR ')})` : 'false';
  const [divs, pal] = await Promise.all([
    sql(`SELECT d, count(*) n FROM ltn WHERE ${ya} AND d IS NOT NULL GROUP BY 1 ORDER BY n DESC LIMIT 3`),
    sql(`WITH f AS (SELECT unnest(string_split_regex(tn, '[^a-z0-9]+')) w FROM ltn WHERE ${ya}), nf AS (SELECT count(*) n FROM ltn WHERE ${ya})
      SELECT f.w, count(*) n, count(*) * ${N} / (any_value(nf.n) * any_value(g.n)) lift FROM f JOIN wdf g USING (w), nf
      WHERE length(f.w) > 3 GROUP BY f.w HAVING count(*) >= 3 ORDER BY lift * ln(count(*)) DESC LIMIT 40`),
  ]);
  const ds = divs.map((r) => r.d);
  // las palabras de los propios términos no cuentan: cualquier variante las comparte sin ser del tema
  const propias = new Set(terms.flatMap((t) => frase(t).split(' ')).map((w) => w.replace(/(es|s)$/, '')));
  const ws = pal.map((r) => r.w).filter((w) => !VACIAS.has(w) && /^[a-z0-9]+$/.test(w) && !propias.has(w.replace(/(es|s)$/, ''))).slice(0, 25);
  const enD = ds.length ? `d IN (${ds.map((x) => `'${x}'`).join(',')})` : 'false';
  const enW = ws.length ? `regexp_matches(tn, '(^|[^a-z0-9])(${ws.join('|')})([^a-z0-9]|$)')` : 'false';
  const cols = cands.map((c, i) => `count(*) FILTER (WHERE ${cond(c.t)}) n${i}, count(*) FILTER (WHERE ${cond(c.t)} AND ${enD}) e${i}, count(*) FILTER (WHERE ${cond(c.t)} AND ${enW}) w${i}`).join(', ');
  const [r] = await sql(`SELECT ${cols} FROM ltn WHERE NOT ${ya}`);
  return cands.map((c, i) => {
    const n = Number(r[`n${i}`] || 0), e = Number(r[`e${i}`] || 0), w = Number(r[`w${i}`] || 0);
    const encaje = terms.length && n ? (ds.length ? (e / n + w / n) / 2 : w / n) : null;
    // orden final: parecido × encaje, y algo de peso a lo que de verdad amplía
    const rango = c.s * (encaje == null ? 0.6 : 0.2 + 0.8 * encaje) * (n ? 1 + Math.log10(1 + n) / 3 : 0.25);
    return { ...c, nuevas: n, encaje, rango };
  }).sort((a, b) => b.rango - a.rango);
}
