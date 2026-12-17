// «Clientes»: perfil de cada cliente (cuestionario de condiciones que limitan a qué ayudas puede optar + intereses)
// y búsqueda automática de las subvenciones que le aplican en la BDNS, en directo.
// Los intereses se amplían sobre la marcha con el mapa semántico (sin crear familias de keywords).
// Las búsquedas que se añaden a un cliente se guardan en el seguimiento con su `cliente` y avisan de novedades.
import { bdns } from '../data/provider.js';
import { esc, num, eur, fecha, estadoConv, normalize, toast, descargarCSV, titulo, debounce } from '../util.js';
import { tarjetaConv, pintaDetalle, corto } from '../subvenciones/subv.js';
import { semantica, clave, frase } from '../servicios/modelo.js';
import { cartera } from '../cartera/cartera.js';
import { fichaOportunidad, marca } from '../informe/ficha.js';
import { pintaOtras } from './otras.js';

const K = 'atlas.clientes.v1';
const escuchas = new Set();
const lee = () => { try { return JSON.parse(localStorage.getItem(K)) || []; } catch { return []; } };
const hoy = () => new Date().toISOString().slice(0, 10);
const dmy = (iso) => iso.split('-').reverse().join('/');
const diaSig = (iso) => new Date(Date.parse(iso) + 864e5).toISOString().slice(0, 10);
const haceDias = (d) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);

export const clientes = {
  lista: lee,
  get: (id) => lee().find((c) => c.id === id),
  guarda(c) {
    const l = lee();
    const k = l.findIndex((x) => x.id === c.id);
    if (k >= 0) l[k] = c; else l.push(c);
    localStorage.setItem(K, JSON.stringify(l));
    escuchas.forEach((f) => f());
  },
  quita(id) {
    localStorage.setItem(K, JSON.stringify(lee().filter((c) => c.id !== id)));
    for (const b of cartera.busquedas().filter((b) => b.cliente === id)) cartera.quitaBusqueda(b.id);
    escuchas.forEach((f) => f());
  },
  onCambio: (f) => escuchas.add(f),
};

// ---------------------------------------------------------------- cuestionario: condiciones que limitan
// tipo de entidad → tipos de beneficiario de la BDNS (3 pyme/autónomo · 4 gran empresa · 2 jurídica sin actividad
// económica · 1 persona física sin actividad · 5 sin información específica, que siempre se admite)
export const TIPOS = {
  autonomo: { n: 'Autónomo/a', ben: [3] },
  micro: { n: 'Microempresa (menos de 10 personas)', ben: [3] },
  pequena: { n: 'Pequeña empresa (menos de 50)', ben: [3] },
  mediana: { n: 'Mediana empresa (menos de 250)', ben: [3] },
  grande: { n: 'Gran empresa', ben: [4] },
  esal: { n: 'Asociación, fundación u ONG', ben: [2] },
  publica: { n: 'Entidad pública (ayuntamiento, consorcio…)', ben: [2] },
  particular: { n: 'Persona física sin actividad económica', ben: [1] },
};
const BEN_RE = { 3: /pyme/, 4: /gran empresa/, 2: /juridicas que no/, 1: /fisicas que no/, 5: /sin informacion/ };
const BEN_TXT = { 3: 'Pymes y autónomos', 4: 'Gran empresa', 2: 'Entidades sin actividad económica', 1: 'Particulares' };
export const INSTR = { 1: 'Subvención a fondo perdido', 2: 'Préstamo', 4: 'Garantía', 5: 'Ventaja fiscal', 6: 'Financiación de riesgo', 7: 'Otros instrumentos' };
const INSTR_RE = { 1: /subvencion/, 2: /prestamo/, 4: /garantia/, 5: /ventaja fiscal/, 6: /riesgo/, 7: /otros/ };
// secciones de actividad de la BDNS → divisiones CNAE que abarcan (los sectores del detalle vienen como «84.1»)
const SECTORES = {
  1: [1, 3], 19: [5, 9], 35: [10, 33], 152: [35, 35], 158: [36, 39], 169: [41, 43], 184: [45, 47], 205: [49, 53], 228: [55, 56],
  240: [58, 60], 251: [61, 63], 263: [64, 66], 277: [68, 68], 282: [69, 75], 306: [77, 82], 331: [84, 84], 336: [85, 85],
  344: [86, 88], 357: [90, 93], 372: [94, 96], 388: [97, 98], 394: [99, 99],
};
export const MINIMIS = { no: 'Lejos del límite', si: 'Cerca o por encima del límite (300.000 € en 3 años)', nose: 'No lo sé' };

// catálogos oficiales de la BDNS (regiones con su código NUTS, sectores)
let CAT = null;
export function catalogos() {
  return (CAT ??= Promise.all([bdns.catalogo('regiones'), bdns.catalogo('actividades')]).then(([reg, act]) => {
    const es = reg.find((r) => r.descripcion.startsWith('ES '));
    const ccaa = [], prov = {}, nodo = {};
    const cod = (d) => d.split(' - ')[0].trim();
    const nom = (d) => titulo(d.replace(/^[A-Z0-9]+ - /, ''));
    nodo[es.id] = { id: es.id, cod: 'ES', n: 'España' };
    for (const n1 of es.children || []) {
      nodo[n1.id] = { id: n1.id, cod: cod(n1.descripcion), n: nom(n1.descripcion) };
      for (const n2 of n1.children || []) {
        ccaa.push({ id: n2.id, cod: cod(n2.descripcion), n: nom(n2.descripcion), padre: n1.id });
        nodo[n2.id] = { id: n2.id, cod: cod(n2.descripcion), n: nom(n2.descripcion), padre: n1.id };
        prov[n2.id] = (n2.children || []).map((p) => ({ id: p.id, cod: cod(p.descripcion), n: nom(p.descripcion) }));
        for (const p of prov[n2.id]) nodo[p.id] = { ...p, padre: n2.id };
      }
    }
    ccaa.sort((a, b) => a.n.localeCompare(b.n));
    return { es: es.id, ccaa, prov, nodo, act: act.map((a) => ({ id: a.id, n: titulo(a.descripcion) })) };
  }).catch((e) => { CAT = null; throw e; }));
}

