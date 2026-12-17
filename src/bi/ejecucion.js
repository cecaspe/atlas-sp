// «Ejecución de fondos»: qué ayuntamientos (y otros entes locales) de una provincia han recibido ayudas del Plan de
// Recuperación (MRR) y qué licitaciones con esa financiación constan, para detectar quién puede necesitar asistencia técnica.
// Ayudas recibidas: concesiones de la BDNS por NIF del ente desde 2021 (en directo; MRR = convocatoria marcada MRR).
// Licitaciones: base sincronizada de la Plataforma (completa desde mayo de 2026), por eso no se calcula un «% ejecutado»:
// se señalan las ayudas MRR importantes sin licitaciones con financiación PRTR en la base.
import { bdns, sql, lit } from '../data/provider.js';
import { fmt } from './graficos.js';
import { esc, num, fecha, titulo, descargarCSV } from '../util.js';

const KC = 'atlas.ejecucion.v1';
const DIAS_CACHE = 7;
let MRR = null;
const mrrSet = () => (MRR ??= fetch(new URL('data/mrr_conv.json', document.baseURI)).then((r) => (r.ok ? r.json() : [])).then((l) => new Set(l.map(String))).catch(() => new Set()));
const cache = () => { try { return JSON.parse(localStorage.getItem(KC)) || {}; } catch { return {}; } };
const hoy = () => new Date().toISOString().slice(0, 10);

// ayudas recibidas por un NIF desde 2021 (con caché de 7 días en el navegador)
async function recibidas(nif, M) {
  const C = cache();
  const c = C[nif];
  if (c && (Date.now() - Date.parse(c.t)) / 864e5 < DIAS_CACHE) return c;
  const r = await bdns.concesiones({ nifCif: nif, pageSize: 1000, fechaDesde: '01/01/2021' });
  const hace12 = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
  const o = { t: hoy(), mrr: 0, mrrN: 0, mrr12: 0, otras: 0, otrasN: 0, ult: [] };
  const mrr = [];
  for (const x of r.content || []) {
    if ((x.fechaConcesion || '') < '2021-01-01') continue;
    if (M.has(String(x.numeroConvocatoria))) { o.mrr += x.importe || 0; o.mrrN++; if (x.fechaConcesion >= hace12) o.mrr12 += x.importe || 0; mrr.push(x); }
    else { o.otras += x.importe || 0; o.otrasN++; }
  }
  o.ult = mrr.sort((a, b) => (b.importe || 0) - (a.importe || 0)).slice(0, 5).map((x) => ({ c: (x.convocatoria || '').slice(0, 140), i: x.importe, f: x.fechaConcesion, n: x.numeroConvocatoria }));
  C[nif] = o;
  try { localStorage.setItem(KC, JSON.stringify(C)); } catch { /* sin espacio: sin caché */ }
  return o;
}

