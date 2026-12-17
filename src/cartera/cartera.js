import { contarMercadoTodo } from '../bi/inteligencia.js';
// «Seguimiento» (cartera): organismos, búsquedas guardadas y servicios que el consultor vigila.
// Se guarda solo en este navegador. Las novedades se calculan en directo frente a la última visita.
import { detail, bdns, tedComprador, tedQueryOr, sql, lit } from '../data/provider.js';
import { ADMIN_STYLE, eur, num, esc, fecha, estadoConv, descargarCSV, titulo } from '../util.js';
import { servicios, sqlServicio, especificos, semantica } from '../servicios/modelo.js';
import { normalizaCampos, resumenCampos } from '../servicios/campos.js';

import { toast, esc as escT } from '../util.js';
import { chipsRol, licita, ayudas } from '../roles.js';
const C_ORG = 'atlas.cartera.v1';
const ir = (sub) => () => window.atlas?.actions.openEspacio(sub);
const C_BUS = 'atlas.busquedas.v1';
const lee = (k) => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } };
const guarda = (k, l) => { localStorage.setItem(k, JSON.stringify(l)); escuchas.forEach((f) => f()); };
const escuchas = new Set();
const hoy = () => new Date().toISOString().slice(0, 10);

export const cartera = {
  // organismos
  lista: () => lee(C_ORG),
  sigue: (id) => lee(C_ORG).some((x) => x.id === id),
  alterna(id, nombre) {
    const l = lee(C_ORG);
    const k = l.findIndex((x) => x.id === id);
    if (k >= 0) { l.splice(k, 1); toast('org-' + id, `Dejas de seguir «${escT(nombre)}»`); }
    else { l.push({ id, nombre, desde: hoy(), visto: hoy() }); toast('seguir', (n) => (n > 1 ? `${n} organismos en seguimiento` : `Sigues «${escT(nombre)}»: te avisaremos de sus novedades`), { ir: ir('seguimiento'), irTexto: 'Ver seguimiento' }); }
    guarda(C_ORG, l);
  },
  visto(id) { guarda(C_ORG, lee(C_ORG).map((x) => (x.id === id ? { ...x, visto: hoy() } : x))); },
  // búsquedas guardadas y servicios: { id, fuente: 'lic'|'sub'|'servicio', ref, nombre, params, desde, visto }
  busquedas: () => lee(C_BUS),
  sigueBusqueda: (fuente, ref) => lee(C_BUS).some((b) => b.fuente === fuente && b.ref === ref),
  guardaBusqueda(b) {
    const l = lee(C_BUS);
    if (b.ref && l.some((x) => x.fuente === b.fuente && x.ref === b.ref)) return guarda(C_BUS, l.filter((x) => !(x.fuente === b.fuente && x.ref === b.ref)));
    l.push({ id: 'b' + Date.now().toString(36), desde: hoy(), visto: hoy(), ...b });
    guarda(C_BUS, l);
    if (b.cliente) toast('busqueda', `Añadida al cliente: «${escT(b.nombre)}». Te avisaremos de novedades.`, { ir: () => window.atlas?.actions.openEspacio('clientes', b.cliente), irTexto: 'Ver cliente' });
    else toast('busqueda', `Guardado en Mi espacio: «${escT(b.nombre)}». Te avisaremos de novedades.`, { ir: ir(b.fuente), irTexto: 'Ver seguimiento' });
  },
  actualizaBusqueda(id, cambios) { guarda(C_BUS, lee(C_BUS).map((x) => (x.id === id ? { ...x, ...cambios } : x))); },
  quitaBusqueda(id) { guarda(C_BUS, lee(C_BUS).filter((x) => x.id !== id)); },
  total: () => lee(C_ORG).length + lee(C_BUS).length,
  onCambio: (f) => escuchas.add(f),
};

