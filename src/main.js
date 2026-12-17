import './style.css';
import { loadCore, sql, lit, detail, bdns, tedRecientes } from './data/provider.js';
import { Universe } from './universe/universe.js';
import { Flows } from './flows/flows.js';
import { Search } from './search/search.js';
import { Panel } from './panel/panel.js';
import { Explorer } from './tenders/explorer.js';
import { Subvenciones } from './subvenciones/subv.js';
import { DepTree } from './tree/tree.js';
import { Tema } from './tema/tema.js';
import { pintaVisor } from './visor.js';
import { flujoConvocatoria } from './subvenciones/flujo.js';
import { VistaCartera, cartera } from './cartera/cartera.js';
import { MisServicios } from './servicios/servicios.js';
import { VistaCRM, crm } from './crm/crm.js';
import { VistaClientes, clientes } from './clientes/clientes.js';
import { registraVisita, revisaNovedades, abreNovedades, hayPendientes, recargar } from './novedades.js';
import { abreEstado } from './estado/estado.js';
import { SpainMap } from './map/map.js';
import { GuiaFondos } from './fondos/guia.js';
import { Inteligencia } from './bi/inteligencia.js';
import { ADMIN_STYLE, FONDO_COLOR, eur, num, esc, fecha, titulo, diasHasta } from './util.js';
import { ocultaTip } from './bi/graficos.js';
import { abreGuia } from './guia/guia.js';
import { iniciaRoles, chipsRol } from './roles.js';

const $ = (s) => document.querySelector(s);