export async function ejecucionFondos(el, { g, a }) {
  const M = await fetch(new URL('data/mapa.json', document.baseURI)).then((r) => r.json());
  const provs = Object.entries(M.provincias).map(([k, v]) => [k, v.nombre]).sort((x, y) => x[1].localeCompare(y[1]));
  const st = el._st || (el._st = { prov: '', tipo: 'ayto', todos: false });
  el.innerHTML = `<div class="ej">
    <form class="mmf" onsubmit="return false">
      <label>Provincia<select name="prov"><option value="">Elige una provincia…</option>${provs.map(([k, n]) => `<option value="${k}" ${st.prov === k ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
      <label>Entidades<select name="tipo"><option value="ayto" ${st.tipo === 'ayto' ? 'selected' : ''}>Ayuntamientos</option><option value="eell" ${st.tipo === 'eell' ? 'selected' : ''}>Todas las entidades locales (diputación, mancomunidades, consorcios…)</option></select></label>
    </form>
    <div class="note info">Ayudas del <b>Plan de Recuperación (MRR)</b> concedidas a cada entidad desde 2021 (BDNS en directo) frente a las <b>licitaciones con financiación PRTR</b> que constan en la Plataforma. Una ayuda grande sin licitaciones asociadas puede indicar dinero pendiente de ejecutar: <b>oportunidad de asistencia técnica</b>. Se analizan primero las entidades con más actividad; los resultados se guardan 7 días en este navegador.</div>
    <div class="ejprog"></div><div class="ejres"></div>
    <div class="bi-src">Aproximación: no incluye la ejecución por medios propios, los contratos menores ni las plataformas autonómicas que no agregan sus datos; la base de licitaciones es completa desde mayo de 2026 y las concesiones pueden ser plurianuales. Fuentes: BDNS (concesiones por NIF) y Plataforma de Contratación.</div></div>`;
  el._recalc = () => calcula(el, st, { g, a, M });
  el.querySelector('.mmf').onchange = (e) => { st[e.target.name] = e.target.value; st.todos = false; el._recalc(); };
  if (st.prov) el._recalc();
}

async function calcula(el, st, { g, a, M }) {
  const seq = (el._seq = (el._seq || 0) + 1);
  const vivo = () => seq === el._seq && el.isConnected;
  const prog = el.querySelector('.ejprog'), res = el.querySelector('.ejres');
  if (!st.prov) { res.innerHTML = ''; return; }
  const eell = g.admins.indexOf('EELL');
  // entes de la provincia con NIF (uno por NIF: el de más actividad)
  const porNif = new Map();
  for (let i = 0; i < g.ids.length; i++) {
    const nif = g.nif[i], geo = g.geo[i] || '';
    if (!nif || g.admin[i] !== eell) continue;
    const enProv = geo === 'p' + st.prov || geo.startsWith('m' + st.prov);
    if (!enProv) continue;
    const ayto = /^L01\d{6}$/.test(g.ids[i]);
    if (st.tipo === 'ayto' && !ayto) continue;
    const prev = porNif.get(nif);
    if (!prev || (ayto && !/^L01/.test(g.ids[prev])) || (g.tot_imp[i] || 0) > (g.tot_imp[prev] || 0)) porNif.set(nif, i);
  }
  const ents = [...porNif.entries()].map(([nif, i]) => ({ nif, i })).sort((x, y) => (g.tot_imp[y.i] || 0) - (g.tot_imp[x.i] || 0) || (g.lic_n[y.i] || 0) - (g.lic_n[x.i] || 0));
  const lote = st.todos ? ents : ents.slice(0, 60);
  // licitaciones con fondos de cada ente y sus dependientes (una sola consulta)
  const pares = lote.flatMap((e) => [...new Set([e.i, ...a.descendientes(e.i)])].map((o) => `(${o}, ${e.i})`));
  const lic = pares.length ? await sql(`SELECT r.raiz, count(*) FILTER (WHERE list_contains(fondos, 'PRTR')) np, sum(importe) FILTER (WHERE list_contains(fondos, 'PRTR')) vp,
      count(*) FILTER (WHERE len(fondos) > 0) nue, max(publicado) FILTER (WHERE list_contains(fondos, 'PRTR')) ultp
      FROM lic JOIN (VALUES ${pares.join(',')}) r(org, raiz) USING (org) GROUP BY 1`) : [];
  const L = new Map(lic.map((r) => [r.raiz, r]));
  const Mset = await mrrSet();
  const filas = [];
  let hechas = 0;
  const pintaProg = () => { if (vivo()) prog.innerHTML = hechas < lote.length ? `<div class="note info">Consultando en la BDNS las ayudas recibidas: ${num(hechas)} de ${num(lote.length)}…<div class="pbar"><i style="width:${(100 * hechas) / Math.max(1, lote.length)}%"></i></div></div>` : ''; };
  pintaProg();
  await Promise.all(lote.map((e) => recibidas(e.nif, Mset).then((r) => { filas.push({ ...e, r, l: L.get(e.i) || {} }); }).catch(() => filas.push({ ...e, r: null, l: L.get(e.i) || {} }))
    .finally(() => { hechas++; pintaProg(); if (hechas % 10 === 0 && vivo()) pinta(el, filas, { g, a, ents, lote, st, M }); })));
  if (vivo()) pinta(el, filas, { g, a, ents, lote, st, M });
}

function senal(f) {
  if (!f.r) return { cls: '', t: 'sin datos de BDNS' };
  const np = f.l.np || 0;
  if (f.r.mrr >= 100000 && !np) return { cls: 'mal', t: 'Ayudas MRR sin licitaciones PRTR en la base' };
  if (f.r.mrr12 >= 100000) return { cls: 'cerca', t: 'Ayudas MRR recientes (12 meses)' };
  if (f.r.mrr > 0 && np) return { cls: 'bien', t: 'Licitando con fondos PRTR' };
  return { cls: '', t: f.r.mrr ? 'Ayudas MRR pequeñas' : 'Sin ayudas MRR' };
}

function pinta(el, filas, { g, a, ents, lote, st }) {
  const res = el.querySelector('.ejres');
  const l = [...filas].sort((x, y) => (y.r?.mrr || 0) - (x.r?.mrr || 0));
  const total = l.reduce((s, f) => s + (f.r?.mrr || 0), 0);
  const alertas = l.filter((f) => senal(f).cls === 'mal');
  res.innerHTML = `<div class="kpis">
      <div class="kpi"><div class="v">${fmt(total, 'eur')}</div><div class="l">ayudas MRR recibidas desde 2021</div><div class="f">${num(l.filter((f) => f.r?.mrr).length)} de ${num(l.length)} entidades</div></div>
      <div class="kpi"><div class="v">${num(alertas.length)}</div><div class="l">con ayudas MRR ≥ 100.000 € y sin licitaciones PRTR en la base</div></div>
      <div class="kpi"><div class="v">${fmt(l.reduce((s, f) => s + (f.l.vp || 0), 0), 'eur')}</div><div class="l">licitado con PRTR que consta</div></div></div>
    <table class="ctab ejt"><tr><th>Entidad</th><th>Ayudas MRR (desde 2021)</th><th>Últimos 12 meses</th><th>Otras ayudas</th><th>Licitado con PRTR</th><th>Señal</th><th></th></tr>
    ${l.map((f) => { const s = senal(f); return `<tr data-i="${f.i}"><td><a data-ficha="${f.i}">${esc(g.names[f.i])}</a></td>
      <td>${f.r ? `${fmt(f.r.mrr, 'eur')} <small>${f.r.mrrN ? `(${f.r.mrrN})` : ''}</small>` : '—'}</td><td>${f.r?.mrr12 ? fmt(f.r.mrr12, 'eur') : ''}</td>
      <td>${f.r ? `${fmt(f.r.otras, 'eur')} <small>(${f.r.otrasN})</small>` : '—'}</td><td>${f.l.np ? `${fmt(f.l.vp, 'eur')} <small>(${f.l.np})</small>` : '—'}</td>
      <td><span class="ejs ${s.cls}">${esc(s.t)}</span></td><td><button class="btn mini" data-ver="${f.i}">Ver ayudas</button> <button class="btn mini" data-crm="${f.i}">A mi CRM</button></td></tr>
      <tr class="ejdet" data-det="${f.i}" hidden><td colspan="7">${(f.r?.ult || []).map((u) => `<div class="cc-i" data-conv="${u.n}">${fecha(u.f)} · ${esc(u.c)} <b>${fmt(u.i, 'eur')}</b></div>`).join('') || '<span class="hint small">Sin ayudas MRR.</span>'}</td></tr>`; }).join('')}</table>
    <div class="ejacc">${!st.todos && ents.length > lote.length ? `<button class="btn" data-todos>Analizar las ${num(ents.length)} entidades de la provincia</button>` : ''}<button class="btn" data-csv>Exportar CSV</button></div>`;
  res.onclick = (e) => {
    const t = e.target;
    if (t.closest('[data-todos]')) { st.todos = true; return el._recalc(); }
    if (t.closest('[data-csv]')) return descargarCSV(`ejecucion_fondos_${st.prov}.csv`, l.map((f) => ({ entidad: g.names[f.i], nif: f.nif, mrr_desde_2021: f.r?.mrr ?? '', ayudas_mrr: f.r?.mrrN ?? '', mrr_12_meses: f.r?.mrr12 ?? '', otras_ayudas: f.r?.otras ?? '', licitado_prtr: f.l.vp || 0, licitaciones_prtr: f.l.np || 0, senal: senal(f).t })));
    const v = t.closest('[data-ver]');
    if (v) { const d = res.querySelector(`[data-det="${v.dataset.ver}"]`); d.hidden = !d.hidden; return; }
    const fi = t.closest('[data-ficha]');
    if (fi) return a.selectNode(+fi.dataset.ficha);
    const c = t.closest('[data-crm]');
    if (c) return a.enviarCRM(+c.dataset.crm);
    const cv = t.closest('[data-conv]');
    if (cv) return a.showConvocatoria(cv.dataset.conv, -1);
  };
}
