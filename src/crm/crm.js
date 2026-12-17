// «Mi CRM»: organismos objetivo con su pipeline comercial, seguimiento por contacto, notas y
// la actividad de la entidad (licitaciones, subvenciones, empresas con las que trabaja).
// Se guarda solo en este navegador.
import { detail, sql } from '../data/provider.js';
import { ADMIN_STYLE, esc, eur, num, fecha, diasHasta, descargarCSV, normalize, toast } from '../util.js';
import { buscarContactos, CONECTORES, PORTALES, MUNICIPALES, usaNoOficiales } from './conectores.js';
import { servicios, opcionesPerfiles, sqlServicio } from '../servicios/modelo.js';
import { contexto, contextoCorto } from '../contexto.js';
import { chipsRol } from '../roles.js';

const CLAVE = 'atlas.crm.v1';
const lee = () => { try { return JSON.parse(localStorage.getItem(CLAVE)) || []; } catch { return []; } };
const escuchas = new Set();
const guarda = (l) => { localStorage.setItem(CLAVE, JSON.stringify(l)); escuchas.forEach((f) => f()); };
export const ESTADOS = ['Identificado', 'Contactado', 'Reunión', 'Propuesta enviada', 'Ganado', 'Descartado'];
// seguimiento de cada persona o buzón
export const SEGUIMIENTO = ['Sin contactar', 'Contactado', 'Respondió', 'Reunión agendada', 'Reunión realizada', 'Propuesta enviada', 'Sin interés', 'No contactar'];
// el estado del organismo avanza solo con el de sus contactos (nunca retrocede)
const AVANCE = { Contactado: 'Contactado', 'Respondió': 'Contactado', 'Reunión agendada': 'Reunión', 'Reunión realizada': 'Reunión', 'Propuesta enviada': 'Propuesta enviada' };
const PARADOS = ['Sin interés', 'No contactar'];
const claveC = (c) => normalize([c.nombre, c.cargo, c.unidad, c.email].join('|'));
const hoy = () => new Date().toISOString().slice(0, 10);
const enDias = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
const pct = (v) => (v == null ? '—' : (v * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' %');
const esDirectivo = (c) => /alcalde|alcaldesa|alcaldessa|director|subdirector|secretari|president|gerente|jefe|jefa|delegad|consejer|conseller|tinent|teniente/i.test(c.cargo || '');

export const crm = {
  lista: lee,
  tiene: (id) => lee().some((x) => x.id === id),
  onCambio: (f) => escuchas.add(f),
  añade(id, nombre) {
    if (crm.tiene(id)) return;
    guarda([...lee(), { id, nombre, estado: 'Identificado', notas: '', contactos: [], propios: [], fuentes: [], seg: {}, añadido: hoy() }]);
    toast('crm', (n) => (n > 1 ? `${n} organismos añadidos a Mi CRM` : `«${esc(nombre)}» añadido a Mi CRM`), { ir: () => window.atlas?.actions.openEspacio('crm'), irTexto: 'Abrir CRM' });
  },
  actualiza(id, cambios) { guarda(lee().map((x) => (x.id === id ? { ...x, ...cambios } : x))); },
  quita(id) { guarda(lee().filter((x) => x.id !== id)); },
};

// todas las acciones pendientes con fecha (de todos los organismos), las más urgentes primero
function agenda() {
  return lee().flatMap((x) => Object.values(x.seg || {}).filter((s) => s.prox).map((s) => ({ id: x.id, org: x.nombre, ...s })))
    .sort((a, b) => (a.prox > b.prox ? 1 : -1));
}
const etiquetaFecha = (f) => {
  const d = diasHasta(f);
  if (d == null) return '';
  return d < 0 ? `vencida hace ${-d} d` : d === 0 ? 'hoy' : d === 1 ? 'mañana' : d <= 7 ? `en ${d} días` : fecha(f);
};

export class VistaCRM {
  constructor(el, { graph, meta, actions }) {
    this.el = el;
    this.g = graph;
    this.meta = meta;
    this.a = actions;
    this.sel = null;
    this.filtro = ''; // estado de organismo en la lista
    this.fc = ''; // estado de contacto en la tabla
    this.fq = ''; // texto de búsqueda en contactos
    this.tema = ''; // temática para «empresas con las que más trabaja»
    this.cache = new Map();
    el.addEventListener('click', (e) => this.#click(e));
    el.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.act === 'importar' && t.files[0]) return this.#importar(t.files[0]);
      if (t.name === 'estado') { crm.actualiza(this.sel, { estado: t.value }); return this.#lista(); }
      if (t.name === 'filtro') { this.filtro = t.value; return this.#lista(); }
      if (t.name === 'nooficiales') {
        localStorage.setItem('atlas.crm.nooficiales', t.checked ? '1' : '0');
        return toast('crm-nof', t.checked ? 'Se incluirán contactos de fuentes no oficiales (marcados). Pulsa «Actualizar contactos».' : 'Solo fuentes oficiales. Pulsa «Actualizar contactos» para aplicarlo.');
      }
      if (t.name === 'tema') { this.tema = t.value; return this.#colab(); }
      if (t.dataset.seg) return this.#seg(t);
    });
    el.addEventListener('input', (e) => {
      if (e.target.name === 'notas') { clearTimeout(this.tn); this.tn = setTimeout(() => crm.actualiza(this.sel, { notas: e.target.value }), 400); }
      if (e.target.name === 'fq') { this.fq = e.target.value; this.#tabla(); }
    });
  }

  async abre(id) {
    this.sel = id;
    this.pinta();
  }

  pinta() {
    const l = crm.lista();
    if (!this.sel && l.length) this.sel = l[0].id;
    this.el.innerHTML = `<div class="crmwrap">
      <aside class="crmlist"><div class="kicker">Relación institucional</div><h2>Mi CRM</h2>
        <p class="sub">Organismos objetivo, su estado comercial, el seguimiento de cada contacto y su actividad.</p>
        <div class="crmagenda"></div>
        <select name="filtro" class="crmfil"></select>
        <div class="crmitems"></div>
        <div class="crmbulk"><button class="btn primary" data-act="todos" title="Consulta las fuentes públicas para todos los organismos del CRM">Buscar contactos de todos</button>
          <label class="btn" title="CSV con columnas: organismo; nombre; cargo; email; telefono (y opcionalmente estado)">Importar contactos (CSV)<input type="file" accept=".csv,text/csv" data-act="importar" hidden></label>
          <button class="btn" data-act="csv">Exportar todo el CRM (CSV)</button></div>
        <label class="crmnof"><input type="checkbox" name="nooficiales" ${usaNoOficiales() ? 'checked' : ''}> Incluir fuentes no oficiales <small>(Wikidata, OpenStreetMap)</small></label>
        <div class="crmprog hint small"></div></aside>
      <section class="crmdet"></section></div>`;
    this.#lista();
    this.#detalle();
  }

  #lista() {
    const l = crm.lista();
    const cuenta = (e) => l.filter((x) => x.estado === e).length;
    this.el.querySelector('.crmfil').innerHTML = `<option value="">Todos los estados (${l.length})</option>${ESTADOS.map((e) => `<option value="${e}" ${e === this.filtro ? 'selected' : ''}>${e} (${cuenta(e)})</option>`).join('')}`;
    const vis = l.filter((x) => !this.filtro || x.estado === this.filtro);
    this.el.querySelector('.crmitems').innerHTML = vis.map((x) => {
      const seg = Object.values(x.seg || {});
      const activos = seg.filter((s) => s.estado && s.estado !== 'Sin contactar').length;
      const prox = seg.filter((s) => s.prox).sort((a, b) => (a.prox > b.prox ? 1 : -1))[0];
      return `<div class="crmitem ${x.id === this.sel ? 'on' : ''}" data-crm="${esc(x.id)}">
      <b>${esc(x.nombre)}</b>${this.g.index.has(x.id) ? `<span class="roles">${chipsRol(this.g.index.get(x.id))}</span><small class="crmctx">${esc(contextoCorto(this.g, this.meta, this.g.index.get(x.id), 1))}</small>` : ''}<span><span class="crmest e${ESTADOS.indexOf(x.estado)}">${esc(x.estado)}</span> · ${this.#todosContactos(x).length} contactos${activos ? ` · ${activos} en seguimiento` : ''}</span>
      ${prox ? `<span class="crmprox ${diasHasta(prox.prox) < 0 ? 'tarde' : ''}">⏰ ${etiquetaFecha(prox.prox)}: ${esc(prox.que || prox.n || 'acción pendiente')}</span>` : ''}</div>`;
    }).join('')
      || (l.length ? '<div class="cvacia" style="padding:14px">Ningún organismo en este estado.</div>'
        : '<div class="cvacia" style="padding:20px">Aún no hay organismos. Pulsa <b>Enviar a mi CRM</b> en la ficha de cualquier organismo o importa un CSV.</div>');
    const ag = agenda().filter((s) => diasHasta(s.prox) <= 7);
    this.el.querySelector('.crmagenda').innerHTML = ag.length ? `<div class="crmag"><div class="kicker">Agenda · próximos 7 días</div>${ag.slice(0, 5).map((s) => `<div class="crmagi ${diasHasta(s.prox) < 0 ? 'tarde' : ''}" data-crm="${esc(s.id)}"><b>${etiquetaFecha(s.prox)}</b> ${esc(s.que || 'Acción')} · <span>${esc(s.n || '')} — ${esc(s.org)}</span></div>`).join('')}${ag.length > 5 ? `<small>y ${ag.length - 5} más</small>` : ''}</div>` : '';
  }

  #x() { return crm.lista().find((y) => y.id === this.sel); }
  #todosContactos(x, ocultos = false) {
    // ocultos: quitados por el usuario; sustituidos: públicos que el usuario ha editado (se ve su copia propia)
    const oc = new Set(x.ocultos || []), sus = new Set(x.sustituidos || []);
    const publicos = x.contactos.filter((c) => !sus.has(claveC(c)));
    return [...(x.propios || []).map((c, k) => ({ ...c, propio: true, k })), ...publicos].filter((c) => oc.has(claveC(c)) === ocultos);
  }

  #detalle() {
    const box = this.el.querySelector('.crmdet');
    const x = this.#x();
    if (!x) { box.innerHTML = ''; return; }
    const i = this.g.index.get(x.id);
    const adm = i != null ? this.g.admins[this.g.admin[i]] : '';
    const ca = i != null ? this.g.ca[i] : '';
    const portal = PORTALES[ca] || PORTALES[''];
    const n = this.#todosContactos(x).length;
    const cx = i != null ? contexto(this.g, this.meta, i) : { lugar: '', ruta: [] };
    box.innerHTML = `<div class="crmhead" style="--c:${ADMIN_STYLE[adm]?.color}"><div><div class="kicker">${esc([ADMIN_STYLE[adm]?.label, cx.lugar].filter(Boolean).join(' · '))}</div>
        ${cx.ruta.length ? `<div class="crmruta">${cx.ruta.map((k) => `<a data-nodo="${k}" title="Abrir la ficha">${esc(this.g.names[k])}</a>`).join(' › ')} ›</div>` : ''}<h2>${esc(x.nombre)}</h2>
        ${i != null && chipsRol(i) ? `<div class="roles">${chipsRol(i)}</div>` : ''}
        <div class="crmtags"></div>
        <div class="hint small" style="padding:0">En el CRM desde ${fecha(x.añadido)}${x.actualizado ? ` · contactos actualizados el ${fecha(x.actualizado)}` : ''}</div></div>
      <div class="crmacc"><label>Estado del organismo<select name="estado">${ESTADOS.map((e) => `<option ${e === x.estado ? 'selected' : ''}>${e}</option>`).join('')}</select></label>
        <button class="btn" data-act="ficha">Ficha y mapa</button><button class="btn primary" data-act="buscar">${x.actualizado ? 'Actualizar contactos' : 'Buscar contactos'}</button><button class="btn" data-act="quitar" title="Quitar del CRM">✕</button></div></div>
      <section class="crmcont">
        <div class="crmch"><h3>Contactos <small>${n}</small></h3><div class="crmfc"></div><input name="fq" placeholder="Filtrar por nombre, cargo, área…" value="${esc(this.fq)}"></div>
        <div class="crmtab"></div>
        <details class="crmadd"><summary>Añadir un contacto propio</summary>
          <div class="grid4"><input name="c-nombre" placeholder="Nombre"><input name="c-cargo" placeholder="Cargo"><input name="c-tel" placeholder="Teléfono"><input name="c-email" placeholder="Correo"></div>
          <button class="btn mini" data-act="add-contacto" style="margin-top:6px">Añadir</button></details>
      </section>
      <div class="crmbody">
        <div class="crmactiv"><div class="hint small">Cargando la actividad del organismo…</div></div>
        <aside class="crmside">
          <h3>Próximas acciones</h3><div class="crmacciones"></div>
          <h3>Notas</h3><textarea name="notas" rows="6" placeholder="Reuniones, necesidades detectadas, próximos pasos…">${esc(x.notas || '')}</textarea>
          <h3>Fuentes consultadas</h3>
          <ul class="crmfuentes">${(x.fuentes || []).map((f) => `<li><span class="dot" style="background:${f.ok ? (f.k ? 'var(--ok)' : '#cfd8e5') : 'var(--warn)'}"></span><span>${esc(f.n)}: ${f.ok ? `${f.k} resultados${f.datos ? ` <small>(${esc(f.datos)})</small>` : ''}` : `<small>${esc(f.err || '')}</small>`}</span></li>`).join('') || '<li><small>Sin consultar todavía.</small></li>'}</ul>
          <div class="hint small" style="padding:6px 0 0">Fuentes conectadas: BOE, Plataforma de Contratación (órgano y órganos dependientes), DIR3, ${[...Object.values(CONECTORES).map((c) => c.nombre), MUNICIPALES].map(esc).join(' · ')}. Más cargos en <a href="${portal[1]}" target="_blank" rel="noopener">${esc(portal[0])} ↗</a>.</div>
          <div class="note info" style="margin-top:12px">Solo datos de contacto profesionales publicados por las administraciones (directorios oficiales, BOE, Plataforma de Contratación) o en Wikidata. Respeta el RGPD: informa del origen de los datos en el primer contacto y atiende las solicitudes de oposición (márcalas como «No contactar»).</div>
        </aside>
      </div>`;
    this.#tabla();
    this.#acciones();
    if (i != null) this.#actividad(x, i);
  }

  // ---------------------------------------------------------------- contactos y seguimiento
  #tabla() {
    const x = this.#x();
    if (!x) return;
    const seg = x.seg || {};
    const verOcultos = this.fc === '__ocultos';
    const nOcultos = (x.ocultos || []).length;
    const todos = this.#todosContactos(x, verOcultos).map((c) => ({ ...c, ck: claveC(c), s: seg[claveC(c)] || {} }));
    const est = (c) => c.s.estado || 'Sin contactar';
    const cuenta = {};
    todos.forEach((c) => (cuenta[est(c)] = (cuenta[est(c)] || 0) + 1));
    const sinDatos = verOcultos ? 0 : todos.filter((c) => !c.propio && !c.nombre && !c.tel && !c.email && est(c) === 'Sin contactar').length;
    this.el.querySelector('.crmfc').innerHTML = verOcultos
      ? `<button class="fchip on" data-fc="">← Volver a los contactos</button><span class="hint small" style="padding:0">${nOcultos} contactos ocultos: no se muestran ni vuelven al actualizar.</span>`
      : (todos.length ? `<button class="fchip ${!this.fc ? 'on' : ''}" data-fc="">Todos ${todos.length}</button>${SEGUIMIENTO.filter((e) => cuenta[e]).map((e) => `<button class="fchip ${this.fc === e ? 'on' : ''}" data-fc="${e}">${e} ${cuenta[e]}</button>`).join('')}` : '')
        + (nOcultos ? `<button class="fchip todo" data-fc="__ocultos">Ocultos ${nOcultos}</button>` : '')
        + (sinDatos ? `<button class="fchip todo" data-act="ocultar-sin" title="Oculta las unidades sin persona, teléfono ni correo que no estás siguiendo">Ocultar ${sinDatos} sin nombre ni datos de contacto</button>` : '');
    const q = normalize(this.fq);
    const vis = todos.filter((c) => (verOcultos || !this.fc || est(c) === this.fc) && (!q || normalize([c.nombre, c.cargo, c.unidad, c.email].join(' ')).includes(q)));
    // primero los que están en seguimiento activo, después los directivos (el resto mantiene el orden de las fuentes)
    const orden = (c) => (est(c) !== 'Sin contactar' && !PARADOS.includes(est(c)) ? 0 : PARADOS.includes(est(c)) ? 2 : 1) + (esDirectivo(c) ? 0 : 0.5);
    vis.sort((a, b) => orden(a) - orden(b));
    const LIM = 12, filas = this.todas || this.fc || q ? vis : vis.slice(0, LIM);
    const box = this.el.querySelector('.crmtab');
    if (!todos.length && !verOcultos) { box.innerHTML = '<div class="hint small" style="padding:0">Pulsa «Buscar contactos» para consultar las fuentes públicas.</div>'; return; }
    const nNof = vis.filter((c) => c.comunitaria).length;
    box.innerHTML = (nNof ? `<div class="crmaviso"><b>${nNof} contacto${nNof > 1 ? 's' : ''} de fuentes no oficiales</b> (marcados con su fuente: Wikidata, OpenStreetMap). Pueden estar desactualizados: compruébalos antes de usarlos. Son datos profesionales de cargos y servicios públicos; trátalos conforme al RGPD y la LOPDGDD (interés legítimo, informar del origen en el primer contacto y atender la oposición).</div>` : '') + `<table class="ctab crmseg"><tr><th>Contacto</th><th>Teléfono / correo</th><th>Seguimiento</th><th>Último contacto</th><th>Próxima acción</th><th>Fuente</th><th></th></tr>
      ${filas.map((c) => (this.editando === c.ck ? this.#filaEdicion(c, 7) : `<tr data-ck="${esc(c.ck)}" class="${esDirectivo(c) ? 'dir' : ''} ${PARADOS.includes(est(c)) ? 'apagado' : ''}">
        <td><b>${esc(c.nombre || '—')}</b>${c.comunitaria ? ' <span class="tagc nof" title="Fuente no oficial: comprueba que sigue vigente antes de usarlo">no oficial</span>' : ''}<small>${esc(c.cargo || '')}</small>${c.unidad ? `<small class="u">${esc(c.unidad)}</small>` : ''}${c.dir ? `<small>${esc(c.dir)}</small>` : ''}</td>
        <td class="cdat">${c.tel ? `<a href="tel:${esc(c.tel.replace(/[^\d+]/g, '').slice(0, 12))}">${esc(c.tel)}</a>` : ''}${c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ''}${c.web && !c.tel && !c.email ? `<a href="${esc(c.web)}" target="_blank" rel="noopener">web ↗</a>` : ''}</td>
        <td><select data-seg="estado" class="segsel s${SEGUIMIENTO.indexOf(est(c))}">${SEGUIMIENTO.map((e) => `<option ${e === est(c) ? 'selected' : ''}>${e}</option>`).join('')}</select></td>
        <td><input type="date" data-seg="ult" value="${esc(c.s.ult || '')}" class="${c.s.ult ? '' : 'vacio'}"></td>
        <td class="prox"><input type="date" data-seg="prox" value="${esc(c.s.prox || '')}" class="${c.s.prox ? (diasHasta(c.s.prox) < 0 ? 'tarde' : '') : 'vacio'}"><input data-seg="que" placeholder="Llamar, enviar dossier…" value="${esc(c.s.que || '')}" class="${c.s.que ? '' : 'vacio'}"></td>
        <td><small>${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.fuente)}</a>` : esc(c.fuente)}</small>${c.editado ? ' <span class="tagc">editado</span>' : ''}</td>
        <td class="cacc">${verOcultos ? '<button class="cbtn" data-act="restaurar" title="Volver a mostrar">↺ Restaurar</button>' : `<button class="cbtn" data-act="editar" title="Editar contacto">✎</button><button class="cbtn" data-act="borrar" title="${c.propio ? 'Borrar contacto' : 'Ocultar: no volverá a aparecer al actualizar'}">🗑</button>`}</td></tr>`)).join('')}</table>
      ${vis.length ? '' : '<div class="hint small">Ningún contacto con este filtro.</div>'}
      ${filas.length < vis.length ? `<button class="btn mini crmmas" data-act="todas">Mostrar los ${vis.length - filas.length} contactos restantes</button>` : this.todas && vis.length > LIM ? '<button class="btn mini crmmas" data-act="menos">Mostrar menos</button>' : ''}`;
  }

  #filaEdicion(c, n) {
    const v = (k, ph) => `<input name="e-${k}" value="${esc(c[k] || '')}" placeholder="${ph}">`;
    return `<tr data-ck="${esc(c.ck)}" class="editando"><td colspan="${n}"><div class="cedit">${v('nombre', 'Nombre')}${v('cargo', 'Cargo')}${v('unidad', 'Unidad / área')}${v('tel', 'Teléfono')}${v('email', 'Correo')}
      <button class="btn mini primary" data-act="guardar-ed">Guardar</button><button class="btn mini" data-act="cancelar-ed">Cancelar</button></div>
      ${c.propio ? '' : '<div class="hint small" style="padding:4px 0 0">Se guarda como contacto propio y el original de la fuente pública queda oculto.</div>'}</td></tr>`;
  }

  // edición: un contacto público editado pasa a propio (el original se oculta) y conserva su seguimiento
  #guardaEdicion(ck) {
    const x = this.#x();
    const c = this.#todosContactos(x).find((y) => claveC(y) === ck);
    if (!c) return;
    const v = (k) => this.el.querySelector(`[name=e-${k}]`).value.trim();
    const nuevo = { nombre: v('nombre'), cargo: v('cargo'), unidad: v('unidad'), tel: v('tel'), email: v('email'), web: c.web || '', fuente: c.fuente, url: c.url || '', editado: true };
    const propios = [...(x.propios || [])];
    const cambios = {};
    if (c.propio) propios[c.k] = nuevo;
    else { propios.push(nuevo); cambios.sustituidos = [...new Set([...(x.sustituidos || []), ck])]; }
    cambios.propios = propios;
    const seg = { ...(x.seg || {}) };
    if (seg[ck]) { seg[claveC(nuevo)] = { ...seg[ck], n: nuevo.nombre || nuevo.cargo }; if (claveC(nuevo) !== ck) delete seg[ck]; }
    cambios.seg = seg;
    crm.actualiza(this.sel, cambios);
    this.editando = null;
    this.#tabla();
    this.#lista();
  }

  // borrar: los propios se eliminan; los públicos se ocultan (no vuelven al actualizar). Siempre con «Deshacer».
  #borra(ck) {
    const x = this.#x();
    const c = this.#todosContactos(x).find((y) => claveC(y) === ck);
    if (!c) return;
    const antes = { propios: x.propios || [], ocultos: x.ocultos || [] };
    if (c.propio) { const p = [...(x.propios || [])]; p.splice(c.k, 1); crm.actualiza(this.sel, { propios: p }); }
    else crm.actualiza(this.sel, { ocultos: [...new Set([...(x.ocultos || []), ck])] });
    this.#deshacer('crm-borra', `Contacto «${esc(c.nombre || c.cargo || c.unidad)}» ${c.propio ? 'borrado' : 'ocultado'}`, antes);
  }

  #deshacer(clave, texto, antes) {
    const id = this.sel;
    toast(clave, texto, { ir: () => { crm.actualiza(id, antes); if (this.sel === id) { this.#tabla(); this.#lista(); } }, irTexto: 'Deshacer' });
    this.#tabla();
    this.#lista();
  }

  #seg(t) {
    const x = this.#x();
    const ck = t.closest('[data-ck]').dataset.ck;
    const c = this.#todosContactos(x).find((y) => claveC(y) === ck) || {};
    const s = { ...(x.seg?.[ck] || {}), n: c.nombre || c.cargo || c.unidad || '' };
    s[t.dataset.seg] = t.value;
    const cambios = { seg: { ...(x.seg || {}), [ck]: s } };
    if (t.dataset.seg === 'estado') {
      if (t.value !== 'Sin contactar' && !s.ult && !PARADOS.includes(t.value)) s.ult = hoy();
      const nuevo = AVANCE[t.value];
      if (nuevo && ESTADOS.indexOf(nuevo) > ESTADOS.indexOf(x.estado) && x.estado !== 'Ganado' && x.estado !== 'Descartado') {
        cambios.estado = nuevo;
        toast('crm-estado', `El organismo pasa a «${nuevo}»`);
        this.el.querySelector('[name=estado]').value = nuevo;
      }
    }
    crm.actualiza(this.sel, cambios);
    this.#lista();
    if (t.dataset.seg === 'estado') this.#tabla();
    if (t.dataset.seg === 'prox' || t.dataset.seg === 'que') this.#acciones();
  }

  #acciones() {
    const x = this.#x();
    const l = Object.values(x.seg || {}).filter((s) => s.prox).sort((a, b) => (a.prox > b.prox ? 1 : -1));
    this.el.querySelector('.crmacciones').innerHTML = l.length
      ? l.map((s) => `<div class="crmagi ${diasHasta(s.prox) < 0 ? 'tarde' : ''}"><b>${etiquetaFecha(s.prox)}</b> ${esc(s.que || 'Acción')} · <span>${esc(s.n || '')}</span></div>`).join('')
      : '<div class="hint small" style="padding:0">Pon fecha en «Próxima acción» de un contacto y aparecerá aquí y en la agenda.</div>';
  }

  // ---------------------------------------------------------------- actividad del organismo
  #desc(i) {
    const out = [i];
    for (let k = 0; k < out.length && out.length < 6000; k++) out.push(...this.g.children[out[k]]);
    return out;
  }

  async #actividad(x, i) {
    const seq = (this.seqA = (this.seqA || 0) + 1);
    const g = this.g, ids = this.#desc(i);
    const W = `org IN (${ids.join(',')})`;
    const licN = ids.reduce((s, k) => s + (g.lic_n[k] || 0), 0);
    const subN = ids.reduce((s, k) => s + (g.sub_n[k] || 0), 0);
    let r = this.cache.get(x.id);
    if (!r) {
      const hace = enDias(-365), h = hoy();
      const q = (s) => sql(s).catch(() => []);
      const [d, [k], rec, ven, [b], [nv]] = await Promise.all([
        detail(x.id).catch(() => ({})),
        q(`SELECT count(*) n, coalesce(sum(importe),0) imp, count(*) FILTER (WHERE publicado >= '${hace}') n12, coalesce(sum(importe) FILTER (WHERE publicado >= '${hace}'),0) imp12,
             count(*) FILTER (WHERE estado = 'PUB') abiertas, count(*) FILTER (WHERE len(fondos) > 0) ue FROM lic WHERE ${W}`),
        q(`SELECT id, titulo, importe, publicado, estado, plazo, org FROM lic WHERE ${W} ORDER BY publicado DESC LIMIT 5`),
        q(`SELECT id, titulo, fin, importe, adjudicatario, org FROM venc WHERE ${W} AND fin >= '${h}' ORDER BY fin LIMIT 5`),
        q(`SELECT avg(baja) baja, avg(ofertas) ofertas, count(*) n FROM adj WHERE ${W} AND baja IS NOT NULL`),
        q(`SELECT count(*) n FROM venc WHERE ${W} AND fin >= '${h}' AND fin <= '${enDias(182)}'`),
      ]);
      r = { d, k: k || {}, rec, ven, b: b || {}, nv: nv?.n || 0 };
      this.cache.set(x.id, r);
    }
    if (seq !== this.seqA || !this.el.querySelector('.crmactiv')) return;
    const { d, k, rec, ven, b } = r;
    const sub = d.sub || {};
    // etiquetas: lo primero que hay que saber del organismo
    const tags = [
      licN ? `<span class="otag si" title="${num(licN)} licitaciones publicadas en la Plataforma (incluidos sus órganos dependientes)">✓ Licitadora · ${num(licN)} licitaciones</span>` : '<span class="otag no" title="No consta como órgano de contratación en la Plataforma de Contratación">No licita en la Plataforma</span>',
      k.abiertas ? `<span class="otag hot">${k.abiertas} ${k.abiertas > 1 ? 'licitaciones abiertas' : 'licitación abierta'} ahora</span>` : '',
      subN ? `<span class="otag si" title="${num(subN)} convocatorias en la BDNS">✓ Gestiona subvenciones · ${num(subN)} convocatorias</span>` : '<span class="otag no">Sin convocatorias en la BDNS</span>',
      k.ue || sub.mrr ? '<span class="otag ue">Gestiona fondos UE</span>' : '',
      r.nv ? `<span class="otag ven" title="Contratos que terminan en los próximos 6 meses: posible nueva licitación">${r.nv} contrato${r.nv > 1 ? 's' : ''} vence${r.nv > 1 ? 'n' : ''} en 6 meses</span>` : '',
    ].filter(Boolean).join('');
    this.el.querySelector('.crmtags').innerHTML = tags;
    const trow = (t, extra) => `<div class="trow" data-tender="${esc(t.id)}" data-org="${t.org}"><div class="tt">${esc(t.titulo)}</div><div class="tm">${extra}<b>${eur(t.importe)}</b></div></div>`;
    this.el.querySelector('.crmactiv').innerHTML = `
      <div class="crmcard"><div class="crmct"><h3>Licitaciones</h3>${licN ? '<button class="crmlnk" data-act="lic">Ver todas en Licitaciones →</button>' : ''}</div>
        ${licN ? `<div class="crmkpis"><div><b>${num(k.n)}</b><span>licitaciones en los datos</span></div><div><b>${eur(k.imp)}</b><span>importe licitado</span></div>
          <div><b>${num(k.n12)}</b><span>últimos 12 meses · ${eur(k.imp12)}</span></div><div><b>${pct(b.baja)}</b><span>baja media${b.ofertas ? ` · ${b.ofertas.toLocaleString('es-ES', { maximumFractionDigits: 1 })} ofertas/lote` : ''}</span></div></div>
          ${rec.map((t) => trow(t, `<span>${fecha(t.publicado)}</span>${t.estado === 'PUB' && diasHasta(t.plazo) >= 0 ? `<span class="pill ok">abierta · cierra en ${diasHasta(t.plazo)} d</span>` : ''}`)).join('')}`
          : '<div class="hint small" style="padding:0">No consta como órgano de contratación en la Plataforma de Contratación del Sector Público (puede contratar a través de otra entidad o de una plataforma autonómica no agregada).</div>'}
      </div>
      <div class="crmcard"><div class="crmct"><h3>Empresas con las que más trabaja</h3><select name="tema" title="Limita a una temática de Mis servicios o Familias de keywords">${opcionesPerfiles(this.tema, 'Todas las temáticas')}</select></div>
        <div class="crmcolab"><div class="hint small">Calculando…</div></div></div>
      ${ven.length ? `<div class="crmcard"><div class="crmct"><h3>Contratos que vencen</h3><span class="hint small" style="padding:0">oportunidad de relicitación</span></div>
        ${ven.map((t) => trow(t, `<span class="pill">fin ${fecha(t.fin)}</span>${t.adjudicatario ? `<span>${esc(t.adjudicatario)}</span>` : ''}`)).join('')}</div>` : ''}
      <div class="crmcard"><div class="crmct"><h3>Subvenciones</h3>${subN ? '<button class="crmlnk" data-act="subv">Ver convocatorias →</button>' : ''}</div>
        ${subN ? `<div class="crmkpis"><div><b>${num(subN)}</b><span>convocatorias en la BDNS</span></div>${sub.mrr ? `<div><b>${num(sub.mrr)}</b><span>con fondos MRR</span></div>` : ''}</div>
          ${(sub.ultimas || []).slice(0, 4).map((c) => `<div class="trow" data-conv="${esc(c.num)}"><div class="tt">${esc(c.titulo)}</div><div class="tm"><span>${fecha(c.fecha)}</span>${c.mrr ? '<span class="pill">MRR</span>' : ''}</div></div>`).join('')}`
          : '<div class="hint small" style="padding:0">No ha publicado convocatorias de subvenciones en la BDNS.</div>'}
      </div>`;
    this.#colab();
  }

  async #colab() {
    const x = this.#x();
    const i = x && this.g.index.get(x.id);
    const box = this.el.querySelector('.crmcolab');
    if (i == null || !box) return;
    const seq = (this.seqC = (this.seqC || 0) + 1);
    box.innerHTML = '<div class="hint small" style="padding:0">Calculando…</div>';
    const s = this.tema && servicios.get(this.tema);
    const W = `org IN (${this.#desc(i).join(',')})${s ? ` AND ${sqlServicio(s).cond}` : ''}`;
    const [rows, [tot]] = await Promise.all([
      sql(`SELECT coalesce(nullif(nif,''), upper(empresa)) k, any_value(empresa) empresa, count(*) n, sum(importe) imp, avg(baja) baja, avg(CASE WHEN pyme THEN 1 ELSE 0 END) pyme
           FROM adj WHERE ${W} AND empresa IS NOT NULL GROUP BY 1 ORDER BY n DESC, imp DESC NULLS LAST LIMIT 10`).catch(() => []),
      sql(`SELECT count(*) n, sum(importe) imp, count(DISTINCT coalesce(nullif(nif,''), upper(empresa))) e FROM adj WHERE ${W}`).catch(() => [{}]),
    ]);
    if (seq !== this.seqC) return;
    if (!rows.length) { box.innerHTML = `<div class="hint small" style="padding:0">${s ? `Ningún contrato adjudicado de «${esc(s.nombre)}» en los datos.` : 'Sin adjudicaciones registradas en los datos.'}</div>`; return; }
    const max = rows[0].n;
    box.innerHTML = `<div class="hint small" style="padding:0 0 8px">${num(tot.n)} lotes adjudicados a ${num(tot.e)} empresas · ${eur(tot.imp)}${s ? ` en «${esc(s.nombre)}»` : ''}. Pulsa una empresa para ver su perfil en Competencia.</div>
      ${rows.map((e) => `<div class="bar emp" data-emp="${esc(e.k)}" data-nom="${esc(e.empresa)}" title="Ver la empresa en Competencia">
        <span class="bl">${esc(e.empresa)}${e.pyme > 0.5 ? ' <small class="pill">pyme</small>' : ''}</span>
        <span class="bt"><i style="width:${(100 * e.n) / max}%;background:#2a78d6"></i></span>
        <span class="bv">${e.n} lotes · ${eur(e.imp)}${e.baja != null ? ` · baja ${pct(e.baja)}` : ''}</span></div>`).join('')}`;
  }

  // ---------------------------------------------------------------- búsqueda de contactos e importación
  async #todos(soloSin = false) {
    const prog = this.el.querySelector('.crmprog');
    const l = crm.lista().filter((x) => !soloSin || !x.actualizado);
    let n = 0, nc = 0;
    for (const x of l) {
      const i = this.g.index.get(x.id);
      if (i == null) continue;
      prog.textContent = `Consultando ${++n} de ${l.length}: ${x.nombre}…`;
      try {
        const r = await buscarContactos(this.g, i, await detail(x.id));
        crm.actualiza(x.id, { contactos: r.contactos, fuentes: r.fuentes, actualizado: r.fecha });
        nc += r.contactos.length;
      } catch { /* se sigue con el siguiente */ }
      this.#lista();
    }
    prog.textContent = n ? `Listo: ${nc} contactos públicos en ${n} organismos.` : 'Todos los organismos tienen ya sus contactos.';
    this.#detalle();
  }

  // CSV propio (exportado de otra herramienta, una agenda, LinkedIn…): organismo; nombre; cargo; email; telefono; [estado]
  async #importar(file) {
    const txt = await file.text();
    const lineas = txt.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
    if (lineas.length < 2) return alert('El fichero no tiene filas.');
    const sep = (lineas[0].match(/;/g) || []).length >= (lineas[0].match(/,/g) || []).length ? ';' : ',';
    const parte = (l) => l.split(sep).map((v) => v.replace(/^"|"$/g, '').trim());
    const cab = parte(lineas[0]).map((h) => normalize(h));
    const col = (...ns) => cab.findIndex((h) => ns.some((n) => h.includes(n)));
    const ci = { org: col('organismo', 'entidad', 'empresa', 'organizacion', 'company'), nombre: col('nombre', 'name', 'contacto'), cargo: col('cargo', 'puesto', 'position', 'title'), email: col('email', 'correo', 'mail'), tel: col('telefono', 'phone', 'movil', 'tel'), estado: col('estado', 'seguimiento', 'status') };
    if (ci.org < 0) return alert('Falta una columna «organismo» (o «entidad»).');
    let ok = 0;
    const sinCasar = [], nuevos = new Set();
    for (const l of lineas.slice(1)) {
      const v = parte(l);
      const org = v[ci.org];
      if (!org) continue;
      const i = this.a.buscarEntidad(org);
      if (i == null || i < 0) { sinCasar.push(org); continue; }
      const id = this.g.ids[i];
      if (!crm.tiene(id)) nuevos.add(id);
      crm.añade(id, this.g.names[i]);
      const x = crm.lista().find((y) => y.id === id);
      const c = { nombre: v[ci.nombre] || '', cargo: v[ci.cargo] || '', email: v[ci.email] || '', tel: v[ci.tel] || '', unidad: org !== this.g.names[i] ? org : '', fuente: `Importado (${file.name})` };
      if (!c.nombre && !c.email && !c.tel) continue;
      const cambios = {};
      if (!(x.propios || []).some((p) => p.email && p.email === c.email && p.nombre === c.nombre)) cambios.propios = [...(x.propios || []), c];
      const est = ci.estado >= 0 && SEGUIMIENTO.find((e) => normalize(e) === normalize(v[ci.estado] || ''));
      if (est) cambios.seg = { ...(x.seg || {}), [claveC(c)]: { estado: est, n: c.nombre || c.cargo } };
      crm.actualiza(id, cambios);
      ok++;
    }
    this.pinta();
    const prog = this.el.querySelector('.crmprog');
    toast('crm-imp-aviso', 'Contactos importados de tu fichero: asegúrate de tener base legal para tratarlos (RGPD/LOPDGDD).');
    const msg = `Importados ${ok} contactos${nuevos.size ? ` y ${nuevos.size} organismos nuevos` : ''}.${sinCasar.length ? ` Sin organismo reconocido (${sinCasar.length}): ${esc([...new Set(sinCasar)].slice(0, 8).join(', '))}${sinCasar.length > 8 ? '…' : ''}` : ''}`;
    prog.innerHTML = msg;
    // los organismos recién añadidos se completan con sus contactos públicos
    if (nuevos.size) { await this.#todos(true); this.el.querySelector('.crmprog').innerHTML = msg + ' ' + esc(this.el.querySelector('.crmprog').textContent); }
  }

  async #buscar() {
    const x = this.#x();
    const i = this.g.index.get(x.id);
    const btn = this.el.querySelector('[data-act=buscar]');
    btn.disabled = true;
    btn.textContent = 'Consultando fuentes…';
    const d = await detail(x.id);
    const r = await buscarContactos(this.g, i, d);
    const antes = x.contactos.length;
    crm.actualiza(x.id, { contactos: r.contactos, fuentes: r.fuentes, actualizado: r.fecha });
    toast('crm-buscar', `${r.contactos.length} contactos públicos${antes && r.contactos.length > antes ? ` (${r.contactos.length - antes} nuevos)` : ''} para «${esc(x.nombre)}»`);
    this.#lista();
    this.#detalle();
  }

  #click(e) {
    const it = e.target.closest('[data-crm]');
    const nd = e.target.closest('[data-nodo]');
    if (nd) return this.a.selectNode(+nd.dataset.nodo);
    if (it) { this.sel = it.dataset.crm; this.fc = ''; this.fq = ''; this.todas = false; this.editando = null; this.#lista(); return this.#detalle(); }
    const fc = e.target.closest('[data-fc]');
    if (fc) { this.fc = fc.dataset.fc; return this.#tabla(); }
    const em = e.target.closest('[data-emp]');
    if (em) return this.a.openIntel('empresas', { empresa: { clave: em.dataset.emp, nombre: em.dataset.nom } });
    const tr = e.target.closest('[data-tender]');
    if (tr) return this.a.showTender(tr.dataset.tender, +tr.dataset.org);
    const cv = e.target.closest('[data-conv]');
    if (cv) return this.a.showConvocatoria(cv.dataset.conv, this.g.index.get(this.sel));
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    const i = this.g.index.get(this.sel);
    const fila = b.closest('[data-ck]')?.dataset.ck;
    if (act === 'editar') { this.editando = fila; return this.#tabla(); }
    if (act === 'cancelar-ed') { this.editando = null; return this.#tabla(); }
    if (act === 'guardar-ed') return this.#guardaEdicion(fila);
    if (act === 'borrar') return this.#borra(fila);
    if (act === 'restaurar') {
      const x = this.#x(), quedan = (x.ocultos || []).filter((k) => k !== fila);
      crm.actualiza(this.sel, { ocultos: quedan });
      if (!quedan.length) this.fc = '';
      this.#tabla();
      return this.#lista();
    }
    if (act === 'ocultar-sin') {
      const x = this.#x(), seg = x.seg || {};
      const ks = this.#todosContactos(x).filter((c) => !c.propio && !c.nombre && !c.tel && !c.email && (seg[claveC(c)]?.estado || 'Sin contactar') === 'Sin contactar').map(claveC);
      crm.actualiza(this.sel, { ocultos: [...new Set([...(x.ocultos || []), ...ks])] });
      return this.#deshacer('crm-oculta', `${ks.length} contactos sin datos ocultados`, { ocultos: x.ocultos || [] });
    }
    if (act === 'todas' || act === 'menos') { this.todas = act === 'todas'; this.#tabla(); if (act === 'menos') this.el.querySelector('.crmcont').scrollIntoView({ block: 'start' }); return; }
    if (act === 'buscar') this.#buscar();
    if (act === 'todos') this.#todos();
    if (act === 'ficha') this.a.selectNode(i);
    if (act === 'lic') this.a.openExplorer({ org: i, estados: [], cpv: [] });
    if (act === 'subv') this.a.openSubvenciones({ org: i });
    if (act === 'quitar') { if (!confirm('¿Quitar este organismo del CRM? Se pierden sus notas y su seguimiento.')) return; crm.quita(this.sel); this.sel = null; this.pinta(); }
    if (act === 'csv') {
      descargarCSV(`crm_${hoy()}.csv`, crm.lista().flatMap((x) => {
        const cs = [...(x.propios || []), ...x.contactos];
        return (cs.length ? cs : [{}]).map((c) => {
          const s = (x.seg || {})[claveC(c)] || {};
          return { organismo: x.nombre, dir3: x.id, estado_organismo: x.estado, nombre: c.nombre || '', cargo: c.cargo || '', unidad: c.unidad || '', telefono: c.tel || '', email: c.email || '',
            seguimiento: s.estado || (cs.length ? 'Sin contactar' : ''), ultimo_contacto: s.ult || '', proxima_accion: s.prox || '', que_hacer: s.que || '', fuente: c.fuente || '', notas: x.notas || '' };
        });
      }));
    }
    if (act === 'add-contacto') {
      const v = (n) => this.el.querySelector(`[name=${n}]`).value.trim();
      const c = { nombre: v('c-nombre'), cargo: v('c-cargo'), tel: v('c-tel'), email: v('c-email'), unidad: '', fuente: 'Añadido por ti' };
      if (!c.nombre && !c.email && !c.tel) return;
      const x = this.#x();
      crm.actualiza(this.sel, { propios: [...(x.propios || []), c] });
      this.#lista();
      this.#detalle();
    }
  }

  async enviar(i) {
    const id = this.g.ids[i];
    crm.añade(id, this.g.names[i]);
    this.sel = id;
    this.pinta();
    const x = this.#x();
    if (!x.actualizado) await this.#buscar();
  }
}
