// Buscador de subvenciones en directo sobre la API pública de la BDNS (infosubvenciones.es).
import { bdns } from '../data/provider.js';
import { eur, num, esc, fecha, titulo, debounce, estadoConv, descargarCSV, FONDO_COLOR, normalize } from '../util.js';
import { fondoDeConvocatoria } from './flujo.js';
import { servicios, especificos, semantica } from '../servicios/modelo.js';
import { consultaPrimerGrupo, EditorCampos, normalizaCampos, limpiaViejos, activos, hayCampos, contenido, cumpleCampos, nombreCampos } from '../servicios/campos.js';
import { cartera } from '../cartera/cartera.js';
import { menuClientes } from '../clientes/clientes.js';

const ADMIN = { '': 'Todas', C: 'Estado', A: 'Comunidades autónomas', L: 'Entidades locales', O: 'Otros' };
const PERIODOS = { '': 'Cualquier fecha', 30: 'Últimos 30 días', 90: 'Últimos 3 meses', 365: 'Último año', 1095: 'Últimos 3 años' };
const PRESETS = [
  ['Pymes · innovación', { texto: 'innovación pymes', beneficiario: '3', situacion: 'abiertas' }],
  ['Pymes · digitalización', { texto: 'digitalización', beneficiario: '3', situacion: 'abiertas' }],
  ['Eficiencia energética', { texto: 'eficiencia energética', situacion: 'abiertas' }],
  ['Para entidades locales', { texto: 'entidades locales', modo: '2', situacion: 'abiertas' }],
  ['Fondos MRR (PRTR)', { mrr: true, situacion: 'abiertas' }],
  ['Sin ánimo de lucro', { beneficiario: '2', situacion: 'abiertas' }],
];

// ---------------------------------------------------------------- tarjeta de convocatoria (compartida)
export function tarjetaConv(x, orgIdx = '') {
  return `<div class="scard" data-conv="${x.numeroConvocatoria}" data-org="${orgIdx}" data-n="${x.numeroConvocatoria}">
    <div class="sc-main">
      <div class="sc-org">${esc([x.nivel2, x.nivel3].filter(Boolean).map(titulo).filter((v, i, a) => a.indexOf(v) === i).join(' › '))}</div>
      <div class="sc-t">${esc(x.descripcion)}</div>
      <div class="sc-tags"><span class="tag t-cargando">cargando detalle…</span></div>
      <div class="sc-meta"><span class="code">BDNS ${x.numeroConvocatoria}</span><span>registrada ${fecha(x.fechaRecepcion)}</span><span class="fin"></span></div>
    </div>
    <div class="sc-side"><div class="sc-imp"><b class="pres">…</b><small>presupuesto</small></div><span class="estado"></span>
      <button class="btn mini" data-flujo="${x.numeroConvocatoria}" data-org="${orgIdx}" title="Animar el recorrido del dinero">Ver flujo</button></div>
  </div>`;
}

const tag = (cls, txt, title = '') => `<span class="tag ${cls}" ${title ? `title="${esc(title)}"` : ''}>${esc(txt)}</span>`;
export const corto = (s) => titulo(String(s || '').trim())
  .replace(/^Pyme y Personas Físicas Que Desarrollan Actividad Económica$/i, 'Pymes y autónomos')
  .replace(/^Personas Jurídicas Que No Desarrollan Actividad Económica$/i, 'Entidades sin actividad económica')
  .replace(/^Personas Físicas Que No Desarrollan Actividad Económica$/i, 'Particulares')
  .replace(/^Subvención y Entrega Dineraria Sin Contraprestación$/i, 'Subvención a fondo perdido');