// ---------------------------------------------------------------- intereses: ampliación semántica al vuelo
// Se calcula en el momento con los títulos reales de la BDNS: términos que acompañan al interés en convocatorias de
// órganos distintos (así una serie repetida de un mismo órgano no domina). Suben los que el mapa semántico también
// asocia al interés. No se guarda ningún mapa: solo los términos que el usuario acepta.
const VACIAS = new Set(('a al de del la las el los y e en para por con sin o u un una unos unas su sus que se lo le les como mas año ano anualidad ejercicio '
  + 'bases reguladoras convocatoria convocatorias extracto resolucion orden acuerdo decreto subvencion subvenciones subv ayuda ayudas concesion destinadas destinados destinada destinado dirigidas '
  + 'regimen concurrencia competitiva publica publicas publico linea lineas programa aprueban aprueba establecen establece municipio municipal municipales ayuntamiento ayto excmo diputacion provincial termino real '
  + 'proyectos proyecto actuaciones fomento apoyo realizacion convoca convocan modificacion entidades personas convenio colaboracion directa nominativa entre materia prevista asociacion consejeria agencia provincia '
  + 'mejora mejorar segun articulo ley bis enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre reg camara fondos fondo gestion sector empresas empresarios promocion impulso '
  + 'universidad vicerrectora plan obras especie fundacion federacion club sociedad cofradia actividades actividad realizar desarrollar financiar financiacion favor marco gastos gasto durante san general segunda primera '
  + 'servicios locales local habitantes presidencia funcionamiento activo ambito union europea nextgenerationeu entidad sobre todo toda todos todas este esta otros otras nuevo nueva dentro mediante cargo '
  + 'galicia castilla leon andalucia madrid cataluna valencia valenciana canarias aragon murcia extremadura asturias cantabria navarra rioja baleares balears pais vasco mancha ceuta melilla espana').split(' '));
