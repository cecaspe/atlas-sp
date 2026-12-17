// Panorama del mercado público: la primera pantalla de «Mercado». Cifras grandes animadas, lecturas automáticas
// con su evidencia, mapa de calor de España, sectores, calendario de actividad, comparativa europea y relicitaciones.
import * as d3 from 'd3';
import { feature } from 'topojson-client';
import { sql, lit, biTablas, tedPorPais, bdnsPorMes } from '../data/provider.js';
import { desdePeriodo, UE } from './consulta.js';
import { fmt, muestraTip, ocultaTip, MAGNITUD, lineas, columnas } from './graficos.js';
import { familias, servicios, sqlServicio } from '../servicios/modelo.js';
import { esc, num, fecha } from '../util.js';

const cache = new Map();
const loadJSON = (ruta) => { if (!cache.has(ruta)) cache.set(ruta, fetch(new URL(ruta, document.baseURI)).then((r) => r.json())); return cache.get(ruta); };

const COND_UE = `len(list_filter(fondos, x -> x IN (${UE.map(lit).join(',')}))) > 0`;
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const mesTxt = (k) => `${MES[+k.slice(5, 7) - 1]} ${k.slice(2, 4)}`;
const mesLargo = (k) => ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'][+k.slice(5, 7) - 1];
const PAIS = { ESP: 'España', FRA: 'Francia', DEU: 'Alemania', ITA: 'Italia', POL: 'Polonia', PRT: 'Portugal', NLD: 'Países Bajos' };