// rellena una tarjeta con el detalle oficial
export function pintaDetalle(row, c) {
  const e = estadoConv(c);
  row.dataset.abierta = e.abierta === false ? '0' : '1';
  row.dataset.fin = c.fechaFinSolicitud || '';
  row.querySelector('.pres').textContent = eur(c.presupuestoTotal);
  row.querySelector('.estado').innerHTML = `<span class="est ${e.cls}" ${e.nota ? `title="${esc(e.nota)}"` : ''}>${esc(e.txt)}</span>`;
  const fid = fondoDeConvocatoria(c);
  const t = [];
  for (const b of c.tiposBeneficiarios || []) t.push(tag('t-ben', corto(b.descripcion)));
  const reg = (c.regiones || []).map((r) => titulo(r.descripcion.replace(/^[A-Z0-9]+ - /, '')));
  if (reg.length) t.push(tag('t-reg', reg.length > 2 ? `${reg[0]} y ${reg.length - 1} más` : reg.join(' · '), reg.join(', ')));
  if (c.descripcionFinalidad) t.push(tag('t-fin', c.descripcionFinalidad));
  if (fid) t.push(`<span class="tag t-fondo" style="--c:${FONDO_COLOR[fid]}">${esc(fid === 'MRR' ? 'MRR · PRTR' : fid)}</span>`);
  for (const i of c.instrumentos || []) t.push(tag('t-ins', corto(i.descripcion)));
  if (c.tipoConvocatoria) t.push(tag('t-tipo', c.tipoConvocatoria.replace('Concesión directa - ', 'Directa · ').replace('Concurrencia competitiva - ', 'Competitiva · ')));
  if (c.reglamento?.descripcion?.match(/minimis/i)) t.push(tag('t-ins', 'De minimis'));
  if ((c.sectores || []).length) t.push(tag('t-sec', `${c.sectores.length} sectores`, c.sectores.map((s) => s.descripcion).join(' · ')));
  row.querySelector('.sc-tags').innerHTML = t.join('');
  row.querySelector('.fin').textContent = c.fechaFinSolicitud ? `fin de solicitudes ${fecha(c.fechaFinSolicitud)}` : c.textFin || c.textInicio || '';
}

// ---------------------------------------------------------------- buscador
export class Subvenciones {
  constructor(el, { graph, bdnsMap, actions }) {
    this.el = el;
    this.g = graph;
    this.bdnsMap = bdnsMap;
    this.a = actions;
    this.s = { modo_busq: 'conv', texto: '', modo: '1', admin: '', region: '', beneficiario: '', finalidad: '', instrumento: '', actividad: '', mrr: false,
      periodo: '', page: 0, organos: null, organoNombre: '', nif: '', situacion: 'todas', campos: normalizaCampos({}) };
    servicios.onCambio(() => this.editor?.pinta());
    this.#render();
    this.#catalogos();
  }

  // opts: { organos: [ids BDNS], organoNombre } · { nif } · { s: {...filtros} }
  open(opts = {}) {
    if (opts.organos) Object.assign(this.s, { organos: opts.organos, organoNombre: opts.organoNombre || '', texto: '', page: 0, modo_busq: 'conv', situacion: 'todas' });
    if (opts.nif) Object.assign(this.s, { modo_busq: 'conc', nif: opts.nif, organos: null, page: 0 });
    Object.assign(this.s, opts.s || {});
    // búsquedas guardadas antiguas y accesos con un servicio → campos semánticos
    if (opts.s && 'servicio' in opts.s && !opts.s.campos) this.s.campos = normalizaCampos({ servicio: opts.s.servicio });
    else if (!this.s.campos?.length) this.s.campos = normalizaCampos(this.s);
    limpiaViejos(this.s);
    this.#sync();
    this.buscar();
  }

