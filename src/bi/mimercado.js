// «Mi mercado en el mapa»: por provincia, cuánto se licita en tus servicios, cuánto ganas tú y dónde no estás.
// Licitado: licitaciones publicadas (PLACSP). Ganado: adjudicaciones a tu empresa (por NIF o nombre). Los «huecos» son
// provincias con mercado y sin ninguna adjudicación tuya en el periodo.
import * as d3 from 'd3';
import { feature } from 'topojson-client';
import { sql, lit } from '../data/provider.js';
import { fmt, muestraTip, ocultaTip } from './graficos.js';
import { servicios } from '../servicios/modelo.js';
import { EditorCampos, normalizaCampos, sqlCampos } from '../servicios/campos.js';
import { esc, num, normalize, descargarCSV } from '../util.js';

const KE = 'atlas.miempresa';
const leeEmpresa = () => { try { return JSON.parse(localStorage.getItem(KE)) || {}; } catch { return {}; } };
let MAPA = null;
const datosMapa = () => (MAPA ??= Promise.all([import('es-atlas/es/provinces.json'), fetch(new URL('data/mapa.json', document.baseURI)).then((r) => r.json())]));

const METRICAS = {
  lic: { n: 'Licitado en tus servicios', c: ['#e8f0fc', '#123f86'] },
  mio: { n: 'Lo que ganas tú', c: ['#e4f5ed', '#0c6b47'] },
  cuota: { n: 'Tu cuota de lo adjudicado', c: ['#fbf4e4', '#8a5a00'] },
  hueco: { n: 'Huecos: mercado donde no ganas nada', c: ['#fde9e7', '#a3231b'] },
};