const relCache = new Map();
async function coocurrencias(t) {
  const k = frase(t);
  if (!relCache.has(k)) relCache.set(k, bdns.convocatorias({ descripcion: t, descripcionTipoBusqueda: 1, pageSize: 200, page: 0 }).then((r) => {
    const tw = new Set(k.split(' '));
    const orgs = new Map(), forma = new Map();
    for (const x of r.content || []) {
      const org = x.nivel3 || x.nivel2;
      const orig = String(x.descripcion || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      const w = [];
      for (const o of orig) { const nn = normalize(o); if (nn.length > 2 && !VACIAS.has(nn) && !/^\d+$/.test(nn)) { w.push(nn); if (!forma.has(nn)) forma.set(nn, o); } else w.push(null); }
      const vistos = new Set();
      for (let i = 0; i < w.length; i++) {
        if (!w[i]) continue;
        for (const g of [w[i], w[i + 1] ? `${w[i]} ${w[i + 1]}` : null]) {
          if (!g || vistos.has(g) || g.split(' ').some((y) => tw.has(y))) continue;
          vistos.add(g);
          (orgs.get(g) || orgs.set(g, new Set()).get(g)).add(org);
        }
      }
    }
    return { n: (r.content || []).length, l: [...orgs].map(([g, o]) => ({ g, n: o.size, t: g.split(' ').map((y) => forma.get(y) || y).join(' ') })) };
  }).catch((e) => { relCache.delete(k); throw e; }));
  return relCache.get(k);
}

export async function relacionados(terms, ya = [], n = 10) {
  const S = await semantica();
  const T = S.terminos;
  const tienen = new Set([...terms, ...ya].map(frase));
  const cand = new Map();
  for (const t of terms.slice(-4)) {
    let co;
    try { co = await coocurrencias(t); } catch { continue; }
    const min = co.n >= 60 ? 3 : 2;
    const relSem = new Set((T[clave(t)]?.rel || []).map(([r]) => r));
    for (const c of co.l) {
      if (c.n < min || tienen.has(c.g)) continue;
      const sc = c.n + (relSem.has(c.g) ? 4 : 0) + ((T[c.g]?.df || 0) >= 30 ? 2 : 0) + (c.g.includes(' ') ? 1 : 0);
      const prev = cand.get(c.g);
      cand.set(c.g, { t: c.t, g: c.g, sc: (prev?.sc || 0) + sc });
    }
  }
  // si un bigrama está, sobra la palabra suelta con menos peso
  const l = [...cand.values()].sort((a, b) => b.sc - a.sc);
  const big = l.filter((x) => x.g.includes(' '));
  return l.filter((x) => x.g.includes(' ') || !big.some((b) => b.g.split(' ').includes(x.g) && b.sc >= x.sc - 3)).slice(0, n).map((x) => x.t);
}

// términos que se envían a la BDNS: primero los del cliente, luego los aceptados, los más específicos antes
async function terminosBusqueda(cli, max = 8) {
  const S = await semantica();
  const df = (t) => S.terminos[clave(t)]?.df || 99999;
  const propios = (cli.intereses || []).filter((t) => t.trim().length > 1);
  const extra = (cli.ampliados || []).filter((t) => !propios.some((p) => frase(p) === frase(t))).sort((a, b) => df(a) - df(b));
  return [...new Set([...propios, ...extra])].slice(0, max);
}

// ---------------------------------------------------------------- motor de encaje
async function regionesDe(cli) {
  const C = await catalogos();
  const ca = C.nodo[cli.ca];
  if (!ca) return { ids: [C.es], cods: new Set(['ES']) };
  const provs = cli.prov ? [C.nodo[cli.prov]].filter(Boolean) : C.prov[cli.ca] || [];
  const ids = [C.es, ca.padre, ca.id, ...provs.map((p) => p.id)].filter(Boolean);
  return { ids, cods: new Set(ids.map((i) => C.nodo[i]?.cod).filter(Boolean)), provs: new Set(provs.map((p) => p.cod)) };
}

export function parametrosBase(cli, R) {
  const ben = [...new Set([...(TIPOS[cli.tipo]?.ben || []), 5])];
  return { tiposBeneficiario: ben.join(','), regiones: R.ids.join(','), instrumentos: (cli.instr?.length ? cli.instr : [1]).join(',') };
}

// ¿le aplica esta convocatoria? → { ok, motivos, avisos, descarte, score }
export function evalua(cli, x, c, R, terms) {
  const motivos = [], avisos = [];
  const no = (d) => ({ ok: false, descarte: d });
  const e = estadoConv(c);
  if (/nominativ/i.test(x.descripcion)) return no('Subvención nominativa');
  // concesión directa a un beneficiario concreto (convenios, «subvención al Ayuntamiento de…»): no admite solicitudes de terceros
  const tc = c.tipoConvocatoria || '';
  if (/^Concesi.n directa/i.test(tc) && (/instrumental/i.test(tc) || /convenio|a favor de|subvenci.n (directa )?(al|a la|a los|a las) /i.test(x.descripcion)))
    return no('Concesión directa a un beneficiario concreto');
  if (e.abierta === false && !e.proxima) return no(e.txt);
  // beneficiarios
  const bens = (c.tiposBeneficiarios || []).map((b) => normalize(b.descripcion));
  const admite = [...(TIPOS[cli.tipo]?.ben || []), 5];
  if (bens.length && !bens.some((b) => admite.some((id) => BEN_RE[id].test(b)))) return no('No admite a este tipo de beneficiario');
  const bTipo = TIPOS[cli.tipo]?.ben?.[0];
  if (bens.some((b) => BEN_RE[bTipo]?.test(b))) motivos.push(BEN_TXT[bTipo]);
  // territorio
  const cods = (c.regiones || []).map((r) => r.descripcion.split(' - ')[0].trim());
  if (cods.length) {
    const vale = cods.filter((k) => R.cods.has(k));
    if (!vale.length) return no('Fuera de su territorio');
    const mas = vale.sort((a, b) => b.length - a.length)[0];
    motivos.push(mas === 'ES' ? 'Ámbito nacional' : titulo((c.regiones.find((r) => r.descripcion.startsWith(mas + ' ')) || {}).descripcion?.replace(/^[A-Z0-9]+ - /, '') || mas));
    if (mas.length === 5 && !cli.prov) avisos.push('Solo para una provincia: comprueba que es la suya');
  }
  // instrumento
  const ins = (c.instrumentos || []).map((i) => normalize(i.descripcion));
  const acepta = cli.instr?.length ? cli.instr : [1];
  if (ins.length && !ins.some((i) => acepta.some((id) => INSTR_RE[id].test(i)))) return no('Instrumento que no acepta (' + corto(c.instrumentos[0].descripcion) + ')');
  // sector de actividad
  const rango = SECTORES[cli.sector];
  if (rango && (c.sectores || []).length) {
    const divs = c.sectores.map((s) => parseInt(String(s.codigo || '').split('.')[0], 10)).filter((d) => !Number.isNaN(d));
    if (divs.length && !divs.some((d) => d >= rango[0] && d <= rango[1])) return no('Sector de actividad no incluido');
    if (divs.length && divs.length < 40) motivos.push('Su sector');
  }
  // presupuesto mínimo
  if (cli.minPres && c.presupuestoTotal && c.presupuestoTotal < +cli.minPres) return no(`Presupuesto inferior a ${eur(+cli.minPres)}`);
  // régimen de minimis
  if (/minimis/i.test(c.reglamento?.descripcion || '')) {
    if (cli.minimis === 'si') return no('De minimis: el cliente está cerca del límite');
    avisos.push(cli.minimis === 'nose' ? 'De minimis: comprueba las ayudas recibidas en 3 años' : 'Régimen de minimis');
  }
  if (e.abierta === null) avisos.push('Plazo según bases: compruébalo');
  if (e.nota && e.cls === 'est-EV' && e.abierta) avisos.push('Abierta según BDNS sin fecha de fin');
  // intereses
  const t = normalize(x.descripcion);
  const enc = terms.filter((k) => frase(k).split(' ').every((w) => t.includes(w)));
  for (const k of enc.slice(0, 3)) motivos.push(`«${k}»`);
  const fin = c.fechaFinSolicitud ? Math.max(0, (Date.parse(c.fechaFinSolicitud) - Date.now()) / 864e5) : 120;
  const score = enc.length * 4 + (cods.some((k) => k.length >= 4) ? 2 : 0) + (bens.some((b) => BEN_RE[bTipo]?.test(b)) ? 2 : 0) + (fin < 30 ? 1 : 0);
  return { ok: true, motivos, avisos, score, e, interes: enc.length > 0 };
}

// encaje de una convocatoria concreta (ya con su detalle) con un cliente
export async function encajeDe(cli, c) {
  const R = await regionesDe(cli);
  return evalua(cli, { descripcion: c.descripcion || '', numeroConvocatoria: c.codigoBDNS }, c, R, await terminosBusqueda(cli));
}

// recorre la BDNS con las condiciones del cliente; onItem se llama con cada convocatoria evaluada
export async function encaje(cli, { desde, onItem = () => {}, onProg = () => {}, vivo = () => true, prioridad = 'alta' } = {}) {
  const R = await regionesDe(cli);
  const base = { ...parametrosBase(cli, R), fechaDesde: dmy(desde || haceDias(365)) };
  const terms = await terminosBusqueda(cli);
  const vistos = new Map();
  const consultas = [...terms.map((t) => ({ descripcion: t, descripcionTipoBusqueda: 1, pageSize: desde ? 40 : 50, page: 0 })),
    ...(desde ? [0] : [0, 1, 2, 3]).map((page) => ({ pageSize: 50, page, general: true }))];
  let total = 0;
  for (const q of consultas) {
    const { general, ...qq } = q;
    const r = await bdns.convocatorias({ ...base, ...qq }, { prioridad }).catch(() => ({ content: [] }));
    if (!vivo()) return null;
    total += r.totalElements || 0;
    for (const x of r.content || []) if (!vistos.has(x.numeroConvocatoria)) vistos.set(x.numeroConvocatoria, x);
    onProg({ fase: 'buscar', n: vistos.size, hechas: consultas.indexOf(q) + 1, de: consultas.length });
    if (general && r.last) break;
  }
  const res = [];
  let hechas = 0;
  await Promise.all([...vistos.values()].map((x) => bdns.detalle(x.numeroConvocatoria, { prioridad }).then((c) => {
    const ev = evalua(cli, x, c, R, terms);
    res.push({ x, c, ...ev });
    if (vivo()) onItem({ x, c, ...ev });
  }).catch(() => {}).finally(() => { hechas++; if (vivo()) onProg({ fase: 'detalle', hechas, de: vistos.size }); })));
  return { res, terms, total, revisadas: vistos.size };
}

// novedades del perfil desde una fecha: convocatorias registradas después que le aplican
export async function novedadesCliente(cli, desde) {
  const r = await encaje(cli, { desde: diaSig(desde), prioridad: 'baja' });
  const ok = (r?.res || []).filter((x) => x.ok).sort((a, b) => b.score - a.score);
  return { nuevas: ok.length, ultimas: ok.slice(0, 3).map(({ x }) => ({ t: x.descripcion, conv: x.numeroConvocatoria, s: titulo(x.nivel3 || x.nivel2) })) };
}

// ---------------------------------------------------------------- «Añadir a un cliente» (Subvenciones y Licitaciones)
export function menuClientes(boton, { nombre, onElegir }) {
  document.querySelector('.climenu')?.remove();
  const l = clientes.lista();
  const m = document.createElement('div');
  m.className = 'climenu';
  m.innerHTML = `<div class="hint small">Añadir esta búsqueda al seguimiento de:</div>${l.map((c) => `<button data-cli="${c.id}"><b>${esc(c.nombre)}</b><small>${esc(TIPOS[c.tipo]?.n || '')}</small></button>`).join('') || '<div class="hint small">Aún no tienes clientes.</div>'}
    <button data-cli="__nuevo" class="nuevo">+ Crear un cliente nuevo</button>`;
  document.body.appendChild(m);
  const r = boton.getBoundingClientRect();
  m.style.top = `${r.bottom + 6}px`;
  m.style.left = `${Math.max(8, Math.min(innerWidth - 300, r.right - 290))}px`;
  const fuera = (e) => { if (!m.contains(e.target) && e.target !== boton) { m.remove(); document.removeEventListener('mousedown', fuera); } };
  setTimeout(() => document.addEventListener('mousedown', fuera));
  m.onclick = (e) => {
    const b = e.target.closest('[data-cli]');
    if (!b) return;
    m.remove();
    document.removeEventListener('mousedown', fuera);
    if (b.dataset.cli === '__nuevo') return window.atlas?.actions.openEspacio('clientes', '__nuevo');
    const c = clientes.get(b.dataset.cli);
    const n = prompt(`Nombre de la búsqueda para ${c.nombre}`, nombre);
    if (n && n.trim()) onElegir(c, n.trim());
  };
}

// ---------------------------------------------------------------- vista
export class VistaClientes {
  constructor(el, { graph, bdnsMap, actions, cartera: vCartera }) {
    this.el = el;
    this.g = graph;
    this.bdnsMap = bdnsMap;
    this.a = actions;
    this.vc = vCartera;
    this.sel = null;
    this.res = new Map(); // id cliente → resultado del encaje (se conserva al cambiar de pestaña)
    this.filtro = 'todas';
    el.addEventListener('click', (e) => this.#click(e));
    el.addEventListener('input', (e) => this.#input(e));
    el.addEventListener('change', (e) => this.#change(e));
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.name === 'interes') { e.preventDefault(); this.#addInteres(); } });
  }

  pinta() {
    const l = clientes.lista();
    if (this.sel === '__nuevo') { this.form = {}; this.sel = null; }
    else if (!this.form && !this.sel && l.length) this.sel = l[0].id;
    const nb = (c) => cartera.busquedas().filter((b) => b.cliente === c.id).length;
    this.el.innerHTML = `<div class="cliwrap">
      <aside class="clilist"><div class="kicker">Mis clientes</div><h2>Clientes</h2>
        <p class="sub">Crea el perfil de cada cliente con sus condiciones y sus intereses: verás al momento las subvenciones a las que puede optar y te avisaremos de las nuevas.</p>
        <button class="btn primary" data-c="nuevo" style="width:100%;margin:6px 0 12px">+ Nuevo cliente</button>
        <div class="cliitems">${l.map((c) => `<div class="cliitem ${c.id === this.sel && !this.form ? 'on' : ''}" data-cli="${c.id}"><b>${esc(c.nombre)}</b>
          <span>${esc(TIPOS[c.tipo]?.n || '')}${c.caNombre ? ' · ' + esc(c.caNombre) : ''}</span>
          <span class="clin">${this.res.get(c.id) ? `${num(this.res.get(c.id).ok.length)} ayudas que le aplican` : 'sin analizar'}${nb(c) ? ` · ${nb(c)} búsquedas` : ''}</span></div>`).join('') || '<div class="hint small">Aún no hay clientes.</div>'}</div>
        <details class="climarca"><summary>Tu marca en las fichas de oportunidad</summary>
          ${(() => { const m = marca.get(); return [['nombre', 'Nombre de la consultora'], ['lema', 'Lema o descripción'], ['web', 'Web'], ['correo', 'Correo'], ['tel', 'Teléfono']].map(([k, l]) => `<label>${l}<input data-marca="${k}" value="${esc(m[k] || '')}"></label>`).join('') + `<label>Color<input type="color" data-marca="color" value="${esc(m.color || '#1b4f9c')}"></label>`; })()}
        </details>
        <div class="srcline" style="padding:14px 0 0">Se guarda solo en este navegador. Los datos del cliente no se envían a ningún sitio: a la BDNS solo van los filtros de búsqueda.</div>
      </aside>
      <section class="climain"></section></div>`;
    if (this.form) this.#formulario(this.form);
    else if (this.sel && clientes.get(this.sel)) this.#ficha(clientes.get(this.sel));
    else this.el.querySelector('.climain').innerHTML = '<div class="cvacia" style="margin:40px">Crea tu primer cliente: responde a unas preguntas sobre sus condiciones y verás enseguida las subvenciones que le aplican.<br><button class="btn primary" data-c="nuevo" style="margin-top:12px">+ Nuevo cliente</button></div>';
  }

  // ---------------------------------------------------------------- cuestionario
  async #formulario(c) {
    const main = this.el.querySelector('.climain');
    main.innerHTML = '<div class="skeleton" style="margin:30px"></div>';
    let C;
    try { C = await catalogos(); } catch (e) { main.innerHTML = `<div class="note" style="margin:30px">No se pudieron cargar los catálogos de la BDNS (${esc(e.message)}). Vuelve a intentarlo en unos segundos.</div>`; return; }
    const nuevo = !c.id;
    const v = (k, d = '') => esc(c[k] ?? d);
    const op = (l, sel, vacio) => `${vacio ? `<option value="">${vacio}</option>` : ''}${l.map((x) => `<option value="${x.id}" ${String(x.id) === String(sel) ? 'selected' : ''}>${esc(x.n)}</option>`).join('')}`;
    const instr = c.instr || [1];
    this.intereses = [...(c.intereses || [])];
    this.ampliados = [...(c.ampliados || [])];
    main.innerHTML = `<form class="cliform" onsubmit="return false">
      <div class="kicker">${nuevo ? 'Nuevo cliente' : 'Editar perfil'}</div><h2>${nuevo ? 'Perfil del cliente' : esc(c.nombre)}</h2>
      <p class="sub">Las condiciones descartan las convocatorias a las que no puede presentarse; los intereses ordenan las que sí.</p>
      <fieldset><legend><i>1</i>Quién es</legend>
        <div class="grid2"><label>Nombre del cliente *<input name="nombre" value="${v('nombre')}" placeholder="Empresa, entidad o ayuntamiento" required></label>
          <label>NIF <small>opcional · para ver las ayudas que ya ha recibido</small><input name="nif" value="${v('nif')}" placeholder="B12345678"></label></div>
        <label>Tipo de entidad *</label>
        <div class="clitipos">${Object.entries(TIPOS).map(([k, t]) => `<label class="clitipo"><input type="radio" name="tipo" value="${k}" ${c.tipo === k ? 'checked' : ''}><span>${esc(t.n)}</span></label>`).join('')}</div>
      </fieldset>
      <fieldset><legend><i>2</i>Dónde está o desarrolla su actividad</legend>
        <div class="grid2"><label>Comunidad autónoma *<select name="ca">${op(C.ccaa, c.ca, 'Elige…')}</select></label>
          <label>Provincia <small>opcional · más preciso</small><select name="prov">${op(C.prov[c.ca] || [], c.prov, 'Toda la comunidad')}</select></label></div>
      </fieldset>
      <fieldset><legend><i>3</i>Condiciones que limitan</legend>
        <div class="grid2"><label>Sector de actividad <small>descarta ayudas de otros sectores</small><select name="sector">${op(C.act, c.sector, 'Cualquiera / no aplica')}</select></label>
          <label>Presupuesto mínimo de la convocatoria <small>€ · opcional</small><input name="minPres" type="number" min="0" step="1000" value="${v('minPres')}" placeholder="p. ej. 50000"></label></div>
        <label>Qué tipo de ayuda acepta</label>
        <div class="cliinstr">${Object.entries(INSTR).map(([k, n]) => `<label class="chk"><input type="checkbox" name="instr" value="${k}" ${instr.includes(+k) ? 'checked' : ''}> ${n}</label>`).join('')}</div>
        <div class="grid2"><label>Ayudas de minimis recibidas en los últimos 3 años<select name="minimis">${Object.entries(MINIMIS).map(([k, n]) => `<option value="${k}" ${(c.minimis || 'nose') === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
          <label>¿Está al corriente con Hacienda y la Seguridad Social?<select name="corriente"><option value="si" ${c.corriente !== 'no' ? 'selected' : ''}>Sí</option><option value="no" ${c.corriente === 'no' ? 'selected' : ''}>No / en trámite</option></select></label></div>
      </fieldset>
      <fieldset><legend><i>4</i>Intereses <small>qué quiere financiar · opcional</small></legend>
        <div class="cliint"><input name="interes" placeholder="Escribe un interés y pulsa Intro: digitalización, eficiencia energética, contratación…"><button type="button" class="btn" data-c="add-int">Añadir</button></div>
        <div class="clichips" data-k="int"></div>
        <div class="clisug"></div>
        <div class="hint small">Sin intereses verás todas las convocatorias abiertas a las que puede optar. Las sugerencias salen del mapa semántico de licitaciones y ayudas reales; no se guarda ninguna familia de keywords.</div>
      </fieldset>
      <div class="cliacc">${nuevo ? '' : '<button type="button" class="btn" data-c="cancelar">Cancelar</button>'}<button type="button" class="btn primary" data-c="guardar">${nuevo ? 'Crear y buscar subvenciones' : 'Guardar y volver a buscar'}</button></div>
    </form>`;
    this.cat = C;
    this.#pintaIntereses();
  }

  #pintaIntereses() {
    const box = this.el.querySelector('.clichips[data-k=int]');
    if (!box) return;
    box.innerHTML = [...this.intereses.map((t, k) => `<span class="clichip"><b>${esc(t)}</b><button type="button" data-c="quita-int" data-k="${k}" title="Quitar">×</button></span>`),
      ...this.ampliados.map((t, k) => `<span class="clichip amp" title="Término relacionado añadido"><span>${esc(t)}</span><button type="button" data-c="quita-amp" data-k="${k}" title="Quitar">×</button></span>`)].join('');
    this.#sugerencias();
  }

  async #sugerencias() {
    const box = this.el.querySelector('.clisug');
    if (!box) return;
    const vivo = (this.sugSeq = (this.sugSeq || 0) + 1);
    const escrito = this.el.querySelector('[name=interes]')?.value.trim();
    const base = [...this.intereses, ...(escrito ? [escrito] : [])];
    if (!base.length) { box.innerHTML = ''; return; }
    const r = await relacionados(base, this.ampliados, 12);
    if (vivo !== this.sugSeq) return;
    box.innerHTML = r.length ? `<span class="hint small">Relacionados:</span>${r.map((t) => `<button type="button" class="chip" data-c="add-amp" data-t="${esc(t)}">+ ${esc(t)}</button>`).join('')}` : '';
  }

  #leeForm() {
    const f = this.el.querySelector('.cliform');
    const val = (n) => f.querySelector(`[name=${n}]`)?.value.trim() || '';
    const C = this.cat;
    return {
      nombre: val('nombre'), nif: val('nif').toUpperCase().replace(/[\s-]/g, ''), tipo: f.querySelector('[name=tipo]:checked')?.value || '',
      ca: val('ca') ? +val('ca') : '', prov: val('prov') ? +val('prov') : '', sector: val('sector') ? +val('sector') : '',
      caNombre: C.nodo[+val('ca')]?.n || '', provNombre: C.nodo[+val('prov')]?.n || '', sectorNombre: C.act.find((a) => a.id === +val('sector'))?.n || '',
      minPres: val('minPres'), instr: [...f.querySelectorAll('[name=instr]:checked')].map((x) => +x.value), minimis: val('minimis'), corriente: val('corriente'),
      intereses: [...this.intereses], ampliados: [...this.ampliados],
    };
  }

  #guardar() {
    const d = this.#leeForm();
    const falta = [!d.nombre && 'el nombre', !d.tipo && 'el tipo de entidad', !d.ca && 'la comunidad autónoma'].filter(Boolean);
    if (falta.length) return toast('cli-falta', `Falta ${falta.join(', ')}.`);
    if (!d.instr.length) d.instr = [1];
    const prev = this.form?.id ? clientes.get(this.form.id) : null;
    const c = { ...(prev || { id: 'c' + Date.now().toString(36), creado: hoy(), visto: hoy() }), ...d };
    clientes.guarda(c);
    this.res.delete(c.id);
    this.form = null;
    this.sel = c.id;
    this.pinta();
    if (!prev) toast('cli-nuevo', `Cliente «${esc(c.nombre)}» creado: buscando las subvenciones que le aplican…`);
  }

  // ---------------------------------------------------------------- ficha del cliente
  #ficha(c) {
    const main = this.el.querySelector('.climain');
    const cond = [
      TIPOS[c.tipo]?.n, [c.provNombre, c.caNombre].filter(Boolean).join(', '), c.sectorNombre && `Sector: ${c.sectorNombre}`,
      `Acepta: ${(c.instr || [1]).map((i) => INSTR[i]).join(', ')}`, c.minPres && `Convocatorias desde ${eur(+c.minPres)}`,
      c.minimis === 'si' ? 'Sin margen de minimis' : c.minimis === 'nose' ? 'Minimis: por comprobar' : 'Con margen de minimis',
    ].filter(Boolean);
    const bus = cartera.busquedas().filter((b) => b.cliente === c.id);
    main.innerHTML = `<div class="clificha">
      <div class="clihead"><div><div class="kicker">Cliente</div><h2>${esc(c.nombre)}</h2>
        <div class="sc-tags">${cond.map((t) => `<span class="tag t-ben">${esc(t)}</span>`).join('')}${c.nif ? `<span class="tag t-ins">NIF ${esc(c.nif)}</span>` : ''}</div></div>
        <div class="cliacc"><button class="btn" data-c="editar">Editar perfil</button><button class="btn" data-c="csv">Exportar CSV</button><button class="btn" data-c="borrar" title="Eliminar cliente">Eliminar</button></div></div>
      ${c.corriente === 'no' ? '<div class="crmaviso"><b>No está al corriente con Hacienda o la Seguridad Social.</b> Es un requisito general para obtener la condición de beneficiario (art. 13 de la Ley General de Subvenciones): regulariza antes de presentar solicitudes.</div>' : ''}
      <div class="cliint2"><span class="hint small">Intereses:</span>${(c.intereses || []).map((t) => `<span class="tag t-fin">${esc(t)}</span>`).join('')}${(c.ampliados || []).map((t) => `<span class="tag t-tipo" title="Relacionado (mapa semántico)">${esc(t)}</span>`).join('')}${(c.intereses || []).length + (c.ampliados || []).length ? '' : '<span class="hint small">ninguno: se muestran todas las que le aplican</span>'}
        <span class="clisug"></span></div>
      <div class="clirecibidas"></div>
      <h3 class="csec">Subvenciones que le aplican <small class="clicnt"></small>
        <span class="segs clifil"><button data-f="todas" class="${this.filtro === 'todas' ? 'on' : ''}">Todas</button>${(c.intereses || []).length + (c.ampliados || []).length ? `<button data-f="int" class="${this.filtro === 'int' ? 'on' : ''}">Con sus intereses</button>` : ''}<button data-f="30" class="${this.filtro === '30' ? 'on' : ''}">Cierran en 30 días</button><button data-f="nuevas" class="${this.filtro === 'nuevas' ? 'on' : ''}">Nuevas desde ${fecha(c.visto)}</button></span>
        <button class="btn mini" data-c="visto">Marcar visto</button><button class="btn mini" data-c="seguir-perfil" title="Guardar también como búsqueda de Subvenciones para ajustarla a mano">Abrir en Subvenciones</button></h3>
      <div class="cliprog"></div><div class="clires"></div><div class="clides"></div>
      <h3 class="csec">Otras fuentes de financiación</h3><div class="cliotrasbox"></div>
      <h3 class="csec">Búsquedas en seguimiento <small>${bus.length}</small>
        <button class="btn mini" data-c="add-sub">+ Búsqueda de subvenciones</button><button class="btn mini" data-c="add-lic">+ Búsqueda de licitaciones</button></h3>
      <div class="clibus">${bus.length ? `<div class="cgrid">${bus.map((b) => this.vc.tarjetaBusqueda(b)).join('')}</div>` : '<div class="cvacia" style="padding:20px">Haz una búsqueda en <b>Subvenciones</b> o <b>Licitaciones</b> y pulsa <b>+ A un cliente</b>: te avisaremos aquí de lo nuevo.</div>'}</div>
      <div class="srcline" style="padding-left:0">Fuente: Base de Datos Nacional de Subvenciones (BDNS) en directo, convocatorias registradas en los últimos 12 meses. Las condiciones se comprueban con el detalle oficial de cada convocatoria (beneficiarios, regiones, instrumentos, sectores, régimen de minimis y plazo); revisa siempre las bases antes de presentar.</div></div>`;
    for (const b of bus) this.vc.cargaBusqueda(b, main);
    this.#sugFicha(c);
    this.#recibidas(c);
    this.#busca(c);
    pintaOtras(main.querySelector('.cliotrasbox'), c);
  }

  async #sugFicha(c) {
    const box = this.el.querySelector('.clificha .clisug');
    if (!box || !(c.intereses || []).length) return;
    const r = await relacionados(c.intereses, c.ampliados || [], 8);
    if (box.isConnected) box.innerHTML = r.length ? `<span class="hint small" style="margin-left:6px">Ampliar con:</span>${r.map((t) => `<button class="chip" data-c="amp-ficha" data-t="${esc(t)}">+ ${esc(t)}</button>`).join('')}` : '';
  }

  async #recibidas(c) {
    const box = this.el.querySelector('.clirecibidas');
    if (!c.nif || !box) return;
    try {
      const r = await bdns.concesiones({ nifCif: c.nif, pageSize: 50 });
      if (!box.isConnected) return;
      const l = r.content || [];
      if (!l.length) { box.innerHTML = '<div class="hint small">No constan ayudas concedidas con ese NIF en la BDNS (las de personas físicas no se publican).</div>'; return; }
      const tres = haceDias(3 * 365);
      const rec = l.filter((x) => (x.fechaConcesion || '') >= tres);
      box.innerHTML = `<div class="clirec"><b>Ayudas ya recibidas</b> (BDNS): ${num(r.totalElements)} concesiones · en los últimos 3 años, ${num(rec.length)} por ${eur(rec.reduce((s, x) => s + (x.importe || 0), 0))}${r.totalElements > l.length ? ' (de las 50 más recientes)' : ''}.
        ${l.slice(0, 3).map((x) => `<div class="cc-i">${fecha(x.fechaConcesion)} · ${esc((x.convocatoria || '').slice(0, 90))} <b>${eur(x.importe)}</b></div>`).join('')}</div>`;
    } catch { /* BDNS no responde: se omite */ }
  }

  async #busca(c) {
    const seq = (this.seq = (this.seq || 0) + 1);
    const vivo = () => seq === this.seq && this.sel === c.id && !this.form;
    const lista = this.el.querySelector('.clires'), prog = this.el.querySelector('.cliprog');
    const guardado = this.res.get(c.id);
    if (guardado) return this.#pintaRes(c, guardado);
    lista.innerHTML = '<div class="skeleton"></div>'.repeat(3);
    const st = { ok: [], no: [] };
    const pinta = debounce(() => vivo() && !st.fin && this.#pintaRes(c, st, true), 300);
    const r = await encaje(c, {
      vivo,
      onProg: (p) => { if (vivo()) prog.innerHTML = `<div class="note info">${p.fase === 'buscar' ? `Buscando en la BDNS con sus condiciones (${p.hechas}/${p.de})… ${num(p.n)} candidatas` : `Comprobando requisitos y plazo en el detalle oficial: ${num(p.hechas)} de ${num(p.de)}`}<div class="pbar"><i style="width:${p.fase === 'buscar' ? 4 + (20 * p.hechas) / p.de : 24 + (76 * p.hechas) / Math.max(1, p.de)}%"></i></div></div>`; },
      onItem: (it) => { (it.ok ? st.ok : st.no).push(it); pinta(); },
    });
    if (!r || !vivo()) return;
    Object.assign(st, { terms: r.terms, revisadas: r.revisadas, fin: true });
    this.res.set(c.id, st);
    const it = this.el.querySelector(`.cliitem[data-cli="${c.id}"] .clin`);
    if (it) it.textContent = `${num(st.ok.length)} ayudas que le aplican`;
    this.#pintaRes(c, st);
  }

  #filtrados(c, st) {
    const h30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
    return st.ok.filter((it) => this.filtro === 'todas' || (this.filtro === 'int' ? it.interes : this.filtro === '30' ? it.c.fechaFinSolicitud && it.c.fechaFinSolicitud <= h30 : it.x.fechaRecepcion > c.visto))
      .sort((a, b) => b.score - a.score || (a.c.fechaFinSolicitud || '9999').localeCompare(b.c.fechaFinSolicitud || '9999'));
  }

  #pintaRes(c, st, parcial = false) {
    const lista = this.el.querySelector('.clires'), prog = this.el.querySelector('.cliprog');
    if (!lista) return;
    const l = this.#filtrados(c, st);
    const nuevas = st.ok.filter((it) => it.x.fechaRecepcion > c.visto).length;
    this.el.querySelector('.clicnt').textContent = `${num(st.ok.length)}${nuevas ? ` · ${nuevas} nuevas` : ''}`;
    if (!parcial) prog.innerHTML = `<div class="note info">Revisadas <b>${num(st.revisadas)}</b> convocatorias de los últimos 12 meses (las más recientes para su perfil${st.terms?.length ? ' y todas las de sus intereses' : ''})${st.terms?.length ? `; intereses (${st.terms.map((t) => `<b>${esc(t)}</b>`).join(', ')})` : ''}: <b>${num(st.ok.length)}</b> abiertas o próximas que le aplican${st.terms?.length ? ` (${num(st.ok.filter((x) => x.interes).length)} con sus intereses, primero)` : ''}; ${num(st.no.length)} descartadas por sus condiciones o por plazo.</div>`;
    lista.innerHTML = '';
    for (const it of l.slice(0, 120)) {
      lista.insertAdjacentHTML('beforeend', tarjetaConv(it.x, this.#org(it.x)));
      const row = lista.lastElementChild;
      pintaDetalle(row, it.c);
      row.querySelector('.sc-main').insertAdjacentHTML('afterbegin', `<div class="clienc">${it.x.fechaRecepcion > c.visto ? '<span class="b mrr">Nueva</span>' : ''}${it.motivos.map((m) => `<span class="ok">✓ ${esc(m)}</span>`).join('')}${it.avisos.map((m) => `<span class="av">⚠ ${esc(m)}</span>`).join('')}</div>`);
      row.querySelector('.sc-side').insertAdjacentHTML('beforeend', `<button class="btn mini" data-fichacli="${it.x.numeroConvocatoria}" title="Ficha de una página para enviar al cliente (PDF o Word)">Ficha para el cliente</button>`);
    }
    if (!l.length) lista.innerHTML = parcial ? '<div class="skeleton"></div>' : `<div class="empty">${this.filtro === 'todas' ? 'Ninguna convocatoria abierta le aplica ahora mismo. Prueba a quitar intereses o a ampliar las condiciones.' : 'Ninguna con este filtro.'}</div>`;
    // descartadas, con su motivo (transparencia)
    const des = this.el.querySelector('.clides');
    if (parcial || !st.no.length) { des.innerHTML = ''; return; }
    const porMotivo = {};
    for (const it of st.no) (porMotivo[it.descarte] ??= []).push(it);
    des.innerHTML = `<details class="clidet"><summary>Ver las ${num(st.no.length)} descartadas y por qué</summary>
      <div class="sc-tags" style="margin:8px 0">${Object.entries(porMotivo).sort((a, b) => b[1].length - a[1].length).map(([m, l2]) => `<span class="tag t-ins">${esc(m)}: ${l2.length}</span>`).join('')}</div>
      ${st.no.filter((it) => !/Cerrada|nominativa|Concesión directa|Sin plazo/.test(it.descarte)).slice(0, 40).map((it) => `<div class="cc-i" data-conv="${it.x.numeroConvocatoria}" data-org="" style="cursor:pointer"><span class="tag t-tipo">${esc(it.descarte)}</span> ${esc(it.x.descripcion.slice(0, 110))}</div>`).join('')}</details>`;
  }

  #org(x) {
    return this.bdnsMap[`${x.nivel1}|${x.nivel2}|${x.nivel3}`] ?? this.bdnsMap[`${x.nivel1}|${x.nivel2}|${x.nivel2}`] ?? '';
  }

  // ---------------------------------------------------------------- eventos
  #click(e) {
    const cli = e.target.closest('.cliitem[data-cli]');
    if (cli) { this.sel = cli.dataset.cli; this.form = null; this.filtro = 'todas'; return this.pinta(); }
    const fl = e.target.closest('[data-flujo]');
    if (fl) { e.stopPropagation(); return this.a.flujoConvocatoria(fl.dataset.flujo, fl.dataset.org === '' ? -1 : +fl.dataset.org); }
    const fc = e.target.closest('[data-fichacli]');
    if (fc) {
      const c = clientes.get(this.sel), it = this.res.get(this.sel)?.ok.find((x) => String(x.x.numeroConvocatoria) === fc.dataset.fichacli);
      return fichaOportunidad(fc.dataset.fichacli, { cliente: c, encaje: it });
    }
    const f = e.target.closest('.clifil [data-f]');
    if (f) { this.filtro = f.dataset.f; this.el.querySelectorAll('.clifil button').forEach((b) => b.classList.toggle('on', b === f)); const st = this.res.get(this.sel); if (st) this.#pintaRes(clientes.get(this.sel), st); return; }
    // tarjetas de búsquedas guardadas del cliente (las gestiona el seguimiento)
    if (e.target.closest('.clibus [data-act]')) return this.vc.clickEn(e, () => this.pinta());
    const b = e.target.closest('[data-c]');
    if (!b) {
      const r = e.target.closest('[data-conv]');
      if (r) this.a.showConvocatoria(r.dataset.conv, r.dataset.org === '' ? -1 : +r.dataset.org);
      return;
    }
    const act = b.dataset.c, c = this.sel && clientes.get(this.sel);
    if (act === 'nuevo') { this.form = {}; return this.pinta(); }
    if (act === 'cancelar') { this.form = null; return this.pinta(); }
    if (act === 'guardar') return this.#guardar();
    if (act === 'add-int') return this.#addInteres();
    if (act === 'quita-int') { this.intereses.splice(+b.dataset.k, 1); return this.#pintaIntereses(); }
    if (act === 'quita-amp') { this.ampliados.splice(+b.dataset.k, 1); return this.#pintaIntereses(); }
    if (act === 'add-amp') { this.ampliados.push(b.dataset.t); return this.#pintaIntereses(); }
    if (!c) return;
    if (act === 'editar') { this.form = { ...c }; return this.pinta(); }
    if (act === 'borrar') {
      if (!confirm(`¿Eliminar el cliente «${c.nombre}» y sus búsquedas en seguimiento?`)) return;
      clientes.quita(c.id); this.res.delete(c.id); this.sel = null; return this.pinta();
    }
    if (act === 'amp-ficha') { clientes.guarda({ ...c, ampliados: [...(c.ampliados || []), b.dataset.t] }); this.res.delete(c.id); return this.pinta(); }
    if (act === 'visto') { clientes.guarda({ ...c, visto: hoy() }); return this.pinta(); }
    if (act === 'csv') return this.#csv(c);
    if (act === 'add-sub' || act === 'seguir-perfil') return this.#abreSubv(c);
    if (act === 'add-lic') return this.a.openExplorer({});
  }

  // Subvenciones con las condiciones del cliente ya puestas (beneficiario, comunidad, abiertas)
  #abreSubv(c) {
    const ben = TIPOS[c.tipo]?.ben?.[0];
    this.a.openSubvenciones({ s: { beneficiario: ben ? String(ben) : '', region: c.ca ? String(c.ca) : '', situacion: 'abiertas', texto: (c.intereses || [])[0] || '', servicio: '', organos: null, modo_busq: 'conv' } });
    toast('cli-subv', `Filtros de «${esc(c.nombre)}» aplicados. Ajusta la búsqueda y pulsa «+ A un cliente» para seguirla.`);
  }

  #addInteres() {
    const inp = this.el.querySelector('[name=interes]');
    const t = inp.value.trim();
    if (!t) return;
    for (const x of t.split(/\s*[,;]\s*/)) if (x && !this.intereses.some((y) => frase(y) === frase(x))) this.intereses.push(x);
    inp.value = '';
    this.#pintaIntereses();
  }

  #input(e) {
    if (e.target.dataset.marca) { const m = marca.get(); m[e.target.dataset.marca] = e.target.value.trim(); return marca.set(m); }
    if (e.target.name === 'interes') { clearTimeout(this.tSug); this.tSug = setTimeout(() => this.#sugerencias(), 350); }
  }

  #change(e) {
    if (e.target.name === 'ca' && this.cat) {
      const p = this.el.querySelector('[name=prov]');
      p.innerHTML = `<option value="">Toda la comunidad</option>${(this.cat.prov[e.target.value] || []).map((x) => `<option value="${x.id}">${esc(x.n)}</option>`).join('')}`;
    }
  }

  #csv(c) {
    const st = this.res.get(c.id);
    if (!st) return toast('cli-csv', 'Espera a que termine la búsqueda.');
    descargarCSV(`subvenciones_${clave(c.nombre).replace(/ /g, '_')}_${hoy()}.csv`, this.#filtrados(c, st).map(({ x, c: d, motivos, avisos, e }) => ({
      bdns: x.numeroConvocatoria, titulo: x.descripcion, organo: titulo(x.nivel3 || x.nivel2), registrada: x.fechaRecepcion, estado: e.txt,
      fin_solicitud: d.fechaFinSolicitud || d.textFin || '', presupuesto: d.presupuestoTotal ?? '', encaje: motivos.join(' | '), avisos: avisos.join(' | '), enlace: bdns.urlConvocatoria(x.numeroConvocatoria),
    })));
  }
}
