// Motor de consultas de inteligencia de negocio: filtros + métrica + dimensión → filas agregadas.
// Trabaja sobre dos tablas en memoria de DuckDB-WASM: «bl» (licitaciones) y «ba» (lotes adjudicados).
import { sql, lit, biTablas, loadCpv } from '../data/provider.js';
import { servicios, familias, sqlServicio } from '../servicios/modelo.js';
import { sqlCampos } from '../servicios/campos.js';
import { normalize, ADMIN_STYLE } from '../util.js';

export const UE = ['EU', 'REU', 'FEDER', 'FSE+', 'FEADER', 'FEMP', 'PRTR', 'OFE'];
const COND_UE = `len(list_filter(fondos, x -> x IN (${UE.map(lit).join(',')}))) > 0`;
const hoy = () => new Date().toISOString().slice(0, 10);

// fmt: eur | num | pct | dec · t: tabla · aditiva: se puede sumar entre grupos
export const METRICAS = {
  n_lic: { nombre: 'Nº de licitaciones', t: 'bl', expr: 'count(*)', fmt: 'num', aditiva: true },
  imp_lic: { nombre: 'Importe licitado (sin IVA)', t: 'bl', expr: 'sum(importe)', fmt: 'eur', aditiva: true },
  imp_ue: { nombre: 'Importe licitado con fondos UE', t: 'bl', expr: `coalesce(sum(importe) FILTER (WHERE ${COND_UE}), 0)`, fmt: 'eur', aditiva: true },
  imp_prtr: { nombre: 'Importe licitado del Plan de Recuperación', t: 'bl', expr: `coalesce(sum(importe) FILTER (WHERE list_contains(fondos, 'PRTR')), 0)`, fmt: 'eur', aditiva: true },
  n_ue: { nombre: 'Nº de licitaciones con fondos UE', t: 'bl', expr: `count(*) FILTER (WHERE ${COND_UE})`, fmt: 'num', aditiva: true },
  pct_ue: { nombre: '% del importe con fondos UE', t: 'bl', expr: `coalesce(sum(importe) FILTER (WHERE ${COND_UE}), 0) / nullif(sum(importe), 0)`, fmt: 'pct' },
  en_plazo: { nombre: 'Licitaciones en plazo ahora', t: 'bl', expr: `count(*) FILTER (WHERE estado = 'PUB' AND plazo >= '${hoy()}')`, fmt: 'num', aditiva: true, sinPeriodo: true },
  imp_medio: { nombre: 'Importe medio por licitación', t: 'bl', expr: 'avg(importe)', fmt: 'eur' },
  n_adj: { nombre: 'Nº de lotes adjudicados', t: 'ba', expr: 'count(*)', fmt: 'num', aditiva: true },
  imp_adj: { nombre: 'Importe adjudicado (sin IVA)', t: 'ba', expr: 'sum(importe)', fmt: 'eur', aditiva: true },
  baja: { nombre: 'Baja media de adjudicación', t: 'ba', expr: 'avg(baja)', fmt: 'pct', ayuda: '1 − importe adjudicado / presupuesto base del lote (sin IVA). Sin contar los lotes sin baja (adjudicado = presupuesto: precios unitarios, importe máximo o contratos sin baja posible), que desvirtuarían la media.' },
  baja_mediana: { nombre: 'Baja mediana de adjudicación', t: 'ba', expr: 'median(baja)', fmt: 'pct', ayuda: 'Mediana de la baja, solo en lotes con baja.' },
  baja_min: { nombre: 'Baja media de la oferta más baja', t: 'ba', expr: 'avg(baja_min)', fmt: 'pct', ayuda: 'Calculada con la oferta más baja recibida en cada lote' },
  ofertas: { nombre: 'Licitadores medios por lote', t: 'ba', expr: 'avg(ofertas) FILTER (WHERE ofertas > 0)', fmt: 'dec', ayuda: 'Solo procedimientos con concurrencia (no cuentan negociados sin publicidad, derivados de acuerdo marco ni normas internas) y lotes con baja.' },
  barata: { nombre: '% de lotes que gana la oferta más barata', t: 'ba', expr: 'avg(CASE WHEN abs(baja - baja_min) < 0.002 THEN 1.0 ELSE 0 END) FILTER (WHERE ofertas >= 2 AND baja_min IS NOT NULL)', fmt: 'pct', ayuda: 'Lotes con 2 o más ofertas en los que la baja del ganador coincide con la mayor baja ofertada: el precio decidió. Si es bajo, pesan los criterios de calidad.' },
  unica: { nombre: '% de lotes con una sola oferta', t: 'ba', expr: 'avg(CASE WHEN ofertas = 1 THEN 1.0 ELSE 0 END) FILTER (WHERE ofertas > 0)', fmt: 'pct', ayuda: 'Solo procedimientos con concurrencia (no cuentan negociados sin publicidad, derivados de acuerdo marco ni normas internas) y lotes con baja.' },
  pyme: { nombre: '% de lotes ganados por pymes', t: 'ba', expr: 'avg(pyme::INT) FILTER (WHERE pyme IS NOT NULL)', fmt: 'pct' },
  empresas: { nombre: 'Nº de empresas adjudicatarias', t: 'ba', expr: 'count(DISTINCT coalesce(nif, empresa))', fmt: 'num' },
};