async function boot() {
  const { graph: g, meta, flujos, bdnsMap } = await loadCore();
  iniciaRoles(g, bdnsMap);
  $('#loader .msg').textContent = `Preparando ${num(g.ids.length)} organismos…`;
  const tip = $('#tooltip');
  let universe, flows, panel, search, explorer, subv, tree, mapa, vCartera, vSegSub, vSegMer, vClientes, vServicios, vFamilias, vCRM, tema, intel;
  let subEspacio = 'seg-lic', subCampos = 'servicios';
  let vista = 'mapa';
  // qué se está viendo (un organismo, una búsqueda por competencias o un conjunto) y de qué forma
  let ctx = null; // { t: 'nodo', i } | { t: 'set', q, base, idxs, terr? }
  let modo = 'dep'; // dep · u3d · terr (se recuerda la última forma elegida)
  const modoActual = () => (vista === 'territorio' ? 'terr' : document.body.classList.contains('arbol') || document.body.classList.contains('tema') ? 'dep' : 'u3d');
  const refrescaVisor = () => pintaVisor($('#visor'), { g, meta, ctx, modo: modoActual() });

  // muestra el contexto `c` de la forma `m`, cerrando cualquier otra visualización abierta
  async function ver(m, c = ctx) {
    const nuevo = c !== ctx;
    ctx = c;
    if (c) modo = m;
    document.body.classList.remove('arbol', 'tema');
    tip.style.display = 'none';
    if (nuevo) mapa.marcaConjunto(null);
    if (!c) {
      if (m === 'terr') { setView('territorio'); setHash({ v: 'territorio' }); } else { setView('mapa'); universe.select(-1); universe.goHome(); setHash({}); }
      return refrescaVisor();
    }
    if (c.t === 'nodo') {
      const i = c.i;
      if (m === 'terr') { setView('territorio'); mapa.enfoca(i); } else {
        setView('mapa');
        universe.select(i, { fly: m === 'u3d' });
        if (m === 'dep') { document.body.classList.add('arbol'); tree.insetRight = (panel.isOpen ? $('#panel').offsetWidth : 0) + 32; tree.show(i); }
      }
      setHash({ n: g.ids[i], m: m === 'dep' ? '' : m });
    } else {
      const idxs = c.idxs || c.base;
      if (m === 'terr') { setView('territorio'); c.terr ? mapa.enfocaCodigo(c.terr) : mapa.marcaConjunto(idxs, c.q); } else {
        setView('mapa');
        if (m === 'dep') { document.body.classList.add('tema'); if (tema.baseOrig !== c.base || tema.q !== c.q) { tema.show(c.q, c.base, c.tema ? 'Búsqueda por competencias' : c.terr ? `Entes de ${c.q}` : 'Conjunto de organismos'); tema.baseOrig = c.base; } } else {
          universe.selected = -1;
          universe.highlight(new Set(idxs.flatMap((i) => universe.ancestors(i))), { labels: idxs.slice(0, 30).map((i) => [i, 60]) });
          universe.goHome();
        }
      }
      setHash(c.terr ? { terr: c.terr, tn: c.q, m } : c.tema ? { tema: c.q, m: m === 'dep' ? '' : m } : {});
    }
    refrescaVisor();
  }

  // ---------------------------------------------------------------- navegación entre vistas
  function setView(v) {
    vista = v;
    ocultaTip();
    tip.style.display = 'none';
    search?.close();
    document.body.classList.remove('v-mapa', 'v-lic', 'v-sub', 'v-fondos', 'v-territorio', 'v-espacio', 'v-campos', 'v-intel');
    document.body.classList.add('v-' + v);
    document.querySelectorAll('.view').forEach((s) => s.classList.toggle('on', s.id === 'v-' + v));
    document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.view === (v === 'territorio' ? 'mapa' : v)));
    if (v !== 'mapa') document.body.classList.remove('arbol', 'tema');
    if (v === 'mapa' || v === 'territorio') requestAnimationFrame(refrescaVisor);
    if (v !== 'fondos') { flows.clear(); document.querySelectorAll('.fcard').forEach((c) => c.classList.remove('on')); }
    if (v === 'mapa' || v === 'fondos') requestAnimationFrame(() => universe.setInsets(362, v === 'mapa' ? 280 : 540));
    if (v === 'territorio') mapa.show();
    if (v === 'espacio') { panel.close(); espacio(subEspacio); }
    if (v === 'campos') { panel.close(); espacio(subCampos); }

    if (v === 'lic' && !explorer.iniciado) { explorer.iniciado = true; explorer.open({}); }
    if (v === 'sub' && !subv.iniciado) { subv.iniciado = true; subv.open({}); }
    if (v === 'intel') panel.close();
  }
  // «Mi espacio» (seguimiento de licitaciones, subvenciones y mercados, clientes y CRM) y «Campos semánticos» (servicios y familias)
  const SEG = { lic: 'seg-lic', sub: 'seg-sub', mercado: 'seg-mer', servicio: 'seg-mer' };
  function espacio(sub, id) {
    if (sub === 'seguimiento') sub = 'seg-lic'; // enlaces antiguos
    const sec = sub === 'servicios' || sub === 'familias' ? 'campos' : 'espacio';
    if (sec === 'campos') subCampos = sub; else subEspacio = sub;
    if (vista === sec) setHash({ v: sec, s: sub });
    const raiz = $('#v-' + sec);
    raiz.querySelectorAll('.subnav [data-sub]').forEach((b) => b.classList.toggle('on', b.dataset.sub === sub));
    raiz.querySelectorAll('.subview').forEach((d) => (d.hidden = d.dataset.sub !== sub));
    if (sub === 'seg-lic') vCartera.pinta();
    if (sub === 'seg-sub') vSegSub.pinta();
    if (sub === 'seg-mer') vSegMer.pinta();
    if (sub === 'clientes') { if (id) { vClientes.sel = id; vClientes.form = null; } vClientes.pinta(); }
    if (sub === 'servicios') { if (id) vServicios.sel = id; vServicios.pinta(); }
    if (sub === 'familias') { if (id) vFamilias.sel = id; vFamilias.pinta(); }
    if (sub === 'crm') { if (id) vCRM.sel = id; vCRM.pinta(); }
  }
  document.querySelectorAll('.subnav').forEach((n) => n.addEventListener('click', (e) => {
    const s = e.target.closest('[data-sub]')?.dataset.sub;
    if (s) espacio(s);
  }));
  document.querySelector('#nav').addEventListener('click', (e) => {
    const v = e.target.closest('[data-view]')?.dataset.view;
    if (v) panel.close(); // cambiar de sección desde la barra cierra la ficha abierta
    if (v === 'mercado') return actions.openIntel(intel.tab === 'empresas' ? 'panorama' : intel.tab);
    if (v === 'competencia') return actions.openIntel('empresas');
    if (v === 'espacio') { setView(v); return setHash({ v, s: subEspacio }); }
    if (v === 'campos') { setView(v); return setHash({ v, s: subCampos }); }
    if (v === 'mapa') return ver('u3d', null);
    if (v === 'territorio') return ver('terr', null);
    if (v) { setView(v); setHash({ v }); }
  });

  // ---------------------------------------------------------------- acciones comunes
  const actions = {
    // abre un organismo con su ficha, en la última forma de verlo que eligió el usuario
    selectNode(i, { tree: conArbol = true, modo: m } = {}) {
      if (i < 0) return actions.clear();
      panel.showEntity(i);
      ver(m || (conArbol ? (modo === 'terr' && !g.geo[i] && !g.ca[i] ? 'dep' : modo) : 'u3d'), { t: 'nodo', i });
    },
    showTree(i) { if (i != null && i >= 0) ver('dep', { t: 'nodo', i }); },
    verComo(m, i) { ver(m, { t: 'nodo', i }); },
    // conjunto de organismos (resultados de un buscador, entes de un territorio…) en la forma pedida
    verConjunto(idxs, q, m = 'dep', extra = {}) { if (idxs.length) ver(m, { t: 'set', q, base: idxs, ...extra }); },
    closeTree() { document.body.classList.remove('arbol', 'tema'); refrescaVisor(); },
    async showTender(id, org) {
      const [t] = await sql(`SELECT * FROM lic WHERE id = ${lit(id)} LIMIT 1`);
      if (!t) return;
      panel.showTender(t, org);
    },
    showTed(n, org) { panel.showTed(n, org ?? -1); },
    showConvocatoria(n, org) { panel.showConvocatoria(n, org ?? -1); },
    showFlow(fid) {
      const F = flujos.find((f) => f.id === fid);
      if (!F) return;
      setView('fondos');
      document.querySelectorAll('.fcard').forEach((c) => c.classList.toggle('on', c.dataset.f === fid));
      universe.selected = -1;
      flows.show(F);
      panel.showFlow(F);
      universe.goHome();
      setHash({ f: fid });
    },
    // cascada del dinero de una convocatoria concreta (datos BDNS en directo)
    async flujoConvocatoria(numConv, org = -1) {
      setView('fondos');
      document.querySelectorAll('.fcard').forEach((c) => c.classList.remove('on'));
      panel.cargando(`Consultando la convocatoria ${numConv} y sus concesiones en BDNS…`);
      try {
        const c = await bdns.convocatoria(numConv);
        if (org < 0 && c.organo) {
          const o = c.organo;
          org = bdnsMap[`${o.nivel1}|${o.nivel2}|${o.nivel3}`] ?? bdnsMap[`${o.nivel1}|${o.nivel2}|${o.nivel2}`] ?? -1;
        }
        if (org < 0) return panel.aviso('No se ha podido situar el órgano convocante en el mapa del sector público.');
        const conc = await bdns.concesiones({ numeroConvocatoria: numConv, pageSize: 1000 })
          .then((r) => ({ n: r.totalElements, items: r.content || [], suma: (r.content || []).reduce((s, x) => s + (x.importe || 0), 0), completo: (r.content || []).length >= r.totalElements }))
          .catch(() => null);
        const F = flujoConvocatoria(g, flujos, c, org, conc);
        universe.selected = -1;
        flows.show(F);
        universe.goHome();
        panel.showFlujoConvocatoria(c, org, conc, F);
        setHash({ conv: numConv });
      } catch (e) {
        panel.aviso(`BDNS no responde ahora (${esc(e.message)}).`);
      }
    },
    openExplorer(opts) { setView('lic'); setHash({ v: 'lic' }); explorer.iniciado = true; explorer.open(opts); },
    async openSubvenciones(opts = {}) {
      setView('sub');
      setHash({ v: 'sub' });
      subv.iniciado = true;
      if (opts.org != null) {
        const d = await detail(g.ids[opts.org]);
        if (d.bdns) return subv.open({ organos: d.bdns, organoNombre: g.names[opts.org] });
        if (d.nif) return subv.open({ nif: d.nif });
      }
      subv.open(opts);
    },
    buscarEntidad(nombre) { return search.entidades(nombre, 1)[0] ?? -1; },
    openEspacio(sub, id) { setView(sub === 'servicios' || sub === 'familias' ? 'campos' : 'espacio'); espacio(SEG[sub] || sub, id); },
    openIntel(tab, opts) { setView('intel'); intel.abrir(tab, opts); },
    // la vista de inteligencia avisa de cada cambio de pestaña para el historial del navegador
    onIntelTab(tab, empresa) { setHash(tab === 'empresas' ? { v: 'competencia', e: empresa } : { v: 'mercado', t: tab }); },
    // búsqueda por competencias
    contarTema(q) { return tema.buscar(q).length; },
    showTema(q, m = 'dep') {
      panel.close();
      ver(m, { t: 'set', tema: true, q, base: tema.buscar(q) });
    },
    cerrarTema() { actions.clear(); },
    // los filtros de la búsqueda por competencias acotan lo que se ve en el universo y en el mapa
    resaltaUniverso(idxs) { if (ctx?.t === 'set') ctx.idxs = idxs; refrescaVisor(); },
    ficha(i) { panel.showEntity(i); },
    hover: (i, e) => hover(i, e),
    verEnMapa(i) { ver('terr', { t: 'nodo', i }); },
    fichaEnMapa(i) { panel.showEntity(i); },
    ancestros(i) { return universe.ancestors(i); },
    descendientes(i) { return universe.descendants(i, 5000); },
    enviarCRM(i) { setView('espacio'); espacio('crm'); vCRM.enviar(i); },
    clear() {
      flows.clear();
      panel.close();
      ver(vista === 'territorio' ? 'terr' : 'u3d', null);
    },
    onPanelClose() {},
  };

  // ---------------------------------------------------------------- componentes
  const hover = (i, e) => {
    if (i < 0 || !e) return (tip.style.display = 'none');
    const adm = g.admins[g.admin[i]];
    tip.innerHTML = `<div class="k" style="color:${ADMIN_STYLE[adm]?.color}">${esc(ADMIN_STYLE[adm]?.label || adm)}</div>
      <div class="n">${esc(g.names[i])}</div>${chipsRol(i) ? `<div class="roles">${chipsRol(i)}</div>` : ''}
      <div class="m">${g.lic_n[i] ? `${num(g.lic_n[i])} licitaciones · ${eur(g.lic_imp[i])}` : ''}${g.sub_n[i] ? ` · ${g.sub_n[i]} convocatorias` : ''}${g.desc[i] ? ` · ${num(g.desc[i])} dependientes` : ''}</div>`;
    tip.style.display = 'block';
    tip.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 14}px)`;
  };
  universe = new Universe($('#stage'), g, {
    onSelect: (i) => (i >= 0 ? (vista === 'fondos' ? panel.showEntity(i) : actions.selectNode(i)) : null),
    onHover: hover,
  });
  universe.setInsets(362, 280);
  flows = new Flows(universe, { onLicitador: (i, F) => actions.openExplorer({ org: i, fondo: { MRR: 'PRTR', FEMPA: 'FEMP' }[F.id] || F.id, estados: [], cpv: [] }) });
  panel = new Panel($('#panel'), { graph: g, meta, flujos, actions });
  tree = new DepTree($('#tree'), g, { onSelect: (i) => actions.selectNode(i), onHover: hover });
  tema = new Tema($('#temasvg'), $('#temaside'), { graph: g, meta, actions });
  search = new Search($('#omni'), { graph: g, flujos, meta, bdnsMap, actions });
  search.bindChips();
  explorer = new Explorer($('#explorer'), { graph: g, meta, universe, actions });
  subv = new Subvenciones($('#subv'), { graph: g, bdnsMap, actions });
  vCartera = new VistaCartera($('#seglic'), { graph: g, actions, explorer, subv, tipo: 'lic' });
  vSegSub = new VistaCartera($('#segsub'), { graph: g, actions, explorer, subv, tipo: 'sub' });
  vSegMer = new VistaCartera($('#segmer'), { graph: g, actions, explorer, subv, tipo: 'mercado' });
  vServicios = new MisServicios($('#servicios'), { graph: g, bdnsMap, actions });
  vFamilias = new MisServicios($('#familias'), { graph: g, bdnsMap, actions, modo: 'familia' });
  vCRM = new VistaCRM($('#crm'), { graph: g, meta, actions });
  vClientes = new VistaClientes($('#clientes'), { graph: g, bdnsMap, actions, cartera: vCartera });
  const cuentas = () => {
    const mias = cartera.busquedas().filter((b) => !b.cliente);
    $('#nseglic').textContent = mias.filter((b) => b.fuente === 'lic').length + cartera.lista().filter((x) => VistaCartera.orgEn(g, x, 'lic')).length || '';
    $('#nsegsub').textContent = mias.filter((b) => b.fuente === 'sub').length + cartera.lista().filter((x) => VistaCartera.orgEn(g, x, 'sub')).length || '';
    $('#nsegmer').textContent = mias.filter((b) => b.fuente === 'mercado' || b.fuente === 'servicio').length || '';
    $('#ncrm').textContent = crm.lista().length || '';
    $('#ncli').textContent = clientes.lista().length || '';
  };
  cuentas();
  cartera.onCambio(cuentas);
  crm.onCambio(cuentas);
  clientes.onCambio(cuentas);
  // avisos: novedades en las búsquedas guardadas y organismos seguidos
  document.addEventListener('atlas:novedades', (e) => ($('#nespacio').textContent = e.detail || ''));
  // «Lo nuevo desde tu última visita»: se comprueba en segundo plano al arrancar (y tras ↻, que recarga todo desde cero);
  // cuando termina, el botón ↻ muestra el número de novedades y al pulsarlo abre la ventana ya cargada
  const visita = registraVisita();
  const forzar = sessionStorage.getItem('atlas.refrescar') === '1';
  sessionStorage.removeItem('atlas.refrescar');
  const btnRef = $('#btnRefrescar');
  setTimeout(async () => {
    await revisaNovedades({ vCartera, actions, ...visita, boton: btnRef, forzar }).catch((e) => console.warn(e));
    vCartera.comprobar();
  }, 1500);
  btnRef.addEventListener('click', () => (hayPendientes() ? abreNovedades({ actions, boton: btnRef }) : recargar()));
  mapa = new SpainMap($('#map'), { graph: g, meta, actions });
  intel = new Inteligencia($('#intel'), { graph: g, meta, actions });

  // barra del mapa de dependencias
  $('#treebar').addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'tree-fit') tree.fit(tree.bounds?.find((d) => d.data.sel));

  });

  // leyenda del universo
  const present = new Set(g.admin.map((a) => g.admins[a]));
  $('#legend').innerHTML = `<div class="lt">Universo del sector público</div>` +
    Object.entries(ADMIN_STYLE).filter(([k]) => present.has(k) && k !== 'ES').map(([k, v]) =>
      `<button class="li" data-adm="${k}"><span class="dot" style="background:${v.color}"></span>${v.label}</button>`).join('') +
    `<label class="tg"><input type="checkbox" id="onlyLic"> Solo órganos que licitan</label>
     <label class="tg">CCAA <select id="caSel"><option value="">Todas</option>${Object.entries(meta.ccaa).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
     <div class="lt2">Tamaño: importe licitado en su rama. Color apagado: sin actividad registrada. Pulsa un punto o busca un organismo para ver su mapa de dependencias.</div>`;
  $('#legend').addEventListener('click', (e) => {
    const b = e.target.closest('[data-adm]');
    if (!b) return;
    const on = b.classList.toggle('on');
    $('#legend').querySelectorAll('[data-adm]').forEach((x) => x !== b && x.classList.remove('on'));
    universe.setFilter({ admin: on ? b.dataset.adm : null });
  });
  $('#onlyLic').addEventListener('change', (e) => universe.setFilter({ soloLicitadores: e.target.checked }));
  $('#caSel').addEventListener('change', (e) => universe.setFilter({ ca: e.target.value || null }));

  // ---------------------------------------------------------------- columna «En directo»
  live($('#live'), { g, search, actions });
  // ---------------------------------------------------------------- vista de fondos
  const guia = new GuiaFondos($('#fondos'), { panel, flujos, actions });
  guia.pinta();

  // ---------------------------------------------------------------- pie: procedencia de los datos
  const c = meta.cobertura || {};
  const ms = c.placsp_meses || [];
  $('#status').innerHTML = `<span class="src vivo"><span class="live-dot"></span>En directo: BDNS · TED · BOE</span>
    <span class="src">Sincronizado ${fecha((c.sincronizado || meta.generado || '').slice(0, 10))}: DIR3 · PLACSP ${ms.length ? `${ms[0].slice(4)}/${ms[0].slice(2, 4)}–${ms.at(-1).slice(4)}/${ms.at(-1).slice(2, 4)}` : ''}${c.feed_vivo ? ' + feed diario' : ''}</span>
    <span>${num(g.ids.length)} organismos · ${num(meta.licitaciones)} licitaciones sincronizadas</span>
    <button class="btn mini" id="btnEstado" style="margin-left:auto">Estado de las fuentes</button>`;
  $('#btnEstado').onclick = () => abreEstado(meta);

  $('#home').addEventListener('click', (e) => { e.preventDefault(); flows.clear(); panel.close(); ver('u3d', null); });
  // barra común de visualización
  $('#visor').addEventListener('click', (e) => {
    const b = e.target.closest('[data-m]');
    if (!b || b.disabled) return;
    const m = b.dataset.m;
    if (m === 'atras') return history.back();
    if (m === 'quitar') return actions.clear();
    if (m === 'dep' && !ctx) return;
    ver(m, ctx);
  });
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const modal = document.querySelector('.modal-bg, .guia-bg');
    if (modal) return modal.remove();
    const est = document.querySelector('#estado.on');
    if (est) return est.classList.remove('on');
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return document.activeElement.blur();
    if (panel.isOpen) return panel.close();
    if (document.body.classList.contains('tema') && tema.sal()) return;
    if (ctx && (vista === 'mapa' || vista === 'territorio')) return actions.clear();
    if (vista === 'mapa') actions.clear();
  });
  // atajos: «/» buscador (ya existe) · «?» guía rápida · Alt+← atrás en el panel
  window.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
    if (e.key === '?') abreGuia();
    if (e.key === 'Backspace' && panel.isOpen && panel.pila.length > 1) { e.preventDefault(); panel.atras(); }
  });
  $('#btnGuia')?.addEventListener('click', () => abreGuia());
  if (!localStorage.getItem('atlas.guia.vista')) setTimeout(() => abreGuia(), 1200);
  window.addEventListener('resize', () => { if (document.body.classList.contains('arbol')) tree.fit(tree.bounds?.find((d) => d.data.sel)); });

  // ---------------------------------------------------------------- enlaces compartibles
  let restaurando = false;
  function setHash(o) {
    if (restaurando) return;
    const h = Object.entries(o).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    const nuevo = h ? '#' + h : location.pathname + location.search;
    if (('#' + location.hash.slice(1)) === (h ? '#' + h : '#')) return;
    history.pushState(null, '', nuevo);
  }
  function ruta(espera = 0) {
    const h = new URLSearchParams(location.hash.slice(1));
    restaurando = true;
    const fin = () => { restaurando = false; };
    try {
      const v = h.get('v');
      if (h.get('n') && g.index.has(h.get('n'))) { const i = g.index.get(h.get('n')); setTimeout(() => { restaurando = true; actions.selectNode(i, { modo: h.get('m') || 'dep' }); fin(); }, espera); return; }
      if (h.get('terr')) { setTimeout(() => { restaurando = true; actions.verConjunto(mapa.nodosDe(h.get('terr')), h.get('tn') || h.get('terr'), h.get('m') || 'terr', { terr: h.get('terr') }); fin(); }, espera); return; }
      if (h.get('f')) { setTimeout(() => { restaurando = true; actions.showFlow(h.get('f')); fin(); }, espera); return; }
      if (h.get('conv')) { setTimeout(() => { restaurando = true; actions.flujoConvocatoria(h.get('conv')); fin(); }, espera); return; }
      if (h.get('tema')) { setTimeout(() => { restaurando = true; actions.showTema(h.get('tema'), h.get('m') || 'dep'); fin(); }, espera); return; }
      panel.close();
      ctx = null;
      actions.closeTree();
      if (v === 'mercado' || v === 'intel') actions.openIntel(h.get('t') || 'panorama');
      else if (v === 'competencia') actions.openIntel('empresas', h.get('e') ? { empresa: { clave: h.get('e'), nombre: h.get('e') } } : { volver: true });
      else if (v === 'espacio') { setView('espacio'); espacio(h.get('s') || subEspacio); }
      else if (v === 'campos') { setView('campos'); espacio(h.get('s') || subCampos); }
      else if (v === 'territorio') { setView('territorio'); mapa.marcaConjunto(null); }
      else if (v) setView(v);
      else { setView('mapa'); universe.select(-1); flows.clear(); universe.goHome(); }
      refrescaVisor();
      if (h.get('q')) search.setQuery(h.get('q'));
    } finally { if (!espera) fin(); else setTimeout(fin, espera + 50); }
  }
  window.addEventListener('popstate', () => ruta(0));
  setView('mapa');
  ruta(300);

  $('#loader').classList.add('done');
  window.atlas = { g, universe, actions, search, explorer, flows, tree, subv, panel }; // depuración
}

// Columna de novedades: todo consultado en directo al abrir
async function live(el, { g, actions }) {
  el.innerHTML = `<div class="colh"><div class="kicker"><span class="live-dot"></span>En directo</div><h3>Novedades de hoy en el sector público</h3>
    <p>Consultadas ahora mismo en las fuentes oficiales.</p></div>
    <div class="launch">
      <button data-go="lic"><b>Buscar licitaciones</b><span>filtros, CPV y familias</span></button>
      <button data-go="mercado"><b>Panorama del mercado</b><span>cifras, lecturas y mapas</span></button>
      <button data-go="competencia"><b>Investigar empresas</b><span>quién gana y con qué baja</span></button>
      <button data-go="familias"><b>Mis familias de keywords</b><span>EDIL, PSTD, Agenda Urbana…</span></button>
    </div>
    <div class="feed">
      <h4>Licitaciones · Diario Oficial UE <span class="src vivo">TED</span></h4><div class="f-ted"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>
      <h4>Convocatorias de ayudas <span class="src vivo">BDNS</span></h4><div class="f-bdns"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>
      <h4>Nombramientos y ceses <span class="src">BOE</span></h4><div class="f-boe"></div>
    </div>`;
  const hoyISO = new Date().toISOString().slice(0, 10);
  el.querySelector('.launch').onclick = (e) => {
    const b = e.target.closest('[data-go]')?.dataset.go;
    if (b === 'lic') actions.openExplorer({});
    if (b === 'mercado') actions.openIntel('panorama');
    if (b === 'competencia') actions.openIntel('empresas');
    if (b === 'familias') actions.openEspacio('familias');
  };
  tedRecientes({ limit: 6, dias: 3 }).then((r) => {
    el.querySelector('.f-ted').innerHTML = r.notices.map((n) => {
      const d = diasHasta(n.plazo);
      return `<a class="fitem" data-ted="${esc(n.id)}"><div class="t">${esc(n.titulo)}</div><div class="s"><span>${esc(n.comprador.slice(0, 48))}</span>${n.importe ? `<b>${eur(n.importe)}</b>` : ''}${d >= 0 ? `<span class="plazo">cierra en ${d} d</span>` : ''}</div></a>`;
    }).join('') || '<div class="empty">Sin anuncios en los últimos 3 días.</div>';
    const cache = new Map(r.notices.map((n) => [n.id, n]));
    el.querySelector('.f-ted').addEventListener('click', (e) => { const a = e.target.closest('[data-ted]'); if (a) { const n = cache.get(a.dataset.ted); actions.showTed(n, actions.buscarEntidad(n.comprador)); } });
  }).catch((e) => (el.querySelector('.f-ted').innerHTML = `<div class="note">TED no responde ahora (${esc(e.message)}).</div>`));
  bdns.convocatorias({ pageSize: 6 }).then((r) => {
    el.querySelector('.f-bdns').innerHTML = (r.content || []).map((c) =>
      `<a class="fitem" data-conv="${c.numeroConvocatoria}"><div class="t">${esc(c.descripcion)}</div><div class="s"><span>${esc(titulo(c.nivel3 || c.nivel2).slice(0, 50))}</span><span>${fecha(c.fechaRecepcion)}</span>${c.mrr ? '<span class="b mrr">MRR</span>' : ''}</div></a>`).join('');
    el.querySelector('.f-bdns').addEventListener('click', (e) => { const a = e.target.closest('[data-conv]'); if (a) actions.showConvocatoria(a.dataset.conv, -1); });
  }).catch((e) => (el.querySelector('.f-bdns').innerHTML = `<div class="note">BDNS no responde ahora (${esc(e.message)}).</div>`));
  fetch(new URL('data/cargos.json', document.baseURI)).then((r) => r.json()).then((cs) => {
    el.querySelector('.f-boe').innerHTML = cs.slice(0, 6).map((c) =>
      `<a class="fitem" data-node="${c.node}"><div class="t"><span class="ct ${c.tipo}">${c.tipo === 'cese' ? 'Cese' : 'Nombr.'}</span> ${esc(c.persona)} — ${esc(c.cargo)}</div><div class="s"><span>${esc(g.names[c.node].slice(0, 50))}</span><span>${fecha(c.fecha)}</span></div></a>`).join('') +
      `<div class="hint small">BOE sección II.A, últimos 120 días (actualización diaria).</div>`;
    el.querySelector('.f-boe').addEventListener('click', (e) => { const a = e.target.closest('[data-node]'); if (a) actions.selectNode(+a.dataset.node); });
  }).catch(() => {});
  void hoyISO;
}

boot().catch((e) => {
  console.error(e);
  $('#loader .msg').innerHTML = `No se pudieron cargar los datos.<br><small>${esc(e.message)}</small><br><small>¿Has ejecutado <code>npm run data</code>?</small>`;
});
