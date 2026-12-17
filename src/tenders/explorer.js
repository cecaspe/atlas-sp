import { ADMIN_STYLE, FONDO_COLOR, eur, num, esc, fecha, diasHasta, normalize, debounce, descargarCSV } from '../util.js';
import { sql, lit, loadCpv, tedSearch, tedQueryOr, tablaOrgAdmin, biTablas } from '../data/provider.js';
import { servicios, especificos, semantica, clave } from '../servicios/modelo.js';
import { consultaPrimerGrupo, EditorCampos, normalizaCampos, limpiaViejos, activos, hayCampos, cpvsCampos, terminosCampos, sqlCampos, scoreTerminos, sqlCpvAmpliada, cumpleCampos, nombreCampos, tituloCpv, AYUDA_CPV } from '../servicios/campos.js';
import { cartera } from '../cartera/cartera.js';
import { menuClientes } from '../clientes/clientes.js';

// Vocabulario de negocio -> prefijos CPV (curado para consultoría pública). Se valida contra la lista oficial.
const TEMAS = {
  consultoria: ['794', '7941', '79411000', '79412000', '79419000', '72220000', '73200000', '90713000', '71318000', '79421000'],
  'asistencia tecnica': ['71356000', '79400000', '72224000', '79421000', '71541000', '71318000'],
  'fondos europeos': ['79411000', '79412000', '79421000', '79419000', '75112100'],
  subvenciones: ['79411000', '79412000', '79419000', '75112100'],
  'gestion de proyectos': ['79421000', '72224000', '71541000'],
  evaluacion: ['79419000', '79311000', '79315000'],
  estudios: ['79300000', '79310000', '79311000', '79315000', '73200000'],
  'investigacion de mercado': ['79310000', '79311000', '79320000'],
  formacion: ['80500000', '80510000', '80530000', '80400000'],
  comunicacion: ['79340000', '79341000', '79342000', '79416000', '79952000', '92200000'],
  marketing: ['79340000', '79341000', '79342000'],
  eventos: ['79952000', '79950000'],
  digital: ['72000000', '72200000', '72260000', '72212000', '72224000', '48000000'],
  software: ['72200000', '72212000', '72260000', '48000000'],
  ciberseguridad: ['72212730', '72000000', '72220000', '72150000'],
  datos: ['72300000', '72310000', '72316000', '72320000'],
  'inteligencia artificial': ['72212000', '72300000', '72316000', '73200000'],
  auditoria: ['79212000', '79212100', '79212200', '79210000'],
  juridico: ['79100000', '79110000', '79111000'],
  ingenieria: ['71000000', '71300000', '71310000', '71320000'],
  arquitectura: ['71200000', '71220000', '71240000'],
  urbanismo: ['71400000', '71410000'],
  'medio ambiente': ['90700000', '90710000', '90711000', '90713000'],
  sostenibilidad: ['90713000', '90711000', '71313000'],
  energia: ['71314000', '71314300', '09300000'],
  movilidad: ['71311200', '60100000', '34144900'],
  turismo: ['79342000', '63510000', '79950000'],
  traduccion: ['79530000', '79540000'],
  limpieza: ['90910000', '90911000', '90919000'],
  vigilancia: ['79710000', '79713000', '79714000'],
  obras: ['45000000', '45200000', '45400000'],
};

const ESTADOS = { PUB: 'En plazo', PRE: 'Anuncio previo', EV: 'Pendiente de adjudicación', ADJ: 'Adjudicada', RES: 'Resuelta', ANUL: 'Anulada' };
// origen del dinero: fondos europeos si la licitación los declara; si no, el nivel de la administración que paga
const ORIGEN = { UE: ['Fondos europeos', '#1b4f9c'], AGE: ['Estado', '#b8892a'], CCAA: ['Autonómico', '#0e8a7f'], EELL: ['Local', '#7a4fd0'], UNIV: ['Universidades', '#b8407f'], OTROS: ['Otros entes', '#8a97ad'] };
const FONDOS = { PRTR: 'Plan de Recuperación (MRR)', FEDER: 'FEDER', 'FSE+': 'FSE+', FEADER: 'FEADER', FEMP: 'FEMPA', EU: 'UE sin detallar', OFE: 'Otros fondos UE', REU: 'REACT-EU' };
const AYUDA = {
  n: 'Adjudicaciones (lotes) con estos mismos filtros, sea cual sea su estado actual. Todos los indicadores se calculan sobre ellas: lo ya resuelto en tu mercado.',
  imp: 'Suma del importe de adjudicación (sin IVA) de esas adjudicaciones.',
  baja: 'Baja media = media de (1 − importe adjudicado / presupuesto base) en las adjudicaciones con ambos importes. No cuentan los lotes sin baja (adjudicado = presupuesto: precios unitarios, importe máximo o contratos sin baja posible) ni bajas mayores del 90 % (errores de carga). Debajo, la mediana y el rango donde está la mitad central.',
  ofertas: 'Media de ofertas recibidas por lote, cuando la Plataforma lo informa, solo en procedimientos con concurrencia (no cuentan negociados sin publicidad, derivados de acuerdo marco ni normas internas) y en lotes con baja. «Oferta única»: proporción de esos lotes con un solo licitador.',
  barata: 'Proporción de lotes con 2 o más ofertas en los que la baja del ganador coincide con la mayor baja ofertada: el precio decidió. Si es baja, pesan los criterios de calidad.',
  emp: 'Empresas distintas (por NIF o, si falta, por nombre) que han ganado alguna de esas adjudicaciones.',
  ca: 'Comunidad autónoma del órgano de contratación.',
  gan: 'Empresas que más han ganado con estos filtros. Pulsa una para ver solo las licitaciones que ha ganado.',
  orig: 'Origen del dinero: «Fondos europeos» si la licitación declara financiación UE (PRTR, FEDER, FSE+…); si no, el nivel de la administración que paga. «Quién paga»: el organismo raíz del órgano convocante (ministerio, comunidad autónoma, ayuntamiento, diputación…), no la unidad concreta que tramita.',
};

let LICT = null; // licitaciones con el título normalizado (se crea una vez por sesión)

export class Explorer {
  constructor(el, { graph, meta, universe, actions }) {
    this.el = el;
    this.g = graph;
    this.meta = meta;
    this.u = universe;
    this.a = actions;
    this.state = { texto: '', cpv: [], estados: ['PUB'], tipo: '', proc: '', fondo: '', min: '', max: '', ca: '', org: null, nuts: null, nutsName: '',
      cierra: '', organismo: '', adjudicatario: '', desde: '', excluir: '', admin: '', prov: '', campos: normalizaCampos({}), modoCpv: false };
    this.metrica = localStorage.getItem('atlas.xmetrica') || 'imp';
    servicios.onCambio(() => this.editor?.pinta());
    // provincias (INE → códigos NUTS de la Plataforma)
    this.mapa = fetch(new URL('data/mapa.json', document.baseURI)).then((r) => r.json()).then((M) => {
      this.M = M;
      this.nutsDe = {};
      for (const [n, ine] of Object.entries(M.nuts2ine)) (this.nutsDe[ine] ??= []).push(n);
      const sel = this.el.querySelector('[name=prov]');
      if (sel) sel.insertAdjacentHTML('beforeend', Object.entries(M.provincias).sort((a, b) => a[1].nombre.localeCompare(b[1].nombre)).map(([k, v]) => `<option value="${k}">${esc(v.nombre)}</option>`).join(''));
      if (this.state.prov && sel) sel.value = this.state.prov;
    }).catch(() => {});
    this.#render();
  }