export async function miMercado(el, { a, meta }) {
  const emp = leeEmpresa();
  const st = el._st || (el._st = { campos: normalizaCampos({ servicio: servicios.lista()[0]?.id || '' }), meses: '24', metrica: 'hueco' });
  el.innerHTML = `<div class="mm">
    <form class="mmf" onsubmit="return false">
      <div class="mmcampos"></div>
      <label>Tu empresa: NIF <small>uno o varios, separados por comas</small><input name="nif" value="${esc(emp.nif || '')}" placeholder="B12345678"></label>
      <label>o nombre<input name="nombre" value="${esc(emp.nombre || '')}" placeholder="como aparece en las adjudicaciones"></label>
      <label>Periodo<select name="meses">${[['12', 'Último año'], ['24', 'Últimos 2 años'], ['36', 'Últimos 3 años']].map(([k, v]) => `<option value="${k}" ${st.meses === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    </form>
    <div class="segs mmm">${Object.entries(METRICAS).map(([k, v]) => `<button data-m="${k}" class="${k === st.metrica ? 'on' : ''}">${v.n}</button>`).join('')}</div>
    <div class="mmlect"></div>
    <div class="mmgrid"><div class="bi-card"><div class="mmmapa"><div class="loadingbar"></div></div></div><div class="bi-card mmtab"></div></div>
    <div class="bi-src">Licitado: licitaciones publicadas en la Plataforma de Contratación en el periodo (provincia de ejecución). Adjudicado y ganado: adjudicaciones con fecha en el periodo. La base sincronizada es más completa desde mayo de 2026.</div></div>`;
  const f = el.querySelector('.mmf');
  let t;
  new EditorCampos(f.querySelector('.mmcampos'), {
    get: () => st.campos,
    set: (cs) => { st.campos = cs; clearTimeout(t); t = setTimeout(() => calcula(el, st, { a, meta }), 600); },
    onEditar: (id) => a.openEspacio(id?.startsWith('f') ? 'familias' : 'servicios', id),
  });
  f.oninput = (e) => {
    if (e.target.closest('.mmcampos')) return;
    const n = e.target.name;
    if (n === 'nif' || n === 'nombre') localStorage.setItem(KE, JSON.stringify({ nif: f.nif.value.trim(), nombre: f.nombre.value.trim() }));
    else st[n] = e.target.value;
    clearTimeout(t); t = setTimeout(() => calcula(el, st, { a, meta }), 500);
  };
  el.querySelector('.mmm').onclick = (e) => {
    const b = e.target.closest('[data-m]');
    if (!b) return;
    st.metrica = b.dataset.m;
    el.querySelectorAll('.mmm button').forEach((x) => x.classList.toggle('on', x === b));
    if (el._res) dibuja(el, st, el._res, { a });
  };
  calcula(el, st, { a, meta });
}

async function calcula(el, st, { a }) {
  const seq = (el._seq = (el._seq || 0) + 1);
  const emp = leeEmpresa();
  const cond = sqlCampos(st.campos) || 'true';
  const desde = new Date(Date.now() - +st.meses * 30.4 * 864e5).toISOString().slice(0, 10);
  const nifs = (emp.nif || '').toUpperCase().split(/[\s,;]+/).filter((x) => x.length >= 8);
  const nom = normalize(emp.nombre || '').trim();
  const mio = [nifs.length ? `nif IN (${nifs.map(lit).join(',')})` : null, nom.length > 3 ? `strip_accents(lower(coalesce(empresa,''))) LIKE ${lit('%' + nom + '%')}` : null].filter(Boolean).join(' OR ') || 'false';
  const hoy = new Date().toISOString().slice(0, 10);
  const [[topo, M], lic, adj, comp] = await Promise.all([
    datosMapa(),
    sql(`SELECT substr(nuts,1,5) k, count(*) n, sum(importe) v, count(*) FILTER (WHERE estado = 'PUB' AND plazo >= ${lit(hoy)}) ab FROM lic WHERE publicado >= ${lit(desde)} AND length(nuts) >= 5 AND ${cond} GROUP BY 1`),
    sql(`SELECT substr(nuts,1,5) k, count(*) n, sum(importe) v, sum(importe) FILTER (WHERE ${mio}) mv, count(*) FILTER (WHERE ${mio}) mn FROM adj WHERE fecha >= ${lit(desde)} AND length(nuts) >= 5 AND ${cond} GROUP BY 1`),
    sql(`SELECT k, empresa, s FROM (SELECT substr(nuts,1,5) k, any_value(empresa) empresa, coalesce(nif, empresa) e, sum(importe) s FROM adj
      WHERE fecha >= ${lit(desde)} AND length(nuts) >= 5 AND ${cond} AND NOT (${mio}) GROUP BY 1, 3) QUALIFY row_number() OVER (PARTITION BY k ORDER BY s DESC) = 1`),
  ]);
  if (seq !== el._seq) return;
  const P = new Map();
  const p = (ine) => P.get(ine) || P.set(ine, { lic: 0, n: 0, ab: 0, adj: 0, na: 0, mio: 0, nm: 0, comp: null, compV: 0, nuts: [] }).get(ine);
  for (const r of lic) { const ine = M.nuts2ine[r.k]; if (!ine) continue; const x = p(ine); x.lic += r.v || 0; x.n += r.n; x.ab += r.ab; x.nuts.push(r.k); }
  for (const r of adj) { const ine = M.nuts2ine[r.k]; if (!ine) continue; const x = p(ine); x.adj += r.v || 0; x.na += r.n; x.mio += r.mv || 0; x.nm += r.mn; if (!x.nuts.includes(r.k)) x.nuts.push(r.k); }
  for (const r of comp) { const ine = M.nuts2ine[r.k]; if (!ine) continue; const x = p(ine); if ((r.s || 0) > x.compV) { x.comp = r.empresa; x.compV = r.s; } }
  const fc = feature(topo.default || topo, (topo.default || topo).objects.provinces);
  el._res = { P, fc, tieneEmpresa: mio !== 'false', desde };
  dibuja(el, st, el._res, { a });
}

function valor(x, m) {
  if (!x) return 0;
  if (m === 'lic') return x.lic;
  if (m === 'mio') return x.mio;
  if (m === 'cuota') return x.adj ? x.mio / x.adj : 0;
  return x.nm ? 0 : x.lic + x.adj; // hueco: mercado sin adjudicaciones tuyas
}

function dibuja(el, st, R, { a }) {
  const { P, fc, tieneEmpresa } = R;
  const m = st.metrica;
  const box = el.querySelector('.mmmapa');
  const W = box.clientWidth || 560, H = Math.round(W * 0.72);
  const pen = { type: 'FeatureCollection', features: fc.features.filter((f) => !['35', '38'].includes(f.id)) };
  const can = { type: 'FeatureCollection', features: fc.features.filter((f) => ['35', '38'].includes(f.id)) };
  const p1 = d3.geoConicConformal().rotate([3, 0]).parallels([36, 43]).fitExtent([[10, 10], [W - 10, H - 10]], pen);
  const p2 = d3.geoConicConformal().rotate([16, 0]).parallels([27, 29]).fitExtent([[10, H * 0.72], [W * 0.34, H - 8]], can);
  const vals = [...P.values()].map((x) => valor(x, m)).filter((v) => v > 0);
  const max = d3.max(vals) || 1;
  const [c0, c1] = METRICAS[m].c;
  const color = m === 'cuota' ? d3.scaleSequential([0, Math.max(0.05, max)], d3.interpolateRgb(c0, c1)).clamp(true)
    : d3.scaleSequentialLog([Math.max(1e4, max / 300), max], d3.interpolateRgb(c0, c1)).clamp(true);
  const svg = d3.select(box).html('').append('svg').attr('width', W).attr('height', H).attr('class', 'bi-svg');
  svg.append('rect').attr('x', 6).attr('y', H * 0.7).attr('width', W * 0.34).attr('height', H * 0.3 - 4).attr('rx', 6).attr('fill', 'none').attr('stroke', 'var(--line2)').attr('stroke-dasharray', '3 3');
  const tipHtml = (f) => {
    const x = P.get(f.id);
    if (!x) return `<b>${esc(f.properties.name)}</b><br>sin actividad en el periodo`;
    return `<b>${esc(f.properties.name)}</b><br>Licitado: ${fmt(x.lic, 'eur')} (${num(x.n)})${x.ab ? ` · ${num(x.ab)} en plazo` : ''}<br>Adjudicado: ${fmt(x.adj, 'eur')}${tieneEmpresa ? `<br>Tú: ${fmt(x.mio, 'eur')} (${num(x.nm)})${x.adj ? ` · ${(100 * x.mio / x.adj).toFixed(1)} %` : ''}` : ''}${x.comp ? `<br><span>Principal adjudicatario: ${esc(x.comp)}</span>` : ''}`;
  };
  const dib = (fcol, proj) => svg.append('g').selectAll('path').data(fcol.features).join('path')
    .attr('d', d3.geoPath(proj)).attr('fill', (f) => { const v = valor(P.get(f.id), m); return v > 0 ? color(v) : m === 'hueco' && P.get(f.id)?.nm ? '#dfe9f6' : '#f2f4f8'; })
    .attr('stroke', '#fff').attr('stroke-width', 0.8).style('cursor', 'pointer')
    .on('mousemove', (e, f) => muestraTip(e, tipHtml(f))).on('mouseleave', ocultaTip)
    .on('click', (e, f) => { const x = P.get(f.id); if (x) { ocultaTip(); a.openExplorer({ nuts: x.nuts, nutsName: f.properties.name, campos: st.campos, estados: ['PUB'] }); } });
  dib(pen, p1);
  dib(can, p2);
  // tabla y lectura
  const nombre = (ine) => fc.features.find((f) => f.id === ine)?.properties.name || ine;
  const filas = [...P.entries()].sort((x, y) => (y[1].lic + y[1].adj) - (x[1].lic + x[1].adj));
  const huecos = filas.filter(([, x]) => !x.nm && x.lic + x.adj > 0);
  const gano = filas.filter(([, x]) => x.nm);
  el.querySelector('.mmlect').innerHTML = !tieneEmpresa
    ? '<div class="note info">Escribe el NIF o el nombre de tu empresa para ver dónde ganas y dónde están tus huecos.</div>'
    : `<div class="note info">${gano.length ? `Has ganado adjudicaciones en <b>${gano.length}</b> provincias (${fmt(gano.reduce((s, [, x]) => s + x.mio, 0), 'eur')}).` : 'No consta ninguna adjudicación tuya con estos filtros. Si debería haberla, usa el NIF o la razón social tal como figura en las adjudicaciones (no el nombre comercial).'}
      ${huecos.length ? ` Mayores huecos: ${huecos.slice(0, 5).map(([k, x]) => `<b>${esc(nombre(k))}</b> (${fmt(x.lic + x.adj, 'eur')}${x.ab ? `, ${num(x.ab)} en plazo` : ''})`).join(', ')}.` : ''}</div>`;
  el.querySelector('.mmtab').innerHTML = `<table class="ctab mmt"><tr><th>Provincia</th><th>Licitado</th><th>En plazo</th><th>Adjudicado</th>${tieneEmpresa ? '<th>Tú</th><th>Cuota</th>' : ''}<th>Principal adjudicatario</th></tr>
    ${filas.slice(0, 52).map(([k, x]) => `<tr data-p="${k}" class="${tieneEmpresa && !x.nm ? 'hueco' : ''}"><td>${esc(nombre(k))}</td><td>${fmt(x.lic, 'eur')}</td><td>${x.ab ? num(x.ab) : ''}</td><td>${fmt(x.adj, 'eur')}</td>
      ${tieneEmpresa ? `<td>${x.mio ? fmt(x.mio, 'eur') : '—'}</td><td>${x.adj ? (100 * x.mio / x.adj).toFixed(1) + ' %' : '—'}</td>` : ''}<td class="comp">${esc(x.comp || '')}</td></tr>`).join('')}</table>
    <button class="btn mini" data-csv style="margin-top:8px">Exportar CSV</button>`;
  el.querySelector('.mmtab').onclick = (e) => {
    if (e.target.closest('[data-csv]')) return descargarCSV('mi_mercado_por_provincia.csv', filas.map(([k, x]) => ({ provincia: nombre(k), licitado: x.lic, licitaciones: x.n, en_plazo: x.ab, adjudicado: x.adj, ganado: x.mio, adjudicaciones_tuyas: x.nm, cuota: x.adj ? x.mio / x.adj : '', principal_adjudicatario: x.comp || '' })));
    const tr = e.target.closest('[data-p]');
    const x = tr && P.get(tr.dataset.p);
    if (x) a.openExplorer({ nuts: x.nuts, nutsName: nombre(tr.dataset.p), campos: st.campos, estados: ['PUB'] });
  };
}