export async function panorama(el, { g, meta, a, abrir }) {
  const hoy = new Date().toISOString().slice(0, 10);
  const mesActual = hoy.slice(0, 7);
  const cob = desdePeriodo('cob', meta.cobertura) || '2026-05-01';
  el.innerHTML = `
    <section class="pn-hero">
      <div class="pn-hero-t"><div class="kicker">Panorama del mercado público · ${fecha(hoy)}</div>
        <h1>El mercado público español, <em>hoy</em></h1>
        <p>Lo que se licita, quién lo gana y hacia dónde se mueve el dinero. Desde mayo de 2026 con la Plataforma de Contratación, más TED, la BDNS y la Comisión Europea en directo.</p></div>
      <div class="pn-kpis">${['lic', 'ue', 'plazo', 'adj'].map((k) => `<div class="pn-kpi" data-k="${k}"><div class="pn-v">—</div><div class="pn-l"></div><div class="pn-sp"></div></div>`).join('')}</div>
    </section>
    <h2 class="pn-h">Lecturas del mercado <small>calculadas hoy con los datos oficiales</small></h2>
    <div class="pn-ins"><div class="loadingbar"></div></div>
    <div class="pn-fam"></div>
    <div class="pn-grid">
      <div class="bi-card pn-mapa"><div class="bi-ch"><span class="bi-tt">Dónde se licita · importe por provincia de ejecución</span></div><div class="bi-cb" data-g="mapa"></div><div class="bi-src">Desde ${fecha(cob)} · PLACSP</div></div>
      <div class="bi-card"><div class="bi-ch"><span class="bi-tt">Qué se compra · sectores por importe licitado</span></div><div class="bi-cb" data-g="tree"></div><div class="bi-src">División CPV principal de cada licitación · PLACSP</div></div>
      <div class="bi-card wide"><div class="bi-ch"><span class="bi-tt">Pulso diario · licitaciones publicadas cada día</span></div><div class="bi-cb" data-g="cal"></div><div class="bi-src">PLACSP · cada celda es un día; más oscuro, más publicaciones</div></div>
      <div class="bi-card"><div class="bi-ch"><span class="bi-tt">Relicitaciones previsibles · contratos que vencen</span></div><div class="bi-cb" data-g="venc"></div><div class="bi-src">Fin estimado = fin declarado o inicio + duración · PLACSP</div></div>
      <div class="bi-card"><div class="bi-ch"><span class="bi-tt">España en Europa · anuncios de licitación en 12 meses</span><span class="src vivo"><span class="live-dot"></span>TED</span></div><div class="bi-cb" data-g="ted"></div><div class="bi-src">Diario Oficial de la UE (contratos por encima de umbrales), consulta en directo</div></div>
      <div class="bi-card wide"><div class="bi-ch"><span class="bi-tt">Convocatorias de ayudas publicadas cada mes</span><span class="src vivo"><span class="live-dot"></span>BDNS</span></div><div class="bi-cb" data-g="bdns"></div><div class="bi-src">Base Nacional de Subvenciones, consulta en directo</div></div>
    </div>`;
  await biTablas();
  const G = (n) => el.querySelector(`[data-g=${n}]`);

  // ------------------------------------------------ cabecera: cifras grandes con su evolución mensual
  const serie = await sql(`SELECT substr(publicado,1,7) k, sum(importe) imp, coalesce(sum(importe) FILTER (WHERE ${COND_UE}), 0) ue, count(*) n
    FROM bl WHERE publicado >= ${lit(cob)} AND publicado <= ${lit(hoy)} GROUP BY 1 ORDER BY 1`);
  const sa = await sql(`SELECT substr(fecha,1,7) k, sum(importe) v FROM ba WHERE fecha >= ${lit(cob)} AND fecha <= ${lit(hoy)} GROUP BY 1 ORDER BY 1`);
  const [pl] = await sql(`SELECT count(*) n, sum(importe) imp FROM bl WHERE estado = 'PUB' AND plazo >= ${lit(hoy)}`);
  const tot = (f) => serie.reduce((s, r) => s + (r[f] || 0), 0);
  const kp = {
    lic: { v: tot('imp'), f: 'eur', l: `licitados desde ${mesLargo(cob)} · ${num(tot('n'))} licitaciones`, s: serie.map((r) => [r.k, r.imp]) },
    ue: { v: tot('ue'), f: 'eur', l: `con fondos europeos · ${fmt(tot('ue') / tot('imp'), 'pct')} del total`, s: serie.map((r) => [r.k, r.ue]) },
    plazo: { v: pl.imp, f: 'eur', l: `en plazo ahora mismo · ${num(pl.n)} licitaciones abiertas`, s: null },
    adj: { v: sa.reduce((s, r) => s + (r.v || 0), 0), f: 'eur', l: 'adjudicados en el mismo periodo', s: sa.map((r) => [r.k, r.v]) },
  };
  for (const [k, o] of Object.entries(kp)) {
    const c = el.querySelector(`.pn-kpi[data-k=${k}]`);
    c.querySelector('.pn-l').textContent = o.l;
    cuenta(c.querySelector('.pn-v'), o.v, o.f);
    if (o.s) sparkline(c.querySelector('.pn-sp'), o.s, mesActual);
    else c.querySelector('.pn-sp').innerHTML = `<button class="btn mini pn-cta" data-ir="plazo">Ver las ${num(pl.n)} en plazo →</button>`;
  }
  el.querySelector('[data-ir=plazo]').onclick = () => a.openExplorer({ params: { estados: ['PUB'] } });

  // ------------------------------------------------ lecturas automáticas
  const L = await lecturas({ cob, hoy, mesActual, g, meta, serie });
  el.querySelector('.pn-ins').innerHTML = L.map((x, i) => `<article class="pn-in" style="--d:${i * 70}ms;--c:${x.color || 'var(--brand)'}">
      <div class="pn-in-k">${esc(x.kicker)}</div><div class="pn-in-v">${x.cifra}</div><p>${x.texto}</p>
      ${x.mini ? `<div class="pn-in-mini">${x.mini}</div>` : ''}${x.cta ? `<button class="lnk2" data-cta="${i}">${esc(x.cta)} →</button>` : ''}</article>`).join('');
  el.querySelector('.pn-ins').onclick = (e) => {
    const b = e.target.closest('[data-cta]');
    if (b) L[+b.dataset.cta].ir?.({ a, abrir });
    const t = e.target.closest('[data-tender]');
    if (t) a.showTender(t.dataset.tender, +t.dataset.o);
  };

  // ------------------------------------------------ refinar con familias y servicios
  const perf = [...familias.lista(), ...servicios.lista()];
  const filas = [];
  for (const p of perf.slice(0, 8)) {
    const c = sqlServicio(p).cond.replaceAll('strip_accents(lower(titulo))', 'tn');
    const [r] = await sql(`SELECT count(*) FILTER (WHERE estado = 'PUB' AND plazo >= ${lit(hoy)}) abiertas, count(*) FILTER (WHERE publicado >= ${lit(cob)}) n, sum(importe) FILTER (WHERE publicado >= ${lit(cob)}) imp FROM bl WHERE ${c}`);
    filas.push({ p, ...r });
  }
  el.querySelector('.pn-fam').innerHTML = `<div class="pn-fam-h"><b>Tu mercado</b><span>${perf.length ? 'Tus familias de keywords y servicios sobre los mismos datos. Pulsa una para analizarla a fondo.' : 'Crea familias de keywords (EDIL, PSTD, Agenda Urbana…) para ver aquí tu mercado y refinar todo el análisis.'}</span></div>
    <div class="pn-fam-l">${filas.map(({ p, abiertas, n, imp }) => `<button class="pn-chip" data-p="${p.id}"><b>${esc(p.nombre)}</b><span>${num(n)} licitaciones · ${fmt(imp, 'eur')}${abiertas ? ` · <em>${num(abiertas)} en plazo</em>` : ''}</span></button>`).join('')}
      <button class="pn-chip nueva" data-p="nueva"><b>+ ${perf.length ? 'Nueva familia de keywords' : 'Crear mi primera familia'}</b><span>con mapa semántico y plantillas</span></button></div>`;
  el.querySelector('.pn-fam').onclick = (e) => {
    const b = e.target.closest('[data-p]');
    if (!b) return;
    if (b.dataset.p === 'nueva') return a.openEspacio('familias');
    const p = servicios.get(b.dataset.p);
    abrir('mercado', { mercado: { nombre: p.nombre, servicio: p.id, terminos: '', cpv: '', ca: '', tipo: '', fondo: '', periodo: 'todo' } });
  };

  // ------------------------------------------------ mapa provincial, sectores, calendario
  await mapaProvincias(G('mapa'), { cob, meta, a, abrir });
  await treemap(G('tree'), { cob, abrir });
  await calendario(G('cal'), { cob, hoy });
  await relicitaciones(G('venc'), { hoy, g, a });
  // en directo (no bloquean)
  tedPorPais().then((r) => europa(G('ted'), r)).catch((e) => (G('ted').innerHTML = `<div class="bi-vacio">TED no responde (${esc(e.message)})</div>`));
  bdnsPorMes(12).then((r) => {
    const f = r.filter((x) => x.v != null).map((x) => ({ ...x, etiqueta: mesTxt(x.k) }));
    lineas(G('bdns'), [{ nombre: 'Convocatorias publicadas', filas: f }], { f: 'num' });
  }).catch((e) => (G('bdns').innerHTML = `<div class="bi-vacio">BDNS no responde (${esc(e.message)})</div>`));
}