  open(opts = {}) {
    // abrir desde un organismo o una provincia parte de filtros limpios (salvo los que se indiquen)
    const limpio = opts.org != null || opts.nuts || opts.servicio || opts.campos || opts.params || opts.cpv || opts.texto !== undefined ? { texto: '', cpv: [], fondo: '', tipo: '', proc: '', ca: '', min: '', max: '', cierra: '', organismo: '', adjudicatario: '', desde: '', excluir: '', admin: '', prov: '', campos: normalizaCampos({}), modoCpv: false } : {};
    if (opts.params) opts = { ...opts.params, texto: opts.params.texto ?? '' };
    // búsquedas guardadas y enlaces antiguos (servicio, kw1, servicio2, kw2) → campos semánticos
    if (['servicio', 'kw1', 'servicio2', 'kw2', 'campos'].some((k) => opts[k])) { opts = { ...opts, campos: normalizaCampos(opts) }; limpiaViejos(opts); }
    if (limpio.texto === '' && opts.texto === undefined) this.el.querySelector('[name=texto]').value = '';
    Object.assign(this.state, { org: null, nuts: null, nutsName: '' }, limpio, opts);
    if (opts.cpv) this.state.cpv = [...new Set(opts.cpv)];
    // «ver licitaciones de este CPV» (ficha, buscador): sin keywords, el CPV se busca con la búsqueda ampliada
    if (opts.cpv?.length && !hayCampos(this.state.campos) && !this.state.texto) this.state.modoCpv = true;
    if (opts.texto !== undefined) this.el.querySelector('[name=texto]').value = opts.texto;
    if (opts.org != null && !opts.estados) this.state.estados = [];
    this.#syncForm();
    this.query();
    this.suggest();
  }

