// Inteligencia de negocio: cuadro de mando configurable, seguimientos de mercado y fichas de empresa.
import { sql, lit, biTablas, ejecucionCohesion, tedAdjudicataria, bdns, tablaOrgAdmin } from '../data/provider.js';
import { METRICAS, DIMENSIONES, PERIODOS, consulta, etiquetar, corrigeAdmin, where, terminos, UE, desdePeriodo } from './consulta.js';
import { fmt, barras, columnas, lineas, leyenda, tabla, vacio, ejecucion, SERIE } from './graficos.js';
import { panorama } from './panorama.js';
import { servicios, familias, opcionesPerfiles } from '../servicios/modelo.js';
import { EditorCampos, normalizaCampos, limpiaViejos, hayCampos, sqlCampos, nombreCampos } from '../servicios/campos.js';
import { analizaSub } from './mercadoSub.js';
import { cartera } from '../cartera/cartera.js';
import { esc, num, fecha, normalize, descargarCSV, ADMIN_STYLE } from '../util.js';

const C_CUADRO = 'atlas.cuadro.v1';
const hoy = () => new Date().toISOString().slice(0, 10);

// Plan de Recuperación: la Comisión no publica una API abierta de desembolsos (su marcador es una aplicación Qlik).
// Cifras oficiales con su fuente y fecha; revisar en cada nuevo desembolso.
import { miMercado } from './mimercado.js';
import { ejecucionFondos } from './ejecucion.js';
export const MRR_OFICIAL = {
  recibido: 78000e6, porcentaje: 0.765, hitos: 338, actualizado: '2026-08-11',
  ultimo: { importe: 6234e6, fecha: '2026-08-11', texto: 'Sexto desembolso' },
  fuentes: [
    ['Ministerio de Hacienda · sexto desembolso', 'https://www.hacienda.gob.es/es-es/prensa/noticias/paginas/2026/20260811-np-pago-sexto-desembolso-prtr.aspx'],
    ['Marcador de Recuperación y Resiliencia (Comisión Europea)', 'https://ec.europa.eu/economy_finance/recovery-and-resilience-scoreboard/disbursements.html'],
  ],
};

const FONDO_COH = { EAFRD: 'FEADER', ERDF: 'FEDER', 'ESF+': 'FSE+', CF: 'Fondo de Cohesión', JTF: 'Transición Justa', EMFAF: 'FEMPA', AMIF: 'FAMI (asilo y migración)', BMVI: 'IGFV (fronteras y visados)', ISF: 'FSI (seguridad interior)', 'ERDF/ESF+': 'FEDER y FSE+' };


const W_DEF = [
  { tipo: 'kpi', metrica: 'imp_lic' }, { tipo: 'kpi', metrica: 'imp_ue' }, { tipo: 'kpi', metrica: 'imp_prtr' }, { tipo: 'kpi', metrica: 'n_lic' },
  { tipo: 'kpi', metrica: 'en_plazo' }, { tipo: 'kpi', metrica: 'imp_adj' }, { tipo: 'kpi', metrica: 'baja' }, { tipo: 'kpi', metrica: 'ofertas' },
  { tipo: 'graf', titulo: 'Importe licitado al mes: total y con fondos UE', metricas: ['imp_lic', 'imp_ue'], dim: 'mes', vis: 'lineas', ancho: 2 },
  { tipo: 'cohesion', titulo: 'Ejecución de los fondos de cohesión 2021-2027 en España', ancho: 2 },
  { tipo: 'graf', titulo: 'Importe licitado por comunidad (lugar de ejecución)', metricas: ['imp_lic'], dim: 'ej', vis: 'barras', ancho: 2, top: 19 },
  { tipo: 'mrr', titulo: 'Plan de Recuperación (MRR)', ancho: 2 },
  { tipo: 'graf', titulo: 'Licitado con fondos europeos, por fondo', metricas: ['imp_ue'], dim: 'fondo', vis: 'barras', ancho: 2 },
  { tipo: 'graf', titulo: 'Licitaciones de mis familias de keywords', metricas: ['n_lic'], dim: 'familia', vis: 'barras', ancho: 2 },
  { tipo: 'graf', titulo: 'Licitaciones de mis servicios', metricas: ['n_lic'], dim: 'servicio', vis: 'barras', ancho: 2 },
  { tipo: 'graf', titulo: 'Empresas con más importe adjudicado', metricas: ['imp_adj'], dim: 'empresa', vis: 'barras', ancho: 2, top: 12 },
  { tipo: 'graf', titulo: 'Órganos que más licitan', metricas: ['imp_lic'], dim: 'organo', vis: 'barras', ancho: 2, top: 12 },
  { tipo: 'graf', titulo: 'Baja media por tipo de contrato', metricas: ['baja'], dim: 'tipo', vis: 'barras', ancho: 2 },
  { tipo: 'graf', titulo: 'Lotes con una sola oferta, por administración', metricas: ['unica'], dim: 'admin', vis: 'barras', ancho: 2 },
].map((w, i) => ({ id: 'w' + i, ancho: 1, ...w }));

const leeCuadro = () => { try { return JSON.parse(localStorage.getItem(C_CUADRO)) || null; } catch { return null; } };

export class Inteligencia {
  constructor(el, { graph, meta, actions }) {
    this.el = el;
    this.g = graph;
    this.meta = meta;
    this.a = actions;
    this.tab = 'panorama';
    const c = leeCuadro();
    this.widgets = c?.widgets || structuredClone(W_DEF);
    this.global = c?.global || { periodo: 'cob', ca: '', servicio: '' };
    this.mercado = { modo: 'lic', campos: normalizaCampos({}), cpv: '', ca: '', tipo: '', fondo: '', periodo: 'todo' };
    this.empresa = null;
    this.iniciado = false;
  }

  guarda() { localStorage.setItem(C_CUADRO, JSON.stringify({ widgets: this.widgets, global: this.global })); }
  get cob() { return this.meta.cobertura; }

  abrir(tab = this.tab, opts = {}) {
    this.tab = tab;
    if (opts.mercado) {
      this.mercado = { ...this.mercado, ...opts.mercado };
      // accesos antiguos (servicio, terminos) → campos semánticos
      if (opts.mercado.servicio || opts.mercado.terminos || opts.mercado.campos) { this.mercado.campos = normalizaCampos(opts.mercado); limpiaViejos(this.mercado); }
    }
    if (opts.empresa) this.empresa = opts.empresa;
    if (opts.volver) this.empresa = null;
    if (opts.buscar) { this.empresa = null; this.buscar = opts.buscar; }
    this.iniciado = true;
    this.a.onIntelTab?.(tab);
    this.pinta();
  }