const NOVEDADES = new Map(); // compartido por las tres pestañas de seguimiento
const TXT = {
  lic: { k: 'Seguimiento de licitaciones', h: 'Licitaciones que vigilo', p: 'Búsquedas de licitaciones guardadas y organismos que licitan. Las novedades se consultan en directo y se comparan con tu última visita.', vacio: 'Guarda una búsqueda con <b>☆ Seguir</b> en <b>Licitaciones</b>.', fuentes: ['lic'] },
  sub: { k: 'Seguimiento de subvenciones', h: 'Subvenciones que vigilo', p: 'Búsquedas de ayudas guardadas y organismos que gestionan ayudas. Las novedades se consultan en directo en la BDNS y se comparan con tu última visita.', vacio: 'Guarda una búsqueda con <b>☆ Seguir</b> en <b>Subvenciones</b>.', fuentes: ['sub'] },
  mercado: { k: 'Seguimiento de mercados', h: 'Mercados que vigilo', p: 'Análisis de mercado y servicios que sigues: licitaciones, TED y ayudas de cada mercado. Las novedades se comparan con tu última visita.', vacio: 'Pulsa <b>☆ Seguir análisis</b> en <b>Mercado → Análisis de mercados</b>, o sigue un servicio desde <b>Campos semánticos</b>.', fuentes: ['mercado', 'servicio'] },
};

export class VistaCartera {
  // en qué pestaña de seguimiento sale un organismo: licitaciones si licita, subvenciones si gestiona ayudas (o en ambas)
  static orgEn(g, x, tipo) {
    const i = g.index.get(x.id);
    if (i == null) return false;
    const l = licita(i), s = ayudas(i);
    return tipo === 'lic' ? l || !s : tipo === 'sub' ? s : false;
  }

  constructor(el, { graph, actions, explorer, subv, tipo = 'lic' }) {
    this.el = el;
    this.tipo = tipo;
    this.g = graph;
    this.a = actions;
    this.explorer = explorer;
    this.subv = subv;
    this.res = new Map();
    this.novedades = NOVEDADES;
    el.addEventListener('click', (e) => this.#click(e));
  }

  // también la usan las fichas de cliente para sus búsquedas (repinta lo que corresponda)
  clickEn(e, repinta) { this.#click(e, repinta); }

  #click(e, repinta = () => this.pinta()) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = b.dataset.id, act = b.dataset.act;
    if (act === 'ficha') this.a.selectNode(this.g.index.get(id));
    if (act === 'visto') { cartera.visto(id); this.res.delete(id); this.pinta(); }
    if (act === 'quitar') { cartera.alterna(id); this.pinta(); }
    if (act === 'ayudas') this.a.openSubvenciones({ org: this.g.index.get(id) });
    if (act === 'lic') this.a.openExplorer({ org: this.g.index.get(id) });
    if (act === 'crm') this.a.enviarCRM(this.g.index.get(id));
    if (act === 'csv') this.#csv();
    if (act === 'refrescar') { this.res.clear(); this.pinta(); }
    const bq = id && cartera.busquedas().find((x) => x.id === id);
    if (!bq) return;
    if (act === 'b-abrir') this.#abreBusqueda(bq);
    if (act === 'b-visto') { cartera.actualizaBusqueda(id, { visto: hoy() }); this.res.delete(id); repinta(); }
    if (act === 'b-quitar') { cartera.quitaBusqueda(id); repinta(); }
    if (act === 'b-renombrar') {
      const n = prompt('Nuevo nombre', bq.nombre);
      if (n && n.trim()) { cartera.actualizaBusqueda(id, { nombre: n.trim() }); repinta(); }
    }
  }

  #abreBusqueda(b) {
    if (b.fuente === 'lic') this.a.openExplorer({ params: b.params });
    else if (b.fuente === 'sub') this.a.openSubvenciones({ s: b.params });
    else if (b.fuente === 'mercado') this.a.openIntel('mercado', { mercado: { ...b.params, nombre: b.nombre } });
    else this.a.openEspacio('servicios', b.ref);
  }