// número que cuenta hasta su valor
function cuenta(el, v, f) {
  const t0 = performance.now(), D = 1400;
  const paso = (t) => {
    const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(v * e, f);
    if (k < 1) requestAnimationFrame(paso); else el.textContent = fmt(v, f);
  };
  requestAnimationFrame(paso);
}

function sparkline(el, pts, mesActual) {
  const d = pts.filter(([k]) => k !== mesActual);
  if (d.length < 2) return;
  const W = el.clientWidth || 220, H = 42;
  const x = d3.scaleLinear().domain([0, d.length - 1]).range([2, W - 2]);
  const y = d3.scaleLinear().domain([0, d3.max(d, (p) => p[1]) || 1]).range([H - 3, 4]);
  const svg = d3.select(el).append('svg').attr('width', W).attr('height', H);
  svg.append('path').datum(d).attr('fill', 'rgba(42,120,214,.12)').attr('d', d3.area().x((p, i) => x(i)).y0(H).y1((p) => y(p[1])).curve(d3.curveMonotoneX));
  const p = svg.append('path').datum(d).attr('fill', 'none').attr('stroke', MAGNITUD).attr('stroke-width', 2).attr('d', d3.line().x((q, i) => x(i)).y((q) => y(q[1])).curve(d3.curveMonotoneX));
  const L = p.node().getTotalLength();
  p.attr('stroke-dasharray', L).attr('stroke-dashoffset', L).transition().duration(1400).attr('stroke-dashoffset', 0);
  svg.append('circle').attr('cx', x(d.length - 1)).attr('cy', y(d.at(-1)[1])).attr('r', 3.5).attr('fill', MAGNITUD).attr('stroke', '#fff').attr('stroke-width', 2);
  svg.append('text').attr('x', 2).attr('y', H - 1).attr('class', 'bi-ax').text(mesTxt(d[0][0]));
  svg.append('text').attr('x', W - 2).attr('y', H - 1).attr('text-anchor', 'end').attr('class', 'bi-ax').text(mesTxt(d.at(-1)[0]));
  svg.selectAll('rect').data(d).join('rect').attr('x', (q, i) => x(i) - W / d.length / 2).attr('width', W / d.length).attr('y', 0).attr('height', H).attr('fill', 'transparent')
    .on('mousemove', (e, q) => muestraTip(e, `<b>${mesTxt(q[0])}</b><br>${fmt(q[1], 'eur')}`)).on('mouseleave', ocultaTip);
}

