// «Mis servicios»: catálogo de servicios de la consultora → mapa semántico → oportunidades.
// El mapa combina un tesauro curado de consultoría pública con asociaciones aprendidas de los títulos reales
// de licitaciones y convocatorias (public/data/semantica.json). Se guarda en este navegador.
import * as d3 from 'd3';
import { sql, lit, bdns, tedQueryOr } from '../data/provider.js';
import { eur, num, esc, fecha, diasHasta, estadoConv, descargarCSV, normalize, FONDO_COLOR } from '../util.js';
import { tarjetaConv, pintaDetalle } from '../subvenciones/subv.js';

import { servicios, familias, clave, frase, sqlServicio, especificos, semantica, excluido, nombreCpv } from './modelo.js';
import { PLANTILLAS_FAMILIAS } from './plantillasFamilias.js';
import { cartera } from '../cartera/cartera.js';
import { cargaSustitutos, candidatos } from './sustitutos.js';
import { derivadas } from './derivadas.js';
import { recomienda, sinonimos } from './recomendador.js';
const hoy = () => new Date().toISOString().slice(0, 10);
// palabras institucionales o genéricas que no definen un servicio
const GENERICAS = new Set(('organismos organismo administracion ministerio confederacion hidrografica ingesa medicamentos biologicos ' +
  'extraordinaria extraordinario territorial accion acciones plan planes eje ejes programa programas proyecto proyectos actuaciones ' +
  'actuacion mejora apoyo respetuoso destino destinos materia ambito sector sectores tipo nivel fondo fondos colaboracion').split(' '));
const COL = { nucleo: '#1b4f9c', relacionado: '#0e8a7f', tesauro: '#2f8a4a', incluido: '#7d9b1e', aprendido: '#b8892a', cpv: '#7a4fd0', propio: '#b8407f', derivada: '#d27aa6' };


export class MisServicios {
  constructor(el, { graph, bdnsMap, actions, modo = 'servicio' }) {
    this.el = el;
    this.modo = modo;
    this.store = modo === 'familia' ? familias : servicios;
    this.T = modo === 'familia'
      ? { kicker: 'Mi vigilancia de mercado', titulo: 'Familias de keywords', sub: 'Grupos de palabras clave que te interesan (EDIL, Agenda Urbana, PSTD…) con su mapa semántico. Úsalas como filtro en Licitaciones, Subvenciones e Inteligencia.', nuevo: 'Nueva familia', ph: 'p. ej. Movilidad sostenible, PMUS, ZBE', crear: 'Añadir familia', vacio: 'Aún no has creado familias.', vacioMapa: 'Crea una familia (o parte de una plantilla) para ver su mapa semántico.', mapa: 'Mapa semántico de la familia', borrar: 'Eliminar familia', ops: 'Oportunidades de esta familia', pref: 'f' }
      : { kicker: 'Mi oferta', titulo: 'Mis servicios', sub: 'Define lo que ofrece tu consultora. Cada servicio dibuja su mapa semántico y suma las licitaciones y subvenciones que podrían financiarlo.', nuevo: 'Nuevo servicio', ph: 'p. ej. Consultoría en sostenibilidad', crear: 'Añadir servicio', vacio: 'Aún no has añadido servicios.', vacioMapa: 'Añade un servicio para ver su mapa semántico.', mapa: 'Mapa semántico del servicio', borrar: 'Eliminar servicio', ops: 'Oportunidades para este servicio', pref: 's' };
    this.g = graph;
    this.bdnsMap = bdnsMap;
    this.a = actions;
    this.sel = null;
    this.tab = 'lic';
  }

  async pinta() {
    const S = await semantica();
    this.S = S;
    this.plantillas = this.modo === 'familia' ? PLANTILLAS_FAMILIAS : S.plantillas;
    const lista = this.store.lista();
    if (!this.sel && lista.length) this.sel = lista[0].id;
    this.el.innerHTML = `<div class="svwrap">
      <aside class="svlist">
        <div class="kicker">${this.T.kicker}</div><h2>${this.T.titulo}</h2>
        <p class="sub">${this.T.sub}</p>
        <div class="svitems">${lista.map((s) => this.#itemServicio(s)).join('') || `<div class="hint small" style="padding:6px 0">${this.T.vacio}</div>`}</div>
        <form class="svnuevo" onsubmit="return false">
          <label>${this.T.nuevo}<input type="text" name="nombre" placeholder="${this.T.ph}"></label>
          <label>Partir de una plantilla<select name="plantilla"><option value="">Detectar a partir del nombre</option>${this.plantillas.map((p) => `<option value="${p.id}">${esc(p.nombre)}</option>`).join('')}</select></label>
          <button class="btn primary" data-act="crear">${this.T.crear}</button>
        </form>
        <div class="hint small" style="padding:10px 0 4px">Plantillas rápidas:</div>
        <div class="chips" style="padding:0">${this.plantillas.filter((p) => !lista.some((s) => s.plantilla === p.id)).map((p) => `<button class="chip" data-plantilla="${p.id}">${esc(p.nombre)}</button>`).join('')}</div>
      </aside>
      <section class="svmapa">${this.sel ? '<div class="svhead"></div><svg class="semsvg"></svg><div class="svleyenda"></div>' : `<div class="cvacia" style="margin:40px">${this.T.vacioMapa}</div>`}</section>
      <aside class="svops">${this.sel ? '' : ''}</aside>
    </div>`;
    this.#eventos();
    if (this.sel) this.#abre(this.sel);
  }