  pinta() {
    const T = TXT[this.tipo];
    const orgs = this.tipo === 'mercado' ? [] : cartera.lista().filter((x) => VistaCartera.orgEn(this.g, x, this.tipo));
    const todas = cartera.busquedas().filter((b) => T.fuentes.includes(b.fuente)), bus = todas.filter((b) => !b.cliente);
    const deClientes = todas.length - bus.length;
    this.el.innerHTML = `<div class="cwrap">
      <div class="chead"><div><div class="kicker">${T.k}</div><h2>${T.h}</h2>
        <p>${T.p}</p></div>
        <div style="display:flex;gap:8px"><button class="btn" data-act="refrescar">Actualizar</button><button class="btn" data-act="csv">Exportar CSV</button></div></div>
      <h3 class="csec">${this.tipo === 'mercado' ? 'Mercados y servicios' : 'Búsquedas'} <small>${bus.length}</small></h3>
      ${bus.length ? `<div class="cgrid">${bus.map((b) => this.#tarjetaBusqueda(b)).join('')}</div>`
        : `<div class="cvacia">${T.vacio}</div>`}
      ${deClientes ? `<div class="hint small" style="padding:8px 0 0">Además sigues ${deClientes} búsqueda${deClientes > 1 ? 's' : ''} de este tipo para clientes: están en la pestaña <b>Clientes</b>.</div>` : ''}
      ${this.tipo === 'mercado' ? '' : `<h3 class="csec">Organismos que ${this.tipo === 'lic' ? 'licitan' : 'gestionan ayudas'} <small>${orgs.length}</small></h3>
      ${orgs.length ? `<div class="cgrid">${orgs.map((x) => this.#tarjeta(x)).join('')}</div>`
        : '<div class="cvacia">Busca un organismo (p. ej. «ICECYL») y pulsa <b>☆ Seguir</b> en su ficha.</div>'}`}
      <div class="srcline" style="padding-left:0">Se guarda solo en este navegador. Fuentes en directo: BDNS y TED; licitaciones: Plataforma de Contratación sincronizada.</div></div>`;
    for (const b of bus) this.#cargaBusqueda(b);
    for (const x of orgs) this.#carga(x);
  }

  // ---------------------------------------------------------------- búsquedas guardadas
  #resumenFiltros(b) {
    const p = b.params || {};
    const sv = b.fuente === 'servicio' && servicios.get(b.ref);
    const t = [];
    if (sv) t.push(`<span class="tag t-fin">servicio: ${esc(sv.nombre)}</span>`);
    else if (resumenCampos(normalizaCampos(p))) t.push(`<span class="tag t-fin">${esc(resumenCampos(normalizaCampos(p)))}</span>`);
    if (p.modoCpv) t.push('<span class="tag t-ben">ampliada por CPV</span>');
    if (p.texto) t.push(`<span class="tag t-ins">«${esc(p.texto)}»</span>`);
    if (p.cpv?.length && p.modoCpv) t.push(`<span class="tag t-ben">${p.cpv.length} CPV</span>`);
    if (p.ca) t.push(`<span class="tag t-reg">CCAA ${esc(p.ca)}</span>`);
    if (p.organoNombre) t.push(`<span class="tag t-reg">${esc(p.organoNombre)}</span>`);
    if (p.situacion === 'abiertas') t.push('<span class="tag t-tipo">abiertas</span>');
    if (p.estados?.includes('PUB')) t.push('<span class="tag t-tipo">en plazo</span>');
    if (p.fondo || p.mrr) t.push(`<span class="tag t-ins">${esc(p.fondo || 'MRR')}</span>`);
    if (p.min || p.max) t.push(`<span class="tag t-ins">${p.min ? 'desde ' + eur(+p.min) : ''}${p.max ? ' hasta ' + eur(+p.max) : ''}</span>`);
    return t.join('');
  }

  tarjetaBusqueda(b) { return this.#tarjetaBusqueda(b); }
  cargaBusqueda(b, root) { return this.#cargaBusqueda(b, root); }

  // novedades de una búsqueda desde una fecha dada (ventana «Lo nuevo desde tu última visita»)
  async novedadesBusqueda(b, desde) {
    const r = b.fuente === 'lic' ? { lic: await this.explorer.contar(b.params, desde) } : b.fuente === 'mercado' ? await contarMercadoTodo(b.params, desde, this.g, this.subv)
      : b.fuente === 'sub' ? { sub: await this.subv.contar(b.params, desde) } : await this.#contarServicio({ ...b, visto: desde });
    const ultimas = [
      ...(r.lic?.ultimas || []).map((x) => ({ t: x.titulo, lic: x.id, s: x.org_nombre || '', imp: x.importe })),
      ...(r.ted?.ultimas || []).map((n) => ({ t: n.titulo, s: 'TED', imp: n.importe })),
      ...(r.sub?.ultimas || []).map((x) => ({ t: x.descripcion, conv: x.numeroConvocatoria, s: titulo(x.nivel3 || x.nivel2) })),
    ];
    return { nuevas: (r.lic?.nuevas || 0) + (r.sub?.nuevas || 0) + (r.ted?.nuevas || 0), ultimas };
  }

  // organismo seguido: convocatorias BDNS registradas y licitaciones publicadas desde la fecha
  async novedadesOrganismo(x, desde) {
    const i = this.g.index.get(x.id);
    if (i == null) return { nuevas: 0, ultimas: [] };
    const d = await detail(x.id);
    const dia = new Date(Date.parse(desde) + 864e5).toISOString().slice(0, 10).split('-').reverse().join('/');
    const [sub, lic] = await Promise.all([
      d.bdns ? bdns.convocatorias({ organos: d.bdns.join(','), pageSize: 5, fechaDesde: dia }, { prioridad: 'baja' }).catch(() => null) : null,
      this.explorer.contar({ texto: '', cpv: [], estados: [], tipo: '', proc: '', fondo: '', min: '', max: '', ca: '', org: i, nuts: null, servicio: '', cierra: '', organismo: '', adjudicatario: '', desde: '' }, desde).catch(() => null),
    ]);
    return {
      nuevas: (sub?.totalElements || 0) + (lic?.nuevas || 0),
      ultimas: [...(sub?.content || []).slice(0, 2).map((c) => ({ t: c.descripcion, conv: c.numeroConvocatoria, s: 'Nueva ayuda' })),
        ...(lic?.ultimas || []).slice(0, 2).map((l) => ({ t: l.titulo, lic: l.id, s: 'Nueva licitación', imp: l.importe }))],
    };
  }

  #tarjetaBusqueda(b) {
    const tipo = b.fuente === 'mercado' ? `Mercado · ${{ lic: 'licitaciones', sub: 'subvenciones', ambos: 'licitaciones y subvenciones' }[b.params?.modo || 'lic']}` : { lic: 'Licitaciones', sub: 'Subvenciones', servicio: 'Servicio · licitaciones, TED y ayudas' }[b.fuente];
    return `<div class="ccard" data-c="${b.id}" style="--c:${b.fuente === 'sub' ? '#b8407f' : b.fuente === 'servicio' ? '#b8892a' : '#1b4f9c'}">
      <div class="cc-top"><div><div class="sc-org">${tipo}</div><div class="cc-n">${esc(b.nombre)}</div>
        <div class="cc-s">Guardada el ${fecha(b.desde)} · última visita ${fecha(b.visto)}</div></div><span class="cc-nov"><span class="b">comprobando…</span></span></div>
      <div class="sc-tags">${this.#resumenFiltros(b)}</div>
      <div class="cc-list"><div class="skeleton" style="margin:0;height:40px"></div></div>
      <div class="cc-act"><button class="btn mini primary" data-act="b-abrir" data-id="${b.id}">Abrir búsqueda</button>
        <button class="btn mini" data-act="b-renombrar" data-id="${b.id}">Renombrar</button><button class="btn mini" data-act="b-visto" data-id="${b.id}">Marcar visto</button>
        <button class="btn mini" data-act="b-quitar" data-id="${b.id}" title="Dejar de seguir">✕</button></div></div>`;
  }

  async #cargaBusqueda(b, root = this.el) {
    const card = root.querySelector(`[data-c="${b.id}"]`);
    if (!card) return;
    let r = this.res.get(b.id);
    try {
      if (!r) {
        if (b.fuente === 'lic') r = { lic: await this.explorer.contar(b.params, b.visto) };
        else if (b.fuente === 'mercado') r = await contarMercadoTodo(b.params, b.visto, this.g, this.subv);
        else if (b.fuente === 'sub') r = { sub: await this.subv.contar(b.params, b.visto) };
        else r = await this.#contarServicio(b);
        this.res.set(b.id, r);
      }
    } catch (e) {
      card.querySelector('.cc-list').innerHTML = `<div class="note">No se pudo comprobar ahora (${esc(e.message)}).</div>`;
      return;
    }
    const nov = (r.lic?.nuevas || 0) + (r.sub?.nuevas || 0) + (r.ted?.nuevas || 0);
    this.novedades.set(b.id, nov);
    this.#avisaNav();
    card.querySelector('.cc-nov').innerHTML = nov ? `<span class="b mrr">${num(nov)} nuevas</span>` : '<span class="b">sin novedades</span>';
    const filas = [];
    if (r.lic) {
      filas.push(`<div class="cc-kline"><b>${num(r.lic.n)}</b> licitaciones${r.lic.imp ? ` · ${eur(r.lic.imp)}` : ''} · <b>${num(r.lic.nuevas)}</b> nuevas</div>`);
      filas.push(...(r.lic.ultimas || []).map((x) => `<div class="cc-i" data-new><span class="tag t-fin">Nueva licitación</span> ${esc(x.titulo.slice(0, 100))} <b>${eur(x.importe)}</b></div>`));
    }
    if (r.ted) {
      filas.push(`<div class="cc-kline"><b>${num(r.ted.n)}</b> anuncios TED en plazo · <b>${num(r.ted.nuevas)}</b> nuevos</div>`);
      filas.push(...(r.ted.ultimas || []).map((n) => `<div class="cc-i" data-new><span class="tag t-reg">Nuevo en TED</span> ${esc(n.titulo.slice(0, 100))} <b>${eur(n.importe)}</b></div>`));
    }
    if (r.sub) {
      filas.push(`<div class="cc-kline">${r.sub.n != null ? `<b>${num(r.sub.n)}</b> convocatorias · ` : ''}<b>${num(r.sub.nuevas)}</b> nuevas desde tu última visita</div>`);
      filas.push(...(r.sub.ultimas || []).map((x) => `<div class="cc-i" data-new><span class="tag t-ben">Nueva ayuda</span> ${esc(x.descripcion.slice(0, 100))} <small>${esc(titulo(x.nivel3 || x.nivel2).slice(0, 40))}</small></div>`));
    }
    card.querySelector('.cc-list').innerHTML = filas.join('');
  }

  async #contarServicio(b) {
    const sv = servicios.get(b.ref);
    if (!sv) throw new Error('el servicio ya no existe');
    const q = sqlServicio(sv);
    const h = hoy();
    const where = `estado = 'PUB' AND (plazo IS NULL OR plazo >= ${lit(h)}) AND ${q.cond}`;
    const [a] = await sql(`SELECT count(*) n, sum(importe) imp, count(*) FILTER (WHERE publicado > ${lit(b.visto)}) nuevas FROM lic WHERE ${where}`);
    const ult = await sql(`SELECT titulo, importe FROM lic WHERE ${where} AND publicado > ${lit(b.visto)} ORDER BY ${q.score} DESC LIMIT 2`);
    const esp = especificos(sv, await semantica(), 8);
    const t = await tedQueryOr(esp, { limit: 60, dias: 90 }).catch(() => ({ notices: [] }));
    const enPlazo = t.notices.filter((n) => n.plazo >= h);
    const tn = enPlazo.filter((n) => n.publicado > b.visto);
    const sub = await this.subv.contar({ servicio: sv.id, situacion: 'todas', texto: '' }, b.visto).catch(() => ({ nuevas: 0, ultimas: [] }));
    return { lic: { ...a, ultimas: ult }, ted: { n: enPlazo.length, nuevas: tn.length, ultimas: tn.slice(0, 2) }, sub: { n: null, nuevas: sub.nuevas, ultimas: sub.ultimas.slice(0, 2) } };
  }

  // número de novedades en la pestaña de navegación
  #avisaNav() {
    const total = [...this.novedades.values()].reduce((a, b) => a + b, 0);
    document.dispatchEvent(new CustomEvent('atlas:novedades', { detail: total }));
  }

