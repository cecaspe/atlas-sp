// Selector único de visualización: lo que estás viendo (un organismo, una búsqueda por competencias o los entes
// de un territorio) se puede ver siempre de tres formas, intercambiables con un clic:
//   dep  · esquema de dependencias (o esquema por administración para un conjunto)
//   u3d  · universo 3D
//   terr · mapa territorial
import { esc, num } from './util.js';
import { contextoCorto, caDe } from './contexto.js';

const ICO = {
  dep: '<svg viewBox="0 0 20 20"><circle cx="10" cy="4" r="2.2"/><circle cx="4" cy="16" r="2.2"/><circle cx="10" cy="16" r="2.2"/><circle cx="16" cy="16" r="2.2"/><path d="M10 6.2v4M4 13.8V11h12v2.8M10 11v2.8"/></svg>',
  u3d: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7"/><ellipse cx="10" cy="10" rx="7" ry="2.8"/><circle cx="14.5" cy="6" r="1.3"/><circle cx="6" cy="13" r="1"/></svg>',
  terr: '<svg viewBox="0 0 20 20"><path d="M3 5l4.5-2 5 2L17 3v12l-4.5 2-5-2L3 17z"/><path d="M7.5 3v12M12.5 5v12"/></svg>',
};
export const NOMBRE = { dep: 'Esquema de dependencias', u3d: 'Universo 3D', terr: 'Mapa territorial' };

// ¿tiene sentido situar el organismo en el mapa? (los del Estado sin sede territorial, no)
export const tieneTerritorio = (g, meta, i) => !!(g.geo?.[i] || caDe(g, meta, i));

// tres botones para cualquier ficha o tarjeta: «Ver en: Dependencias · Universo 3D · Mapa territorial»
export function botonesVista(g, meta, i, { actual = '' } = {}) {
  const terr = tieneTerritorio(g, meta, i);
  return `<div class="vmini"><span>Ver en</span>
    <button data-vista="dep" class="${actual === 'dep' ? 'on' : ''}" title="${NOMBRE.dep}">${ICO.dep}Dependencias</button>
    <button data-vista="u3d" class="${actual === 'u3d' ? 'on' : ''}" title="${NOMBRE.u3d}">${ICO.u3d}Universo 3D</button>
    <button data-vista="terr" class="${actual === 'terr' ? 'on' : ''}" ${terr ? '' : 'disabled title="Ámbito estatal: no tiene un territorio concreto"'} ${terr ? `title="${NOMBRE.terr}"` : ''}>${ICO.terr}Territorio</button></div>`;
}

// barra flotante común a «Mapa institucional» y «Territorio»
export function pintaVisor(el, { g, meta, ctx, modo }) {
  const conj = ctx && ctx.t !== 'nodo';
  const depNombre = conj ? 'Esquema por administración' : NOMBRE.dep;
  const dis = {
    dep: !ctx ? 'Elige un organismo o haz una búsqueda por competencias' : '',
    terr: ctx?.t === 'nodo' && !tieneTerritorio(g, meta, ctx.i) ? 'Ámbito estatal: no tiene un territorio concreto' : '',
  };
  let etiqueta = '';
  if (ctx?.t === 'nodo') {
    const c = contextoCorto(g, meta, ctx.i, 1);
    etiqueta = `<b>${esc(g.names[ctx.i])}</b>${c ? `<small>${esc(c)}</small>` : ''}`;
  } else if (ctx) etiqueta = `<b>${ctx.terr ? `Entes de ${esc(ctx.q)}` : `«${esc(ctx.q)}»`}</b><small>${num((ctx.idxs || ctx.base).length)} organismos</small>`;
  else etiqueta = '<b>Vista general</b><small>todo el sector público</small>';
  el.innerHTML = `<button class="vback" data-m="atras" title="Volver a lo anterior (también con el botón Atrás del navegador)">←</button>
    <div class="vseg">${['dep', 'u3d', 'terr'].map((m) => `<button data-m="${m}" class="${m === modo ? 'on' : ''}" ${dis[m] ? `disabled title="${esc(dis[m])}"` : `title="${m === 'dep' ? depNombre : NOMBRE[m]}"`}>${ICO[m]}<span>${m === 'dep' ? (conj ? 'Esquema' : 'Dependencias') : m === 'u3d' ? 'Universo 3D' : 'Territorio'}</span></button>`).join('')}</div>
    <div class="vctx">${etiqueta}</div>${ctx ? '<button class="vx" data-m="quitar" title="Quitar y volver a la vista general (Esc)">✕</button>' : ''}`;
}