// ------------------------------------------------ lecturas: cada una con su cifra, su explicación y adónde ir
async function lecturas({ cob, hoy, mesActual, g, meta, serie }) {
  const out = [];
  const completos = serie.filter((r) => r.k < mesActual);
  // 1. tendencia del último mes completo
  if (completos.length >= 3) {
    const u = completos.at(-1), prev = completos.slice(0, -1);
    const media = prev.reduce((s, r) => s + r.imp, 0) / prev.length;
    const dif = u.imp / media - 1;
    out.push({ kicker: `Tendencia · ${mesLargo(u.k)}`, cifra: `${dif >= 0 ? '+' : ''}${Math.round(dif * 100)} %`, color: dif >= 0 ? 'var(--ok)' : 'var(--warn)',
      texto: `En ${mesLargo(u.k)} se licitaron <b>${fmt(u.imp, 'eur')}</b> en ${num(u.n)} licitaciones: ${dif >= 0 ? 'por encima' : 'por debajo'} de la media de los meses anteriores (${fmt(media, 'eur')}).`,
      mini: miniBarras(completos.map((r) => [mesTxt(r.k), r.imp])), cta: 'Ver la evolución en el cuadro de mando', ir: ({ abrir }) => abrir('cuadro') });
  }
  // 2. competencia
  const comp = await sql(`SELECT tipo, avg(CASE WHEN ofertas = 1 THEN 1.0 ELSE 0 END) u, avg(ofertas) o, count(*) n FROM ba WHERE fecha >= ${lit(cob)} AND ofertas > 0 AND tipo IN ('1', '2', '3') GROUP BY 1 HAVING count(*) >= 300 ORDER BY u DESC`);
  const [cg] = await sql(`SELECT avg(CASE WHEN ofertas = 1 THEN 1.0 ELSE 0 END) u, avg(ofertas) o FROM ba WHERE fecha >= ${lit(cob)} AND ofertas > 0`);
  if (comp.length) {
    const T = meta.codigos.tipo;
    out.push({ kicker: 'Competencia', cifra: fmt(cg.u, 'pct'), color: '#b3261e',
      texto: `de los lotes se adjudica <b>con una sola oferta</b> (media de ${fmt(cg.o, 'dec')} licitadores). En ${esc((T[comp[0].tipo] || 'otros').toLowerCase())} llega al ${fmt(comp[0].u, 'pct')}: menos competencia, más opciones de entrar.`,
      mini: miniBarras(comp.slice(0, 5).map((r) => [T[r.tipo] || r.tipo, r.u]), 'pct'), cta: 'Analizar la competencia por empresa', ir: ({ abrir }) => abrir('empresas') });
  }
  // 3. bajas por sector
  const bj = await sql(`SELECT substr(cpv[1],1,2) d, avg(baja) b, count(*) n FROM ba WHERE fecha >= ${lit(cob)} AND baja IS NOT NULL GROUP BY 1 HAVING count(*) >= 300 ORDER BY b DESC`);
  if (bj.length > 2) {
    const C = await loadJSON('data/cpv.json');
    const nm = (d) => (C.nombres[d + '000000'] || d).replace(/\.$/, '').split(/[,;]/)[0];
    out.push({ kicker: 'Bajas por sector', cifra: fmt(bj[0].b, 'pct'), color: 'var(--gold)',
      texto: `es la baja media en <b>${esc(nm(bj[0].d).toLowerCase())}</b>, el sector más competido en precio. En ${esc(nm(bj.at(-1).d).toLowerCase())} apenas llega al ${fmt(bj.at(-1).b, 'pct')}.`,
      mini: miniBarras(bj.slice(0, 5).map((r) => [nm(r.d), r.b]), 'pct') });
  }
  // 4. pymes
  const [py] = await sql(`SELECT avg(pyme::INT) pl, sum(importe) FILTER (WHERE pyme) / sum(importe) FILTER (WHERE pyme IS NOT NULL) pi FROM ba WHERE fecha >= ${lit(cob)}`);
  if (py.pl != null) out.push({ kicker: 'Pymes', cifra: fmt(py.pl, 'pct'), color: 'var(--ok)',
    texto: `de los lotes los ganan pymes, pero solo se llevan el <b>${fmt(py.pi, 'pct')} del importe</b>: los contratos grandes siguen en manos de grandes empresas.`,
    mini: `<div class="pn-dual"><span style="width:${py.pl * 100}%">lotes</span></div><div class="pn-dual b"><span style="width:${py.pi * 100}%">importe</span></div>` });
  // 5. concentración de la demanda
  const [cc] = await sql(`WITH o AS (SELECT org, sum(importe) v FROM bl WHERE publicado >= ${lit(cob)} AND importe > 0 GROUP BY 1),
    r AS (SELECT v, row_number() OVER (ORDER BY v DESC) rk, count(*) OVER () n FROM o)
    SELECT any_value(n) n, sum(v) tot, sum(v) FILTER (WHERE rk <= ceil(n * 0.01)) top FROM r`);
  out.push({ kicker: 'Concentración', cifra: fmt(cc.top / cc.tot, 'pct'), color: '#7a4fd0',
    texto: `del importe lo licita el <b>1 % de los órganos</b> (${num(Math.ceil(cc.n * 0.01))} de ${num(cc.n)}). Para crecer, conviene conocer bien a esos grandes compradores.`,
    cta: 'Ver los órganos que más licitan', ir: ({ abrir }) => abrir('cuadro') });
  // 6. fondos europeos
  const ue = await sql(`SELECT substr(nuts,1,4) k, sum(importe) v FROM bl WHERE publicado >= ${lit(cob)} AND ${COND_UE} AND length(nuts) >= 4 GROUP BY 1 ORDER BY v DESC LIMIT 5`);
  if (ue.length) out.push({ kicker: 'Fondos europeos', cifra: fmt(ue[0].v, 'eur'), color: '#2f6fd6',
    texto: `con fondos UE en <b>${esc(meta.nuts[ue[0].k] || ue[0].k)}</b>, la comunidad que más dinero europeo licita, seguida de ${esc(meta.nuts[ue[1]?.k] || '')} y ${esc(meta.nuts[ue[2]?.k] || '')}.`,
    mini: miniBarras(ue.map((r) => [meta.nuts[r.k] || r.k, r.v]), 'eur'), cta: 'Ver la ejecución de los fondos', ir: ({ abrir }) => abrir('cuadro') });
  // 7. relicitaciones
  const h6 = new Date(Date.now() + 182 * 864e5).toISOString().slice(0, 10);
  const [vc] = await sql(`SELECT count(*) n, sum(importe) v FROM venc WHERE fin >= ${lit(hoy)} AND fin <= ${lit(h6)}`);
  out.push({ kicker: 'Oportunidad · relicitaciones', cifra: fmt(vc.v, 'eur'), color: 'var(--brand)',
    texto: `en <b>${num(vc.n)} contratos que vencen en los próximos 6 meses</b>. Muchos volverán a licitarse: es el momento de preparar la oferta y conocer al comprador.`,
    cta: 'Ver los vencimientos', ir: () => document.querySelector('[data-g=venc]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }) });
  // 8. grandes licitaciones en plazo
  const gr = await sql(`SELECT id, titulo, org, importe, plazo FROM bl WHERE estado = 'PUB' AND plazo >= ${lit(hoy)} ORDER BY importe DESC NULLS LAST LIMIT 3`);
  if (gr.length) out.push({ kicker: 'Grandes contratos en plazo', cifra: fmt(gr[0].importe, 'eur'), color: '#b8407f',
    texto: `es la mayor licitación abierta ahora. Las tres mayores:`,
    mini: gr.map((t) => `<div class="pn-big" data-tender="${esc(t.id)}" data-o="${t.org}"><b>${fmt(t.importe, 'eur')}</b> ${esc(t.titulo.slice(0, 90))}<small>${esc(g.names[t.org] || '')} · cierra ${fecha(t.plazo)}</small></div>`).join('') });
  return out;
}

function miniBarras(pares, f = 'eur') {
  const max = Math.max(...pares.map((p) => p[1] || 0)) || 1;
  return pares.map(([k, v]) => `<div class="pn-mb"><span>${esc(String(k).slice(0, 26))}</span><i style="width:${Math.max(2, (100 * (v || 0)) / max)}%"></i><b>${fmt(v, f)}</b></div>`).join('');
}

// ------------------------------------------------ mapa de calor provincial (proyección cónica con Canarias en recuadro)
async function mapaProvincias(el, { cob, meta, a }) {
  const [topo, M] = await Promise.all([import('es-atlas/es/provinces.json'), loadJSON('data/mapa.json')]);
  const fc = feature(topo.default || topo, (topo.default || topo).objects.provinces);
  const filas = await sql(`SELECT substr(nuts,1,5) k, sum(importe) v, count(*) n FROM bl WHERE publicado >= ${lit(cob)} AND length(nuts) >= 5 GROUP BY 1`);
  const porProv = new Map();
  for (const r of filas) {
    const ine = M.nuts2ine[r.k];
    if (!ine) continue;
    const p = porProv.get(ine) || { v: 0, n: 0 };
    p.v += r.v || 0; p.n += r.n; porProv.set(ine, p);
  }
  const W = el.clientWidth || 520, H = Math.round(W * 0.72);
  const pen = { type: 'FeatureCollection', features: fc.features.filter((f) => !['35', '38'].includes(f.id)) };
  const can = { type: 'FeatureCollection', features: fc.features.filter((f) => ['35', '38'].includes(f.id)) };
  const p1 = d3.geoConicConformal().rotate([3, 0]).parallels([36, 43]).fitExtent([[10, 10], [W - 10, H - 10]], pen);
  const p2 = d3.geoConicConformal().rotate([16, 0]).parallels([27, 29]).fitExtent([[10, H * 0.72], [W * 0.34, H - 8]], can);
  const max = d3.max([...porProv.values()], (p) => p.v) || 1;
  const color = d3.scaleSequentialLog([Math.max(1e6, max / 400), max], d3.interpolateRgb('#e8f0fc', '#123f86')).clamp(true);
  const svg = d3.select(el).html('').append('svg').attr('width', W).attr('height', H).attr('class', 'bi-svg');
  svg.append('rect').attr('x', 6).attr('y', H * 0.7).attr('width', W * 0.34).attr('height', H * 0.3 - 4).attr('rx', 6).attr('fill', 'none').attr('stroke', 'var(--line2)').attr('stroke-dasharray', '3 3');
  const dib = (fcol, proj) => svg.append('g').selectAll('path').data(fcol.features).join('path')
    .attr('d', d3.geoPath(proj)).attr('fill', (f) => (porProv.get(f.id) ? color(porProv.get(f.id).v) : '#f2f4f8')).attr('stroke', '#fff').attr('stroke-width', 0.8)
    .style('cursor', 'pointer')
    .on('mousemove', (e, f) => { const p = porProv.get(f.id); muestraTip(e, `<b>${esc(f.properties.name)}</b><br>${p ? `${fmt(p.v, 'eur')}<br><span>${num(p.n)} licitaciones</span>` : 'sin datos'}`); })
    .on('mouseleave', ocultaTip)
    .on('click', (e, f) => { const nuts = Object.entries(M.nuts2ine).filter(([, v]) => v === f.id).map(([k]) => k); a.openExplorer({ nuts, nutsName: f.properties.name, estados: [] }); })
    .attr('opacity', 0).transition().duration(700).delay((f, i) => i * 12).attr('opacity', 1);
  dib(pen, p1);
  dib(can, p2);
  // leyenda continua
  const lg = svg.append('g').attr('transform', `translate(${W - 190},${H - 26})`);
  const grad = svg.append('defs').append('linearGradient').attr('id', 'pn-grad');
  d3.range(0, 1.01, 0.25).forEach((t) => grad.append('stop').attr('offset', `${t * 100}%`).attr('stop-color', d3.interpolateRgb('#e8f0fc', '#123f86')(t)));
  lg.append('rect').attr('width', 170).attr('height', 8).attr('rx', 4).attr('fill', 'url(#pn-grad)');
  lg.append('text').attr('y', 20).attr('class', 'bi-ax').text('menos');
  lg.append('text').attr('x', 170).attr('y', 20).attr('text-anchor', 'end').attr('class', 'bi-ax').text(`${fmt(max, 'eur')}`);
  // top 3 como etiqueta directa
  const top = [...porProv.entries()].sort((x, y) => y[1].v - x[1].v).slice(0, 3);
  el.insertAdjacentHTML('beforeend', `<div class="bi-ks">Mayor importe: ${top.map(([k, p]) => `<b>${esc(fc.features.find((f) => f.id === k)?.properties.name || k)}</b> ${fmt(p.v, 'eur')}`).join(' · ')}. Pulsa una provincia para ver sus licitaciones.</div>`);
}

// ------------------------------------------------ sectores (treemap, un solo tono por magnitud)
async function treemap(el, { cob, abrir }) {
  const C = await loadJSON('data/cpv.json');
  const filas = await sql(`SELECT substr(cpv[1],1,2) d, sum(importe) v, count(*) n FROM bl WHERE publicado >= ${lit(cob)} AND cpv[1] IS NOT NULL AND importe > 0 GROUP BY 1 ORDER BY v DESC LIMIT 22`);
  const W = el.clientWidth || 520, H = 360;
  const root = d3.hierarchy({ children: filas.map((r) => ({ ...r, nombre: (C.nombres[r.d + '000000'] || r.d).replace(/\.$/, '') })) }).sum((d) => d.v || 0);
  d3.treemap().size([W, H]).paddingInner(2).round(true)(root);
  const max = filas[0]?.v || 1;
  const col = d3.scaleSequentialSqrt([0, max], d3.interpolateRgb('#cfe0f7', '#123f86'));
  const svg = d3.select(el).html('').append('svg').attr('width', W).attr('height', H).attr('class', 'bi-svg');
  const n = svg.selectAll('g').data(root.leaves()).join('g').attr('transform', (d) => `translate(${d.x0},${d.y0})`).style('cursor', 'pointer')
    .on('mousemove', (e, d) => muestraTip(e, `<b>${esc(d.data.nombre)}</b><br>${fmt(d.data.v, 'eur')}<br><span>${num(d.data.n)} licitaciones · CPV ${d.data.d}</span>`)).on('mouseleave', ocultaTip)
    .on('click', (e, d) => abrir('mercado', { mercado: { nombre: d.data.nombre.split(/[,;]/)[0], terminos: '', servicio: '', cpv: d.data.d, periodo: 'cob' } }));
  n.append('rect').attr('width', (d) => d.x1 - d.x0).attr('height', (d) => d.y1 - d.y0).attr('rx', 4).attr('fill', (d) => col(d.data.v))
    .attr('opacity', 0).transition().duration(600).delay((d, i) => i * 30).attr('opacity', 1);
  n.filter((d) => d.x1 - d.x0 > 70 && d.y1 - d.y0 > 34).append('text').attr('x', 7).attr('y', 16).attr('class', 'pn-tm-t')
    .attr('fill', (d) => (d.data.v > max * 0.25 ? '#fff' : '#0f2742')).text((d) => { const w = Math.floor((d.x1 - d.x0 - 10) / 6.4); const t = d.data.nombre.split(/[,;]/)[0]; return t.length > w ? t.slice(0, w - 1) + '…' : t; });
  n.filter((d) => d.x1 - d.x0 > 70 && d.y1 - d.y0 > 50).append('text').attr('x', 7).attr('y', 33).attr('class', 'pn-tm-v')
    .attr('fill', (d) => (d.data.v > max * 0.25 ? 'rgba(255,255,255,.85)' : '#44587a')).text((d) => fmt(d.data.v, 'eur'));
  el.insertAdjacentHTML('beforeend', '<div class="bi-ks">Pulsa un sector para analizar su mercado (competencia, bajas, ganadores).</div>');
}

// ------------------------------------------------ calendario de actividad (una celda por día)
async function calendario(el, { cob, hoy }) {
  const filas = await sql(`SELECT publicado d, count(*) n, sum(importe) v FROM bl WHERE publicado >= ${lit(cob)} AND publicado <= ${lit(hoy)} GROUP BY 1`);
  const m = new Map(filas.map((r) => [r.d, r]));
  const d0 = d3.timeMonday.floor(new Date(cob)), d1 = new Date(hoy);
  const dias = d3.timeDays(d0, d3.timeDay.offset(d1, 1));
  const semanas = d3.timeMonday.count(d0, d1) + 1;
  const W = el.clientWidth || 900, cel = Math.max(8, Math.min(34, Math.floor((W - 40) / semanas) - 3)), H = 7 * (cel + 3) + 24;
  const max = d3.quantile(filas.map((r) => r.n).sort(d3.ascending), 0.97) || 1;
  const col = d3.scaleSequential([0, max], d3.interpolateRgb('#e8f0fc', '#123f86')).clamp(true);
  const svg = d3.select(el).html('').append('svg').attr('width', W).attr('height', H).attr('class', 'bi-svg');
  const f = d3.timeFormat('%Y-%m-%d');
  ['L', '', 'X', '', 'V', '', 'D'].forEach((t, i) => svg.append('text').attr('x', 0).attr('y', 18 + i * (cel + 3) + cel / 2 + 4).attr('class', 'bi-ax').text(t));
  svg.selectAll('rect').data(dias).join('rect')
    .attr('x', (d) => 18 + d3.timeMonday.count(d0, d) * (cel + 3)).attr('y', (d) => 18 + ((d.getDay() + 6) % 7) * (cel + 3))
    .attr('width', cel).attr('height', cel).attr('rx', 3)
    .attr('fill', (d) => (m.get(f(d)) ? col(m.get(f(d)).n) : '#f2f4f8'))
    .on('mousemove', (e, d) => { const r = m.get(f(d)); muestraTip(e, `<b>${fecha(f(d))}</b><br>${r ? `${num(r.n)} licitaciones · ${fmt(r.v, 'eur')}` : 'sin publicaciones'}`); })
    .on('mouseleave', ocultaTip)
    .attr('opacity', 0).transition().duration(400).delay((d, i) => i * 3).attr('opacity', 1);
  d3.timeMonths(d3.timeMonth.ceil(d0), d1).forEach((mm) => svg.append('text').attr('x', 18 + d3.timeMonday.count(d0, mm) * (cel + 3)).attr('y', 11).attr('class', 'bi-ax').text(MES[mm.getMonth()]));
  const pico = filas.sort((x, y) => y.n - x.n)[0];
  if (pico) el.insertAdjacentHTML('beforeend', `<div class="bi-ks">Día con más publicaciones: <b>${fecha(pico.d)}</b> (${num(pico.n)} licitaciones). Los fines de semana apenas hay actividad.</div>`);
}

// ------------------------------------------------ relicitaciones: vencimientos por mes y mayores contratos
async function relicitaciones(el, { hoy, g, a }) {
  const h12 = new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10);
  const meses = await sql(`SELECT substr(fin,1,7) k, sum(importe) v, count(*) n FROM venc WHERE fin >= ${lit(hoy)} AND fin <= ${lit(h12)} GROUP BY 1 ORDER BY 1`);
  el.innerHTML = '<div class="pn-vc"></div><div class="pn-vl"></div>';
  columnas(el.querySelector('.pn-vc'), meses.map((r) => ({ ...r, etiqueta: mesTxt(r.k) })), { f: 'eur' });
  const top = await sql(`SELECT id, titulo, org, importe, fin, adjudicatario FROM venc WHERE fin >= ${lit(hoy)} AND fin <= ${lit(h12)} ORDER BY importe DESC NULLS LAST LIMIT 6`);
  el.querySelector('.pn-vl').innerHTML = top.map((t) => `<div class="trow" data-tender="${esc(t.id)}" data-o="${t.org}"><div class="tt">${esc(t.titulo)}</div><div class="tm"><span>${esc(g.names[t.org] || '')}</span><b>${fmt(t.importe, 'eur')}</b><span class="plazo">vence ${fecha(t.fin)}</span>${t.adjudicatario ? `<span>hoy: ${esc(t.adjudicatario.slice(0, 40))}</span>` : ''}</div></div>`).join('');
  el.querySelector('.pn-vl').onclick = (e) => { const t = e.target.closest('[data-tender]'); if (t) a.showTender(t.dataset.tender, +t.dataset.o); };
}

// ------------------------------------------------ comparativa europea (TED en directo)
function europa(el, filas) {
  const d = filas.filter((r) => r.v != null).sort((x, y) => y.v - x.v);
  if (!d.length) { el.innerHTML = '<div class="bi-vacio">TED no responde ahora.</div>'; return; }
  const max = d[0].v;
  el.innerHTML = d.map((r) => `<div class="pn-eu ${r.k === 'ESP' ? 'es' : ''}"><span>${PAIS[r.k] || r.k}</span><i style="width:${(100 * r.v) / max}%"></i><b>${num(r.v)}</b></div>`).join('') +
    `<div class="bi-ks">España publica en TED ${num(d.find((r) => r.k === 'ESP')?.v || 0)} anuncios de licitación al año. Incluye solo los contratos sujetos a publicidad europea.</div>`;
}