  pinta() {
    const comp = this.tab === 'empresas';
    const tabs = comp ? [['empresas', 'Empresas adjudicatarias']] : [['panorama', 'Panorama'], ['cuadro', 'Mi cuadro de mando'], ['mercado', 'Análisis de mercados'], ['mimercado', 'Mi mercado en el mapa'], ['ejecucion', 'Ejecución de fondos']];
    document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.view === (comp ? 'competencia' : 'mercado')));
    this.el.innerHTML = `<div class="bi-wrap"><div class="bi-head"><div><div class="kicker">${comp ? 'Competencia' : 'Mercado'}</div><h2>${{ panorama: 'Panorama del mercado público', cuadro: 'Mi cuadro de mando', mercado: 'Análisis de mercados', mimercado: 'Mi mercado en el mapa', ejecucion: 'Ejecución de fondos por organismo', empresas: 'Competencia: quién gana y cómo' }[this.tab]}</h2></div>
      <div class="segs bi-tabs">${tabs.map(([k, v]) => `<button data-tab="${k}" class="${k === this.tab ? 'on' : ''}">${v}</button>`).join('')}</div></div>
      <div class="bi-body"></div></div>`;
    this.el.querySelector('.bi-tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) this.abrir(b.dataset.tab); };
    const body = this.el.querySelector('.bi-body');
    if (this.tab === 'panorama') { body.innerHTML = '<div class="pn"></div>'; panorama(body.firstChild, { g: this.g, meta: this.meta, a: this.a, abrir: (t, o) => this.abrir(t, o) }).catch((e) => (body.firstChild.insertAdjacentHTML('beforeend', `<div class="note">No se pudo completar el panorama: ${esc(e.message)}</div>`))); }
    if (this.tab === 'cuadro') this.#cuadro(body);
    if (this.tab === 'mercado') this.#mercado(body);
    if (this.tab === 'empresas') this.#empresas(body);
    if (this.tab === 'mimercado') { this.pMM ??= document.createElement('div'); body.appendChild(this.pMM); miMercado(this.pMM, { a: this.a, meta: this.meta }); }
    if (this.tab === 'ejecucion') { this.pEJ ??= document.createElement('div'); body.appendChild(this.pEJ); ejecucionFondos(this.pEJ, { g: this.g, a: this.a }); }
  }

  #opts(o, sel, vacio) { return (vacio ? `<option value="">${vacio}</option>` : '') + Object.entries(o).map(([k, v]) => `<option value="${esc(k)}" ${String(sel) === String(k) ? 'selected' : ''}>${esc(v)}</option>`).join(''); }
  #optServicios(sel, vacio = 'Todos') { return opcionesPerfiles(sel, vacio); }
  #fuente() {
    const c = this.cob || {};
    return `Plataforma de Contratación · sincronizado ${fecha((c.sincronizado || '').slice(0, 10))}`;
  }

  // ================================================================ CUADRO DE MANDO
  #cuadro(body) {
    const G = this.global;
    body.innerHTML = `<div class="bi-filtros">
        <label>Periodo<select data-g="periodo">${this.#opts(PERIODOS, G.periodo)}</select></label>
        <label>Comunidad<select data-g="ca">${this.#opts(this.meta.ccaa, G.ca, 'Toda España')}</select></label>
        <label>Servicio o familia<select data-g="servicio">${this.#optServicios(G.servicio)}</select></label>
        <div class="bi-acc"><button class="btn primary" data-c="nuevo">+ Añadir gráfica</button><button class="btn" data-c="reset" title="Volver al cuadro inicial">Restaurar</button></div></div>
      <div class="bi-nota">Los datos de licitación se recalculan en tu navegador con cada sincronización diaria (cobertura completa desde mayo de 2026). La ejecución de los fondos de cohesión se consulta en directo a la Comisión Europea. Los filtros de arriba se aplican a todas las gráficas.</div>
      <div class="bi-grid"></div>`;
    body.querySelectorAll('[data-g]').forEach((s) => (s.onchange = () => { G[s.dataset.g] = s.value; this.guarda(); this.#pintaWidgets(); }));
    body.querySelector('[data-c=nuevo]').onclick = () => this.#editor();
    body.querySelector('[data-c=reset]').onclick = () => { if (confirm('¿Restaurar el cuadro de mando inicial? Se perderán tus gráficas personalizadas.')) { this.widgets = structuredClone(W_DEF); this.guarda(); this.#pintaWidgets(); } };
    this.#pintaWidgets();
  }

  #pintaWidgets() {
    const grid = this.el.querySelector('.bi-grid');
    grid.innerHTML = this.widgets.map((w) => `<div class="bi-card ${w.tipo === 'kpi' ? 'kpi' : ''}" style="grid-column: span ${w.ancho || 1}" data-w="${w.id}">
      <div class="bi-ch"><span class="bi-tt">${esc(w.titulo || METRICAS[w.metrica]?.nombre || '')}</span>
        <span class="bi-tools"><button data-wa="editar" title="Editar">✎</button><button data-wa="arriba" title="Mover antes">↑</button><button data-wa="abajo" title="Mover después">↓</button><button data-wa="quitar" title="Quitar">✕</button></span></div>
      <div class="bi-cb"><div class="loadingbar"></div></div><div class="bi-src"></div></div>`).join('');
    grid.onclick = (e) => {
      const b = e.target.closest('[data-wa]');
      if (!b) return;
      const id = b.closest('[data-w]').dataset.w, i = this.widgets.findIndex((w) => w.id === id);
      const a = b.dataset.wa;
      if (a === 'editar') return this.#editor(this.widgets[i]);
      if (a === 'quitar') this.widgets.splice(i, 1);
      if (a === 'arriba' && i > 0) [this.widgets[i - 1], this.widgets[i]] = [this.widgets[i], this.widgets[i - 1]];
      if (a === 'abajo' && i < this.widgets.length - 1) [this.widgets[i + 1], this.widgets[i]] = [this.widgets[i], this.widgets[i + 1]];
      this.guarda();
      this.#pintaWidgets();
    };
    // de uno en uno: DuckDB-WASM procesa las consultas en cola
    (async () => {
      for (const w of this.widgets) {
        const card = grid.querySelector(`[data-w="${w.id}"]`);
        if (!card) continue;
        try { await this.#widget(w, card); } catch (e) { vacio(card.querySelector('.bi-cb'), 'No disponible ahora: ' + e.message); }
      }
    })();
  }

  #filtroGlobal(w) {
    const G = this.global, f = { ...(w.filtro || {}) };
    f.periodo = f.periodo || G.periodo;
    if (G.ca && !f.ca) f.ca = G.ca;
    if (G.servicio && !f.servicio && w.dim !== 'servicio') f.servicio = G.servicio;
    return f;
  }

  async #widget(w, card) {
    const cb = card.querySelector('.bi-cb'), src = card.querySelector('.bi-src');
    if (w.tipo === 'cohesion') return this.#wCohesion(cb, src);
    if (w.tipo === 'mrr') return this.#wMrr(cb, src);
    const filtro = this.#filtroGlobal(w);
    if (w.tipo === 'kpi') {
      const M = METRICAS[w.metrica];
      const [r] = await consulta({ metrica: w.metrica, filtro, cobertura: this.cob });
      cb.innerHTML = `<div class="bi-kv">${fmt(r.v, M.fmt)}</div><div class="bi-ks">${M.sinPeriodo ? 'a día de hoy' : esc(PERIODOS[filtro.periodo])}${filtro.ca ? ' · ' + esc(this.meta.ccaa[filtro.ca]) : ''}${M.ayuda ? `<span class="bi-q" title="${esc(M.ayuda)}">?</span>` : ''}</div>`;
      src.textContent = M.t === 'ba' ? `${num(r.n)} lotes adjudicados · PLACSP` : 'PLACSP';
      return;
    }
    if ((w.dim === 'servicio' && !servicios.lista().length) || (w.dim === 'familia' && !familias.lista().length)) {
      const fam = w.dim === 'familia';
      cb.innerHTML = `<div class="bi-vacio">${fam ? 'Aún no has creado familias de keywords.' : 'Aún no has definido tus servicios.'}<br><button class="btn mini primary" data-ir="1" style="margin-top:10px">${fam ? 'Crear mis familias' : 'Crear mis servicios'}</button></div>`;
      cb.querySelector('[data-ir]').onclick = () => this.a.openEspacio(fam ? 'familias' : 'servicios');
      return;
    }
    const ms = w.metricas || [w.metrica];
    const M = METRICAS[ms[0]];
    const series = [];
    for (const m of ms) {
      let filas = await consulta({ metrica: m, dim: w.dim, filtro, top: w.top || 12, cobertura: this.cob });
      filas = await etiquetar(filas, w.dim, { g: this.g, meta: this.meta });
      if (w.dim === 'admin') filas = corrigeAdmin(filas, m).sort((a, b) => (b.v || 0) - (a.v || 0));
      series.push({ nombre: METRICAS[m].nombre, filas });
    }
    const onClick = (r) => {
      if (w.dim === 'organo') this.a.ficha(+r.k);
      if (w.dim === 'empresa') this.abrir('empresas', { empresa: { clave: r.k, nombre: r.etiqueta } });
      if (w.dim === 'ca') { this.global.ca = r.k; this.guarda(); this.pinta(); }
      if (w.dim === 'organo' || w.dim === 'empresa' || w.dim === 'ca') return;
      if (w.dim === 'servicio' || w.dim === 'familia') this.abrir('mercado', { mercado: { nombre: r.etiqueta, servicio: r.k, terminos: '', cpv: '' } });
    };
    if (w.vis === 'tabla') tabla(cb, series[0].filas, { f: M.fmt, nombre: M.nombre, dimNombre: DIMENSIONES[w.dim].nombre });
    else if (w.vis === 'lineas' || (w.dim === 'mes' && w.vis !== 'barras')) { lineas(cb, series, { f: M.fmt }); cb.insertAdjacentHTML('afterbegin', leyenda(series)); }
    else if (w.vis === 'columnas') columnas(cb, series[0].filas, { f: M.fmt });
    else barras(cb, series[0].filas, { f: M.fmt, onClick, max: w.top || 14 });
    src.textContent = `${PERIODOS[filtro.periodo]} · ${this.#fuente()}`;
  }

  async #wCohesion(cb, src) {
    const progs = await ejecucionCohesion();
    const porFondo = new Map();
    for (const p of progs) {
      const f = porFondo.get(p.fondo) || { etiqueta: FONDO_COH[p.fondo] || p.fondo, plan: 0, pagado: 0, titulo: p.fondo };
      f.plan += p.plan; f.pagado += p.pagado; porFondo.set(p.fondo, f);
    }
    const tot = progs.reduce((a, p) => ({ plan: a.plan + p.plan, pagado: a.pagado + p.pagado }), { plan: 0, pagado: 0 });
    const fondos = [...porFondo.values()].map((f) => ({ ...f, tasa: f.pagado / f.plan })).sort((a, b) => b.plan - a.plan);
    cb.innerHTML = `<div class="bi-coh-top"><div><div class="bi-kv">${fmt(tot.pagado / tot.plan, 'pct')}</div><div class="bi-ks">pagado por la UE de ${fmt(tot.plan, 'eur')} planificados</div></div>
      <select class="bi-coh-sel"><option value="fondo">Por fondo</option><option value="prog">Por programa (menor ejecución primero)</option></select></div><div class="bi-coh"></div>`;
    const pinta = (modo) => ejecucion(cb.querySelector('.bi-coh'), modo === 'fondo' ? fondos
      : progs.map((p) => ({ ...p, etiqueta: p.titulo.replace(/\s*-\s*(ERDF|ESF\+|EMFAF|JTF|AMIF|BMVI|ISF)$/i, '') + ' · ' + (FONDO_COH[p.fondo] || p.fondo) })).sort((a, b) => a.tasa - b.tasa).slice(0, 25));
    cb.querySelector('.bi-coh-sel').onchange = (e) => pinta(e.target.value);
    pinta('fondo');
    src.innerHTML = `<span class="live-dot"></span> En directo · <a href="https://cohesiondata.ec.europa.eu/" target="_blank" rel="noopener">Plataforma de datos abiertos de Cohesión (Comisión Europea)</a> · año ${esc(progs[0]?.anio || '')} · pagos netos (prefinanciación + pagos intermedios) sobre el plan vigente`;
  }

  async #wMrr(cb, src) {
    const R = MRR_OFICIAL;
    const [lic] = await consulta({ metrica: 'imp_prtr', filtro: { periodo: 'todo' }, cobertura: this.cob });
    const [adj] = await sql(`SELECT sum(importe) v, count(*) n FROM ba WHERE list_contains(fondos, 'PRTR')`);
    let conv = null;
    try { conv = (await bdns.convocatorias({ mrr: 'true', pageSize: 1 })).totalElements; } catch { /* BDNS no disponible */ }
    cb.innerHTML = `<div class="bi-mrr"><div><div class="bi-kv">${fmt(R.recibido, 'eur')}</div><div class="bi-ks">recibidos de Bruselas (${fmt(R.porcentaje, 'pct')} de lo asignado) · ${R.hitos} hitos y objetivos cumplidos</div>
        <div class="bi-ej-bar big"><i style="width:${R.porcentaje * 100}%"></i></div>
        <div class="bi-ks">Último: ${esc(R.ultimo.texto)}, ${fmt(R.ultimo.importe, 'eur')} (${fecha(R.ultimo.fecha)})</div></div>
      <div class="bi-mini"><div><b>${fmt(lic.v, 'eur')}</b><span>licitados con marca PRTR (${num(lic.n)} expedientes sincronizados)</span></div>
        <div><b>${fmt(adj.v, 'eur')}</b><span>adjudicados con marca PRTR (${num(adj.n)} lotes)</span></div>
        ${conv != null ? `<div><b>${num(conv)}</b><span>convocatorias MRR en la BDNS (en directo)</span></div>` : ''}</div></div>`;
    src.innerHTML = `Desembolsos: cifra oficial a ${fecha(R.actualizado)}, sin API abierta de la Comisión. Fuentes: ${R.fuentes.map(([t, u]) => `<a href="${u}" target="_blank" rel="noopener">${esc(t)}</a>`).join(', ')}. Licitado y adjudicado: PLACSP. Convocatorias: BDNS en directo.`;
  }

  #editor(w) {
    const nuevo = !w;
    w = structuredClone(w || { id: 'w' + Date.now().toString(36), tipo: 'graf', metricas: ['n_lic'], dim: 'servicio', vis: 'barras', ancho: 2, filtro: {} });
    const f = w.filtro || {};
    const optM = (sel) => this.#opts(Object.fromEntries(Object.entries(METRICAS).map(([k, v]) => [k, v.nombre])), sel);
    const dlg = document.createElement('div');
    dlg.className = 'modal-bg';
    dlg.innerHTML = `<div class="modal bi-ed"><h3>${nuevo ? 'Nueva gráfica' : 'Editar gráfica'}</h3>
      <div class="grid2"><label>Tipo<select name="tipo">${this.#opts({ graf: 'Gráfica', kpi: 'Indicador (una cifra)', cohesion: 'Ejecución fondos de cohesión', mrr: 'Plan de Recuperación' }, w.tipo)}</select></label>
        <label>Título<input name="titulo" value="${esc(w.titulo || '')}" placeholder="Se propone uno automático"></label></div>
      <div class="grid2 e-graf e-kpi"><label>Qué medir<select name="m1">${optM((w.metricas || [w.metrica])[0])}</select></label>
        <label class="e-graf">Comparar con (opcional, misma unidad)<select name="m2"><option value="">—</option>${optM((w.metricas || [])[1])}</select></label></div>
      <div class="grid2 e-graf"><label>Agrupar por<select name="dim">${this.#opts(Object.fromEntries(Object.entries(DIMENSIONES).map(([k, v]) => [k, v.nombre])), w.dim)}</select></label>
        <label>Visualización<select name="vis">${this.#opts({ barras: 'Barras', lineas: 'Líneas (por mes)', columnas: 'Columnas (distribución)', tabla: 'Tabla' }, w.vis)}</select></label></div>
      <div class="grid2"><label>Ancho<select name="ancho">${this.#opts({ 1: 'Estrecho (1/4)', 2: 'Medio (1/2)', 4: 'Completo' }, w.ancho)}</select></label>
        <label class="e-graf">Elementos<input name="top" type="number" min="3" max="40" value="${w.top || 12}"></label></div>
      <h4 class="e-graf e-kpi">Filtros propios <small>(se suman a los generales del cuadro)</small></h4>
      <div class="grid2 e-graf e-kpi"><label>Términos en el título <small>separados por comas: cualquiera</small><input name="terminos" value="${esc(f.terminos || '')}" placeholder="EDIL, DUSI, agenda urbana"></label>
        <label>Servicio<select name="servicio">${this.#optServicios(f.servicio)}</select></label>
        <label>Comunidad<select name="ca">${this.#opts(this.meta.ccaa, f.ca, 'La del cuadro')}</select></label>
        <label>Tipo de contrato<select name="tipoc">${this.#opts(this.meta.codigos.tipo, f.tipo, 'Todos')}</select></label>
        <label>Financiación<select name="fondo">${this.#opts({ UE: 'Cualquier fondo UE', PRTR: 'Plan de Recuperación', FEDER: 'FEDER', 'FSE+': 'FSE+', FEADER: 'FEADER', FEMP: 'FEMP' }, f.fondo, 'Indiferente')}</select></label>
        <label>Periodo<select name="periodo">${this.#opts(PERIODOS, f.periodo, 'El del cuadro')}</select></label></div>
      <div class="bi-ed-acc"><button class="btn" data-e="cancelar">Cancelar</button><button class="btn primary" data-e="ok">${nuevo ? 'Añadir al cuadro' : 'Guardar'}</button></div></div>`;
    document.body.appendChild(dlg);
    const v = (n) => dlg.querySelector(`[name=${n}]`).value;
    const vis = () => { const t = v('tipo'); dlg.querySelectorAll('.e-graf').forEach((x) => (x.hidden = t !== 'graf' && !(t === 'kpi' && x.classList.contains('e-kpi')))); dlg.querySelectorAll('.e-kpi').forEach((x) => { if (t === 'kpi') x.hidden = false; }); };
    dlg.querySelector('[name=tipo]').onchange = vis;
    vis();
    dlg.onclick = (e) => {
      const b = e.target.closest('[data-e]');
      if (e.target === dlg || b?.dataset.e === 'cancelar') return dlg.remove();
      if (b?.dataset.e !== 'ok') return;
      const t = v('tipo');
      const m1 = v('m1'), m2 = v('m2');
      if (m2 && METRICAS[m2].fmt !== METRICAS[m1].fmt) return alert('Para comparar dos medidas en una gráfica deben tener la misma unidad (por ejemplo, dos importes). Crea dos gráficas.');
      const dim = v('dim');
      if (t === 'graf' && DIMENSIONES[dim].solo && METRICAS[m1].t !== DIMENSIONES[dim].solo) return alert(`«${DIMENSIONES[dim].nombre}» solo existe en las adjudicaciones: elige una medida de adjudicación (importe adjudicado, baja, licitadores…).`);
      const filtro = { terminos: v('terminos').trim(), servicio: v('servicio'), ca: v('ca'), tipo: v('tipoc'), fondo: v('fondo'), periodo: v('periodo') };
      Object.keys(filtro).forEach((k) => !filtro[k] && delete filtro[k]);
      Object.assign(w, { tipo: t, metrica: m1, metricas: [m1, m2].filter(Boolean), dim, vis: v('vis'), ancho: t === 'kpi' ? 1 : +v('ancho'), top: +v('top') || 12, filtro });
      if (t === 'cohesion' || t === 'mrr') w.ancho = Math.max(2, +v('ancho'));
      w.titulo = v('titulo').trim() || (t === 'kpi' ? METRICAS[m1].nombre + (filtro.terminos ? ` · «${filtro.terminos.slice(0, 30)}»` : '') : t === 'graf' ? `${METRICAS[m1].nombre} por ${DIMENSIONES[dim].nombre.toLowerCase()}` : '');
      if (t === 'kpi' && !v('titulo').trim() && !filtro.terminos) w.titulo = '';
      if (nuevo) this.widgets.push(w); else this.widgets = this.widgets.map((x) => (x.id === w.id ? w : x));
      this.guarda();
      dlg.remove();
      this.#pintaWidgets();
      if (nuevo) setTimeout(() => this.el.querySelector(`[data-w="${w.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 100);
    };
  }

  // ================================================================ ANÁLISIS DE MERCADOS
  // Campos semánticos + criterios del buscador de licitaciones. Mercado de licitaciones, de subvenciones o ambos
  // (en «ambos» solo los criterios comunes a los dos).
  #mercado(body) {
    const S = this.mercado;
    S.modo ||= 'lic';
    if (!S.campos?.length) S.campos = normalizaCampos(S);
    const lic = S.modo === 'lic', sub = S.modo === 'sub';
    const o = (obj, sel, vacio) => this.#opts(obj, sel, vacio);
    body.innerHTML = `<div class="bi-merc"><form class="bi-mform" onsubmit="return false">
        <div class="segs mmodo">${[['lic', 'Licitaciones'], ['sub', 'Subvenciones'], ['ambos', 'Ambos']].map(([k, v]) => `<button type="button" data-modo="${k}" class="${S.modo === k ? 'on' : ''}">${v}</button>`).join('')}</div>
        ${S.modo === 'ambos' ? '<div class="bi-nota" style="margin:0">Licitaciones y subvenciones con los criterios comunes a los dos mercados.</div>' : ''}
        <div class="mcampos"></div>
        <label>Palabras obligatorias <small>tienen que estar todas · con comas, frases exactas</small><input name="texto" value="${esc(S.texto || '')}" placeholder="p. ej. plan estratégico"></label>
        <label>Excluir palabras <small>ninguna puede aparecer</small><input name="excluir" value="${esc(S.excluir || '')}" placeholder="p. ej. obras, suministro"></label>
        <label>Organismo financiador contiene <small>ministerio, comunidad, ayuntamiento, diputación…</small><input name="pagador" value="${esc(S.pagador || '')}" placeholder="p. ej. Diputación de Sevilla, Xunta"></label>
        <div class="grid2">
          <label>Tipo de administración<select name="admin">${o({ AGE: 'Estado (AGE)', CCAA: 'Comunidades autónomas', EELL: 'Entidades locales', OTROS: 'Otros entes' }, S.admin, 'Todas')}</select></label>
          <label>Financiación UE<select name="fondo">${o({ UE: 'Cualquier fondo UE', PRTR: 'Plan de Recuperación (MRR)', FEDER: 'FEDER', 'FSE+': 'FSE+', FEADER: 'FEADER' }, S.fondo, 'Indiferente')}</select></label>
          <label>Comunidad autónoma<select name="ca">${o(this.meta.ccaa, S.ca, 'Toda España')}</select></label>
          <label>Provincia<select name="prov"><option value="">Todas</option></select></label>
          <label>Importe mínimo (€)<input name="min" type="number" min="0" step="1000" value="${esc(S.min || '')}"></label>
          <label>Importe máximo (€)<input name="max" type="number" min="0" step="1000" value="${esc(S.max || '')}"></label>
          <label>Periodo<select name="periodo">${o(PERIODOS, S.periodo)}</select></label>
          ${lic ? `<label>Tipo de contrato<select name="tipo">${o(this.meta.codigos.tipo, S.tipo, 'Todos')}</select></label>
          <label>Procedimiento<select name="proc">${o(this.meta.codigos.procedimiento, S.proc, 'Todos')}</select></label>` : ''}
        </div>
        ${lic ? `<label>Acotar por CPV <small>opcional · prefijos separados por comas</small><input name="cpv" value="${esc(S.cpv || '')}" placeholder="7941, 71410000"></label>` : ''}
        ${sub ? `<label class="chk"><input type="checkbox" name="competitiva" ${S.competitiva === false ? '' : 'checked'}> Solo concurrencia competitiva <small>sin nominativas ni concesiones directas</small></label>` : ''}
        <button class="btn primary" data-m="analizar">Analizar mercado</button>
        <div class="bi-nota" style="margin:2px 0 0">${sub ? 'Subvenciones: BDNS en directo (últimos 2 años si eliges todo el periodo). Importe = presupuesto de la convocatoria.' : 'Licitaciones: las siglas cortas (EDIL, DUSI…) se buscan como palabra completa. La baja se calcula sobre el presupuesto base sin IVA de cada lote.'}</div>
      </form><div class="bi-mres"></div></div>`;
    const form = body.querySelector('form');
    new EditorCampos(form.querySelector('.mcampos'), { get: () => S.campos, set: (cs) => { S.campos = cs; }, onEditar: (id) => this.a.openEspacio(id?.startsWith('f') ? 'familias' : 'servicios', id) });
    mapaProv().then((M) => {
      const sel = form.querySelector('[name=prov]');
      sel.insertAdjacentHTML('beforeend', Object.entries(M.provincias).sort((a, b) => a[1].nombre.localeCompare(b[1].nombre)).map(([k, v]) => `<option value="${k}" ${k === S.prov ? 'selected' : ''}>${esc(v.nombre)}</option>`).join(''));
    }).catch(() => {});
    const lee = () => {
      const v = (n) => form.querySelector(`[name=${n}]`);
      for (const n of ['texto', 'excluir', 'pagador', 'admin', 'fondo', 'ca', 'prov', 'min', 'max', 'periodo', 'tipo', 'proc', 'cpv']) if (v(n)) S[n] = v(n).value;
      if (v('competitiva')) S.competitiva = v('competitiva').checked;
    };
    form.querySelector('.mmodo').onclick = (e) => { const b = e.target.closest('[data-modo]'); if (!b) return; lee(); S.modo = b.dataset.modo; this.#mercado(body); };
    form.onclick = (e) => { const b = e.target.closest('[data-m]'); if (!b) return; lee(); if (b.dataset.m === 'analizar') this.#analiza(); };
    this.#analiza();
  }

  #filtroMercado(S = this.mercado) {
    return filtroLic(S, this.g);
  }

  async #analiza() {
    const S = this.mercado;
    const res = this.el.querySelector('.bi-mres');
    if (!hayCampos(S.campos) && !(S.modo === 'lic' && String(S.cpv || '').trim())) {
      res.innerHTML = '<div class="bi-vacio">Elige un servicio o familia, o escribe keywords en un campo semántico, y pulsa «Analizar mercado».</div>';
      return;
    }
    const seq = (this.mseq = (this.mseq || 0) + 1), vivo = () => seq === this.mseq && document.body.contains(res);
    S.nombre = nombreMercado(S, this.meta);
    const sigo = cartera.busquedas().some((b) => b.fuente === 'mercado' && JSON.stringify(b.params?.campos) === JSON.stringify(S.campos) && (b.params?.modo || 'lic') === S.modo);
    const ambos = S.modo === 'ambos';
    res.innerHTML = `<div class="bi-mh"><h3>${esc(S.nombre)}</h3><span class="src">${{ lic: 'Mercado de licitaciones', sub: 'Mercado de subvenciones', ambos: 'Licitaciones y subvenciones' }[S.modo]}</span>
        <button class="btn mini ${sigo ? '' : 'primary'}" data-seguir ${sigo ? 'disabled' : ''} title="Guarda este análisis en Mi espacio › Seguimiento y te avisa de las novedades">${sigo ? '★ En Mi espacio' : '☆ Seguir este análisis'}</button></div>
      ${ambos ? '<div class="mtot"></div>' : ''}
      ${S.modo !== 'sub' ? `${ambos ? '<div class="bi-sec2">Licitaciones</div>' : ''}<div class="mlic"></div>` : ''}
      ${S.modo !== 'lic' ? `${ambos ? '<div class="bi-sec2">Subvenciones</div>' : ''}<div class="msub"></div>` : ''}`;
    res.querySelector('[data-seguir]').onclick = (e) => {
      const nombre = prompt('Nombre del seguimiento', S.nombre);
      if (!nombre) return;
      cartera.guardaBusqueda({ fuente: 'mercado', nombre, params: JSON.parse(JSON.stringify(S)) });
      e.target.textContent = '★ En Mi espacio'; e.target.disabled = true; e.target.classList.remove('primary');
    };
    const tareas = [];
    if (S.modo !== 'sub') tareas.push(this.#analizaLic(res.querySelector('.mlic'), vivo).catch((e) => { res.querySelector('.mlic').innerHTML = `<div class="note">No se pudo analizar (${esc(e.message)}).</div>`; return null; }));
    else tareas.push(Promise.resolve(null));
    if (S.modo !== 'lic') {
      const provNuts = S.prov ? Object.entries((await mapaProv()).nuts2ine).filter(([, v]) => v === S.prov).map(([k]) => k) : [];
      tareas.push(analizaSub(res.querySelector('.msub'), { ...S, provNuts }, { g: this.g, a: this.a, meta: this.meta, vivo }).catch((e) => { res.querySelector('.msub').innerHTML = `<div class="note">BDNS no responde (${esc(e.message)}).</div>`; return null; }));
    }
    if (!ambos) return;
    const [L, Sb] = await Promise.all(tareas);
    if (!vivo()) return;
    const box = res.querySelector('.mtot');
    const tl = L?.imp || 0, ts = Sb?.imp || 0;
    box.innerHTML = `<div class="bi-kpis">
      <div class="bi-kpi"><b>${fmt(tl + ts, 'eur')}</b><span>Dinero público en este mercado</span><span class="bi-q" title="Importe licitado (sin IVA) más presupuesto de las convocatorias de subvenciones analizadas, con los mismos campos y criterios.">?</span></div>
      <div class="bi-kpi"><b>${fmt(tl, 'eur')}</b><span>Licitado · ${num(L?.n || 0)} licitaciones</span></div>
      <div class="bi-kpi"><b>${fmt(ts, 'eur')}</b><span>Convocado en subvenciones · ${num(Sb?.n || 0)}</span></div>
      <div class="bi-kpi"><b>${tl + ts ? `${Math.round((100 * tl) / (tl + ts))} % / ${Math.round((100 * ts) / (tl + ts))} %` : '—'}</b><span>Reparto contratos / ayudas</span><span class="bi-q" title="Si pesa más la subvención, tu servicio se vende sobre todo a quien recibe ayudas (o gestionándolas); si pesa más el contrato, a la administración directamente.">?</span></div>
      <div class="bi-kpi"><b>${Sb?.imp ? `${Math.round((100 * (Sb.ue || 0)) / Sb.imp)} %` : '—'}</b><span>Ayudas con fondos europeos</span></div>
    </div>`;
  }

  async #analizaLic(res, vivo) {
    const S = this.mercado;
    await biTablas();
    const F = await this.#filtroMercado();
    if (!vivo()) return null;
    res.innerHTML = '<div class="loadingbar"></div>';
    const kpis = ['n_lic', 'imp_lic', 'en_plazo', 'n_ue', 'n_adj', 'imp_adj', 'ofertas', 'baja', 'baja_mediana', 'baja_min', 'barata', 'unica', 'pyme', 'empresas'];
    const val = {};
    for (const m of kpis) val[m] = (await consulta({ metrica: m, filtro: F, cobertura: this.cob }))[0];
    if (!vivo()) return null;
    const k = (m, extra = '') => `<div class="bi-kpi"><b>${fmt(val[m].v, METRICAS[m].fmt)}</b><span>${esc(METRICAS[m].nombre)}${extra}</span>${METRICAS[m].ayuda ? `<span class="bi-q" title="${esc(METRICAS[m].ayuda)}">?</span>` : ''}</div>`;
    res.innerHTML = `<div class="bi-mh"><span class="src">${esc(PERIODOS[S.periodo] || '')} · ${this.#fuente()}</span>
        <button class="btn mini" data-r="csv-lic">CSV licitaciones</button><button class="btn mini" data-r="csv-adj">CSV adjudicaciones</button></div>
      <div class="bi-kpis">${kpis.map((m) => k(m)).join('')}</div>
      ${val.n_adj.n < 5 ? '<div class="note">Pocas adjudicaciones con estos filtros: los indicadores de baja y competencia son poco representativos.</div>' : ''}
      <div class="bi-sec">Lectura táctica <span class="bi-q" title="Indicadores para decidir dónde y cómo competir. El borde verde señala una oportunidad; el ámbar, algo a vigilar; el rojo, una dificultad.">?</span></div>
      <div class="bi-tact"><div class="loadingbar"></div></div>
      <div class="bi-grid2">
        <div class="bi-card"><div class="bi-ch"><span class="bi-tt">Origen del dinero <span class="bi-q" title="Adjudicaciones de este mercado: «Fondos europeos» si la licitación declara financiación UE (PRTR, FEDER, FSE+…); si no, el nivel de la administración que paga.">?</span></span></div><div class="bi-cb" data-g="origen"></div></div>
        <div class="bi-card"><div class="bi-ch"><span class="bi-tt">Quién paga: organismo financiador <span class="bi-q" title="Organismo raíz del órgano convocante (ministerio, comunidad autónoma, ayuntamiento, diputación…), no la unidad que tramita. Importe adjudicado y nº de adjudicaciones.">?</span></span></div><div class="bi-cb" data-g="pagador"></div></div>
        <div class="bi-card"><div class="bi-ch"><span class="bi-tt">Adjudicado por comunidad autónoma <span class="bi-q" title="Comunidad del órgano de contratación. Importe adjudicado y nº de adjudicaciones.">?</span></span></div><div class="bi-cb" data-g="caadj"></div></div>
        <div class="bi-card"><div class="bi-ch"><span class="bi-tt">Licitaciones publicadas al mes <span class="bi-q" title="Desde mayo de 2026, cuando la base de la Plataforma de Contratación está completa. Antes solo constan los expedientes con alguna actualización posterior, y la serie subiría de forma artificial.">?</span></span></div><div class="bi-cb" data-g="serie"></div></div>
        <div class="bi-card"><div class="bi-ch"><span class="bi-tt">Competencia: nº de ofertas por lote</span></div><div class="bi-cb" data-g="ofertas"></div></div>
        <div class="bi-card"><div class="bi-ch"><span class="bi-tt">Bajas de adjudicación</span></div><div class="bi-cb" data-g="bajas"></div></div>
        <div class="bi-card"><div class="bi-ch"><span class="bi-tt">Importe licitado por lugar de ejecución</span></div><div class="bi-cb" data-g="ca"></div></div>
        <div class="bi-card wide"><div class="bi-ch"><span class="bi-tt">Quién gana: adjudicatarios principales</span></div><div class="bi-cb" data-g="emp"></div></div>
        <div class="bi-card wide"><div class="bi-ch"><span class="bi-tt">Quién compra: órganos de contratación principales</span></div><div class="bi-cb" data-g="org"></div></div>
        <div class="bi-card wide"><div class="bi-ch"><span class="bi-tt">En plazo ahora</span></div><div class="bi-cb" data-g="plazo"></div></div>
        <div class="bi-card wide"><div class="bi-ch"><span class="bi-tt">Últimas adjudicaciones</span></div><div class="bi-cb" data-g="ult"></div></div>
      </div>`;
    res._val = val;
    const G = (n) => res.querySelector(`[data-g=${n}]`);
    const et = async (f, d) => etiquetar(f, d, { g: this.g, meta: this.meta });
    lineas(G('serie'), [{ nombre: 'Licitaciones', filas: await et(await consulta({ metrica: 'n_lic', dim: 'mes', filtro: F, cobertura: this.cob }), 'mes') }], { f: 'num' });
    columnas(G('ofertas'), await et(await consulta({ metrica: 'n_adj', dim: 'ofertas', filtro: F, cobertura: this.cob }), 'ofertas'), { f: 'num' });
    columnas(G('bajas'), await et(await consulta({ metrica: 'n_adj', dim: 'tramo_baja', filtro: F, cobertura: this.cob }), 'tramo_baja'), { f: 'num' });
    barras(G('ca'), await et(await consulta({ metrica: 'imp_lic', dim: 'ej', filtro: F, top: 19, cobertura: this.cob }), 'ej'), { f: 'eur', max: 19 });
    // tablas de ranking con varios indicadores
    const W = where(F, 'ba', { cobertura: this.cob });
    const emp = await sql(`SELECT coalesce(nif, upper(empresa)) k, any_value(empresa) nombre, count(*) n, sum(importe) imp, avg(baja) baja, avg(ofertas) FILTER (WHERE ofertas > 0) ofertas, count(DISTINCT org) clientes
      FROM ba ${W} GROUP BY 1 ORDER BY imp DESC NULLS LAST LIMIT 15`);
    G('emp').innerHTML = emp.length ? `<table class="bi-tab click"><thead><tr><th>Empresa</th><th>Lotes</th><th>Importe</th><th>Baja media</th><th>Licitadores medios</th><th>Clientes</th></tr></thead><tbody>${emp.map((r) => `<tr data-emp="${esc(r.k)}" data-nom="${esc(r.nombre)}"><td>${esc(r.nombre)}<small>${esc(r.k.length <= 12 ? r.k : '')}</small></td><td>${num(r.n)}</td><td>${fmt(r.imp, 'eur')}</td><td>${fmt(r.baja, 'pct')}</td><td>${fmt(r.ofertas, 'dec')}</td><td>${num(r.clientes)}</td></tr>`).join('')}</tbody></table>` : '<div class="bi-vacio">Sin adjudicaciones.</div>';
    const Wl = where(F, 'bl', { cobertura: this.cob });
    const orgs = await sql(`SELECT org, count(*) n, sum(importe) imp, count(*) FILTER (WHERE estado = 'PUB' AND plazo >= '${hoy()}') abiertas FROM bl ${Wl} GROUP BY 1 ORDER BY imp DESC NULLS LAST LIMIT 15`);
    G('org').innerHTML = orgs.length ? `<table class="bi-tab click"><thead><tr><th>Órgano</th><th>Licitaciones</th><th>Importe</th><th>En plazo</th></tr></thead><tbody>${orgs.map((r) => `<tr data-org="${r.org}"><td>${esc(this.g.names[r.org])}<small>${esc(ADMIN_STYLE[this.g.admins[this.g.admin[r.org]]]?.label || '')}</small></td><td>${num(r.n)}</td><td>${fmt(r.imp, 'eur')}</td><td>${r.abiertas || ''}</td></tr>`).join('')}</tbody></table>` : '<div class="bi-vacio">Sin licitaciones.</div>';
    const y = Wl ? Wl.replace(/publicado >= '[^']*' AND ?/, '').replace(/^WHERE $/, '') : '';
    const plazo = await sql(`SELECT id, titulo, org, importe, plazo FROM bl ${y ? y + ' AND' : 'WHERE'} estado = 'PUB' AND plazo >= '${hoy()}' ORDER BY plazo LIMIT 30`);
    G('plazo').innerHTML = plazo.length ? plazo.map((t) => `<div class="trow" data-tender="${esc(t.id)}" data-o="${t.org}"><div class="tt">${esc(t.titulo)}</div><div class="tm"><span>${esc(this.g.names[t.org])}</span>${t.importe ? `<b>${fmt(t.importe, 'eur')}</b>` : ''}<span class="plazo">cierra ${fecha(t.plazo)}</span></div></div>`).join('') : '<div class="bi-vacio">Ninguna en plazo ahora mismo.</div>';
    const ult = await sql(`SELECT id, titulo, org, empresa, importe, base, baja, ofertas, fecha FROM ba ${W} ORDER BY fecha DESC LIMIT 30`);
    G('ult').innerHTML = ult.length ? ult.map((t) => `<div class="trow" data-tender="${esc(t.id)}" data-o="${t.org}"><div class="tt">${esc(t.titulo)}</div><div class="tm"><span>${esc(this.g.names[t.org])}</span><span>→ <b>${esc(t.empresa)}</b></span>${t.importe ? `<b>${fmt(t.importe, 'eur')}</b>` : ''}${t.baja != null ? `<span class="b">baja ${fmt(t.baja, 'pct')}</span>` : ''}${t.ofertas ? `<span>${t.ofertas} ofertas</span>` : ''}<span>${fecha(t.fecha)}</span></div></div>`).join('') : '<div class="bi-vacio">Sin adjudicaciones.</div>';
    this.#tactica(res, F, W, Wl).catch((e) => { res.querySelector('.bi-tact').innerHTML = `<div class="note">No se pudo calcular (${esc(e.message)}).</div>`; });
    res.onclick = async (e) => {
      const r = e.target.closest('[data-r],[data-emp],[data-org],[data-tender]');
      if (!r) return;
      if (r.dataset.emp) return this.abrir('empresas', { empresa: { clave: r.dataset.emp, nombre: r.dataset.nom } });
      if (r.dataset.org) return this.a.ficha(+r.dataset.org);
      if (r.dataset.tender) return this.a.showTender(r.dataset.tender, +r.dataset.o);
      if (r.dataset.r === 'csv-lic') descargarCSV(`mercado_${normalize(S.nombre).replace(/\W+/g, '_').slice(0, 40)}_licitaciones.csv`, await sql(`SELECT id, titulo, org, estado, tipo, importe, publicado, plazo, array_to_string(fondos, ' ') fondos, ca FROM bl ${Wl} ORDER BY publicado DESC LIMIT 5000`).then((l) => l.map((x) => ({ ...x, org: this.g.names[x.org], ca: this.meta.ccaa[x.ca] || '' }))));
      if (r.dataset.r === 'csv-adj') descargarCSV(`mercado_${normalize(S.nombre).replace(/\W+/g, '_').slice(0, 40)}_adjudicaciones.csv`, await sql(`SELECT id, titulo, org, lote, nif, empresa, importe, base, baja, baja_min, ofertas, pyme, fecha FROM ba ${W} ORDER BY fecha DESC LIMIT 5000`).then((l) => l.map((x) => ({ ...x, org: this.g.names[x.org] }))));
    };
    return { n: Number(val.n_lic.v || 0), imp: Number(val.imp_lic.v || 0) };
  }

  // Origen del dinero, organismo financiador, comunidades y lectura táctica del mercado
  async #tactica(res, F, W, Wl) {
    await tablaOrgAdmin(this.g);
    const G = (n) => res.querySelector(`[data-g=${n}]`);
    const y = (w) => (w ? `${w} AND` : 'WHERE');
    const hoyS = hoy();
    // ---- origen, pagador y comunidades (adjudicaciones)
    const [ori, fon, pag, cas] = await Promise.all([
      sql(`SELECT CASE WHEN len(a.fondos) > 0 THEN 'UE' WHEN o.adm IN ('AGE','CCAA','EELL','UNIV') THEN o.adm ELSE 'OTROS' END k, count(*) n, sum(a.importe) imp
        FROM (SELECT org, fondos, importe FROM ba ${W}) a LEFT JOIN orgadm o ON o.org = a.org GROUP BY 1`),
      sql(`SELECT f k, count(*) n, sum(importe) imp FROM (SELECT unnest(fondos) f, importe FROM ba ${y(W)} len(fondos) > 0) GROUP BY 1 ORDER BY imp DESC NULLS LAST`),
      sql(`SELECT o.pag k, count(*) n, sum(a.importe) imp FROM (SELECT org, importe FROM ba ${W}) a JOIN orgadm o ON o.org = a.org WHERE o.pag >= 0 GROUP BY 1 ORDER BY imp DESC NULLS LAST LIMIT 10`),
      sql(`SELECT ca k, count(*) n, sum(importe) imp FROM ba ${y(W)} ca IS NOT NULL AND ca <> '' GROUP BY 1 ORDER BY imp DESC NULLS LAST LIMIT 19`),
    ]);
    const ORI = { UE: ['Fondos europeos', '#1b4f9c'], AGE: ['Estado', '#b8892a'], CCAA: ['Autonómico', '#0e8a7f'], EELL: ['Local', '#7a4fd0'], UNIV: ['Universidades', '#b8407f'], OTROS: ['Otros entes', '#8a97ad'] };
    const FON = { PRTR: 'Plan de Recuperación (MRR)', FEDER: 'FEDER', 'FSE+': 'FSE+', FEADER: 'FEADER', FEMP: 'FEMPA', EU: 'UE sin detallar', OFE: 'Otros fondos UE', REU: 'REACT-EU' };
    const barrasH = (filas, et, color, attr = () => '') => {
      const max = Math.max(1, ...filas.map((x) => x.imp || 0));
      return filas.map((x) => `<div class="bar" ${attr(x)} title="${esc(et(x))}: ${fmt(x.imp, 'eur')} · ${num(x.n)} adjudicaciones"><span class="bl">${esc(et(x))}</span><span class="bt"><i style="width:${(100 * (x.imp || 0)) / max}%;background:${color}"></i></span><span class="bv">${fmt(x.imp, 'eur')} · ${num(x.n)}</span></div>`).join('') || '<div class="bi-vacio">Sin adjudicaciones.</div>';
    };
    const orden = Object.keys(ORI);
    ori.sort((a, b) => orden.indexOf(a.k) - orden.indexOf(b.k));
    const tot = ori.reduce((s, x) => s + (x.imp || 0), 0) || 1;
    G('origen').innerHTML = ori.length ? `<div class="xorig" style="height:14px">${ori.map((x) => `<i style="flex:${(x.imp || 0) / tot};background:${ORI[x.k][1]}" title="${ORI[x.k][0]}: ${fmt(x.imp, 'eur')}"></i>`).join('')}</div>
      ${barrasH(ori, (x) => `${ORI[x.k][0]} (${Math.round((100 * (x.imp || 0)) / tot)} %)`, '#1b4f9c')}
      ${fon.length ? `<div class="bi-nota" style="margin-top:8px">Fondos europeos declarados: ${fon.slice(0, 5).map((x) => `${esc(FON[x.k] || x.k)} ${fmt(x.imp, 'eur')} (${num(x.n)})`).join(' · ')}</div>` : ''}` : '<div class="bi-vacio">Sin adjudicaciones.</div>';
    G('pagador').innerHTML = barrasH(pag, (x) => this.g.names[x.k] || '—', '#b8892a', (x) => `data-org="${x.k}" style="cursor:pointer"`);
    G('caadj').innerHTML = barrasH(cas, (x) => this.meta.ccaa[x.k] || x.k, '#0e8a7f');

    // ---- lectura táctica
    const WlT = where(F, 'bl', { cobertura: this.cob, sinPeriodo: true });
    const camposV = F.campos && sqlCampos(F.campos);
    const cpvV = F.cpv?.length ? `len(list_filter(cpv, x -> ${F.cpv.map((c) => `starts_with(x, ${lit(c.replace(/0+$/, '').padEnd(2, '0'))})`).join(' OR ')})) > 0` : null;
    const wV = [camposV, cpvV, F.ca ? `ca = ${lit(F.ca)}` : null,
      F.admin ? `org IN (SELECT org FROM orgadm WHERE adm ${F.admin === 'OTROS' ? "NOT IN ('AGE','CCAA','EELL','UNIV')" : '= ' + lit(F.admin)})` : null,
      F.pagIds ? (F.pagIds.length ? `org IN (SELECT org FROM orgadm WHERE pag IN (${F.pagIds.join(',')}))` : 'false') : null,
      F.min ? `importe >= ${+F.min}` : null, F.max ? `importe <= ${+F.max}` : null,
      ...(F.oblig || []).map((x) => `titulo LIKE ${lit('%' + x + '%')}`), ...(F.excl || []).map((x) => `titulo NOT LIKE ${lit('%' + x + '%')}`),
      `fin >= ${lit(hoyS)}`, `fin <= ${lit(new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10))}`].filter(Boolean).join(' AND ');
    const d90 = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10), d180 = new Date(Date.now() - 180 * 864e5).toISOString().slice(0, 10);
    const [[conc], [inc], [ven], [pl], [tend], mes, [rec], [proc]] = await Promise.all([
      sql(`WITH e AS (SELECT coalesce(nif, upper(empresa)) e, sum(importe) v FROM ba ${y(W)} importe > 0 AND coalesce(nif, empresa) IS NOT NULL GROUP BY 1), t AS (SELECT sum(v) s FROM e)
        SELECT count(*) n, (SELECT sum(v) FROM (SELECT v FROM e ORDER BY v DESC LIMIT 3)) / any_value(t.s) cr3, sum(power(v / t.s * 100, 2)) hhi FROM e, t`),
      sql(`WITH x AS (SELECT org, coalesce(nif, upper(empresa)) e, row_number() OVER (PARTITION BY org ORDER BY fecha DESC) r FROM ba ${y(W)} coalesce(nif, empresa) IS NOT NULL)
        SELECT count(*) n, count(*) FILTER (WHERE a.e = b.e) rep FROM x a JOIN x b ON a.org = b.org AND a.r = 1 AND b.r = 2`),
      sql(`SELECT count(*) n, sum(importe) imp FROM (SELECT * REPLACE (strip_accents(lower(titulo)) AS titulo) FROM venc) WHERE ${wV}`).catch(() => [{ n: null }]),
      sql(`SELECT median(date_diff('day', TRY_CAST(publicado AS DATE), TRY_CAST(plazo AS DATE))) dias, median(importe) ticket FROM bl ${y(Wl)} plazo > publicado`),
      sql(`SELECT count(*) FILTER (WHERE publicado >= ${lit(d90)}) a, count(*) FILTER (WHERE publicado >= ${lit(d180)} AND publicado < ${lit(d90)}) b FROM bl ${WlT}`),
      sql(`SELECT month(TRY_CAST(publicado AS DATE)) m, count(*) n FROM bl ${WlT ? WlT + ' AND' : 'WHERE'} publicado >= ${lit(desdePeriodo('cob', this.cob) || '2026-05-01')} GROUP BY 1 HAVING m IS NOT NULL ORDER BY n DESC LIMIT 2`),
      sql(`WITH o AS (SELECT org, count(*) n, sum(importe) v FROM bl ${Wl} GROUP BY 1) SELECT count(*) FILTER (WHERE n >= 2) rec, count(*) tot, sum(v) FILTER (WHERE n >= 2) / sum(v) cuota FROM o`),
      sql(`SELECT mode(proc) p, count(*) FILTER (WHERE proc = (SELECT mode(proc) FROM bl ${Wl})) / count(*) s FROM bl ${Wl}`),
    ]);
    const pc = (x) => (x == null || isNaN(x) ? '—' : `${Math.round(x * 100)} %`);
    const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    const c = (cls, tit, v, txt, ayuda) => `<div class="bi-tc ${cls}"><span>${tit}</span><b>${v}</b><i>${txt}</i><span class="bi-q" title="${esc(ayuda)}">?</span></div>`;
    const hhi = Number(conc?.hhi || 0), cr3 = Number(conc?.cr3 || 0);
    const rep = inc?.n >= 5 ? inc.rep / inc.n : null;
    const t1 = Number(tend?.a || 0), t0 = Number(tend?.b || 0);
    const var_ = t0 ? (t1 - t0) / t0 : null;
    const unica = val_(res, 'unica');
    const barata = val_(res, 'barata');
    res.querySelector('.bi-tact').innerHTML = [
      c(hhi < 1000 ? 'alto' : hhi < 2500 ? 'medio' : 'bajo', 'Concentración', `${pc(cr3)} en 3 empresas`,
        hhi < 1000 ? 'Mercado abierto: muchas empresas ganan, hay hueco para entrar.' : hhi < 2500 ? 'Moderadamente concentrado: unos pocos lideran.' : 'Muy concentrado: lo dominan pocas empresas.',
        `Cuota de las 3 empresas que más adjudicado suman sobre el total del mercado (${num(conc?.n || 0)} empresas). Índice Herfindahl ${Math.round(hhi)} (menos de 1.000, abierto; más de 2.500, concentrado).`),
      c(rep == null ? '' : rep < 0.3 ? 'alto' : rep < 0.55 ? 'medio' : 'bajo', 'Repite el adjudicatario', pc(rep),
        rep == null ? 'Pocos órganos con dos adjudicaciones seguidas.' : rep < 0.3 ? 'Los órganos cambian de proveedor: el incumbente no tiene la plaza asegurada.' : rep < 0.55 ? 'El incumbente repite a menudo: conviene conocer su contrato.' : 'El incumbente suele repetir: difícil desplazarle sin diferencial claro.',
        `De los órganos con al menos dos adjudicaciones en este mercado (${num(inc?.n || 0)}), proporción en que la última la ganó la misma empresa que la anterior.`),
      c(ven?.n ? 'alto' : '', 'Renovaciones en 12 meses', ven?.n == null ? '—' : num(ven.n), ven?.n ? `Contratos de este mercado que terminan en el próximo año (${fmt(ven.imp, 'eur')}): se volverán a licitar.` : 'Sin vencimientos previstos con estos filtros.',
        'Contratos adjudicados cuya fecha de fin cae en los próximos 12 meses (base de vencimientos). Es la ventana para preparar la oferta o una consulta preliminar.'),
      c(var_ == null ? '' : var_ > 0.1 ? 'alto' : var_ < -0.1 ? 'bajo' : 'medio', 'Tendencia', var_ == null ? '—' : `${var_ > 0 ? '+' : ''}${Math.round(var_ * 100)} %`,
        `${num(t1)} licitaciones en los últimos 90 días frente a ${num(t0)} en los 90 anteriores.`, 'Variación del número de licitaciones publicadas en los últimos 90 días respecto a los 90 anteriores, con los mismos filtros.'),
      c('', 'Cuándo se licita', mes.length ? MES[mes[0].m - 1] : '—', mes.length > 1 ? `Después, ${MES[mes[1].m - 1]}. Prepara documentación y solvencia antes.` : '',
        'Mes con más licitaciones publicadas en este mercado desde mayo de 2026, cuando la base está completa. Orientativo: aún no cubre un año entero, así que no capta la estacionalidad completa.'),
      c(pl?.dias != null && pl.dias < 15 ? 'bajo' : 'medio', 'Plazo para ofertar', pl?.dias != null ? `${Math.round(pl.dias)} días` : '—', pl?.dias != null && pl.dias < 15 ? 'Plazos cortos: ten plantillas y solvencia listas.' : 'Mediana de días entre publicación y fin de plazo.',
        'Mediana de días entre la publicación del anuncio y la fecha límite de presentación de ofertas.'),
      c('', 'Contrato típico', fmt(pl?.ticket, 'eur'), proc?.p ? `Procedimiento más usado: ${esc(this.meta.codigos.procedimiento?.[proc.p] || proc.p)} (${pc(proc.s)}).` : '',
        'Importe mediano de licitación (sin IVA) y procedimiento más frecuente: orienta la solvencia exigible y el esfuerzo de oferta.'),
      c(rec?.cuota > 0.5 ? 'alto' : 'medio', 'Clientes recurrentes', `${num(rec?.rec || 0)} de ${num(rec?.tot || 0)}`, `Órganos que licitan este servicio más de una vez: ${pc(rec?.cuota)} del importe. Son los clientes a fidelizar.`,
        'Órganos con dos o más licitaciones en este mercado y periodo, y la parte del importe licitado que concentran.'),
      barata != null ? c(barata >= 0.6 ? 'medio' : 'alto', 'Gana la más barata', pc(barata), barata >= 0.6 ? 'El precio decide: compite con una baja ajustada.' : 'La calidad pesa: diferénciate en la memoria técnica.',
        'Lotes con 2 o más ofertas en los que ganó la oferta con mayor baja. Por encima del 60 %, el precio suele decidir; por debajo, pesan los criterios de calidad.') : '',
      unica != null ? c(unica > 0.35 ? 'alto' : unica > 0.2 ? 'medio' : 'bajo', 'Oferta única', pc(unica), unica > 0.35 ? 'Muchas licitaciones con un solo licitador: poca competencia.' : 'Competencia habitual.', 'Proporción de lotes adjudicados con un único licitador.') : '',
    ].join('');
    function val_(r, m) { const v = r._val?.[m]?.v; return v == null ? null : Number(v); }
  }

  // ================================================================ EMPRESAS
  #empresas(body) {
    body.innerHTML = `<div class="bi-emp"><div class="bi-ebus"><input type="search" placeholder="Nombre o NIF de la empresa: Indra, B12345678…" value="${esc(this.empresa?.nombre || '')}"><div class="bi-esug"></div></div><div class="bi-eres"></div></div>`;
    const inp = body.querySelector('input'), sug = body.querySelector('.bi-esug');
    let t;
    inp.oninput = () => { clearTimeout(t); t = setTimeout(() => this.#sugiere(inp.value.trim(), sug), 250); };
    sug.onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) { this.empresa = { clave: b.dataset.k, nombre: b.dataset.n }; inp.value = b.dataset.n; sug.innerHTML = ''; this.#ficha(); } };
    if (this.buscar) { inp.value = this.buscar; this.#sugiere(this.buscar, sug); this.buscar = null; }
    if (this.empresa) this.#ficha(); else this.#ranking();
  }

  async #sugiere(q, sug) {
    if (q.length < 3) { sug.innerHTML = ''; return; }
    await biTablas();
    const nif = q.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const esNif = /^[A-Z]\d{7}[A-Z0-9]$|^\d{8}[A-Z]$/.test(nif);
    const cond = esNif ? `nif = ${lit(nif)}` : normalize(q).split(/\s+/).filter(Boolean).map((w) => `strip_accents(lower(empresa)) LIKE ${lit('%' + w + '%')}`).join(' AND ');
    const r = await sql(`SELECT coalesce(nif, upper(empresa)) k, mode(empresa) nombre, count(*) n, sum(importe) imp FROM ba WHERE ${cond} GROUP BY 1 ORDER BY n DESC LIMIT 12`);
    sug.innerHTML = r.length ? r.map((x) => `<button data-k="${esc(x.k)}" data-n="${esc(x.nombre)}"><b>${esc(x.nombre)}</b><small>${esc(x.k.length <= 12 ? x.k : 'sin NIF')} · ${num(x.n)} lotes · ${fmt(x.imp, 'eur')}</small></button>`).join('')
      : `<div class="bi-vacio">Sin adjudicaciones en la Plataforma de Contratación sincronizada.${esNif ? ` <button data-k="${nif}" data-n="${nif}">Consultar ${nif} en TED y BDNS</button>` : ''}</div>`;
  }

  async #ranking() {
    const res = this.el.querySelector('.bi-eres');
    res.innerHTML = '<div class="loadingbar"></div>';
    await biTablas();
    const d = `${this.cob?.placsp_meses?.[0]?.replace(/(\d{4})(\d{2})/, '$1-$2-01') || '2000-01-01'}`;
    const r = await sql(`SELECT coalesce(nif, upper(empresa)) k, mode(empresa) nombre, count(*) n, sum(importe) imp, avg(baja) baja, avg(pyme::INT) pyme FROM ba WHERE fecha >= ${lit(d)} GROUP BY 1 ORDER BY imp DESC NULLS LAST LIMIT 40`);
    res.innerHTML = `<div class="bi-card"><div class="bi-ch"><span class="bi-tt">Ranking de adjudicatarias desde ${fecha(d)}: pulsa una para ver su ficha</span></div>
      <table class="bi-tab click"><thead><tr><th>#</th><th>Empresa</th><th>Lotes</th><th>Importe</th><th>Baja media</th></tr></thead><tbody>${r.map((x, i) => `<tr data-k="${esc(x.k)}" data-n="${esc(x.nombre)}"><td>${i + 1}</td><td>${esc(x.nombre)}<small>${esc(x.k.length <= 12 ? x.k : '')}</small></td><td>${num(x.n)}</td><td>${fmt(x.imp, 'eur')}</td><td>${fmt(x.baja, 'pct')}</td></tr>`).join('')}</tbody></table></div>`;
    res.onclick = (e) => { const t = e.target.closest('[data-k]'); if (t) { this.empresa = { clave: t.dataset.k, nombre: t.dataset.n }; this.el.querySelector('.bi-ebus input').value = t.dataset.n; this.#ficha(); } };
  }

  async #ficha() {
    const E = this.empresa, res = this.el.querySelector('.bi-eres');
    this.a.onIntelTab?.('empresas', E.clave);
    res.innerHTML = '<div class="loadingbar"></div>';
    await biTablas();
    const esNif = E.clave.length <= 12 && /^[A-Z0-9]{8,12}$/.test(E.clave);
    const W = esNif ? `WHERE nif = ${lit(E.clave)}` : `WHERE nif IS NULL AND upper(empresa) = ${lit(E.clave)}`;
    const hace1 = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
    const [k] = await sql(`SELECT count(*) n, sum(importe) imp, count(*) FILTER (WHERE fecha >= '${hace1}') n12, sum(importe) FILTER (WHERE fecha >= '${hace1}') imp12,
      avg(baja) baja, median(baja) bajam, avg(ofertas) FILTER (WHERE ofertas > 0) ofertas, avg(CASE WHEN ofertas = 1 THEN 1.0 ELSE 0 END) FILTER (WHERE ofertas > 0) unica,
      count(DISTINCT org) clientes, count(DISTINCT substr(nuts, 1, 5)) FILTER (WHERE length(nuts) >= 5) ccaa, avg(pyme::INT) > 0.5 pyme, min(fecha) desde, max(fecha) hasta, mode(empresa) nombre,
      count(*) FILTER (WHERE len(list_filter(fondos, x -> x IN (${UE.map(lit).join(',')}))) > 0) nue FROM ba ${W}`);
    // baja relativa: frente a la media de su mismo sector (división CPV) y tipo de contrato
    const [rel] = await sql(`WITH e AS (SELECT substr(cpv[1],1,2) d, tipo, baja FROM ba ${W} AND baja IS NOT NULL),
      m AS (SELECT substr(cpv[1],1,2) d, tipo, avg(baja) bm FROM ba WHERE baja IS NOT NULL GROUP BY 1, 2)
      SELECT avg(e.baja - m.bm) dif, count(*) n FROM e JOIN m USING (d, tipo)`);
    const nombre = k.nombre || E.nombre;
    res.innerHTML = `<button class="lnk2 bi-back" data-x="ranking">← Ranking de empresas</button><div class="bi-ehead"><div><div class="kicker">Empresa adjudicataria${k.pyme ? ' · pyme' : ''}</div><h3>${esc(nombre)}</h3>
        <div class="bi-ks">${esNif ? `NIF ${esc(E.clave)} · ` : ''}${k.n ? `adjudicaciones registradas del ${fecha(k.desde)} al ${fecha(k.hasta)}` : 'sin adjudicaciones en la Plataforma sincronizada'}</div></div>
        <div class="bi-acc"><button class="btn mini" data-x="lic">Ver sus licitaciones</button><button class="btn mini" data-x="csv">CSV</button></div></div>
      <div class="bi-kpis">
        <div class="bi-kpi"><b>${num(k.n)}</b><span>Lotes adjudicados</span></div>
        <div class="bi-kpi"><b>${num(k.n12)}</b><span>En los últimos 12 meses</span></div>
        <div class="bi-kpi"><b>${fmt(k.imp, 'eur')}</b><span>Importe adjudicado</span></div>
        <div class="bi-kpi"><b>${fmt(k.imp12, 'eur')}</b><span>Importe últimos 12 meses</span></div>
        <div class="bi-kpi"><b>${fmt(k.baja, 'pct')}</b><span>Baja media que ofrece (mediana ${fmt(k.bajam, 'pct')})</span></div>
        <div class="bi-kpi"><b>${rel?.n >= 3 ? (rel.dif >= 0 ? '+' : '') + (rel.dif * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' pp' : '—'}</b><span>Baja frente a la media de su sector y tipo de contrato</span><span class="bi-q" title="Diferencia, en puntos porcentuales, entre su baja y la media de los lotes de la misma división CPV y tipo de contrato">?</span></div>
        <div class="bi-kpi"><b>${fmt(k.ofertas, 'dec')}</b><span>Licitadores medios en sus lotes</span></div>
        <div class="bi-kpi"><b>${fmt(k.unica, 'pct')}</b><span>Ganados sin competencia (1 oferta)</span></div>
        <div class="bi-kpi"><b>${num(k.clientes)}</b><span>Organismos clientes</span></div>
        <div class="bi-kpi"><b>${num(k.ccaa)}</b><span>Provincias donde ejecuta contratos</span></div>
        <div class="bi-kpi"><b>${num(k.nue)}</b><span>Lotes con fondos europeos</span></div>
        <div class="bi-kpi live" data-ted><b>…</b><span>Contratos ganados en TED (desde 2023, en directo)</span></div>
      </div>
      <div class="bi-grid2">
        <div class="bi-card"><div class="bi-ch"><span class="bi-tt">Importe adjudicado al mes</span></div><div class="bi-cb" data-g="serie"></div></div>
        <div class="bi-card"><div class="bi-ch"><span class="bi-tt">Clientes principales</span></div><div class="bi-cb" data-g="cli"></div></div>
        <div class="bi-card"><div class="bi-ch"><span class="bi-tt">Sectores (división CPV)</span></div><div class="bi-cb" data-g="cpv"></div></div>
        <div class="bi-card"><div class="bi-ch"><span class="bi-tt">Territorios (lugar de ejecución)</span></div><div class="bi-cb" data-g="ca"></div></div>
        <div class="bi-card"><div class="bi-ch"><span class="bi-tt">Competidores habituales</span><span class="bi-q" title="Empresas que ganan lotes en los mismos organismos y sectores">?</span></div><div class="bi-cb" data-g="comp"></div></div>
        <div class="bi-card"><div class="bi-ch"><span class="bi-tt">Ayudas públicas recibidas</span><span class="src vivo"><span class="live-dot"></span>BDNS</span></div><div class="bi-cb" data-g="bdns"></div></div>
        <div class="bi-card wide"><div class="bi-ch"><span class="bi-tt">Últimas adjudicaciones</span></div><div class="bi-cb" data-g="ult"></div></div>
        <div class="bi-card wide"><div class="bi-ch"><span class="bi-tt">Contratos europeos (TED)</span><span class="src vivo"><span class="live-dot"></span>TED</span></div><div class="bi-cb" data-g="ted"></div></div>
      </div>`;
    const G = (n) => res.querySelector(`[data-g=${n}]`);
    const agrupa = async (dimSql, extra = '') => sql(`SELECT ${dimSql} k, sum(importe) v, count(*) n ${extra} FROM ba ${W} AND ${dimSql} IS NOT NULL GROUP BY 1 ORDER BY v DESC NULLS LAST LIMIT 10`);
    const et = (f, d) => etiquetar(f, d, { g: this.g, meta: this.meta });
    if (k.n) {
      lineas(G('serie'), [{ nombre: 'Importe adjudicado', filas: await et(await sql(`SELECT substr(fecha,1,7) k, sum(importe) v FROM ba ${W} AND fecha >= ${lit(desdePeriodo('cob', this.cob) || '2026-05-01')} GROUP BY 1 ORDER BY 1`), 'mes') }], { f: 'eur' });
      barras(G('cli'), await et(await agrupa('org'), 'organo'), { f: 'eur', onClick: (r) => this.a.ficha(+r.k) });
      barras(G('cpv'), await et(await agrupa('substr(cpv[1],1,2)'), 'cpv'), { f: 'eur' });
      barras(G('ca'), await et(await agrupa(`CASE WHEN length(nuts) >= 5 THEN substr(nuts, 1, 5) END`), 'prov'), { f: 'eur' });
      const comp = await sql(`WITH mio AS (SELECT DISTINCT org, substr(cpv[1],1,2) d FROM ba ${W})
        SELECT coalesce(nif, upper(empresa)) k, mode(empresa) etiqueta, count(*) v, count(*) n FROM ba JOIN mio ON ba.org = mio.org AND substr(ba.cpv[1],1,2) = mio.d
        WHERE coalesce(nif, upper(empresa)) <> ${lit(E.clave)} GROUP BY 1 ORDER BY v DESC LIMIT 10`);
      barras(G('comp'), comp, { f: 'num', onClick: (r) => { this.empresa = { clave: r.k, nombre: r.etiqueta }; this.el.querySelector('.bi-ebus input').value = r.etiqueta; this.#ficha(); } });
      const ult = await sql(`SELECT id, titulo, org, importe, baja, ofertas, fecha FROM ba ${W} ORDER BY fecha DESC LIMIT 25`);
      G('ult').innerHTML = ult.map((t) => `<div class="trow" data-tender="${esc(t.id)}" data-o="${t.org}"><div class="tt">${esc(t.titulo)}</div><div class="tm"><span>${esc(this.g.names[t.org])}</span>${t.importe ? `<b>${fmt(t.importe, 'eur')}</b>` : ''}${t.baja != null ? `<span class="b">baja ${fmt(t.baja, 'pct')}</span>` : ''}${t.ofertas ? `<span>${t.ofertas} ofertas</span>` : ''}<span>${fecha(t.fecha)}</span></div></div>`).join('');
    } else ['serie', 'cli', 'cpv', 'ca', 'comp', 'ult'].forEach((n) => vacio(G(n)));
    res.onclick = async (e) => {
      const t = e.target.closest('[data-tender],[data-x],[data-ted-n]');
      if (!t) return;
      if (t.dataset.tender) this.a.showTender(t.dataset.tender, +t.dataset.o);
      if (t.dataset.x === 'ranking') { this.empresa = null; this.el.querySelector('.bi-ebus input').value = ''; this.a.onIntelTab?.('empresas'); return this.#ranking(); }
      if (t.dataset.x === 'lic') this.a.openExplorer({ params: { adjudicatario: nombre.split(/[,.]/)[0], estados: [] } });
      if (t.dataset.x === 'csv') descargarCSV(`adjudicaciones_${normalize(nombre).replace(/\W+/g, '_').slice(0, 40)}.csv`, (await sql(`SELECT id, titulo, org, lote, importe, base, baja, ofertas, fecha, url FROM ba ${W} ORDER BY fecha DESC`)).map((x) => ({ ...x, org: this.g.names[x.org] })));
    };
    // en directo: TED y BDNS (no bloquean la ficha)
    tedAdjudicataria(esNif ? { nif: E.clave } : { nombre: nombre.replace(/,?\s*(S\.?L\.?U?|S\.?A\.?U?|SOCIEDAD LIMITADA|SOCIEDAD ANONIMA)\.?$/i, '').trim() }, { limit: 30 }).then((r) => {
      res.querySelector('[data-ted] b').textContent = num(r.total);
      G('ted').innerHTML = r.avisos.length ? r.avisos.map((a) => `<a class="trow" href="${a.url}" target="_blank" rel="noopener" style="display:block;text-decoration:none"><div class="tt">${esc(a.titulo)}</div><div class="tm"><span>${esc(a.comprador)}</span>${a.importe ? `<b>${fmt(a.importe, 'eur')}</b>` : ''}<span>${fecha(a.fecha)}</span></div></a>`).join('') : '<div class="bi-vacio">Sin contratos en TED con este identificador.</div>';
    }).catch((e) => { res.querySelector('[data-ted] b').textContent = '—'; G('ted').innerHTML = `<div class="note">TED no responde (${esc(e.message)}).</div>`; });
    if (esNif) {
      bdns.concesiones({ nifCif: E.clave, pageSize: 50 }).then((r) => {
        const l = r.content || [];
        const tot = l.reduce((s, c) => s + (c.importe || 0), 0);
        G('bdns').innerHTML = l.length ? `<div class="bi-ks" style="margin-bottom:6px"><b>${num(r.totalElements)}</b> concesiones${r.totalElements > l.length ? ` (las ${l.length} últimas suman ${fmt(tot, 'eur')})` : `, ${fmt(tot, 'eur')}`}</div>` + l.slice(0, 12).map((c) => `<div class="trow"><div class="tt">${esc(c.convocatoria)}</div><div class="tm"><span>${esc(c.nivel3 || c.nivel2 || '')}</span><b>${fmt(c.importe, 'eur')}</b><span>${fecha(c.fechaConcesion)}</span></div></div>`).join('') : '<div class="bi-vacio">Sin ayudas registradas en la BDNS.</div>';
      }).catch((e) => (G('bdns').innerHTML = `<div class="note">BDNS no responde (${esc(e.message)}).</div>`));
    } else G('bdns').innerHTML = '<div class="bi-vacio">La BDNS se consulta por NIF; esta empresa no lo tiene registrado en sus adjudicaciones.</div>';
  }
}

// ---------------------------------------------------------------- filtros del análisis de mercados (licitaciones)
let MAPA = null;
export const mapaProv = () => (MAPA ??= fetch(new URL('data/mapa.json', document.baseURI)).then((r) => r.json()).catch((e) => { MAPA = null; throw e; }));
let PAGS = null;
export async function filtroLic(S, g) {
  const lic = (S.modo || 'lic') === 'lic';
  const txt = String(S.texto || '');
  const F = {
    campos: S.campos || normalizaCampos(S), ca: S.ca, fondo: S.fondo, periodo: S.periodo, min: S.min, max: S.max, admin: S.admin,
    oblig: txt.includes(',') ? txt.split(',').map((x) => normalize(x).trim()).filter((x) => x.length > 1) : normalize(txt).split(/\s+/).filter((x) => x.length > 2),
    excl: String(S.excluir || '').split(/[,;]/).map((x) => normalize(x).trim()).filter((x) => x.length > 2),
    tipo: lic ? S.tipo : '', proc: lic ? S.proc : '', cpv: lic ? String(S.cpv || '').split(/[,\s]+/).filter(Boolean) : [],
  };
  if (S.prov) F.nutsIn = Object.entries((await mapaProv()).nuts2ine).filter(([, v]) => v === S.prov).map(([k]) => k);
  if (S.admin || S.pagador?.trim()) await tablaOrgAdmin(g);
  if (S.pagador?.trim()) {
    PAGS ??= (await sql('SELECT DISTINCT pag FROM orgadm WHERE pag >= 0')).map((r) => r.pag);
    const t = normalize(S.pagador.trim());
    F.pagIds = PAGS.filter((i) => normalize(g.names[i] || '').includes(t)).slice(0, 800);
  }
  return F;
}
export function nombreMercado(S, meta) {
  const p = [nombreCampos(S.campos) || (S.cpv ? `CPV ${S.cpv}` : 'Mercado'), S.pagador?.trim() && S.pagador.trim(), S.ca && meta?.ccaa?.[S.ca]].filter(Boolean);
  return p.join(' · ');
}

// Recuento de novedades para la cartera (seguimientos de mercado guardados): licitaciones y, si procede, subvenciones
export async function contarMercado(params, desde, g) {
  await biTablas();
  const F = { ...(await filtroLic({ ...params, campos: normalizaCampos(params) }, g)), periodo: 'todo' };
  const W = where(F, 'bl');
  const y = W ? `${W} AND` : 'WHERE';
  const [a] = await sql(`SELECT count(*) n, sum(importe) imp, count(*) FILTER (WHERE publicado > ${lit(desde)}) nuevas FROM bl ${W}`);
  const ultimas = await sql(`SELECT id, titulo, org, importe, plazo, publicado FROM bl ${y} publicado > ${lit(desde)} ORDER BY publicado DESC LIMIT 3`);
  return { ...a, ultimas };
}
export async function contarMercadoTodo(p, desde, g, subv) {
  const out = {};
  const modo = p.modo || 'lic';
  if (modo !== 'sub') out.lic = await contarMercado(p, desde, g);
  if (modo !== 'lic' && subv) {
    out.sub = await subv.contar({ campos: normalizaCampos(p), texto: p.texto || '', modo: '1', admin: { AGE: 'C', CCAA: 'A', EELL: 'L', OTROS: 'O' }[p.admin] || '',
      mrr: p.fondo === 'PRTR', situacion: 'todas', modo_busq: 'conv', organos: null, region: '', beneficiario: '', finalidad: '', instrumento: '', actividad: '', periodo: '' }, desde);
  }
  return out;
}