  #render() {
    this.el.innerHTML = `<div class="xwrap">
      <form class="xform" onsubmit="return false">
        <div class="kicker"><span class="live-dot"></span>Base Nacional de Subvenciones · en directo</div>
        <h2>Buscador de subvenciones</h2>
        <div class="sub">Consulta directa a la API oficial de la BDNS: cada búsqueda se hace en el momento.</div>
        <div class="segs" data-k="modo_busq"><button data-v="conv" class="on">Convocatorias</button><button data-v="conc">Ayudas concedidas</button></div>
        <div class="f-conv"><div class="scampos"></div></div>
        <div class="f-conv">
          <label>Palabras en el título<input type="search" name="texto" placeholder="innovación, digitalización, eficiencia energética…"></label>
          <div class="segs" data-k="modo" style="margin-top:6px"><button data-v="1" class="on">Todas las palabras</button><button data-v="2">Alguna</button></div>
        </div>
        <div class="f-conv"><label>Situación</label>
          <div class="segs" data-k="situacion" style="margin-top:5px"><button data-v="todas" class="on">Todas</button><button data-v="abiertas">Abiertas ahora</button></div></div>
        <div class="f-conc" hidden>
          <label>NIF del beneficiario<input type="search" name="nif" placeholder="B12345678 · ayudas recibidas por una entidad"></label>
        </div>
        <div class="scope"></div>
        <label>Quién convoca<select name="admin">${Object.entries(ADMIN).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        <label>Ámbito territorial<select name="region"><option value="">Toda España</option></select></label>
        <label class="f-conv">Tipo de beneficiario<select name="beneficiario"><option value="">Todos</option></select></label>
        <label class="f-conv">Finalidad<select name="finalidad"><option value="">Todas</option></select></label>
        <label>Instrumento<select name="instrumento"><option value="">Todos</option></select></label>
        <label class="f-conv">Sector de actividad<select name="actividad"><option value="">Todos</option></select></label>
        <label>Fecha de registro<select name="periodo">${Object.entries(PERIODOS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        <label class="chk"><input type="checkbox" name="mrr"> Solo financiadas con MRR (Plan de Recuperación)</label>
        <div><div class="hint small" style="padding:4px 0">Búsquedas frecuentes:</div><div class="chips" style="padding:0">${PRESETS.map(([l], k) => `<button type="button" class="chip" data-preset="${k}">${l}</button>`).join('')}</div></div>
      </form>
      <div class="xres">
        <div class="head"><h3>Resultados</h3><span class="src vivo"><span class="live-dot"></span>BDNS en directo</span>
          <button class="btn" data-act="guardar" title="Seguir esta búsqueda: te avisaremos de las nuevas convocatorias">☆ Seguir</button><button class="btn" data-act="cliente" title="Añadir esta búsqueda al seguimiento de un cliente">+ A un cliente</button><button class="btn" data-act="csv" title="Descargar los resultados mostrados">Exportar CSV</button></div>
        <div class="progreso"></div>
        <div class="desglose"></div>
        <div class="lista"></div>
        <div class="pager"></div>
        <div class="srcline" style="padding-left:0">Fuente: Sistema Nacional de Publicidad de Subvenciones y Ayudas Públicas (SNPSAP). Presupuesto, plazo y etiquetas proceden del detalle oficial de cada convocatoria. «Abierta» significa que la fecha fin de solicitudes no ha pasado o que BDNS la marca como abierta; «Plazo según bases» indica que el plazo se cuenta desde la publicación. Datos dinámicos sujetos a corrección.</div>
      </div></div>`;
    const f = this.el.querySelector('.xform');
    const run = debounce(() => { this.s.page = 0; this.buscar(); }, 450);
    this.editor = new EditorCampos(f.querySelector('.scampos'), {
      get: () => this.s.campos,
      set: (cs) => { this.s.campos = cs; run(); },
      onEditar: (id) => this.a.openEspacio(id?.startsWith('f') ? 'familias' : 'servicios', id),
      ph: ['digitalización, transformación digital…', 'pymes, autónomos, emprendimiento…'],
    });
    f.addEventListener('input', (e) => {
      const t = e.target;
      if (!t.name || t.closest('.scampos')) return;
      this.s[t.name] = t.type === 'checkbox' ? t.checked : t.value;
      run();
    });
    this.el.addEventListener('click', (e) => {
      const fl = e.target.closest('[data-flujo]');
      if (fl) { e.stopPropagation(); return this.a.flujoConvocatoria(fl.dataset.flujo, fl.dataset.org === '' ? -1 : +fl.dataset.org); }
      const seg = e.target.closest('.segs button');
      if (seg) {
        this.s[seg.parentElement.dataset.k] = seg.dataset.v;
        this.s.page = 0;
        this.#sync();
        return this.buscar();
      }
      const p = e.target.closest('[data-preset]');
      if (p) {
        const [, conf] = PRESETS[+p.dataset.preset];
        Object.assign(this.s, { texto: '', beneficiario: '', admin: '', mrr: false, modo: '1', modo_busq: 'conv', page: 0, situacion: 'todas' }, conf);
        this.#sync();
        return this.buscar();
      }
      if (e.target.closest('[data-act="csv"]')) return this.#csv();
      if (e.target.closest('[data-act="guardar"]')) return this.#guardar();
      const bc = e.target.closest('[data-act="cliente"]');
      if (bc) return menuClientes(bc, { nombre: this.#nombreBusqueda(), onElegir: (c, nombre) => cartera.guardaBusqueda({ fuente: 'sub', nombre, cliente: c.id, params: JSON.parse(JSON.stringify({ ...this.s, page: 0 })) }) });
      const r = e.target.closest('[data-conv]');
      if (r) return this.a.showConvocatoria(r.dataset.conv, r.dataset.org === '' ? -1 : +r.dataset.org);
      const pg = e.target.closest('[data-page]');
      if (pg) { this.s.page = +pg.dataset.page; this.buscar(); this.el.querySelector('.xres').scrollTop = 0; }
      if (e.target.closest('[data-act="clear-org"]')) { this.s.organos = null; this.#sync(); this.buscar(); }
    });
  }

  async #catalogos() {
    const fill = (name, items) => {
      const sel = this.el.querySelector(`[name=${name}]`);
      sel.insertAdjacentHTML('beforeend', items.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join(''));
    };
    try {
      const [ben, fin, ins, act, reg] = await Promise.all(['beneficiarios', 'finalidades', 'instrumentos', 'actividades', 'regiones'].map((c) => bdns.catalogo(c)));
      fill('beneficiario', ben.map((b) => [b.id, corto(b.descripcion)]));
      fill('finalidad', fin.map((b) => [b.id, titulo(b.descripcion)]).sort((a, b) => a[1].localeCompare(b[1])));
      fill('instrumento', ins.map((b) => [b.id, corto(b.descripcion)]));
      fill('actividad', act.map((b) => [b.id, titulo(b.descripcion)]));
      const es = reg.find((r) => r.descripcion.startsWith('ES'));
      const ccaa = [];
      for (const n1 of es?.children || []) for (const n2 of n1.children || []) ccaa.push([n2.id, titulo(n2.descripcion.replace(/^ES\w+ - /, ''))]);
      fill('region', ccaa.sort((a, b) => a[1].localeCompare(b[1])));
      this.#sync();
    } catch (e) {
      this.el.querySelector('.desglose').innerHTML = `<div class="note">No se pudieron cargar los catálogos de BDNS (${esc(e.message)}).</div>`;
    }
  }

  #sync() {
    const f = this.el.querySelector('.xform');
    this.editor.pinta();
    for (const [k, v] of Object.entries(this.s)) {
      const el = f.querySelector(`[name=${k}]`);
      if (!el) continue;
      if (el.type === 'checkbox') el.checked = !!v; else el.value = v ?? '';
    }
    f.querySelectorAll('.segs').forEach((sg) => sg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === this.s[sg.dataset.k])));
    const conv = this.s.modo_busq === 'conv';
    f.querySelectorAll('.f-conv').forEach((x) => (x.hidden = !conv));
    f.querySelectorAll('.f-conc').forEach((x) => (x.hidden = conv));
    f.querySelector('.scope').innerHTML = this.s.organos?.length
      ? `<div class="scopechip">Órgano convocante: <b>${esc(this.s.organoNombre)}</b> <button type="button" data-act="clear-org">quitar</button></div>` : '';
  }

  #params(extra = {}, s = this.s) {
    const dmy = (d) => d.toISOString().slice(0, 10).split('-').reverse().join('/');
    const desde = s.periodo ? dmy(new Date(Date.now() - +s.periodo * 864e5)) : undefined;
    const p = { page: s.page, pageSize: 25, fechaDesde: desde, tipoAdministracion: s.admin || undefined,
      regiones: s.region || undefined, instrumentos: s.instrumento || undefined, mrr: s.mrr ? 'true' : undefined, organos: s.organos?.join(',') || undefined };
    if (s.modo_busq === 'conv') Object.assign(p, { descripcion: s.texto.trim() || undefined, descripcionTipoBusqueda: s.texto.trim() ? s.modo : undefined,
      tiposBeneficiario: s.beneficiario || undefined, finalidad: s.finalidad || undefined, actividad: s.actividad || undefined });
    else Object.assign(p, { nifCif: s.nif.trim().toUpperCase() || undefined });
    return { ...p, ...extra };
  }

  #org(x) {
    const k = `${x.nivel1}|${x.nivel2}|${x.nivel3}`;
    return this.bdnsMap[k] ?? this.bdnsMap[`${x.nivel1}|${x.nivel2}|${x.nivel2}`] ?? '';
  }

  async buscar() {
    const seq = (this.seq = (this.seq || 0) + 1);
    bdns.cancelarDetalles();
    this.obs?.disconnect();
    const lista = this.el.querySelector('.lista'), des = this.el.querySelector('.desglose');
    this.el.querySelector('.progreso').innerHTML = '';
    lista.innerHTML = '<div class="skeleton"></div>'.repeat(5);
    this.el.querySelector('.pager').innerHTML = '';
    const conv = this.s.modo_busq === 'conv';
    if (conv && hayCampos(this.s.campos)) return this.#porCampos(seq);
    if (conv && this.s.situacion === 'abiertas') return this.#abiertas(seq);
    try {
      const r = conv ? await bdns.convocatorias(this.#params()) : await bdns.concesiones(this.#params({ pageSize: 25 }));
      if (seq !== this.seq) return;
      this.items = r.content || [];
      this.el.querySelector('.head h3').textContent = `${num(r.totalElements)} ${conv ? 'convocatorias' : 'concesiones'}`;
      lista.innerHTML = this.items.map((x) => (conv ? tarjetaConv(x, this.#org(x)) : this.#filaConc(x))).join('') || '<div class="empty">Sin resultados con estos filtros.</div>';
      const pages = Math.min(r.totalPages || 0, 400);
      this.el.querySelector('.pager').innerHTML = pages > 1 ? `${this.s.page > 0 ? `<button class="btn" data-page="${this.s.page - 1}">‹ Anterior</button>` : ''}
        <span>Página ${this.s.page + 1} de ${num(r.totalPages)}</span>${this.s.page + 1 < pages ? `<button class="btn" data-page="${this.s.page + 1}">Siguiente ›</button>` : ''}` : '';
      if (conv) this.#detallesVisibles(lista);
      if (conv && !this.s.admin) {
        des.innerHTML = '';
        const cuentas = await Promise.all(['C', 'A', 'L', 'O'].map((a) => bdns.convocatorias(this.#params({ tipoAdministracion: a, pageSize: 1, page: 0 }), { prioridad: 'baja' }).then((x) => [a, x.totalElements]).catch(() => [a, null])));
        if (seq !== this.seq) return;
        des.innerHTML = cuentas.filter(([, n]) => n).map(([a, n]) => `<span class="chip"><b>${num(n)}</b> ${ADMIN[a]}</span>`).join('');
      } else des.innerHTML = '';
    } catch (e) {
      lista.innerHTML = `<div class="note">BDNS no responde ahora mismo (${esc(e.message)}). Vuelve a intentarlo en unos segundos.</div>`;
    }
  }

  // «Abiertas ahora»: BDNS no filtra por plazo, así que se recorren los resultados y se lee el detalle de cada uno
  async #abiertas(seq) {
    const lista = this.el.querySelector('.lista'), prog = this.el.querySelector('.progreso');
    this.el.querySelector('.desglose').innerHTML = '';
    const MAX = this.s.texto.trim() || this.s.organos || this.s.region || this.s.beneficiario ? 600 : 300;
    const abiertas = [];
    let vistas = 0, total = null, page = 0;
    lista.innerHTML = '';
    const pinta = () => {
      prog.innerHTML = `<div class="note info">Analizando en directo el plazo de cada convocatoria: <b>${num(vistas)}</b> de ${total == null ? '…' : num(Math.min(total, MAX))} revisadas · <b>${abiertas.length}</b> abiertas o próximas.
        ${total > MAX ? `Se revisan las ${num(MAX)} más recientes que cumplen los filtros; añade palabras o filtros para afinar.` : ''}<div class="pbar"><i style="width:${total ? Math.min(100, (100 * vistas) / Math.min(total, MAX)) : 3}%"></i></div></div>`;
    };
    pinta();
    try {
      while (vistas < MAX) {
        const r = await bdns.convocatorias(this.#params({ page, pageSize: 50 }));
        if (seq !== this.seq) return;
        total = r.totalElements;
        const items = r.content || [];
        if (!items.length) break;
        await Promise.all(items.map((x) => bdns.detalle(x.numeroConvocatoria, { prioridad: 'alta' }).then((c) => {
          vistas++;
          const e = estadoConv(c);
          if (e.abierta !== false || e.proxima) {  // incluye «plazo según bases» (se muestra como tal)
            abiertas.push({ x, c });
            if (seq === this.seq) {
              lista.insertAdjacentHTML('beforeend', tarjetaConv(x, this.#org(x)));
              pintaDetalle(lista.lastElementChild, c);
            }
          }
        }).catch(() => { vistas++; })));
        if (seq !== this.seq) return;
        pinta();
        if (r.last) break;
        page++;
      }
      this.items = abiertas.map((a) => a.x);
      const filas = [...lista.children].sort((a, b) => (a.dataset.fin || '9999').localeCompare(b.dataset.fin || '9999'));
      lista.append(...filas);
      this.el.querySelector('.head h3').textContent = `${num(abiertas.length)} convocatorias abiertas o próximas`;
      if (!abiertas.length) lista.innerHTML = '<div class="empty">Ninguna abierta entre las convocatorias revisadas. Prueba con «Todas» o cambia los filtros.</div>';
      prog.querySelector('.note').innerHTML = `Revisadas en directo <b>${num(vistas)}</b> convocatorias${total > MAX ? ` (las ${num(MAX)} más recientes de ${num(total)})` : ''}: <b>${abiertas.length}</b> abiertas o con apertura próxima, ordenadas por fecha de cierre.`;
    } catch (e) {
      prog.innerHTML = `<div class="note">BDNS no responde ahora mismo (${esc(e.message)}).</div>`;
    }
  }

  // Campos semánticos: BDNS no admite OR de frases ni combinaciones, así que se consulta un término por petición
  // (los más específicos del primer campo) y los demás campos se comprueban en el título: al menos un término de cada uno.
  async #candidatos(s, extra, { prioridad } = {}) {
    const { esp, resto: otros, excl: exL, n: nG } = await consultaPrimerGrupo(s.campos, 6);
    const lider = { excl: exL };
    const palabras = normalize(s.texto || '').split(/\s+/).filter((w) => w.length > 2);
    const pasa = (d) => {
      const n = normalize(d || '');
      return !lider.excl.some((e) => n.includes(e)) && cumpleCampos(otros, d)
        && (!palabras.length || (s.modo === '2' ? palabras.some((w) => n.includes(w)) : palabras.every((w) => n.includes(w))));
    };
    const vistos = new Map();
    for (const t of esp) {
      const r = await bdns.convocatorias(this.#params({ descripcion: t, descripcionTipoBusqueda: 1, page: 0, ...extra }, s), prioridad ? { prioridad } : undefined).catch(() => ({ content: [] }));
      for (const x of r.content || []) if (!vistos.has(x.numeroConvocatoria) && pasa(x.descripcion)) vistos.set(x.numeroConvocatoria, { x, t });
    }
    return { esp, items: [...vistos.values()], n: nG };
  }

  async #porCampos(seq) {
    const lista = this.el.querySelector('.lista'), prog = this.el.querySelector('.progreso');
    this.el.querySelector('.desglose').innerHTML = '';
    const abiertas = this.s.situacion === 'abiertas';
    const nombre = nombreCampos(this.s.campos);
    prog.innerHTML = `<div class="note info">Buscando en BDNS «${esc(nombre)}»…</div>`;
    const { esp, items: todos, n } = await this.#candidatos(this.s, { pageSize: abiertas || activos(this.s.campos).length > 1 ? 50 : 25 });
    if (seq !== this.seq) return;
    let items = todos.sort((a, b) => b.x.fechaRecepcion.localeCompare(a.x.fechaRecepcion));
    lista.innerHTML = '';
    if (abiertas) {
      let hechas = 0;
      const dets = await Promise.all(items.map((it) => bdns.detalle(it.x.numeroConvocatoria, { prioridad: 'alta' }).then((c) => { hechas++; if (hechas % 10 === 0 && seq === this.seq) prog.querySelector('.note').innerHTML = `Revisando el plazo de ${num(items.length)} convocatorias: ${num(hechas)}…`; return { ...it, c }; }).catch(() => null)));
      if (seq !== this.seq) return;
      items = dets.filter(Boolean).filter(({ c }) => { const e = estadoConv(c); return e.abierta !== false || e.proxima; })
        .sort((a, b) => (a.c.fechaFinSolicitud || '9999').localeCompare(b.c.fechaFinSolicitud || '9999'));
    }
    this.items = items.map((it) => it.x);
    this.el.querySelector('.head h3').textContent = `${num(items.length)} convocatorias${abiertas ? ' abiertas' : ''} para «${nombre}»`;
    prog.innerHTML = `<div class="note info">Buscado en BDNS con ${esp.map((t) => `<b>${esc(t)}</b>`).join(', ')}${n > 1 ? '; el resto de la búsqueda se exige en el título' : ''}${abiertas ? '; plazo comprobado en directo' : ''}.</div>`;
    for (const it of items.slice(0, 80)) {
      lista.insertAdjacentHTML('beforeend', tarjetaConv(it.x, this.#org(it.x)));
      const row = lista.lastElementChild;
      row.querySelector('.sc-tags').insertAdjacentHTML('afterbegin', `<span class="tag t-tipo">«${esc(it.t)}»</span>`);
      if (it.c) pintaDetalle(row, it.c);
    }
    if (!items.length) lista.innerHTML = '<div class="empty">Ninguna convocatoria encaja con estos campos semánticos y filtros.</div>';
    if (!abiertas) this.#detallesVisibles(lista);
  }

  #nombreBusqueda() {
    const s = this.s;
    const partes = [nombreCampos(s.campos), s.texto && `«${s.texto}»`, s.organoNombre, s.situacion === 'abiertas' && 'abiertas', s.mrr && 'MRR'].filter(Boolean);
    return `Subvenciones · ${partes.join(' · ') || 'todas'}`;
  }

  #guardar() {
    const nombre = prompt('Nombre de la búsqueda que sigues', this.#nombreBusqueda());
    if (!nombre) return;
    cartera.guardaBusqueda({ fuente: 'sub', nombre, params: JSON.parse(JSON.stringify({ ...this.s, page: 0 })) });
    this.el.querySelector('[data-act=guardar]').textContent = '★ Siguiendo';
  }

  // recuento para la cartera: convocatorias registradas desde una fecha que cumplen la búsqueda
  async contar(params, desde) {
    const st = { ...this.s, ...params, page: 0 };
    st.campos = normalizaCampos(params);
    limpiaViejos(st);
    // BDNS trata «desde» como inclusivo: se cuenta a partir del día siguiente a la última visita
    const dmy = new Date(Date.parse(desde) + 864e5).toISOString().slice(0, 10).split('-').reverse().join('/');
    if (hayCampos(st.campos)) {
      const { items } = await this.#candidatos(st, { pageSize: 20, fechaDesde: dmy }, { prioridad: 'baja' });
      // las subvenciones nominativas (a un beneficiario concreto) no son oportunidades
      const ult = items.map((it) => it.x).filter((x) => !/nominativ/i.test(x.descripcion)).sort((a, b) => b.fechaRecepcion.localeCompare(a.fechaRecepcion));
      return { n: null, nuevas: ult.length, ultimas: ult.slice(0, 3) };
    }
    const [tot, nue] = await Promise.all([
      bdns.convocatorias(this.#params({ pageSize: 1 }, st), { prioridad: 'baja' }),
      bdns.convocatorias(this.#params({ pageSize: 3, fechaDesde: dmy }, st), { prioridad: 'baja' }),
    ]);
    return { n: tot.totalElements, nuevas: nue.totalElements, ultimas: nue.content || [] };
  }

  #filaConc(x) {
    return `<div class="scard conc" data-conv="${x.numeroConvocatoria}" data-org="${this.#org(x)}">
      <div class="sc-main"><div class="sc-org">${esc(titulo(x.nivel3 || x.nivel2))}</div><div class="sc-t">${esc(x.beneficiario)}</div>
        <div class="sc-tags">${tag('t-ins', corto(x.instrumento))}<span class="tag t-fin">${esc((x.convocatoria || '').slice(0, 120))}</span></div>
        <div class="sc-meta"><span>concedida ${fecha(x.fechaConcesion)}</span><span class="code">BDNS ${x.numeroConvocatoria}</span></div></div>
      <div class="sc-side"><div class="sc-imp"><b>${eur(x.importe)}</b><small>concedido</small></div></div></div>`;
  }

  // el detalle se pide solo cuando la tarjeta entra en pantalla
  #detallesVisibles(scope) {
    this.obs = new IntersectionObserver((ents) => {
      for (const e of ents) if (e.isIntersecting) {
        this.obs.unobserve(e.target);
        bdns.detalle(e.target.dataset.n).then((c) => pintaDetalle(e.target, c)).catch(() => {
          const p = e.target.querySelector('.pres'); if (p) p.textContent = '—';
        });
      }
    }, { root: this.el.querySelector('.xres'), rootMargin: '200px' });
    scope.querySelectorAll('.scard[data-n]').forEach((r) => this.obs.observe(r));
  }

  async #csv() {
    const conv = this.s.modo_busq === 'conv';
    const filas = await Promise.all((this.items || []).map(async (x) => {
      if (!conv) return { fecha: x.fechaConcesion, beneficiario: x.beneficiario, importe: x.importe, convocatoria: x.convocatoria, bdns: x.numeroConvocatoria, organo: x.nivel3 || x.nivel2 };
      const c = await bdns.detalle(x.numeroConvocatoria).catch(() => ({}));
      const e = estadoConv(c);
      return { bdns: x.numeroConvocatoria, titulo: x.descripcion, administracion: x.nivel2, organo: x.nivel3, registrada: x.fechaRecepcion,
        presupuesto: c.presupuestoTotal ?? '', estado: e.txt, fin_solicitud: c.fechaFinSolicitud || c.textFin || '',
        beneficiarios: (c.tiposBeneficiarios || []).map((b) => b.descripcion).join(' | '), finalidad: c.descripcionFinalidad || '',
        fondos: (c.fondos || []).map((b) => b.descripcion).join(' | '), regiones: (c.regiones || []).map((b) => b.descripcion).join(' | '),
        enlace: bdns.urlConvocatoria(x.numeroConvocatoria) };
    }));
    descargarCSV(`subvenciones_${new Date().toISOString().slice(0, 10)}.csv`, filas);
  }
}
