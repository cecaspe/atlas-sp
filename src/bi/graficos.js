// Gráficas del cuadro de mando (D3). Estilo sobrio: marcas finas, rejilla tenue, un solo eje,
// etiquetas directas selectivas y ayuda flotante en cada marca. Paleta validada (azul / naranja).
import * as d3 from 'd3';
import { esc, num } from '../util.js';

export const SERIE = ['#2a78d6', '#eb6834', '#1baf7a'];
export const MAGNITUD = '#2a78d6';

export function fmt(v, f) {
  if (v == null || Number.isNaN(v)) return '—';
  if (f === 'eur') {
    const a = Math.abs(v);
    if (a >= 1e9) return (v / 1e9).toLocaleString('es-ES', { maximumFractionDigits: 2 }) + ' mil M€';
    if (a >= 1e6) return (v / 1e6).toLocaleString('es-ES', { maximumFractionDigits: a >= 1e8 ? 0 : 1 }) + ' M€';
    if (a >= 1e3) return (v / 1e3).toLocaleString('es-ES', { maximumFractionDigits: 0 }) + ' k€';
    return v.toLocaleString('es-ES', { maximumFractionDigits: 0 }) + ' €';
  }
  if (f === 'pct') return (v * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' %';
  if (f === 'dec') return v.toLocaleString('es-ES', { maximumFractionDigits: 1 });
  return num(Math.round(v));
}
const eje = (f) => (v) => (f === 'pct' ? Math.round(v * 100) + ' %' : f === 'eur' ? fmt(v, 'eur').replace(' mil M€', ' mM€') : d3.format('~s')(v).replace('G', 'mM'));

let tip;
function tooltip() {
  if (!tip) { tip = document.createElement('div'); tip.className = 'bi-tip'; document.body.appendChild(tip); }
  return tip;
}
export function muestraTip(e, html) {
  const t = tooltip();
  t.innerHTML = html;
  t.style.display = 'block';
  const x = Math.min(e.clientX + 14, innerWidth - t.offsetWidth - 10);
  t.style.transform = `translate(${x}px, ${e.clientY + 14}px)`;
}
export const ocultaTip = () => tip && (tip.style.display = 'none');

// Barras horizontales (categorías) — una serie, un tono
export function barras(el, filas, { f, onClick, max = 14 } = {}) {
  const d = filas.filter((r) => r.v != null).slice(0, max);
  if (!d.length) return vacio(el);
  if (!el) return;
  const W = el.clientWidth || 420, lw = Math.min(190, W * 0.42), rh = 24, H = d.length * rh + 6;
  const x = d3.scaleLinear().domain([0, d3.max(d, (r) => r.v) || 1]).range([0, W - lw - 70]);
  const svg = d3.select(el).html('').append('svg').attr('width', W).attr('height', H).attr('class', 'bi-svg');
  const g = svg.selectAll('g').data(d).join('g').attr('transform', (r, i) => `translate(0,${i * rh})`)
    .style('cursor', onClick ? 'pointer' : 'default')
    .on('mousemove', (e, r) => muestraTip(e, `<b>${esc(r.etiqueta)}</b><br>${fmt(r.v, f)}${r.n != null ? `<br><span>${num(r.n)} registros</span>` : ''}`))
    .on('mouseleave', ocultaTip).on('click', (e, r) => onClick?.(r));
  g.append('rect').attr('x', 0).attr('y', 0).attr('width', W).attr('height', rh).attr('fill', 'transparent');
  g.append('text').attr('x', lw - 8).attr('y', rh / 2 + 4).attr('text-anchor', 'end').attr('class', 'bi-lbl')
    .text((r) => { const c = Math.floor(lw / (r.etiqueta === r.etiqueta.toUpperCase() ? 7.6 : 6.4)); return r.etiqueta.length > c ? r.etiqueta.slice(0, c - 1) + '…' : r.etiqueta; });
  g.append('rect').attr('x', lw).attr('y', 5).attr('height', rh - 10).attr('rx', 3).attr('fill', MAGNITUD)
    .attr('width', 0).transition().duration(600).attr('width', (r) => Math.max(2, x(r.v)));
  g.append('text').attr('x', (r) => lw + Math.max(2, x(r.v)) + 6).attr('y', rh / 2 + 4).attr('class', 'bi-val').text((r) => fmt(r.v, f));
}

// Columnas (distribuciones ordenadas: ofertas, tramos de baja)
export function columnas(el, filas, { f, nombreN = 'lotes' } = {}) {
  const d = filas.filter((r) => r.v != null);
  if (!d.length) return vacio(el);
  if (!el) return;
  const W = el.clientWidth || 420, H = 190, m = { t: 16, r: 8, b: 30, l: 8 };
  const x = d3.scaleBand().domain(d.map((r) => r.etiqueta)).range([m.l, W - m.r]).padding(0.18);
  const y = d3.scaleLinear().domain([0, d3.max(d, (r) => r.v) || 1]).range([H - m.b, m.t]);
  const svg = d3.select(el).html('').append('svg').attr('width', W).attr('height', H).attr('class', 'bi-svg');
  svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', H - m.b).attr('y2', H - m.b).attr('class', 'bi-base');
  const g = svg.selectAll('g.c').data(d).join('g').attr('class', 'c')
    .on('mousemove', (e, r) => muestraTip(e, `<b>${esc(r.etiqueta)}</b><br>${fmt(r.v, f)} ${f === 'num' ? nombreN : ''}`)).on('mouseleave', ocultaTip);
  g.append('rect').attr('x', (r) => x(r.etiqueta)).attr('width', x.bandwidth()).attr('y', H - m.b).attr('height', 0).attr('rx', 3).attr('fill', MAGNITUD)
    .transition().duration(600).attr('y', (r) => y(r.v)).attr('height', (r) => H - m.b - y(r.v));
  g.append('text').attr('x', (r) => x(r.etiqueta) + x.bandwidth() / 2).attr('y', H - 12).attr('text-anchor', 'middle').attr('class', 'bi-ax').text((r) => r.etiqueta);
  const maxv = d3.max(d, (r) => r.v);
  g.filter((r) => r.v === maxv).append('text').attr('x', (r) => x(r.etiqueta) + x.bandwidth() / 2).attr('y', (r) => y(r.v) - 4).attr('text-anchor', 'middle').attr('class', 'bi-val').text((r) => fmt(r.v, f));
}

// Líneas por mes. series: [{ nombre, filas: [{k, etiqueta, v}] }] — misma unidad, un solo eje
export function lineas(el, series, { f } = {}) {
  const meses = [...new Set(series.flatMap((s) => s.filas.map((r) => r.k)))].sort();
  if (!meses.length) return vacio(el);
  const lab = new Map(series.flatMap((s) => s.filas.map((r) => [r.k, r.etiqueta])));
  // el mes en curso está incompleto: se marca con asterisco y trazo discontinuo
  const mesActual = new Date().toISOString().slice(0, 7);
  const parcial = meses.at(-1) === mesActual;
  if (parcial) lab.set(mesActual, lab.get(mesActual) + '*');
  if (!el) return;
  const W = el.clientWidth || 520, H = 220, m = { t: 14, r: 14, b: 26, l: 52 };
  const x = d3.scalePoint().domain(meses).range([m.l, W - m.r]).padding(0.3);
  const ymax = d3.max(series.flatMap((s) => s.filas.map((r) => r.v || 0))) || 1;
  const y = d3.scaleLinear().domain([0, ymax]).nice().range([H - m.b, m.t]);
  const svg = d3.select(el).html('').append('svg').attr('width', W).attr('height', H).attr('class', 'bi-svg');
  svg.append('g').selectAll('line').data(y.ticks(4)).join('line').attr('class', 'bi-grid').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y).attr('y2', y);
  svg.append('g').selectAll('text').data(y.ticks(4)).join('text').attr('class', 'bi-ax').attr('x', m.l - 6).attr('y', (v) => y(v) + 3).attr('text-anchor', 'end').text(eje(f));
  const paso = Math.ceil(meses.length / Math.max(1, Math.floor((W - 70) / 52)));
  svg.append('g').selectAll('text').data(meses.filter((k, i) => i % paso === 0)).join('text').attr('class', 'bi-ax').attr('x', x).attr('y', H - 8).attr('text-anchor', 'middle').text((k) => lab.get(k));
  series.forEach((s, i) => {
    const pts = meses.map((k) => [k, s.filas.find((r) => r.k === k)?.v ?? 0]);
    const linea = d3.line().x((d) => x(d[0])).y((d) => y(d[1])).curve(d3.curveMonotoneX);
    const p = svg.append('path').datum(parcial ? pts.slice(0, -1) : pts).attr('fill', 'none').attr('stroke', SERIE[i]).attr('stroke-width', 2).attr('d', linea);
    const L = p.node().getTotalLength();
    p.attr('stroke-dasharray', L).attr('stroke-dashoffset', L).transition().duration(900).attr('stroke-dashoffset', 0);
    if (parcial && pts.length > 1) svg.append('path').datum(pts.slice(-2)).attr('fill', 'none').attr('stroke', SERIE[i]).attr('stroke-width', 2).attr('stroke-dasharray', '4 4').attr('opacity', 0.7).attr('d', linea);
    if (series.length > 1) {
      const u = pts.at(-1);
      svg.append('circle').attr('cx', x(u[0])).attr('cy', y(u[1])).attr('r', 4).attr('fill', SERIE[i]).attr('stroke', '#fff').attr('stroke-width', 2);
    }
  });
  // cursor vertical + ayuda con todas las series
  const cur = svg.append('line').attr('class', 'bi-cur').attr('y1', m.t).attr('y2', H - m.b).style('display', 'none');
  svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', H - m.t - m.b).attr('fill', 'transparent')
    .on('mousemove', (e) => {
      const [px] = d3.pointer(e);
      const k = meses.reduce((a, b) => (Math.abs(x(b) - px) < Math.abs(x(a) - px) ? b : a));
      cur.attr('x1', x(k)).attr('x2', x(k)).style('display', null);
      muestraTip(e, `<b>${esc(lab.get(k))}</b>` + series.map((s, i) => `<br><i style="background:${SERIE[i]}"></i>${esc(s.nombre)}: ${fmt(s.filas.find((r) => r.k === k)?.v ?? 0, f)}`).join(''));
    })
    .on('mouseleave', () => { cur.style('display', 'none'); ocultaTip(); });
  if (parcial) el.insertAdjacentHTML('beforeend', '<div class="bi-ks">* Mes en curso, todavía incompleto.</div>');
}