  // comprobación en segundo plano al arrancar (sin pintar)
  async comprobar() {
    for (const b of cartera.busquedas()) {
      try {
        const r = b.fuente === 'lic' ? { lic: await this.explorer.contar(b.params, b.visto) } : b.fuente === 'mercado' ? await contarMercadoTodo(b.params, b.visto, this.g, this.subv) : b.fuente === 'sub' ? { sub: await this.subv.contar(b.params, b.visto) } : await this.#contarServicio(b);
        this.res.set(b.id, r);
        this.novedades.set(b.id, (r.lic?.nuevas || 0) + (r.sub?.nuevas || 0) + (r.ted?.nuevas || 0));
        this.#avisaNav();
      } catch { /* sin conexión: se reintenta al abrir la vista */ }
    }
  }

  // ---------------------------------------------------------------- organismos
  #tarjeta(x) {
    const i = this.g.index.get(x.id);
    if (i == null) return '';
    const adm = this.g.admins[this.g.admin[i]];
    return `<div class="ccard" data-c="${esc(x.id)}" style="--c:${ADMIN_STYLE[adm]?.color}">
      <div class="cc-top"><div><div class="sc-org">${esc(ADMIN_STYLE[adm]?.label || '')}</div><div class="cc-n">${esc(this.g.names[i])}</div>${chipsRol(i) ? `<div class="roles">${chipsRol(i)}</div>` : ''}
        <div class="cc-s">Sigues desde ${fecha(x.desde)} · última visita ${fecha(x.visto)}</div></div><span class="cc-nov"></span></div>
      <div class="cc-kpis"><div class="skeleton" style="margin:0;height:56px"></div></div>
      <div class="cc-list"></div>
      <div class="cc-act"><button class="btn mini primary" data-act="ficha" data-id="${esc(x.id)}">Ficha y mapa</button>
        ${this.tipo === 'sub' ? `<button class="btn mini" data-act="ayudas" data-id="${esc(x.id)}">Sus ayudas</button>` : `<button class="btn mini" data-act="lic" data-id="${esc(x.id)}">Sus licitaciones</button>`}
        <button class="btn mini" data-act="crm" data-id="${esc(x.id)}">A mi CRM</button>
        <button class="btn mini" data-act="visto" data-id="${esc(x.id)}">Marcar visto</button><button class="btn mini" data-act="quitar" data-id="${esc(x.id)}" title="Dejar de seguir">✕</button></div></div>`;
  }

  async #carga(x) {
    const card = this.el.querySelector(`[data-c="${CSS.escape(x.id)}"]`);
    if (!card) return;
    let r = this.res.get(x.id);
    if (!r) {
      const i = this.g.index.get(x.id);
      const d = await detail(x.id);
      const [convs, ted] = await Promise.all([
        d.bdns ? bdns.convocatorias({ organos: d.bdns.join(','), pageSize: 40 }).then(async (rr) => {
          const det = await Promise.all((rr.content || []).map((c) => bdns.detalle(c.numeroConvocatoria).then((dd) => [c, dd]).catch(() => [c, {}])));
          return { total: rr.totalElements, items: det };
        }).catch(() => null) : null,
        tedComprador(this.g.names[i], { limit: 15, dias: 90 }).catch(() => null),
      ]);
      r = { d, convs, ted };
      this.res.set(x.id, r);
    }
    const { d, convs, ted } = r;
    const L = d.lic || {};
    const nuevas = (convs?.items || []).filter(([c]) => c.fechaRecepcion > x.visto);
    const abiertas = (convs?.items || []).filter(([, dd]) => { const e = estadoConv(dd); return e.abierta === true || e.proxima; });
    const tedNuevos = (ted?.notices || []).filter((n) => n.publicado > x.visto);
    const h = hoy(), seis = new Date(Date.now() + 183 * 864e5).toISOString().slice(0, 10);
    const vencen = (L.vencen || []).filter((v) => v.fin >= h && v.fin <= seis);
    const nov = this.tipo === 'sub' ? nuevas.length : tedNuevos.length;
    this.novedades.set(x.id + ':' + this.tipo, nov);
    this.#avisaNav();
    r.resumen = { abiertas: abiertas.length, ted: ted?.notices?.length || 0, enPlazo: L.abiertas || 0, vencen: vencen.length, novedades: nov };
    card.querySelector('.cc-nov').innerHTML = nov ? `<span class="b mrr">${nov} novedades</span>` : '<span class="b">sin novedades</span>';
    card.querySelector('.cc-kpis').innerHTML = this.tipo === 'sub' ? `
      <div><b>${abiertas.length}</b><span>ayudas abiertas</span></div>
      <div><b>${nuevas.length}</b><span>nuevas desde tu visita</span></div>
      <div><b>${convs ? num(convs.total || 0) : '—'}</b><span>convocatorias en la BDNS</span></div>` : `
      <div><b>${ted ? ted.notices.length : '—'}</b><span>anuncios TED · 90 d</span></div>
      <div><b>${num(L.abiertas || 0)}</b><span>licitaciones en plazo</span></div>
      <div><b>${vencen.length}</b><span>contratos vencen · 6 m</span></div>`;
    const items = this.tipo === 'sub' ? [
      ...nuevas.slice(0, 3).map(([c]) => `<div class="cc-i" data-new><span class="tag t-fin">Nueva ayuda</span> ${esc(c.descripcion.slice(0, 110))} <small>${fecha(c.fechaRecepcion)}</small></div>`),
      ...abiertas.filter(([c]) => !nuevas.some(([n]) => n === c)).slice(0, 3).map(([c, dd]) => `<div class="cc-i"><span class="est ${estadoConv(dd).cls}">${esc(estadoConv(dd).txt)}</span> ${esc(c.descripcion.slice(0, 100))} <b>${eur(dd.presupuestoTotal)}</b></div>`),
    ] : [
      ...tedNuevos.slice(0, 3).map((n) => `<div class="cc-i" data-new><span class="tag t-reg">Nuevo en TED</span> ${esc(n.titulo.slice(0, 100))} <b>${eur(n.importe)}</b></div>`),
      ...vencen.slice(0, 3).map((v) => `<div class="cc-i"><span class="tag t-tipo">Vence ${fecha(v.fin)}</span> ${esc(v.titulo.slice(0, 100))} <b>${eur(v.importe)}</b></div>`),
    ];
    card.querySelector('.cc-list').innerHTML = items.join('') || '<div class="hint small" style="padding:0">Nada destacable ahora mismo.</div>';
  }

  #csv() {
    const T = TXT[this.tipo];
    descargarCSV(`seguimiento_${this.tipo}_${hoy()}.csv`, [
      ...cartera.busquedas().filter((b) => T.fuentes.includes(b.fuente)).map((b) => ({ tipo: b.fuente, nombre: b.nombre, desde: b.desde, ultima_visita: b.visto, novedades: this.novedades.get(b.id) ?? '' })),
      ...cartera.lista().filter((x) => this.tipo !== 'mercado' && VistaCartera.orgEn(this.g, x, this.tipo)).map((x) => ({ tipo: 'organismo', nombre: x.nombre, desde: x.desde, ultima_visita: x.visto, novedades: this.novedades.get(x.id + ':' + this.tipo) ?? '', dir3: x.id, ...(this.res.get(x.id)?.resumen || {}) })),
    ]);
  }
}