  #render() {
    const m = this.meta.codigos;
    const opt = (o) => Object.entries(o).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
    const c = this.meta.cobertura || {};
    const meses = c.placsp_meses || [];
    const rango = meses.length ? `${meses[0].slice(4)}/${meses[0].slice(0, 4)}–${meses.at(-1).slice(4)}/${meses.at(-1).slice(0, 4)}` : '';
    this.el.innerHTML = `
      <div class="xwrap">
        <form class="xform" onsubmit="return false">
          <div class="kicker">Licitaciones públicas</div>
          <h2>Explorador de licitaciones</h2>
          <div class="sub">Plataforma de Contratación con filtros combinados y recomendador de códigos CPV, más los anuncios del Diario Oficial de la UE en directo.</div>
          <div class="xcampos"></div>
          <label>Palabras obligatorias <small>tienen que estar todas · separa con comas para frases exactas</small><input name="texto" type="search" placeholder="p. ej. plan estratégico, digitalización"></label>
          <label>Excluir palabras <small>ninguna puede aparecer</small><input name="excluir" type="search" placeholder="p. ej. suministro, obras, mantenimiento"></label>
          <label>CPV para la búsqueda ampliada <small>no filtran · recomendador <span class="bi-q" title="${esc(AYUDA_CPV)}">?</span></small><input name="tema" type="search" placeholder="consultoría, formación, ciberseguridad, fondos europeos…"></label>
          <div class="cpvsel"></div>
          <div class="cpvsug" hidden></div>
          <div class="grid2">
            <div class="estwrap"><span class="lbl">Estado <small>elige uno o varios</small></span><div class="estchips">${Object.entries(ESTADOS).map(([k, v]) => `<button type="button" data-est="${k}">${v}</button>`).join('')}<button type="button" data-est="*">Todos</button></div></div>
            <div>
              <label>Tipo de contrato<select name="tipo"><option value="">Todos</option>${opt(m.tipo)}</select></label>
              <label>Procedimiento<select name="proc"><option value="">Todos</option>${opt(m.procedimiento)}</select></label>
            </div>
            <label>Financiación UE<select name="fondo"><option value="">Indiferente</option><option value="*">Cualquier fondo UE</option>${opt(Object.fromEntries(Object.entries(m.financiacion).filter(([k]) => k !== 'NO-EU')))}</select></label>
            <label>Comunidad autónoma<select name="ca"><option value="">Todas</option>${opt(this.meta.ccaa)}</select></label>
            <label>Provincia de ejecución<select name="prov"><option value="">Todas</option></select></label>
            <label>Tipo de administración<select name="admin"><option value="">Todas</option><option value="AGE">Estado (AGE)</option><option value="CCAA">Comunidades autónomas</option><option value="EELL">Entidades locales</option><option value="UNIV">Universidades</option><option value="OTROS">Otros entes</option></select></label>
            <label>Importe mínimo (€)<input name="min" type="number" min="0" step="1000"></label>
            <label>Importe máximo (€)<input name="max" type="number" min="0" step="1000"></label>
            <label>Cierra en<select name="cierra"><option value="">Cualquier plazo</option><option value="7">7 días o menos</option><option value="15">15 días o menos</option><option value="30">30 días o menos</option><option value="-15">Más de 15 días (da tiempo)</option></select></label>
            <label>Publicada desde<input name="desde" type="date"></label>
          </div>
          <label>Organismo contiene<input name="organismo" type="search" placeholder="p. ej. diputación, universidad, Osakidetza…"></label>
          <label>Adjudicatario contiene <small>ver qué gana la competencia</small><input name="adjudicatario" type="search" placeholder="nombre o NIF de una empresa"></label>
          <div class="scope"></div>
        </form>
        <div class="xres">
          <div class="head"><h3>Licitaciones</h3>
            <div class="segs fuente"><button data-f="placsp" class="on">Plataforma de Contratación</button><button data-f="ted">Diario Oficial UE · en directo</button><button data-f="previo" title="Consultas preliminares de mercado y anuncios previos: lo que se va a licitar">Antes de licitar</button></div><button class="btn" data-act="mercado" title="Competencia, bajas, ganadores y compradores de esta búsqueda">Analizar este mercado</button><button class="btn" data-act="guardar" title="Seguir esta búsqueda: te avisaremos de las nuevas licitaciones">☆ Seguir</button><button class="btn" data-act="cliente" title="Añadir esta búsqueda al seguimiento de un cliente">+ A un cliente</button><button class="btn" data-act="csv">Exportar CSV</button></div>
          <div class="fuente-nota"></div>
          <div class="fchips"></div><div class="xsum"></div><div class="xstats"></div><div class="xlist"></div>
        </div>
      </div>`;
    this.editor = new EditorCampos(this.el.querySelector('.xcampos'), {
      get: () => this.state.campos,
      set: (cs) => { this.state.campos = cs; this.#filtrosActivos(); this.qSoon(); },
      onEditar: (id) => this.a.openEspacio(id?.startsWith('f') ? 'familias' : 'servicios', id),
    });
    this.el.querySelector('.estchips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-est]');
      if (!b) return;
      const k = b.dataset.est, st = this.state;
      st.estados = k === '*' ? [] : st.estados.includes(k) ? st.estados.filter((x) => x !== k) : [...st.estados, k];
      this.#pintaEstados();
      this.query();
    });
    this.fuente = 'placsp';
    this.notaPlacsp = `<div class="note info">Base sincronizada de la Plataforma de Contratación (${rango}${c.feed_vivo ? ' y novedades del feed diario' : ''}), actualizada el ${fecha((c.sincronizado || '').slice(0, 10))}. «En plazo» exige que la fecha límite no haya vencido. Comprueba siempre el expediente en la Plataforma antes de presentar oferta.</div>`;
    this.el.querySelector('.fuente-nota').innerHTML = this.notaPlacsp;
    this.el.querySelector('.segs.fuente').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      this.fuente = b.dataset.f;
      this.el.querySelectorAll('.segs.fuente button').forEach((x) => x.classList.toggle('on', x === b));
      this.el.querySelector('.fuente-nota').innerHTML = this.fuente === 'ted'
        ? '<div class="note info">Consulta en directo a TED (Oficina de Publicaciones de la UE): anuncios de compradores españoles de los últimos 120 días. Solo contratos sujetos a regulación armonizada. Usa las palabras del título y los CPV seleccionados.</div>'
        : this.fuente === 'previo' ? '<div class="note info"><b>Antes de licitar</b>: <b>consultas preliminares de mercado</b> (el órgano pide información a las empresas para preparar los pliegos; puedes participar y darte a conocer) y <b>anuncios previos</b> (contratos que el órgano anuncia que licitará). Plataforma de Contratación, últimos 2 años, sincronización diaria. Se aplican los campos semánticos, las palabras, la comunidad, el organismo y el importe; no el estado.</div>' : this.notaPlacsp;
      this.query();
    });
    const q = (this.qSoon = debounce(() => { this.query(); this.suggest(); }, 350));
    this.el.querySelector('.xform').addEventListener('input', (e) => {
      if (e.target.name === 'tema') return this.suggestSoon();
      if (e.target.closest('.xcampos')) return;
      this.#readForm();
      q();
    });
    this.suggestSoon = debounce(() => this.suggest(), 200);
    // las recomendaciones de CPV solo se despliegan al pulsar en el campo de CPV; se pliegan al salir de esa zona
    const tema = this.el.querySelector('[name=tema]'), sug = this.el.querySelector('.cpvsug');
    tema.addEventListener('focus', () => { sug.hidden = false; });
    document.addEventListener('mousedown', (e) => { if (!sug.hidden && !e.target.closest('.cpvsug, [name=tema], .cpvsel')) sug.hidden = true; });
    tema.addEventListener('keydown', (e) => { if (e.key === 'Escape') { sug.hidden = true; tema.blur(); } });
    this.el.addEventListener('click', (e) => {
      const fq = e.target.closest('[data-quita]');
      if (fq) return this.#quita(fq.dataset.quita);
      const cp = e.target.closest('[data-cpm]');
      if (cp && !e.target.closest('a,button')) return this.#detalleCPM(cp);
      const c = e.target.closest('[data-addcpv],[data-delcpv],[data-tender],[data-node],[data-act],[data-ted],[data-adjud]');
      if (!c) return;
      if (c.dataset.addcpv) { this.state.cpv = [...new Set([...this.state.cpv, c.dataset.addcpv])]; this.#chips(); this.query(); this.suggest(); }
      else if (c.dataset.delcpv) { this.state.cpv = this.state.cpv.filter((x) => x !== c.dataset.delcpv); this.#chips(); this.query(); this.suggest(); }
      else if (c.dataset.tender) this.a.showTender(c.dataset.tender, +c.dataset.org);
      else if (c.dataset.ted) { const n = this.tedCache?.get(c.dataset.ted); if (n) this.a.showTed(n, this.a.buscarEntidad(n.comprador)); }
      else if (c.dataset.node) this.a.selectNode(+c.dataset.node);
      else if (c.dataset.act === 'clear-org') { this.state.org = null; this.#syncForm(); this.query(); }
      else if (c.dataset.act === 'clear-nuts') { this.state.nuts = null; this.#syncForm(); this.query(); }
      else if (c.dataset.act === 'paint') this.#paint();
      else if (c.dataset.act === 'csv') this.#csv();
      else if (c.dataset.act === 'guardar') this.#guardar();
      else if (c.dataset.act === 'cliente') menuClientes(c, { nombre: this.#nombreBusqueda(), onElegir: (cl, nombre) => cartera.guardaBusqueda({ fuente: 'lic', nombre, cliente: cl.id, params: JSON.parse(JSON.stringify(this.state)) }) });
      else if (c.dataset.act === 'mercado') {
        const s = this.state;
        const texto = (this.el.querySelector('[name=texto]')?.value || '').trim();
        const campos = s.campos.map((x) => ({ ...x }));
        if (texto) campos.push({ sv: '', kw: texto });
        this.a.openIntel('mercado', { mercado: { nombre: nombreCampos(s.campos) || (texto ? `«${texto}»` : 'Búsqueda de licitaciones'), campos, cpv: s.modoCpv ? (s.cpv || []).join(', ') : '', ca: s.ca || '', tipo: s.tipo || '', fondo: s.fondo === '*' ? 'UE' : s.fondo || '', periodo: 'todo' } });
      }
      else if (c.dataset.act === 'modocpv') { this.state.modoCpv = !this.state.modoCpv; this.query(); this.el.querySelector('.xres').scrollTop = 0; }
      else if (c.dataset.act === 'metrica') { this.metrica = c.dataset.m; localStorage.setItem('atlas.xmetrica', this.metrica); this.#indicadores(this.seq); }
      else if (c.dataset.adjud) { this.state.adjudicatario = c.dataset.adjud; this.#syncForm(); this.query(); }
    });
  }

  #readForm() {
    const f = this.el.querySelector('.xform');
    const v = (n) => f.querySelector(`[name=${n}]`).value;
    this.state.texto = v('texto');
    Object.assign(this.state, { tipo: v('tipo'), proc: v('proc'), fondo: v('fondo'), ca: v('ca'), min: v('min'), max: v('max'),
      cierra: v('cierra'), organismo: v('organismo'), adjudicatario: v('adjudicatario'), desde: v('desde'),
      excluir: v('excluir'), admin: v('admin'), prov: v('prov') });
  }
  #pintaEstados() {
    const e = this.state.estados;
    this.el.querySelectorAll('.estchips [data-est]').forEach((b) => b.classList.toggle('on', b.dataset.est === '*' ? !e.length : e.includes(b.dataset.est)));
  }
  #syncForm() {
    const f = this.el.querySelector('.xform');
    this.#pintaEstados();
    if (!this.state.campos?.length) this.state.campos = normalizaCampos({});
    this.editor.pinta();
    for (const n of ['tipo', 'proc', 'fondo', 'ca', 'min', 'max', 'cierra', 'organismo', 'adjudicatario', 'desde', 'excluir', 'admin', 'prov']) f.querySelector(`[name=${n}]`).value = this.state[n] ?? '';
    f.querySelector('[name=texto]').value = this.state.texto || '';
    this.el.querySelector('.scope').innerHTML = (this.state.org != null
      ? `<div class="scopechip">Ámbito: <b>${esc(this.g.names[this.state.org])}</b> y su rama <button data-act="clear-org">quitar</button></div>` : '') +
      (this.state.nuts?.length ? `<div class="scopechip">Lugar de ejecución: <b>${esc(this.state.nutsName)}</b> <button data-act="clear-nuts">quitar</button></div>` : '');
    this.#chips();
  }

  async #chips() {
    const C = await loadCpv();
    this.el.querySelector('.cpvsel').innerHTML = this.state.cpv.length
      ? this.state.cpv.map((c) => `<span class="chip on" title="${esc(tituloCpv(c))}"><code>${c}</code> ${esc((C.nombres[c] || '').slice(0, 42))}<button data-delcpv="${c}">×</button></span>`).join('')
      : '';
  }

  // ---------------------------------------------------------------- recomendador CPV
  async suggest() {
    const C = await loadCpv();
    const tema = normalize(this.el.querySelector('[name=tema]').value).trim();
    const sel = new Set(this.state.cpv);
    const sug = new Map(); // code -> {score, why:Set}
    const add = (code, score, why) => {
      if (!C.nombres[code] || sel.has(code)) return;
      const s = sug.get(code) || { score: 0, why: new Set() };
      s.score += score;
      s.why.add(why);
      sug.set(code, s);
    };
    const expandPrefix = (p, score, why) => {
      if (p.length === 8) return add(p, score, why);
      for (const c of Object.keys(C.nombres)) if (c.startsWith(p) && /0{2,}$/.test(c)) add(c, score * (c.replace(/0+$/, '').length <= p.length + 1 ? 1 : 0.5), why);
    };
    if (tema.length >= 3) {
      for (const [k, codes] of Object.entries(TEMAS)) {
        if (k.includes(tema) || tema.includes(k) || k.split(' ').some((w) => w.length > 4 && tema.includes(w))) {
          for (const c of codes) expandPrefix(c, 6, `tema «${k}»`);
        }
      }
      const words = tema.split(/\s+/).filter((w) => w.length > 3).map((w) => w.replace(/(es|s)$/, ''));
      for (const [code, name] of Object.entries(C.nombres)) {
        const nn = normalize(name);
        if (words.length && words.every((w) => nn.includes(w))) add(code, 3 + Math.log10(1 + (C.freq[code] || 0)), 'nombre coincide');
      }
    }
    // CPV asociados en licitaciones reales a las keywords de los campos semánticos
    const ts = terminosCampos(this.state.campos);
    if (ts.length) {
      const S = await semantica().catch(() => null);
      for (const t of ts.slice(0, 20)) for (const [c, k] of (S?.terminos?.[clave(t)]?.cpv || []).slice(0, 4)) {
        const code = C.nombres[c] ? c : String(c).slice(0, 5).padEnd(8, '0');
        add(code, 2 + Math.log10(1 + k), `asociado a «${t}»`);
      }
    }
    for (const c of cpvsCampos(this.state.campos)) { const code = String(c).padEnd(8, '0'); if (C.nombres[code]) add(code, 4, 'de tus campos semánticos'); }
    for (const s of sel) {
      // jerarquía: padre y hermanos frecuentes
      const base = s.replace(/0+$/, '');
      if (base.length > 2) { const parent = base.slice(0, -1).padEnd(8, '0'); add(parent, 2, `código padre de ${s}`); }
      for (const [c] of Object.entries(C.nombres)) if (c !== s && c.startsWith(base) && c.length === 8 && (C.freq[c] || 0) > 5) add(c, 1.5, `más específico que ${s}`);
      for (const [c, n] of C.co[s] || []) add(c, 2 + Math.log10(n), `aparece junto a ${s} en ${n} licitaciones`);
    }
    const list = [...sug.entries()].map(([c, v]) => [c, v.score + Math.log10(1 + (C.freq[c] || 0)) * 0.8, [...v.why], C.freq[c] || 0])
      .sort((a, b) => b[1] - a[1]).slice(0, 18);
    this.el.querySelector('.cpvsug').innerHTML = list.length
      ? `<div class="hint small">CPV recomendados para la búsqueda ampliada — pulsa para añadir:</div>` + list.map(([c, , why, f]) =>
        `<button class="sug" data-addcpv="${c}" title="${esc(why.join(' · '))}"><code>${c}</code><span>${esc(C.nombres[c])}</span><small>${f ? num(f) + ' lic.' : ''} · ${esc(why[0])}</small></button>`).join('')
      : '';
  }

  // ---------------------------------------------------------------- consulta
  // palabras obligatorias: con comas, cada trozo es una frase exacta; sin comas, cada palabra
  #obligatorias(s = this.state) {
    const txt = String(s.texto || '');
    return txt.includes(',') ? txt.split(',').map((x) => normalize(x).trim()).filter((x) => x.length > 1) : normalize(txt).split(/\s+/).filter((x) => x.length > 2).slice(0, 8);
  }

  // adj = true: la misma búsqueda sobre las adjudicaciones (sin estado ni plazo; importe = presupuesto base)
  // modoCpv: búsqueda ampliada — filtra por los CPV (campos + buscador) y las keywords solo ordenan
  // col: título normalizado (tn en las tablas lict/ba, precalculado una vez por sesión)
  #where(s = this.state, { adj = false, col = 'tn' } = {}) {
    const w = [];
    const T = col;
    if (s.modoCpv) w.push(sqlCpvAmpliada(s.campos, s.cpv));
    else {
      for (const x of this.#obligatorias(s)) w.push(`${T} LIKE ${lit('%' + x + '%')}`);
      const g = sqlCampos(s.campos, T);
      if (g) w.push(g);
    }
    for (const x of String(s.excluir || '').split(/[,;]/).map((y) => normalize(y).trim()).filter((y) => y.length > 2)) w.push(`${T} NOT LIKE ${lit('%' + x + '%')}`);
    if (s.admin) w.push(`org IN (SELECT org FROM orgadm WHERE adm ${s.admin === 'OTROS' ? "NOT IN ('AGE','CCAA','EELL','UNIV')" : '= ' + lit(s.admin)})`);
    if (s.prov && this.nutsDe?.[s.prov]) w.push(`substr(nuts, 1, 5) IN (${this.nutsDe[s.prov].map(lit).join(',')})`);
    // «En plazo» exige además que la fecha límite no haya vencido (los estados de los históricos envejecen)
    if (s.estados.length && !adj) w.push(`(${s.estados.map((e) => (e === 'PUB' ? `(estado='PUB' AND (plazo IS NULL OR plazo >= ${lit(new Date().toISOString().slice(0, 10))}))` : `estado=${lit(e)}`)).join(' OR ')})`);
    if (s.tipo) w.push(`tipo = ${lit(s.tipo)}`);
    if (s.proc) w.push(`proc = ${lit(s.proc)}`);
    if (s.fondo === '*') w.push(`len(fondos) > 0`);
    else if (s.fondo) w.push(`list_contains(fondos, ${lit(s.fondo)})`);
    if (s.ca) w.push(`ca = ${lit(s.ca)}`);
    if (s.min) w.push(`${adj ? 'base' : 'importe'} >= ${+s.min}`);
    if (s.max) w.push(`${adj ? 'base' : 'importe'} <= ${+s.max}`);
    if (s.nuts?.length) w.push(`nuts IN (${s.nuts.map(lit).join(',')})`);
    const hoy = new Date().toISOString().slice(0, 10);
    if (s.cierra && !adj) {
      const d = +s.cierra, lim = new Date(Date.now() + Math.abs(d) * 864e5).toISOString().slice(0, 10);
      w.push(d > 0 ? `plazo >= ${lit(hoy)} AND plazo <= ${lit(lim)}` : `plazo > ${lit(lim)}`);
    }
    if (s.desde) w.push(`${adj ? 'fecha' : 'publicado'} >= ${lit(s.desde)}`);
    if (s.organismo?.trim()) w.push(`strip_accents(lower(org_nombre)) LIKE ${lit('%' + normalize(s.organismo.trim()) + '%')}`);
    if (s.adjudicatario?.trim()) w.push(adj ? `(strip_accents(lower(coalesce(empresa, ''))) LIKE ${lit('%' + normalize(s.adjudicatario.trim()) + '%')} OR nif = ${lit(s.adjudicatario.trim().toUpperCase())})`
      : `strip_accents(lower(coalesce(adjudicatario, ''))) LIKE ${lit('%' + normalize(s.adjudicatario.trim()) + '%')}`);
    if (s.org != null) {
      const ids = this.u.descendants(s.org, 20000);
      w.push(`org IN (${ids.join(',')})`);
    }
    return w.length ? 'WHERE ' + w.join(' AND ') : '';
  }

  // coincidencias: nº de keywords (de todos los campos y obligatorias) que aparecen en el título
  #score(s = this.state) { return scoreTerminos([...new Set([...terminosCampos(s.campos), ...this.#obligatorias(s)])], 'tn'); }
  #orden() {
    return `${hayCampos(this.state.campos) || this.state.modoCpv ? `${this.#score()} DESC, ` : ''}(estado='PUB') DESC, CASE WHEN estado='PUB' THEN plazo END ASC, publicado DESC`;
  }

  #nombreBusqueda() {
    const s = this.state;
    const partes = [nombreCampos(s.campos), s.texto && `«${s.texto}»`, s.modoCpv && 'ampliada por CPV', s.org != null && this.g.names[s.org], s.nutsName, s.ca && this.meta.ccaa[s.ca]].filter(Boolean);
    return `Licitaciones · ${partes.join(' · ') || 'todas'}`;
  }

  #guardar() {
    const nombre = prompt('Nombre de la búsqueda que sigues', this.#nombreBusqueda());
    if (!nombre) return;
    cartera.guardaBusqueda({ fuente: 'lic', nombre, params: JSON.parse(JSON.stringify(this.state)) });
    this.el.querySelector('[data-act=guardar]').textContent = '★ Siguiendo';
  }

  // tablas auxiliares: tipo de administración y organismo pagador (orgadm), provincias
  async #prep() {
    await this.mapa;
    await tablaOrgAdmin(this.g);
    await biTablas();
    LICT ??= sql('CREATE TABLE IF NOT EXISTS lict AS SELECT *, strip_accents(lower(titulo)) tn FROM lic').catch((e) => { LICT = null; throw e; });
    await LICT;
  }

  // ---------------------------------------------------------------- indicadores: siempre sobre las ADJUDICADAS con estos filtros
  async #indicadores(seq) {
    const box = this.el.querySelector('.xind');
    if (!box) return;
    const W = this.#where(this.state, { adj: true });
    const M = this.metrica === 'n' ? 'n' : 'imp';
    const p = (x) => (x == null ? '—' : `${(x * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 })} %`);
    const q = (k) => `<span class="bi-q" title="${esc(AYUDA[k])}">?</span>`;
    try {
      const B = 'baja IS NOT NULL AND baja >= 0 AND baja < 0.9';
      // un solo recorrido de las adjudicaciones: el subconjunto filtrado se guarda y se agrega varias veces
      await sql(`CREATE OR REPLACE TEMP TABLE xadj AS SELECT org, ca, nif, empresa, importe, fondos, baja, baja_min, ofertas, fecha FROM ba ${W}`);
      if (seq !== this.seq) return;
      const [r] = await sql(`SELECT count(*) n, sum(importe) imp, count(DISTINCT coalesce(nif, upper(empresa))) emp, min(fecha) desde,
          avg(baja) FILTER (WHERE ${B}) media, median(baja) FILTER (WHERE ${B}) mediana, quantile_cont(baja, 0.25) FILTER (WHERE ${B}) p25, quantile_cont(baja, 0.75) FILTER (WHERE ${B}) p75,
          avg(ofertas) FILTER (WHERE ofertas > 0) ofertas, count(*) FILTER (WHERE ofertas = 1) unica, count(*) FILTER (WHERE ofertas > 0) conof,
          count(*) FILTER (WHERE ofertas >= 2 AND baja_min IS NOT NULL AND abs(baja - baja_min) < 0.002) barata, count(*) FILTER (WHERE ofertas >= 2 AND baja_min IS NOT NULL) conmin
        FROM xadj`);
      if (seq !== this.seq) return;
      if (!r.n) { box.innerHTML = `<div class="hint small" style="padding:4px 0">Ninguna adjudicación cumple estos filtros: no hay indicadores que calcular.</div>`; return; }
      const [cas, emp, ori, pag, fon] = await Promise.all([
        sql(`SELECT ca k, count(*) n, sum(importe) imp FROM xadj WHERE ca IS NOT NULL AND ca <> '' GROUP BY 1 ORDER BY ${M} DESC NULLS LAST LIMIT 6`),
        sql(`SELECT coalesce(nif, upper(empresa)) k, mode(empresa) nombre, any_value(nif) nif, count(*) n, sum(importe) imp FROM xadj WHERE coalesce(nif, empresa) IS NOT NULL GROUP BY 1 ORDER BY ${M} DESC NULLS LAST LIMIT 6`),
        sql(`SELECT CASE WHEN len(a.fondos) > 0 THEN 'UE' WHEN o.adm IN ('AGE','CCAA','EELL','UNIV') THEN o.adm ELSE 'OTROS' END k, count(*) n, sum(a.importe) imp
          FROM xadj a LEFT JOIN orgadm o ON o.org = a.org GROUP BY 1`),
        sql(`SELECT o.pag k, count(*) n, sum(a.importe) imp FROM xadj a JOIN orgadm o ON o.org = a.org WHERE o.pag >= 0 GROUP BY 1 ORDER BY ${M} DESC NULLS LAST LIMIT 5`),
        sql(`SELECT f k, count(*) n, sum(importe) imp FROM (SELECT unnest(fondos) f, importe FROM xadj WHERE len(fondos) > 0) GROUP BY 1 ORDER BY ${M} DESC NULLS LAST`),
      ]);
      if (seq !== this.seq) return;
      const val = (x) => (M === 'n' ? num(x.n) : eur(x.imp));
      const barras = (filas, et, { color, attr } = {}) => {
        const max = Math.max(...filas.map((x) => x[M] || 0), 1);
        return filas.map((x) => `<div class="bar" ${attr ? attr(x) : ''} title="${esc(et(x))} · ${eur(x.imp)} · ${num(x.n)} adjudicaciones"><span class="bl">${esc(et(x))}</span><span class="bt"><i style="width:${(100 * (x[M] || 0)) / max}%;${color ? `background:${color}` : ''}"></i></span><span class="bv">${val(x)}</span></div>`).join('') || '<div class="hint small">Sin datos.</div>';
      };
      const totO = ori.reduce((a, x) => a + (x[M] || 0), 0) || 1;
      const orden = Object.keys(ORIGEN);
      ori.sort((a, b) => orden.indexOf(a.k) - orden.indexOf(b.k));
      const ue = ori.find((x) => x.k === 'UE');
      box.innerHTML = `<details class="xdet" ${localStorage.getItem('atlas.xind') === '0' ? '' : 'open'}>
        <summary><b>Indicadores de las adjudicadas con estos filtros</b>${q('n')}<small>${num(r.n)} adjudicaciones${r.desde ? ` desde ${fecha(r.desde)}` : ''}</small>
          <span class="segs mini" onclick="event.preventDefault()"><button data-act="metrica" data-m="imp" class="${M === 'imp' ? 'on' : ''}">€</button><button data-act="metrica" data-m="n" class="${M === 'n' ? 'on' : ''}">Nº</button></span></summary>
        <div class="xkp">
          <div><b>${eur(r.imp)}</b><span>adjudicado${q('imp')}</span></div>
          <div><b>${p(r.media)}</b><span>baja media${q('baja')}</span><i>mediana ${p(r.mediana)} · ${p(r.p25)}–${p(r.p75)}</i></div>
          <div><b>${r.ofertas ? r.ofertas.toLocaleString('es-ES', { maximumFractionDigits: 1 }) : '—'}</b><span>ofertas por lote${q('ofertas')}</span><i>${r.conof ? `${p(r.unica / r.conof)} con oferta única` : ''}</i></div>
          <div><b>${r.conmin >= 10 ? p(r.barata / r.conmin) : '—'}</b><span>gana la más barata${q('barata')}</span><i>${r.conmin >= 10 ? (r.barata / r.conmin < 0.6 ? 'la calidad pesa' : 'el precio decide') : 'pocos datos'}</i></div>
          <div><b>${num(r.emp)}</b><span>empresas ganadoras${q('emp')}</span></div>
        </div>
        <div class="xstats3">
          <div class="xcol"><h4>Por comunidad autónoma${q('ca')}</h4>${barras(cas, (x) => this.meta.ccaa[x.k] || x.k, { color: '#0e8a7f' })}</div>
          <div class="xcol"><h4>Empresas que más ganan${q('gan')}</h4>${barras(emp, (x) => x.nombre || x.k, { color: '#b8892a', attr: (x) => `data-adjud="${esc(x.nif || x.nombre || '')}" style="cursor:pointer"` })}</div>
          <div class="xcol"><h4>Origen del dinero y quién paga${q('orig')}</h4>
            <div class="xorig">${ori.map((x) => `<i style="flex:${(x[M] || 0) / totO};background:${ORIGEN[x.k][1]}" title="${ORIGEN[x.k][0]}: ${eur(x.imp)} · ${num(x.n)} adjudicaciones"></i>`).join('')}</div>
            <div class="xorigl">${ori.map((x) => `<span><i style="background:${ORIGEN[x.k][1]}"></i>${ORIGEN[x.k][0]} ${Math.round((100 * (x[M] || 0)) / totO)} %</span>`).join('')}</div>
            ${ue && fon.length ? `<div class="hint small" style="padding:2px 0 4px">Fondos europeos: ${fon.slice(0, 4).map((x) => `${esc(FONDOS[x.k] || x.k)} ${val(x)}`).join(' · ')}</div>` : ''}
            ${barras(pag, (x) => this.g.names[x.k] || '—', { attr: (x) => `data-node="${x.k}" style="cursor:pointer"` })}</div>
        </div></details>`;
      box.querySelector('details').addEventListener('toggle', (e) => localStorage.setItem('atlas.xind', e.target.open ? '1' : '0'));
    } catch (e) {
      if (seq === this.seq) box.innerHTML = `<div class="hint small">No se pudieron calcular los indicadores (${esc(e.message)}).</div>`;
    }
  }

  // recuento para la cartera: total en la búsqueda y nuevas desde una fecha (publicación)
  async contar(params, desde) {
    const st = { ...this.state, ...params };
    st.campos = normalizaCampos(params);
    st.modoCpv = !!params.modoCpv;
    limpiaViejos(st);
    await this.#prep();
    const where = this.#where(st);
    const y = where ? `${where} AND` : 'WHERE';
    const [a] = await sql(`SELECT count(*) n, sum(importe) imp, count(*) FILTER (WHERE publicado > ${lit(desde)}) nuevas FROM lict ${where}`);
    const ult = await sql(`SELECT id, titulo, org, org_nombre, importe, plazo, publicado FROM lict ${y} publicado > ${lit(desde)} ORDER BY publicado DESC LIMIT 3`);
    return { ...a, ultimas: ult };
  }

  async queryTed(seq) {
    const list = this.el.querySelector('.xlist');
    this.el.querySelector('.xstats').innerHTML = '';
    const C = await loadCpv();
    const s = this.state;
    const words = normalize(s.texto).split(/\s+/).filter((x) => x.length > 2);
    const cpvTxt = s.cpv.map((c) => (C.nombres[c] || '').split(/[ ,.]/)[0]).filter(Boolean);
    const A = activos(s.campos);
    if (A.length) {
      // TED solo admite una lista de términos: se envían los del primer bloque y el resto se comprueba aquí
      const head = this.el.querySelector('.head h3');
      const { esp, resto, n: nG } = await consultaPrimerGrupo(s.campos, 8);
      try {
        const r = await tedQueryOr(esp, { limit: 80, dias: 120 });
        if (seq !== this.seq) return;
        const hoy = new Date().toISOString().slice(0, 10);
        const rows = r.notices.filter((n) => (!(s.estados.length === 1 && s.estados[0] === 'PUB') || (n.plazo && n.plazo >= hoy)) && cumpleCampos(resto, n.titulo));
        head.textContent = `${num(rows.length)} anuncios en TED`;
        this.el.querySelector('.xsum').innerHTML = `<div class="note info">Términos enviados a TED: ${esp.map((t) => `<b>${esc(t)}</b>`).join(', ')}${nG > 1 ? '; el resto de la búsqueda se comprueba en el título' : ''}.</div>`;
        this.tedCache = new Map(rows.map((n) => [n.id, n]));
        list.innerHTML = rows.map((n) => { const d = diasHasta(n.plazo); return `<div class="trow" data-ted="${esc(n.id)}"><div class="tt">${esc(n.titulo)}</div><div class="tm"><span class="est ${d >= 0 ? 'est-PUB' : ''}">${d >= 0 ? 'En plazo' : 'Publicado'}</span><span class="org">${esc(n.comprador)}</span>${d >= 0 ? `<span class="plazo">cierra en ${d} d</span>` : `<span>${fecha(n.publicado)}</span>`}<b>${eur(n.importe)}</b></div></div>`; }).join('') || '<div class="empty">Sin anuncios.</div>';
      } catch (e) { list.innerHTML = `<div class="note">TED no responde ahora (${esc(e.message)}).</div>`; }
      return;
    }
    const texto = [...words, ...(words.length ? [] : cpvTxt.slice(0, 1))].join(' ');
    const head = this.el.querySelector('.head h3');
    if (!texto) {
      head.textContent = 'Diario Oficial de la UE';
      this.el.querySelector('.xsum').innerHTML = '';
      list.innerHTML = '<div class="empty">Elige un campo semántico o escribe palabras del título para consultar TED en directo.</div>';
      return;
    }
    try {
      const r = await tedSearch(texto, { limit: 60 });
      if (seq !== this.seq) return;
      let rows = r.notices;
      const hoy = new Date().toISOString().slice(0, 10);
      if (s.estados.length === 1 && s.estados[0] === 'PUB') rows = rows.filter((n) => n.plazo && n.plazo >= hoy);
      head.textContent = `${num(rows.length)} anuncios en TED`;
      const tot = rows.reduce((a, n) => a + (n.importe || 0), 0);
      this.el.querySelector('.xsum').innerHTML = `<div class="kpis"><div class="kpi"><div class="v">${num(rows.length)}</div><div class="l">anuncios</div></div>
        <div class="kpi"><div class="v">${eur(tot)}</div><div class="l">valor estimado</div></div>
        <div class="kpi"><div class="v">${num(r.totalNoticeCount ?? rows.length)}</div><div class="l">coincidencias totales</div></div></div>`;
      this.tedCache = new Map(rows.map((n) => [n.id, n]));
      list.innerHTML = rows.map((n) => {
        const d = diasHasta(n.plazo);
        return `<div class="trow" data-ted="${esc(n.id)}"><div class="tt">${esc(n.titulo)}</div>
          <div class="tm"><span class="est ${d >= 0 ? 'est-PUB' : ''}">${d >= 0 ? 'En plazo' : 'Publicado'}</span><span class="org">${esc(n.comprador)}</span>
          ${d >= 0 ? `<span class="plazo">cierra en ${d} d</span>` : `<span>${fecha(n.publicado)}</span>`}<b>${eur(n.importe)}</b></div></div>`;
      }).join('') || '<div class="empty">Sin anuncios con estos criterios.</div>';
    } catch (e) {
      list.innerHTML = `<div class="note">TED no responde ahora (${esc(e.message)}).</div>`;
    }
  }

  // filtros activos como etiquetas con ✕: se ve de un vistazo qué está filtrando y se quita con un clic
  #filtrosActivos() {
    const s = this.state;
    const f = [];
    if (s.modoCpv) f.push(['modoCpv', 'Búsqueda ampliada por CPV']);
    s.campos.forEach((c, k) => {
      const x = activos([c])[0];
      if (x) f.push([`campo:${k}`, `${k ? (c.op === 'o' ? 'O bien: ' : 'Y además: ') : ''}${x.sv?.nombre || c.kw.trim()}${x.sv && c.kw?.trim() ? ` + ${c.kw.trim()}` : ''}`]);
    });
    if (s.texto?.trim()) f.push(['texto', `${s.modoCpv ? 'Opcionales' : 'Obligatorias'}: «${s.texto.trim()}»`]);
    if (s.excluir?.trim()) f.push(['excluir', `Sin: ${s.excluir.trim()}`]);
    if (s.admin) f.push(['admin', { AGE: 'Estado', CCAA: 'Comunidades autónomas', EELL: 'Entidades locales', UNIV: 'Universidades', OTROS: 'Otros entes' }[s.admin]]);
    if (s.prov) f.push(['prov', `Provincia: ${this.M?.provincias[s.prov]?.nombre || s.prov}`]);
    if (s.cpv?.length && s.modoCpv) f.push(['cpv', `CPV: ${s.cpv.slice(0, 3).join(', ')}${s.cpv.length > 3 ? '…' : ''}`]);
    if (s.estados?.join() !== 'PUB') f.push(['estados', s.estados?.length ? `Estado: ${s.estados.map((e) => ESTADOS[e] || e).join(', ')}` : 'Cualquier estado']);
    const m = this.meta.codigos;
    if (s.tipo) f.push(['tipo', m.tipo[s.tipo] || s.tipo]);
    if (s.proc) f.push(['proc', m.procedimiento[s.proc] || s.proc]);
    if (s.fondo) f.push(['fondo', s.fondo === '*' ? 'Con fondos UE' : `Fondo: ${s.fondo}`]);
    if (s.ca) f.push(['ca', this.meta.ccaa[s.ca] || s.ca]);
    if (s.min) f.push(['min', `≥ ${Number(s.min).toLocaleString('es-ES')} €`]);
    if (s.max) f.push(['max', `≤ ${Number(s.max).toLocaleString('es-ES')} €`]);
    if (s.cierra) f.push(['cierra', 'Por fecha de cierre']);
    if (s.desde) f.push(['desde', `Desde ${s.desde}`]);
    if (s.organismo?.trim()) f.push(['organismo', `Organismo: ${s.organismo}`]);
    if (s.adjudicatario?.trim()) f.push(['adjudicatario', `Adjudicatario: ${s.adjudicatario}`]);
    if (s.org != null) f.push(['org', `Ámbito: ${this.g.names[s.org]}`]);
    if (s.nuts?.length) f.push(['nuts', `Lugar: ${s.nutsName}`]);
    this.el.querySelector('.fchips').innerHTML = f.length ? `<span class="hint small" style="padding:0">Filtros:</span>${f.map(([k, t]) => `<button class="fchip" data-quita="${k}" title="Quitar este filtro">${esc(t)} <i>✕</i></button>`).join('')}${f.length > 1 ? '<button class="fchip todo" data-quita="*">Limpiar todo</button>' : ''}` : '';
  }
  #quita(k) {
    const s = this.state;
    const vacio = { excluir: '', admin: '', prov: '', texto: '', cpv: [], estados: ['PUB'], tipo: '', proc: '', fondo: '', ca: '', min: '', max: '', cierra: '', desde: '', organismo: '', adjudicatario: '', org: null, nuts: null, modoCpv: false };
    if (k === '*') Object.assign(s, vacio, { nutsName: '', campos: normalizaCampos({}) });
    else if (k.startsWith('campo:')) { s.campos = s.campos.map((c, i) => (i === +k.slice(6) ? { sv: '', kw: '' } : c)); }
    else s[k] = vacio[k];
    this.#syncForm();
    this.query();
    this.suggest();
  }

  async query() {
    const seq = (this.seq = (this.seq || 0) + 1);
    this.#filtrosActivos();
    if (this.fuente === 'ted') return this.queryTed(seq);
    await this.#prep();
    if (seq !== this.seq) return;
    if (this.fuente === 'previo') return this.queryPrevio(seq);
    const s = this.state;
    const where = this.#where();
    const list = this.el.querySelector('.xlist');
    list.innerHTML = '<div class="loadingbar"></div>';
    const cpvs = [...new Set([...cpvsCampos(s.campos), ...s.cpv])];
    if (s.modoCpv && !cpvs.length) {
      this.el.querySelector('.head h3').textContent = 'Búsqueda ampliada por CPV';
      this.el.querySelector('.xsum').innerHTML = `<div class="note info xcpvnota">No hay códigos CPV que buscar: añádelos con el recomendador («CPV para la búsqueda ampliada») o en el mapa semántico de tus campos. <button class="btn mini" data-act="modocpv">Volver a la búsqueda por keywords</button></div>`;
      this.el.querySelector('.xstats').innerHTML = '';
      list.innerHTML = '';
      return;
    }
    try {
      const [agg] = await sql(`SELECT count(*) n, sum(importe) imp, count(DISTINCT org) orgs FROM lict ${where}`);
      if (seq !== this.seq) return; // ya hay una búsqueda más reciente: no seguir consultando
      const conScore = hayCampos(s.campos) || s.modoCpv;
      const rows = await sql(`SELECT id, titulo, org, org_nombre, estado, importe, publicado, plazo, fondos, cpv, adjudicatario${conScore ? `, ${this.#score()} sc` : ''} FROM lict ${where}
        ORDER BY ${this.#orden()} LIMIT 200`);
      if (seq !== this.seq) return;
      this.lastOrgs = (await sql(`SELECT DISTINCT org FROM lict ${where} LIMIT 20000`)).map((r) => r.org);
      if (seq !== this.seq) return;
      this.el.querySelector('.head h3').innerHTML = `${num(agg.n)} licitaciones <small>${eur(agg.imp)} · ${num(agg.orgs)} órganos · <a class="src" data-act="paint">ver en el universo ›</a></small>`;
      this.el.querySelector('.xsum').innerHTML = s.modoCpv
        ? `<div class="note info xcpvnota"><b>Búsqueda ampliada por CPV</b> (${cpvs.length} códigos: ${cpvs.slice(0, 6).map((c) => `<code title="${esc(tituloCpv(c))}">${esc(c)}</code>`).join(' ')}${cpvs.length > 6 ? '…' : ''}). Las keywords son opcionales: arriba, las que más coinciden. <button class="btn mini" data-act="modocpv">Volver a la búsqueda por keywords</button></div>`
        : '';
      this.el.querySelector('.xstats').innerHTML = '<div class="xind"><div class="loadingbar"></div></div>';
      this.#indicadores(seq);
      const est = this.meta.codigos.estado;
      const nTerm = conScore ? terminosCampos(s.campos).length + this.#obligatorias().length : 0;
      list.innerHTML = rows.map((t) => {
        const d = t.estado === 'PUB' ? diasHasta(t.plazo) : null;
        const venc = d != null && d < 0;
        const col = ADMIN_STYLE[this.g.admins[this.g.admin[t.org]]]?.color;
        return `<div class="trow" data-tender="${esc(t.id)}" data-org="${t.org}">
          <div class="tt">${esc(t.titulo)}</div>
          <div class="tm"><span class="est est-${venc ? 'EV' : t.estado}">${esc(venc ? 'Plazo vencido' : est[t.estado] || t.estado)}</span>
            <span class="dot" style="background:${col}"></span><span class="org">${esc(t.org_nombre || '')}</span>
            ${d != null && d >= 0 ? `<span class="plazo">cierra en ${d} d</span>` : `<span>${fecha(t.publicado)}</span>`}
            ${(t.fondos || []).map((f) => `<span class="b fon" style="--c:${FONDO_COLOR[f === 'PRTR' ? 'MRR' : f] || '#999'}">${f}</span>`).join('')}
            ${s.modoCpv && nTerm ? `<span class="tag ${t.sc ? 't-fin' : 't-ins'}" title="Keywords de tus campos que aparecen en el título">${t.sc ? `${t.sc} de ${nTerm} keywords` : 'solo por CPV'}</span>` : ''}
            <b>${eur(t.importe)}</b></div>
          ${t.adjudicatario ? `<div class="adj">→ ${esc(t.adjudicatario)}</div>` : ''}</div>`;
      }).join('') || '<div class="empty">Sin resultados con estos filtros.</div>';
      if (!s.modoCpv && (hayCampos(s.campos) || this.#obligatorias().length)) {
        list.insertAdjacentHTML('beforeend', `<div class="xmascpv"><span>¿No encuentras lo que buscas?</span>
          <button class="btn" data-act="modocpv" title="${esc(AYUDA_CPV)}${cpvs.length ? ` (${cpvs.length} códigos: ${cpvs.slice(0, 8).join(', ')})` : ' Ahora no hay ningún CPV: añádelos con el recomendador o en tus campos.'}">Prueba con los CPV${cpvs.length ? ` (${cpvs.length})` : ''}</button>
          <span class="bi-q" title="${esc(AYUDA_CPV)}">?</span></div>`);
      }
    } catch (e) {
      list.innerHTML = `<div class="empty">Error consultando: ${esc(e.message)}</div>`;
    }
  }

  // ---------------------------------------------------------------- antes de licitar: consultas preliminares + anuncios previos
  #fromPrevio() {
    return `(SELECT id, titulo, org, org_nombre, estado, tipo, importe, publicado, plazo, cpv, ca, url, mail, tel, cond,
        NULL::VARCHAR proc, NULL::VARCHAR nuts, []::VARCHAR[] fondos, NULL::VARCHAR adjudicatario FROM cpm
      UNION ALL SELECT id, titulo, org, org_nombre, estado, tipo, importe, publicado, plazo, cpv, ca, url, NULL, NULL, NULL,
        proc, nuts, fondos, adjudicatario FROM lic WHERE estado = 'PRE') pre`;
  }

  async queryPrevio(seq) {
    await this.#prep();
    const list = this.el.querySelector('.xlist');
    list.innerHTML = '<div class="loadingbar"></div>';
    this.el.querySelector('.xstats').innerHTML = '';
    const where = this.#where({ ...this.state, estados: [] }, { col: 'strip_accents(lower(titulo))' });
    const hoy = new Date().toISOString().slice(0, 10);
    try {
      const [k] = await sql(`SELECT count(*) FILTER (WHERE estado = 'CPM' AND plazo >= ${lit(hoy)}) abiertas, count(*) FILTER (WHERE estado LIKE 'CPM%') cpm,
        count(*) FILTER (WHERE estado = 'PRE') pre, sum(importe) FILTER (WHERE estado = 'PRE') imp FROM ${this.#fromPrevio()} ${where}`);
      const rows = await sql(`SELECT * FROM ${this.#fromPrevio()} ${where}
        ORDER BY CASE WHEN estado = 'CPM' AND plazo >= ${lit(hoy)} THEN 0 ELSE 1 END, CASE WHEN estado = 'CPM' AND plazo >= ${lit(hoy)} THEN plazo END, publicado DESC LIMIT 300`);
      if (seq !== this.seq) return;
      this.previo = rows;
      this.lastOrgs = [...new Set(rows.map((r) => r.org).filter((o) => o >= 0))];
      this.el.querySelector('.head h3').textContent = `${num(k.cpm + k.pre)} avisos antes de licitar`;
      this.el.querySelector('.xsum').innerHTML = `<div class="kpis">
        <div class="kpi"><div class="v">${num(k.abiertas)}</div><div class="l">consultas preliminares abiertas</div><div class="f">aún puedes participar</div></div>
        <div class="kpi"><div class="v">${num(k.cpm)}</div><div class="l">consultas preliminares</div><div class="f">últimos 2 años</div></div>
        <div class="kpi"><div class="v">${num(k.pre)}</div><div class="l">anuncios previos</div><div class="f">${k.imp ? eur(k.imp) + ' anunciados' : ''}</div></div></div>`;
      list.innerHTML = rows.map((t, n) => {
        const cpm = t.estado.startsWith('CPM');
        const d = t.plazo ? diasHasta(t.plazo) : null;
        const abierta = cpm && t.estado === 'CPM' && d != null && d >= 0;
        const col = ADMIN_STYLE[this.g.admins[this.g.admin[t.org]]]?.color;
        return `<div class="trow ${cpm ? 'cpm' : ''}" ${cpm ? `data-cpm="${n}"` : `data-tender="${esc(t.id)}" data-org="${t.org}"`}>
          <div class="tt">${esc(t.titulo)}</div>
          <div class="tm"><span class="est ${abierta ? 'est-PUB' : cpm ? '' : 'est-PRE'}">${cpm ? (abierta ? 'Consulta preliminar abierta' : 'Consulta preliminar cerrada') : 'Anuncio previo'}</span>
            <span class="dot" style="background:${col || '#999'}"></span><span class="org">${esc(t.org_nombre || '')}</span>
            ${abierta ? `<span class="plazo">aportaciones hasta ${fecha(t.plazo)} · ${d} d</span>` : `<span>${fecha(t.publicado)}</span>`}
            ${t.importe ? `<b>${eur(t.importe)}</b>` : ''}</div>
          <div class="cpmdet" hidden></div></div>`;
      }).join('') || '<div class="empty">Sin consultas preliminares ni anuncios previos con estos filtros.</div>';
    } catch (e) {
      list.innerHTML = `<div class="empty">Error consultando: ${esc(e.message)}</div>`;
    }
  }

  // detalle de una consulta preliminar (en línea: no es una licitación)
  #detalleCPM(row) {
    const t = this.previo?.[+row.dataset.cpm];
    const box = row.querySelector('.cpmdet');
    if (!t || !box) return;
    if (!box.hidden) { box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = `${t.cond ? `<p>${esc(t.cond)}${t.cond.length >= 600 ? '…' : ''}</p>` : ''}
      <div class="cpmacc">${t.mail ? `<a class="btn mini" href="mailto:${esc(t.mail)}">✉ ${esc(t.mail)}</a>` : ''}${t.tel ? `<span class="hint small">☎ ${esc(t.tel)}</span>` : ''}
        ${t.org >= 0 ? `<button class="btn mini" data-node="${t.org}">Ficha del órgano</button>` : ''}
        <a class="btn mini primary" href="${esc(t.url)}" target="_blank" rel="noopener">Ver la consulta en la Plataforma ↗</a></div>`;
  }

  async #csv() {
    if (this.fuente === 'previo') {
      return descargarCSV(`antes_de_licitar_${new Date().toISOString().slice(0, 10)}.csv`, (this.previo || []).map((t) => ({
        tipo: t.estado.startsWith('CPM') ? 'Consulta preliminar' : 'Anuncio previo', titulo: t.titulo, organo: t.org_nombre, publicado: t.publicado, plazo: t.plazo || '',
        importe: t.importe ?? '', cpv: (t.cpv || []).join(' '), correo: t.mail || '', telefono: t.tel || '', enlace: t.url })));
    }
    if (this.fuente === 'ted') {
      return descargarCSV(`licitaciones_TED_${new Date().toISOString().slice(0, 10)}.csv`, [...(this.tedCache?.values() || [])].map((n) => ({
        anuncio: n.id, titulo: n.titulo, comprador: n.comprador, publicado: n.publicado, plazo: n.plazo, valor: n.importe, cpv: n.cpv.join(' '), enlace: n.url })));
    }
    const rows = await sql(`SELECT id, titulo, org_nombre, estado, importe, publicado, plazo, array_to_string(cpv, ' ') cpv, array_to_string(fondos, ' ') fondos, adjudicatario, adjudicado, url FROM lict ${this.#where()} ORDER BY publicado DESC LIMIT 5000`);
    descargarCSV(`licitaciones_${new Date().toISOString().slice(0, 10)}.csv`, rows);
  }

  #paint() {
    if (!this.lastOrgs?.length) return;
    this.a.verConjunto(this.lastOrgs, 'órganos de esta búsqueda', 'u3d');
  }
}