  #itemServicio(s) {
    return `<div class="svitem ${s.id === this.sel ? 'on' : ''}" data-sv="${s.id}">
      <b>${esc(s.nombre)}</b><span class="svc" data-cnt="${s.id}">${s.cuenta ? `${num(s.cuenta.lic)} licitaciones · ${num(s.cuenta.ted)} TED · ${num(s.cuenta.sub)} ayudas` : 'sin analizar'}</span>
      ${s.nuevas ? `<span class="b mrr">${s.nuevas} nuevas</span>` : ''}</div>`;
  }

  #eventos() {
    this.el.onclick = (e) => {
      const it = e.target.closest('[data-sv]');
      if (it && !e.target.closest('button')) { this.sel = it.dataset.sv; this.el.querySelectorAll('.svitem').forEach((x) => x.classList.toggle('on', x === it)); return this.#abre(this.sel); }
      const pl = e.target.closest('[data-plantilla]');
      if (pl) return this.#crear(this.plantillas.find((p) => p.id === pl.dataset.plantilla).nombre, pl.dataset.plantilla);
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      if (act === 'crear') {
        const f = this.el.querySelector('.svnuevo');
        const nombre = f.nombre.value.trim();
        if (nombre) this.#crear(nombre, f.plantilla.value || this.#detecta(nombre));
      }
      if (act === 'borrar') { this.store.guarda(this.store.lista().filter((s) => s.id !== this.sel)); this.sel = null; this.pinta(); }
      if (act === 'visto') { this.#actualiza(this.sel, { visto: hoy(), nuevas: 0 }); this.#abre(this.sel); }
      if (act === 'informe') this.#informe();
      if (act === 'usar-lic') this.a.openExplorer({ servicio: this.sel });
      if (act === 'usar-sub') this.a.openSubvenciones({ s: { servicio: this.sel, situacion: 'abiertas' } });
      if (act === 'usar-intel') this.a.openIntel('mercado', { mercado: { nombre: this.#serv().nombre, servicio: this.sel, terminos: '', cpv: '' } });
      if (act === 'add-excl') {
        const t = this.el.querySelector('[name=excl]').value.trim();
        if (t) { const sv = this.#serv(); sv.excl = [...new Set([...(sv.excl || []), t])]; this.#guardaServ(sv); this.#abre(sv.id); }
      }
      if (act === 'quita-excl') { const sv = this.#serv(); sv.excl = (sv.excl || []).filter((x, k) => k !== +b.dataset.k); this.#guardaServ(sv); this.#abre(sv.id); }
      if (act === 'a-cartera') { const sv = this.#serv(); cartera.guardaBusqueda({ fuente: 'servicio', ref: sv.id, nombre: sv.nombre, params: {} }); this.#abre(this.sel); }
      if (act === 'renombrar') {
        const sv = this.#serv();
        const n = prompt('Nuevo nombre del servicio', sv.nombre);
        if (n && n.trim()) { sv.nombre = n.trim(); this.#guardaServ(sv); this.pinta(); }
      }
      if (act === 'csv') this.#csv();
      if (act === 'tab') {
        this.tab = b.dataset.t;
        this.el.querySelectorAll('.svops-h [data-act=tab]').forEach((x) => x.classList.toggle('on', x.dataset.t === this.tab));
        if (this.res) this.#pintaTab(); else this.#oportunidades();
      }
      if (act === 'add-term') {
        const inp = this.el.querySelector('[name=termino]');
        const t = inp.value.trim();
        if (t) {
          const s = this.#serv();
          s.propios = [...new Set([...(s.propios || []), t])];
          this.#activa(s, t);
          this.#guardaServ(s);
          this.#repinta();
          this.#conDerivadas(s, [t]).then(() => { if (this.sel === s.id) this.#repinta(); });
        }
      }
      if (act === 'sug-mas' || act === 'sug-menos') {
        const s = this.#serv();
        s.nsug = Math.max(4, (s.nsug ?? 14) + (act === 'sug-mas' ? 8 : -8));
        this.#guardaServ(s);
        this.#repinta();
      }
    };
  }

  // Plantilla a partir del nombre: tiene que aparecer un término de su núcleo entero («movilidad sostenible»,
  // «plan de actuación integrado») o dos palabras distintivas de su nombre. Una sola palabra suelta no basta
  // («arbolado urbano» no es la plantilla de desarrollo urbano integrado).
  #detecta(nombre) {
    const k = ` ${clave(nombre)} `;
    const comun = new Set(['plan', 'planes', 'urbano', 'urbana', 'sostenible', 'gestion', 'desarrollo', 'servicios', 'publica', 'publico', 'tecnica', 'europeos', 'local', 'social', 'sociales']);
    let mejor = null, pts = 0;
    for (const p of this.plantillas) {
      const nuc = p.nucleo.filter((t) => clave(t) && k.includes(` ${clave(t)} `) && (clave(t).includes(' ') || clave(t).length >= 6 || t === t.toUpperCase())).length;
      const pal = new Set(clave(p.nombre).split(' ').filter((w) => w.length > 4 && !comun.has(w) && k.includes(` ${w} `))).size;
      const n = nuc * 2 + pal;
      if (n >= 2 && n > pts) { pts = n; mejor = p.id; }
    }
    return mejor || '';
  }

  #crear(nombre, plantilla) {
    const p = this.plantillas.find((x) => x.id === plantilla);
    // lo que escribes siempre entra como término propio (con sus variantes), también si se parte de una plantilla
    const propios = nombre.split(/\s*[,;]\s*/).filter(Boolean).filter((t) => !(p?.nucleo || []).some((x) => frase(x) === frase(t)));
    const s = {
      id: this.T.pref + Date.now().toString(36), nombre, plantilla: p?.id || '', creado: hoy(), visto: hoy(),
      incl: [...(p?.nucleo || [])], propios, cpv: [...(p?.cpv || [])], excl: [...(p?.excl || [])],
    };
    // lo que escribes entra con sus sinónimos (también si coincide con un término de la plantilla)
    for (const t of nombre.split(/\s*[,;]\s*/).filter(Boolean)) this.#activa(s, t);
    this.store.guarda([...this.store.lista(), s]);
    this.sel = s.id;
    this.pinta();
  }

  // Variantes de la misma palabra (género, número, derivadas: turismo → turista, turístico, turísticas…):
  // se añaden solas y ya activadas; se pueden desactivar pulsando el nodo.
  async #conDerivadas(s, terms) {
    // se calculan aparte y se aplican sobre la versión GUARDADA del campo: entretanto puedes haber pulsado otras cosas
    const sus = await cargaSustitutos().catch(() => null);
    const nuevas = {};
    for (const t of terms) {
      const k = frase(t);
      if (!k || s.deriv?.[k] || nuevas[k]) continue;
      nuevas[k] = await derivadas(t, { sus }).catch(() => []);
    }
    const f = this.store.lista().find((x) => x.id === s.id);
    if (!f || !Object.keys(nuevas).length) return f;
    f.deriv = { ...(f.deriv || {}), ...nuevas };
    const ya = new Set((f.incl || []).map(frase));
    for (const ds of Object.values(nuevas)) for (const d of ds) if (!ya.has(frase(d))) { f.incl.push(d); ya.add(frase(d)); }
    this.#guardaServ(f);
    return f;
  }

  #serv() { return this.store.lista().find((s) => s.id === this.sel); }
  #guardaServ(s) { this.store.guarda(this.store.lista().map((x) => (x.id === s.id ? s : x))); }
  #actualiza(id, cambios) { this.store.guarda(this.store.lista().map((x) => (x.id === id ? { ...x, ...cambios } : x))); }

  // ---------------------------------------------------------------- modelo semántico
  // Recomendador síncrono (recomendador.js): plantillas + tesauro + mapa + modelo aprendido. Todas las plantillas
  // (servicios y familias) sirven de conocimiento curado, no solo la del campo.
  #modelo(s) {
    const T = this.S.terminos;
    const { nodos, total, vistas } = recomienda(s, {
      plantilla: this.plantillas.find((x) => x.id === s.plantilla) || null,
      plantillas: [...PLANTILLAS_FAMILIAS, ...(this.S.plantillas || [])], S: this.S, SUS: this.SUS,
    });
    this.pool = { total, vistas };
    // CPV: los del servicio y los más asociados a su núcleo (solo en Mis servicios; las familias se quedan en palabras)
    if (this.modo !== 'familia') {
      const nucleo = nodos.filter((n) => n.on && (n.tipo === 'propio' || n.tipo === 'nucleo'));
      const cpvs = new Map((s.cpv || []).map((c) => [c, { on: true }]));
      const cc = new Map();
      for (const n of nucleo) for (const [c, k] of T[clave(n.label)]?.cpv || []) cc.set(c.slice(0, 5), (cc.get(c.slice(0, 5)) || 0) + k);
      [...cc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).forEach(([c]) => { if (![...cpvs.keys()].some((x) => c.startsWith(x))) cpvs.set(c, { on: false, sugerido: true }); });
      for (const [c, v] of cpvs) nodos.push({ id: 'cpv:' + c, label: c, tipo: 'cpv', on: (s.cpv || []).includes(c), sugerido: v.sugerido });
    }
    return nodos;
  }

  // Activar un término: entra con sus sinónimos (sustituibles) y, en segundo plano, sus variantes de la palabra.
  // Sus propias sugerencias aparecen colgando de él: así el mapa crece a golpe de clic.
  #activa(s, t, origen = null) {
    const k = frase(t);
    if (!k) return;
    s.orig = { ...(s.orig || {}) };
    const ya = new Set((s.incl || []).map(frase));
    if (!ya.has(k)) s.incl = [...(s.incl || []), t];
    if (origen) s.orig[k] = origen;
    for (const x of sinonimos(t)) {
      const m = frase(x);
      if (ya.has(m) || m === k) continue;
      s.incl.push(x);
      ya.add(m);
      s.orig[m] ??= { tipo: 'tesauro', padre: k };
    }
    s.ultimo = t;
  }

  #repinta() {
    const s = this.#serv();
    if (!s || !this.S) return;
    const nodos = this.#modelo(s);
    this.nodos = nodos;
    this.#cabecera(s, nodos);
    this.#grafo(s, nodos);
    clearTimeout(this.tmr);
    this.tmr = setTimeout(() => this.#oportunidades(), 600);
  }

  async #abre(id) {
    const s = this.store.lista().find((x) => x.id === id);
    if (!s) return;
    this.pos = this.posDe === id ? this.pos : new Map();
    this.posDe = id;
    this.SUS ??= await cargaSustitutos().catch(() => null);
    this.cpvNombres ??= (await fetch(new URL('data/cpv.json', document.baseURI)).then((r) => r.json()).catch(() => ({ nombres: {} }))).nombres;
    if (this.sel !== id) return;
    const nodos = this.#modelo(s);
    this.nodos = nodos;
    this.#cabecera(s, nodos);
    this.el.querySelector('.svleyenda').innerHTML = [['propio', 'Escrito por ti'], ['derivada', 'Variante de la palabra'], ['nucleo', 'Núcleo (plantilla)'], ['tesauro', 'Sinónimo · sustituible'], ['incluido', 'Incluido en el concepto'], ['relacionado', 'Mismo universo'], ['aprendido', 'Aprendido de títulos reales'], ['cpv', 'Código CPV']].filter(([k]) => k !== 'cpv' || this.modo !== 'familia')
      .map(([k, l]) => `<span><i style="background:${COL[k]}"></i>${l}</span>`).join('') + '<span class="off"><i></i>Sugerido (pulsa para añadirlo)</span>';
    this.#grafo(s, nodos);
    this.#oportunidades();
    // variantes de la palabra que falten (campos antiguos o recién creados): en segundo plano, sin bloquear
    const base = [...(s.propios || []), ...(this.plantillas.find((x) => x.id === s.plantilla)?.nucleo || [])];
    const falta = base.filter((t) => !s.deriv?.[frase(t)]);
    if (falta.length) this.#conDerivadas(s, falta).then(() => { if (this.sel === id) this.#repinta(); });
  }

  #cabecera(s, nodos) {
    const on = nodos.filter((n) => n.on);
    const P = this.pool || { total: 0, vistas: 0 };
    this.el.querySelector('.svhead').innerHTML = `<div><div class="kicker">${this.T.mapa}</div><h3>${esc(s.nombre)}</h3>
      <div class="hint small" style="padding:0">${on.filter((n) => n.tipo !== 'cpv').length} términos${this.modo === 'familia' ? '' : ` y ${on.filter((n) => n.tipo === 'cpv').length} códigos CPV`} activos <span class="bi-q" title="Pulsa una sugerencia (círculo discontinuo) para añadirla: entra con sus sinónimos y variantes, y despliega SUS sugerencias, colgando de ella. Así construyes el mapa a golpe de clic. Pulsa un término activo para quitarlo.&#10;&#10;Términos sustituibles: en las búsquedas basta con que aparezca UNO de los términos activos para que la licitación o la convocatoria pase el filtro. Si necesitas que coincidan dos ideas a la vez (p. ej. «agenda urbana» y «asistencia técnica»), crea dos campos y combínalos en el buscador con «Y además».&#10;&#10;De dónde salen las sugerencias: plantillas y tesauro curados de consultoría pública (sinónimos, lo que incluye cada concepto y su mismo universo) y, si eso da poco, lo aprendido de 447.000 títulos reales de licitaciones y convocatorias, solo si es del mismo tema que tu campo.">?</span>
        <span class="svsug">· ${P.vistas} de ${P.total} sugerencias <button class="lnk" data-act="sug-menos" ${P.vistas <= 4 ? 'disabled' : ''}>− menos</button> <button class="lnk" data-act="sug-mas" ${P.vistas >= P.total ? 'disabled' : ''}>+ más</button></span>
        ${P.total < 3 ? '<div class="svpoco">Pocas sugerencias fiables para estos términos (ni el tesauro ni los títulos reales dan alternativas claras): añade a mano los sinónimos que uses; cada uno traerá las suyas.</div>' : ''}</div>
</div>
      <div class="svbtn"><input type="text" name="termino" placeholder="Añadir término propio"><button class="btn" data-act="add-term">Añadir</button>
      <button class="btn" data-act="informe">Informe</button><button class="btn" data-act="borrar" title="${this.T.borrar}">✕</button></div>
      <div class="svexcl"><span class="hint small" style="padding:0">Excluir si el título contiene:</span>${(s.excl || []).map((t, k) => `<span class="tag t-reg">${esc(t)} <button class="lnk" data-act="quita-excl" data-k="${k}" title="Quitar">✕</button></span>`).join('')}
        <input type="text" name="excl" placeholder="término a excluir"><button class="btn mini" data-act="add-excl">Excluir</button></div>
      <div class="svusar"><span class="hint small" style="padding:0">${this.modo === 'familia' ? 'Usar esta familia:' : 'Usar este servicio:'}</span>
        <button class="btn mini" data-act="usar-lic">en Licitaciones</button><button class="btn mini" data-act="usar-sub">en Subvenciones</button><button class="btn mini" data-act="usar-intel">en Inteligencia (analizar mercado)</button>
        <button class="btn mini ${cartera.sigueBusqueda('servicio', s.id) ? 'primary' : ''}" data-act="a-cartera">${cartera.sigueBusqueda('servicio', s.id) ? '★ En seguimiento' : '☆ Seguir en mi cartera'}</button>
        <button class="btn mini" data-act="renombrar">Renombrar</button></div>`;
  }

  #nomCpv(c) { return nombreCpv(this.cpvNombres, c); }

  #grafo(s, nodos) {
    const nomCpv = (c) => this.#nomCpv(c);
    const svg = d3.select(this.el.querySelector('.semsvg'));
    this.sim?.stop();
    svg.selectAll('*').remove();
    const box = svg.node().getBoundingClientRect();
    const W = box.width || 700, H = box.height || 560;
    const centro = { id: '__c', label: s.nombre, tipo: 'centro', fx: W / 2, fy: H / 2 };
    const ns = [centro, ...nodos.map((n) => ({ ...n }))];
    const ids = new Set(ns.map((n) => n.id));
    const cuelga = new Set(['aprendido', 'tesauro', 'incluido', 'relacionado', 'derivada', 'nucleo']);
    const links = ns.filter((n) => n.tipo !== 'centro').map((n) => ({
      source: cuelga.has(n.tipo) && n.padre && n.padre !== n.id && ids.has(n.padre) ? n.padre : '__c', target: n.id, tipo: n.tipo,
    }));
    const r = (n) => (n.tipo === 'centro' ? 46 : n.tipo === 'cpv' ? 9 : 6 + Math.min(14, Math.sqrt(n.df || 1) / 3));
    const dist = { derivada: 62, nucleo: 135, propio: 125, relacionado: 105, tesauro: 95, incluido: 100, aprendido: 95, cpv: 250 };
    const corta = (t) => (t.length > 32 ? t.slice(0, 30) + '…' : t);
    const ancho = (d) => (d.tipo === 'centro' ? r(d) : Math.max(r(d) + 8, corta(d.label).length * 2.3));
    // posiciones estables entre clics: lo que ya estaba se queda donde estaba; lo nuevo nace junto a su padre
    const previas = this.pos || new Map();
    let conocidos = 0;
    for (const n of ns) {
      if (n.tipo === 'centro') continue;
      const p0 = previas.get(n.id);
      if (p0) { n.x = p0.x; n.y = p0.y; conocidos++; continue; }
      const pp = previas.get(n.padre);
      if (pp) { const a = Math.random() * 2 * Math.PI; n.x = pp.x + Math.cos(a) * 60; n.y = pp.y + Math.sin(a) * 60; }
    }
    const sim = d3.forceSimulation(ns)
      .force('link', d3.forceLink(links).id((d) => d.id).distance((l) => dist[l.tipo] || 120).strength(0.7))
      .force('charge', d3.forceManyBody().strength(-300))
      .force('collide', d3.forceCollide().radius((d) => ancho(d) + 10).strength(0.8))
      .force('x', d3.forceX(W / 2).strength(0.04)).force('y', d3.forceY(H / 2).strength(0.06)).stop();
    if (conocidos > ns.length * 0.5) sim.alpha(0.35);
    for (let k = 0, n = conocidos > ns.length * 0.5 ? 140 : 320; k < n; k++) sim.tick(); // se coloca antes de pintar
    this.sim = sim;
    const guarda = () => { this.pos = new Map(ns.map((n) => [n.id, { x: n.x, y: n.y }])); };
    guarda();
    const g = svg.append('g');
    const zoom = d3.zoom().scaleExtent([0.3, 2.5]).on('zoom', (e) => g.attr('transform', e.transform));
    svg.call(zoom);
    {
      const xs = ns.flatMap((d) => [d.x - ancho(d), d.x + ancho(d)]), ys = ns.flatMap((d) => [d.y - r(d), d.y + r(d) + 18]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const k = Math.min(1, (W - 30) / (x1 - x0), (H - 30) / (y1 - y0));
      svg.call(zoom.transform, d3.zoomIdentity.translate(W / 2 - k * (x0 + x1) / 2, H / 2 - k * (y0 + y1) / 2).scale(k));
    }
    const L = g.append('g').selectAll('line').data(links).join('line').attr('class', (d) => `semlink ${d.tipo}`);
    const N = g.append('g').selectAll('g').data(ns).join('g').attr('class', (d) => `semnode ${d.tipo} ${d.on || d.tipo === 'centro' ? 'on' : 'off'}`)
      .style('cursor', (d) => (d.tipo === 'centro' ? 'default' : 'pointer'))
      .call(d3.drag().on('start', (e, d) => { if (!e.active) sim.alphaTarget(0.2).restart(); d.fx = d.x; d.fy = d.y; })
        .on('drag', (e, d) => { d.fx = e.x; d.fy = e.y; }).on('end', (e, d) => { if (!e.active) sim.alphaTarget(0); if (d.tipo !== 'centro') { d.fx = null; d.fy = null; } guarda(); }));
    const nombre = (id) => ns.find((m) => m.id === id)?.label || id;
    const QUE = {
      propio: 'Escrito por ti', derivada: 'Variante de la misma palabra (género, número o derivada)', nucleo: 'Núcleo de una plantilla curada',
      tesauro: 'Sinónimo: sustituible en la búsqueda', incluido: 'Incluido en el concepto: una pieza concreta de lo que buscas',
      relacionado: 'Mismo universo (tesauro o plantilla)', aprendido: 'Aprendido de títulos reales: aparece en el mismo hueco y en el mismo tema',
    };
    N.each(function (d) {
      const s0 = d3.select(this);
      if (d.tipo === 'cpv') s0.append('rect').attr('x', -r(d)).attr('y', -r(d)).attr('width', 2 * r(d)).attr('height', 2 * r(d)).attr('rx', 3);
      else s0.append('circle').attr('r', r(d));
      if (d.tipo === 'centro') {
        const lineas = [];
        for (const w of d.label.split(' ')) {
          if (lineas.length && (lineas.at(-1) + ' ' + w).length <= 13) lineas[lineas.length - 1] += ' ' + w;
          else lineas.push(w);
        }
        const t = s0.append('text').attr('class', 'ct').attr('text-anchor', 'middle');
        lineas.slice(0, 4).forEach((l, k, a) => t.append('tspan').attr('x', 0).attr('dy', k ? 12 : -(a.length - 1) * 6 + 4).text(l));
      } else s0.append('text').attr('dy', r(d) + 12).attr('text-anchor', 'middle').text(corta(d.label));
      const de = d.por?.length ? ` · propuesto por ${d.por.map((x) => `«${nombre(x)}»`).join(', ')}` : d.padre && d.padre !== d.id ? ` · de «${nombre(d.padre)}»` : '';
      s0.append('title').text(d.tipo === 'cpv' ? `CPV ${d.label} · ${nomCpv(d.label) || 'sin nombre oficial'}${d.on ? '' : ' (sugerido: pulsa para activarlo)'}` : d.tipo === 'centro' ? d.label
        : `«${d.label}» · ${QUE[d.rel === 'mapa' ? 'aprendido' : d.tipo] || ''}${de}${d.df ? ` · aparece en ${num(d.df)} títulos` : ''}${d.on ? '' : ' · pulsa para añadirlo y ver sus sugerencias'}`);
    });
    // al abrir: aparición escalonada; tras un clic, solo lo nuevo
    N.filter((d) => !previas.has(d.id)).attr('opacity', 0).transition().duration(450).delay((d, k) => k * 15).attr('opacity', 1);
    N.on('click', (e, d) => {
      if (d.tipo === 'centro' || e.defaultPrevented) return;
      const sv = this.#serv();
      if (d.tipo === 'cpv') {
        sv.cpv = d.on ? sv.cpv.filter((c) => c !== d.label) : [...new Set([...sv.cpv, d.label])];
        d.on = !d.on;
        this.#guardaServ(sv);
        d3.select(e.currentTarget).attr('class', `semnode ${d.tipo} ${d.on ? 'on' : 'off'}`);
        clearTimeout(this.tmr);
        this.tmr = setTimeout(() => this.#oportunidades(), 500);
        return;
      }
      if (d.on) {
        sv.incl = sv.incl.filter((t) => frase(t) !== d.id);
        if (sv.ultimo && frase(sv.ultimo) === d.id) sv.ultimo = null;
        this.#guardaServ(sv);
        return this.#repinta();
      }
      this.#activa(sv, d.label, { tipo: d.tipo === 'aprendido' || d.tipo === 'nucleo' || d.tipo === 'relacionado' || d.tipo === 'tesauro' || d.tipo === 'incluido' ? d.tipo : 'aprendido', padre: d.padre || null });
      this.#guardaServ(sv);
      this.#repinta();
      this.#conDerivadas(sv, [d.label]).then(() => { if (this.sel === sv.id) this.#repinta(); });
    });
    const pos = () => {
      L.attr('x1', (d) => d.source.x).attr('y1', (d) => d.source.y).attr('x2', (d) => d.target.x).attr('y2', (d) => d.target.y);
      N.attr('transform', (d) => `translate(${d.x},${d.y})`);
    };
    pos();
    sim.on('tick', pos);
  }

  // ---------------------------------------------------------------- oportunidades
  #activos() {
    const s = this.#serv();
    const terms = [...new Set(s.incl.map(frase))].filter(Boolean);
    return { s, terms, cpv: s.cpv || [] };
  }

  async #oportunidades() {
    const { s, terms, cpv } = this.#activos();
    const box = this.el.querySelector('.svops');
    box.innerHTML = `<div class="svops-h"><div class="kicker">${this.T.ops}</div>
      <div class="segs"><button data-act="tab" data-t="lic" class="${this.tab === 'lic' ? 'on' : ''}">Licitaciones<i class="n-lic"></i></button>
      <button data-act="tab" data-t="ted" class="${this.tab === 'ted' ? 'on' : ''}">Diario UE<i class="n-ted"></i></button>
      <button data-act="tab" data-t="sub" class="${this.tab === 'sub' ? 'on' : ''}">Subvenciones<i class="n-sub"></i></button></div>
      <div class="svops-acc"><button class="btn mini" data-act="visto">Marcar visto</button><button class="btn mini" data-act="csv">CSV</button></div></div>
      <div class="svops-b"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>`;
    if (!terms.length && !cpv.length) { box.querySelector('.svops-b').innerHTML = '<div class="empty">Activa algún término del mapa.</div>'; return; }
    const seq = (this.seq = (this.seq || 0) + 1);
    // las tres fuentes en paralelo; se pinta la pestaña activa
    const [lic, ted, sub] = await Promise.all([this.#lic().catch((e) => ({ error: e.message })), this.#ted().catch((e) => ({ error: e.message })), this.#sub().catch((e) => ({ error: e.message }))]);
    if (seq !== this.seq) return;
    this.res = { lic, ted, sub };
    const nuevas = (lic.rows || []).filter((r) => r.publicado > s.visto).length + (ted.rows || []).filter((n) => n.publicado > s.visto).length + (sub.rows || []).filter(([x]) => x.fechaRecepcion > s.visto).length;
    this.#actualiza(s.id, { cuenta: { lic: lic.total || 0, ted: (ted.rows || []).length, sub: (sub.rows || []).length }, nuevas });
    const it = this.el.querySelector(`[data-cnt="${s.id}"]`);
    if (it) it.textContent = `${num(lic.total || 0)} licitaciones · ${num((ted.rows || []).length)} TED · ${num((sub.rows || []).length)} ayudas`;
    box.querySelector('.n-lic').textContent = num(lic.total || 0);
    box.querySelector('.n-ted').textContent = num((ted.rows || []).length);
    box.querySelector('.n-sub').textContent = num((sub.rows || []).length);
    this.#pintaTab();
  }

  #pintaTab() {
    const b = this.el.querySelector('.svops-b');
    const s = this.#serv();
    const { terms } = this.#activos();
    const marca = (txt) => {
      let h = esc(txt);
      const n = normalize(txt);
      const hits = terms.filter((t) => n.includes(t)).sort((a, c) => c.length - a.length).slice(0, 4);
      return { h, hits };
    };
    if (this.tab === 'lic') {
      const L = this.res.lic;
      if (L.error) return (b.innerHTML = `<div class="note">${esc(L.error)}</div>`);
      b.innerHTML = `<div class="hint small" style="padding:0 0 8px"><b>${num(L.total)}</b> licitaciones en plazo encajan (${eur(L.imp)}) · ordenadas por encaje. ${'<span class="src">PLACSP sincronizado</span>'}</div>` +
        L.rows.map((r) => {
          const { hits } = marca(r.titulo);
          const d = diasHasta(r.plazo);
          return `<div class="trow" data-tender="${esc(r.id)}" data-org="${r.org}">${r.publicado > s.visto ? '<span class="b mrr" style="float:right">nueva</span>' : ''}
            <div class="tt">${esc(r.titulo)}</div>
            <div class="sc-tags" style="margin-top:6px">${hits.map((h) => `<span class="tag t-fin">${esc(h)}</span>`).join('')}${r.cpvhit ? '<span class="tag t-ben">CPV</span>' : ''}<span class="tag t-ins">encaje ${r.score}</span></div>
            <div class="tm"><span class="org">${esc(r.org_nombre || '')}</span>${d != null && d >= 0 ? `<span class="plazo">cierra en ${d} d</span>` : ''}<b>${eur(r.importe)}</b></div></div>`;
        }).join('') || '<div class="empty">Ninguna licitación en plazo encaja ahora.</div>';
    } else if (this.tab === 'ted') {
      const T = this.res.ted;
      if (T.error) return (b.innerHTML = `<div class="note">TED no responde (${esc(T.error)}).</div>`);
      this.tedCache = new Map(T.rows.map((n) => [n.id, n]));
      b.innerHTML = `<div class="hint small" style="padding:0 0 8px"><b>${T.rows.length}</b> anuncios en plazo (últimos 60 días) · <span class="src vivo"><span class="live-dot"></span>TED en directo</span></div>` +
        T.rows.map((n) => {
          const { hits } = marca(n.titulo);
          return `<div class="trow" data-ted="${esc(n.id)}">${n.publicado > s.visto ? '<span class="b mrr" style="float:right">nueva</span>' : ''}<div class="tt">${esc(n.titulo)}</div>
          <div class="sc-tags" style="margin-top:6px">${hits.map((h) => `<span class="tag t-fin">${esc(h)}</span>`).join('')}</div>
          <div class="tm"><span class="org">${esc(n.comprador)}</span><span class="plazo">cierra en ${diasHasta(n.plazo)} d</span><b>${eur(n.importe)}</b></div></div>`;
        }).join('') || '<div class="empty">Ningún anuncio en plazo.</div>';
      b.onclick = (e) => { const r = e.target.closest('[data-ted]'); if (r) { const n = this.tedCache.get(r.dataset.ted); this.a.showTed(n, this.a.buscarEntidad(n.comprador)); } };
      return;
    } else {
      const S = this.res.sub;
      if (S.error) return (b.innerHTML = `<div class="note">BDNS no responde (${esc(S.error)}).</div>`);
      b.innerHTML = `<div class="hint small" style="padding:0 0 8px"><b>${S.rows.length}</b> convocatorias abiertas que encajan (revisadas ${num(S.revisadas)}) · <span class="src vivo"><span class="live-dot"></span>BDNS en directo</span><br>Ayudas que pueden financiar este servicio a tus clientes, o que una administración puede gestionar contigo.</div><div class="panel-convs"></div>`;
      const cont = b.querySelector('.panel-convs');
      for (const [x, c, t] of S.rows) {
        cont.insertAdjacentHTML('beforeend', tarjetaConv(x, this.#org(x)));
        const row = cont.lastElementChild;
        pintaDetalle(row, c);
        row.querySelector('.sc-tags').insertAdjacentHTML('afterbegin', `<span class="tag t-tipo">«${esc(t)}»</span>`);
      }
      if (!S.rows.length) cont.innerHTML = '<div class="empty">Ninguna convocatoria abierta encaja ahora mismo.</div>';
    }
    b.onclick = (e) => {
      const fl = e.target.closest('[data-flujo]');
      if (fl) { e.stopPropagation(); return this.a.flujoConvocatoria(fl.dataset.flujo, fl.dataset.org === '' ? -1 : +fl.dataset.org); }
      const t = e.target.closest('[data-tender]');
      if (t) return this.a.showTender(t.dataset.tender, +t.dataset.org);
      const c = e.target.closest('[data-conv]');
      if (c) return this.a.showConvocatoria(c.dataset.conv, c.dataset.org === '' ? -1 : +c.dataset.org);
    };
  }

  #org(x) {
    return this.bdnsMap[`${x.nivel1}|${x.nivel2}|${x.nivel3}`] ?? this.bdnsMap[`${x.nivel1}|${x.nivel2}|${x.nivel2}`] ?? '';
  }

  // licitaciones en plazo (PLACSP sincronizado) puntuadas por encaje
  async #lic() {
    const q = sqlServicio(this.#serv());
    const where = `estado = 'PUB' AND (plazo IS NULL OR plazo >= ${lit(hoy())}) AND ${q.cond}`;
    const [agg] = await sql(`SELECT count(*) n, sum(importe) imp FROM lic WHERE ${where}`);
    const rows = await sql(`SELECT id, titulo, org, org_nombre, importe, publicado, plazo, ${q.score} score, (${q.cpvCond}) cpvhit FROM lic WHERE ${where} ORDER BY score DESC, plazo ASC LIMIT 80`);
    return { total: agg.n, imp: agg.imp, rows };
  }

  // TED en directo: los términos más específicos
  async #ted() {
    const esp = especificos(this.#serv(), this.S, 8);
    if (!esp.length) return { rows: [] };
    const r = await tedQueryOr(esp, { limit: 60, dias: 60 });
    return { rows: r.notices.filter((n) => n.plazo && n.plazo >= hoy() && !excluido(this.#serv(), n.titulo)) };
  }

  // BDNS en directo: convocatorias recientes por término; se revisa el plazo de cada una
  async #sub() {
    const esp = especificos(this.#serv(), this.S, 5);
    const vistos = new Map();
    for (const t of esp) {
      const r = await bdns.convocatorias({ descripcion: t, descripcionTipoBusqueda: 1, pageSize: 20 }).catch(() => ({ content: [] }));
      for (const x of r.content || []) if (!vistos.has(x.numeroConvocatoria) && !excluido(this.#serv(), x.descripcion)) vistos.set(x.numeroConvocatoria, [x, t]);
    }
    const dets = await Promise.all([...vistos.values()].map(([x, t]) => bdns.detalle(x.numeroConvocatoria).then((c) => [x, c, t]).catch(() => null)));
    const rows = dets.filter(Boolean).filter(([, c]) => { const e = estadoConv(c); return e.abierta === true || e.proxima; })
      .sort((a, b) => (a[1].fechaFinSolicitud || '9999').localeCompare(b[1].fechaFinSolicitud || '9999'));
    return { rows, revisadas: vistos.size };
  }

  #csv() {
    const s = this.#serv(), R = this.res || {};
    const filas = [
      ...(R.lic?.rows || []).map((r) => ({ servicio: s.nombre, fuente: 'PLACSP', titulo: r.titulo, organismo: r.org_nombre, importe: r.importe, plazo: r.plazo, encaje: r.score, id: r.id })),
      ...(R.ted?.rows || []).map((n) => ({ servicio: s.nombre, fuente: 'TED', titulo: n.titulo, organismo: n.comprador, importe: n.importe, plazo: n.plazo, encaje: '', id: n.id })),
      ...(R.sub?.rows || []).map(([x, c]) => ({ servicio: s.nombre, fuente: 'BDNS', titulo: x.descripcion, organismo: x.nivel3 || x.nivel2, importe: c.presupuestoTotal, plazo: c.fechaFinSolicitud || '', encaje: '', id: x.numeroConvocatoria })),
    ];
    descargarCSV(`oportunidades_${s.nombre.replace(/\W+/g, '_')}_${hoy()}.csv`, filas);
  }

  // informe imprimible (o «Guardar como PDF») de las oportunidades del servicio
  #informe() {
    const s = this.#serv(), R = this.res || {};
    const { terms } = this.#activos();
    const w = window.open('', '_blank');
    const fila = (a, b, c, d) => `<tr><td>${esc(a)}</td><td>${esc(b || '')}</td><td style="text-align:right">${esc(c)}</td><td>${esc(d || '')}</td></tr>`;
    w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Oportunidades · ${esc(s.nombre)}</title>
      <style>body{font:12px/1.45 'Segoe UI',Arial,sans-serif;color:#0f2742;margin:28px}h1{font:600 22px Georgia,serif;margin:0 0 4px}h2{font:600 15px Georgia,serif;margin:22px 0 6px;color:#1b4f9c}
      .m{color:#44587a;margin-bottom:14px}table{width:100%;border-collapse:collapse}th,td{border-bottom:1px solid #e3e8f0;padding:5px 6px;vertical-align:top}th{text-align:left;font-size:10.5px;text-transform:uppercase;color:#7d8ca6}
      .t{display:inline-block;border:1px solid #cddcf5;background:#e8f0fc;color:#1b4f9c;border-radius:4px;padding:0 5px;margin:1px;font-size:10.5px}</style></head><body>
      <div style="font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;color:#7d8ca6">ATLAS·SP · Informe de oportunidades · ${fecha(hoy())}</div>
      <h1>${esc(s.nombre)}</h1><div class="m">Términos del mapa semántico: ${terms.map((t) => `<span class="t">${esc(t)}</span>`).join(' ')}${(s.cpv || []).length ? ` · CPV: ${s.cpv.join(', ')}` : ''}</div>
      <h2>Licitaciones en plazo (Plataforma de Contratación, sincronizada) · ${num(R.lic?.total || 0)}</h2><table><tr><th>Objeto</th><th>Órgano</th><th>Importe</th><th>Fin de plazo</th></tr>
      ${(R.lic?.rows || []).slice(0, 40).map((r) => fila(r.titulo, r.org_nombre, eur(r.importe), fecha(r.plazo))).join('')}</table>
      <h2>Anuncios en el Diario Oficial de la UE (TED, consulta en directo) · ${(R.ted?.rows || []).length}</h2><table><tr><th>Objeto</th><th>Comprador</th><th>Valor</th><th>Fin de plazo</th></tr>
      ${(R.ted?.rows || []).map((n) => fila(n.titulo, n.comprador, eur(n.importe), fecha(n.plazo))).join('')}</table>
      <h2>Subvenciones abiertas que encajan (BDNS, consulta en directo) · ${(R.sub?.rows || []).length}</h2><table><tr><th>Convocatoria</th><th>Órgano</th><th>Presupuesto</th><th>Fin de solicitudes</th></tr>
      ${(R.sub?.rows || []).map(([x, c]) => fila(x.descripcion, x.nivel3 || x.nivel2, eur(c.presupuestoTotal), c.fechaFinSolicitud ? fecha(c.fechaFinSolicitud) : estadoConv(c).txt)).join('')}</table>
      <p style="color:#7d8ca6;margin-top:20px">Fuentes oficiales: PLACSP (sincronizada), TED y BDNS (consultadas en directo al generar el informe). Compruebe cada expediente en su fuente antes de presentar oferta o solicitud.</p>
      <script>setTimeout(()=>print(),400)</script></body></html>`);
    w.document.close();
  }
}