export const DIMENSIONES = {
  mes: { nombre: 'Mes', orden: 'k' },
  ej: { nombre: 'Comunidad (lugar de ejecución)' },
  ca: { nombre: 'Comunidad del órgano (sin AGE)' },
  prov: { nombre: 'Provincia' },
  tipo: { nombre: 'Tipo de contrato' },
  proc: { nombre: 'Procedimiento' },
  fondo: { nombre: 'Fondo europeo' },
  cpv: { nombre: 'Sector (división CPV)' },
  admin: { nombre: 'Tipo de administración' },
  organo: { nombre: 'Órgano de contratación' },
  empresa: { nombre: 'Empresa adjudicataria', solo: 'ba' },
  servicio: { nombre: 'Mis servicios' },
  familia: { nombre: 'Mis familias de keywords' },
  ofertas: { nombre: 'Nº de ofertas recibidas', solo: 'ba', orden: 'k' },
  tramo_baja: { nombre: 'Tramo de baja', solo: 'ba', orden: 'k' },
};

export const PERIODOS = { cob: 'Cobertura completa (desde mayo 2026)', 30: 'Últimos 30 días', 90: 'Últimos 90 días', 365: 'Último año', todo: 'Todo lo sincronizado' };

// Términos separados por comas, «|» u «o»: cualquiera de ellos (OR). Términos cortos (siglas) como palabra completa.
export function terminos(txt) {
  return String(txt || '').split(/\s*(?:,|\||;|\bOR\b|\s\bo\b\s)\s*/i).map((t) => normalize(t).replace(/["']/g, '').trim()).filter((t) => t.length >= 2);
}
function condTerminos(txt) {
  const ts = terminos(txt);
  if (!ts.length) return null;
  return '(' + ts.map((t) => (t.length <= 5 && !t.includes(' ')
    ? `regexp_matches(tn, ${lit('(^|[^a-z0-9])' + t.replace(/[^a-z0-9]/g, '') + '([^a-z0-9]|$)')})`
    : `tn LIKE ${lit('%' + t + '%')}`)).join(' OR ') + ')';
}

export function desdePeriodo(p, cobertura) {
  if (p === 'todo') return null;
  if (p === 'cob' || !p) {
    const m = cobertura?.placsp_meses?.[0];
    return m ? `${m.slice(0, 4)}-${m.slice(4)}-01` : null;
  }
  return new Date(Date.now() - +p * 864e5).toISOString().slice(0, 10);
}

// F: { periodo, terminos, servicio, cpv[], ca, tipo, proc, fondo, orgs[] } · t: 'bl' | 'ba'
export function where(F = {}, t = 'bl', { cobertura, sinPeriodo } = {}) {
  const w = [];
  const fecha = t === 'ba' ? 'fecha' : 'publicado';
  const d = !sinPeriodo && desdePeriodo(F.periodo, cobertura);
  if (d) w.push(`${fecha} >= ${lit(d)}`);
  if (F.hasta) w.push(`${fecha} <= ${lit(F.hasta)}`);
  const ct = condTerminos(F.terminos);
  if (ct) w.push(ct);
  const sv = F.servicio && servicios.get(F.servicio);
  if (sv) w.push(sqlServicio(sv, 'tn').cond);
  // campos semánticos: al menos un término de cada campo
  const cs = F.campos && sqlCampos(F.campos, 'tn');
  if (cs) w.push(cs);
  if (F.cpv?.length) w.push(`len(list_filter(cpv, x -> ${F.cpv.map((c) => `starts_with(x, ${lit(c.replace(/0+$/, '').padEnd(2, '0'))})`).join(' OR ')})) > 0`);
  // criterios del buscador de licitaciones (Análisis de mercados): palabras obligatorias y excluidas, tipo de
  // administración y organismo financiador (tabla orgadm), importe y provincias de ejecución
  for (const x of F.oblig || []) w.push(`tn LIKE ${lit('%' + x + '%')}`);
  for (const x of F.excl || []) w.push(`tn NOT LIKE ${lit('%' + x + '%')}`);
  if (F.admin) w.push(`org IN (SELECT org FROM orgadm WHERE adm ${F.admin === 'OTROS' ? "NOT IN ('AGE','CCAA','EELL','UNIV')" : '= ' + lit(F.admin)})`);
  if (F.pagIds) w.push(F.pagIds.length ? `org IN (SELECT org FROM orgadm WHERE pag IN (${F.pagIds.join(',')}))` : 'false');
  if (F.min) w.push(`${t === 'ba' ? 'base' : 'importe'} >= ${+F.min}`);
  if (F.max) w.push(`${t === 'ba' ? 'base' : 'importe'} <= ${+F.max}`);
  if (F.nutsIn?.length) w.push(`substr(nuts, 1, 5) IN (${F.nutsIn.map(lit).join(',')})`);
  if (F.ca) w.push(`ca = ${lit(F.ca)}`);
  if (F.ej) w.push(`starts_with(nuts, ${lit(F.ej)})`);
  if (F.prov) w.push(`starts_with(nuts, ${lit(F.prov)})`);
  if (F.tipo) w.push(`tipo = ${lit(F.tipo)}`);
  if (F.proc) w.push(`proc = ${lit(F.proc)}`);
  if (F.fondo === 'UE') w.push(COND_UE);
  else if (F.fondo) w.push(`list_contains(fondos, ${lit(F.fondo)})`);
  if (F.orgs?.length) w.push(`org IN (${F.orgs.join(',')})`);
  if (F.nif) w.push(`nif = ${lit(F.nif)}`);
  if (F.empresa) w.push(`strip_accents(lower(empresa)) LIKE ${lit('%' + normalize(F.empresa) + '%')}`);
  return w.length ? 'WHERE ' + w.join(' AND ') : '';
}

const DIM_SQL = {
  mes: (t) => `substr(${t === 'ba' ? 'fecha' : 'publicado'}, 1, 7)`,
  ej: () => `CASE WHEN length(nuts) >= 4 AND starts_with(nuts, 'ES') THEN substr(nuts, 1, 4) END`, ca: () => 'ca', prov: () => 'substr(nuts, 1, 5)', tipo: () => 'tipo', proc: () => 'proc',
  cpv: () => 'substr(cpv[1], 1, 2)', organo: () => 'org', admin: () => 'org',
  empresa: () => 'coalesce(nif, upper(empresa))',
  ofertas: () => `CASE WHEN ofertas IS NULL OR ofertas <= 0 THEN NULL WHEN ofertas >= 11 THEN '11+' WHEN ofertas >= 6 THEN '06-10' ELSE lpad(CAST(ofertas::INT AS VARCHAR), 2, '0') END`,
  tramo_baja: () => `CASE WHEN baja IS NULL THEN NULL ELSE lpad(CAST(least(8, floor(baja * 20))::INT * 5 AS VARCHAR), 2, '0') END`,
};

// Consulta principal. Devuelve [{ k, v, n }] (k: clave de la dimensión, sin etiquetar)
export async function consulta({ metrica, dim, filtro = {}, top = 12, cobertura }) {
  await biTablas();
  const M = METRICAS[metrica];
  const t = M.t;
  const W = where(filtro, t, { cobertura, sinPeriodo: M.sinPeriodo });
  if (!dim) {
    const [r] = await sql(`SELECT ${M.expr} v, count(*) n FROM ${t} ${W}`);
    return [{ k: '', v: r.v, n: r.n }];
  }
  if (dim === 'servicio' || dim === 'familia') {
    const out = [];
    for (const s of (dim === 'familia' ? familias : servicios).lista()) {
      const r = await consulta({ metrica, filtro: { ...filtro, servicio: s.id }, cobertura });
      out.push({ k: s.id, v: r[0].v, n: r[0].n, etiqueta: s.nombre });
    }
    return out.sort((a, b) => (b.v || 0) - (a.v || 0));
  }
  if (dim === 'fondo') {
    const y = W ? `${W} AND` : 'WHERE';
    return sql(`SELECT k, ${M.expr} v, count(*) n FROM (SELECT *, unnest(fondos) k FROM ${t} ${y} len(fondos) > 0) WHERE k IN (${UE.map(lit).join(',')}) GROUP BY k ORDER BY v DESC NULLS LAST`);
  }
  // Series mensuales: solo desde que la base está completa. Antes solo constan los expedientes que tuvieron alguna
  // actualización en el periodo sincronizado, y la curva subiría de forma artificial.
  if (dim === 'mes') {
    const c0 = desdePeriodo('cob', cobertura);
    if (c0) return consulta2(M, t, `${W ? W + ' AND' : 'WHERE'} ${t === 'ba' ? 'fecha' : 'publicado'} >= ${lit(c0)}`);
  }
  const D = DIMENSIONES[dim];
  const ex = DIM_SQL[dim](t);
  const extra = dim === 'empresa' ? ', any_value(empresa) etiqueta' : '';
  const lim = D.orden === 'k' || dim === 'admin' ? '' : `LIMIT ${top}`;
  const ord = D.orden === 'k' ? 'k' : 'v DESC NULLS LAST';
  return sql(`SELECT ${ex} k, ${M.expr} v, count(*) n${extra} FROM ${t} ${W ? W + ' AND' : 'WHERE'} ${ex} IS NOT NULL${dim === 'organo' || dim === 'admin' ? '' : ` AND ${ex} <> ''`} GROUP BY 1 HAVING count(*) >= ${M.aditiva ? 1 : 3} ORDER BY ${ord} ${lim}`);
}

function consulta2(M, t, W) {
  const ex = DIM_SQL.mes(t);
  return sql(`SELECT ${ex} k, ${M.expr} v, count(*) n FROM ${t} ${W} AND ${ex} IS NOT NULL GROUP BY 1 ORDER BY k`);
}

// Etiquetas legibles para cada dimensión
export async function etiquetar(filas, dim, { g, meta }) {
  if (!dim) return filas;
  const C = dim === 'cpv' ? await loadCpv() : null;
  const tipos = meta.codigos?.tipo || {}, procs = meta.codigos?.procedimiento || {};
  const FONDOS = { EU: 'Fondos UE (sin especificar)', REU: 'REACT-EU', FEDER: 'FEDER', 'FSE+': 'FSE+', FEADER: 'FEADER', FEMP: 'FEMP/FEMPA', PRTR: 'Plan de Recuperación', OFE: 'Otros fondos europeos' };
  const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  let out = filas.map((f) => {
    let e = f.etiqueta;
    if (dim === 'mes') e = `${MES[+f.k.slice(5, 7) - 1]} ${f.k.slice(2, 4)}`;
    if (dim === 'ca') e = meta.ccaa[f.k] || f.k;
    if (dim === 'prov' || dim === 'ej') e = meta.nuts[f.k] || f.k;
    if (dim === 'tipo') e = tipos[f.k] || (f.k === '999' ? 'Otros' : f.k);
    if (dim === 'proc') e = procs[f.k] || f.k;
    if (dim === 'fondo') e = FONDOS[f.k] || f.k;
    if (dim === 'cpv') e = (C.nombres[f.k + '000000'] || f.k).replace(/\.$/, '').replace(/^(.{48}).+$/, '$1…');
    if (dim === 'organo') e = g.names[f.k];
    if (dim === 'ofertas') e = f.k === '11+' ? '11 o más' : f.k === '06-10' ? '6 a 10' : String(+f.k);
    if (dim === 'tramo_baja') e = f.k === '-1' ? 'Sin baja' : +f.k >= 40 ? '≥ 40 %' : `${+f.k}–${+f.k + 5} %`;
    return { ...f, etiqueta: e ?? f.k };
  });
  if (dim === 'admin') {
    const M = new Map();
    for (const f of out) {
      const a = g.admins[g.admin[f.k]];
      const m = M.get(a) || { k: a, etiqueta: ADMIN_STYLE[a]?.label || a, v: 0, n: 0, w: 0 };
      m.v += f.v || 0; m.w += (f.v || 0) * f.n; m.n += f.n;
      M.set(a, m);
    }
    out = [...M.values()];
  }
  return out;
}
// para métricas no aditivas por tipo de administración: media ponderada
export function corrigeAdmin(filas, metrica) {
  if (METRICAS[metrica].aditiva) return filas;
  return filas.map((f) => ({ ...f, v: f.n ? f.w / f.n : null }));
}