export function leyenda(series) {
  if (series.length < 2) return '';
  return `<div class="bi-ley">${series.map((s, i) => `<span><i style="background:${SERIE[i]}"></i>${esc(s.nombre)}</span>`).join('')}</div>`;
}

export function tabla(el, filas, { f, nombre = 'Valor', dimNombre = '' } = {}) {
  el.innerHTML = `<table class="bi-tab"><thead><tr><th>${esc(dimNombre)}</th><th>${esc(nombre)}</th><th>Registros</th></tr></thead><tbody>${filas.map((r) => `<tr><td>${esc(r.etiqueta)}</td><td>${fmt(r.v, f)}</td><td>${r.n != null ? num(r.n) : ''}</td></tr>`).join('')}</tbody></table>`;
}

export function vacio(el, txt = 'Sin datos para estos filtros.') { if (el) el.innerHTML = `<div class="bi-vacio">${esc(txt)}</div>`; }

// Barras de progreso de ejecución (pagado / planificado)
export function ejecucion(el, filas, { onClick } = {}) {
  el.innerHTML = filas.map((r) => `<div class="bi-ej" title="${esc(r.titulo)}">
      <div class="bi-ej-h"><span>${esc(r.etiqueta)}</span><b>${fmt(r.tasa, 'pct')}</b></div>
      <div class="bi-ej-bar"><i style="width:${Math.min(100, r.tasa * 100).toFixed(1)}%"></i></div>
      <div class="bi-ej-m">${fmt(r.pagado, 'eur')} pagados de ${fmt(r.plan, 'eur')}</div></div>`).join('');
}
