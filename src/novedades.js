// «Lo nuevo desde tu última visita»: al abrir ATLAS (o al pulsar ↻ en la cabecera) se comprueba EN SEGUNDO PLANO todo lo
// que sigues —tus búsquedas, tus organismos y, por cada cliente, su perfil y sus búsquedas—. Mientras tanto el botón ↻ gira;
// al terminar muestra un aviso con el número de novedades y, al pulsarlo, la ventana con todo ya cargado.
// La última visita se guarda por días: los datos de BDNS y de la Plataforma de Contratación se fechan por día.
import { esc, num, eur, fecha, toast } from './util.js';
import { cartera } from './cartera/cartera.js';
import { clientes, novedadesCliente } from './clientes/clientes.js';

const K = 'atlas.visitas';
const hoy = () => new Date().toISOString().slice(0, 10);

// registra la visita de hoy y devuelve desde cuándo hay que buscar novedades
export function registraVisita() {
  let v = {};
  try { v = JSON.parse(localStorage.getItem(K)) || {}; } catch { /* nada */ }
  const h = hoy();
  if (v.ultima && v.ultima < h) v.anterior = v.ultima;
  v.ultima = h;
  localStorage.setItem(K, JSON.stringify(v));
  // primera vez (o solo visitas de hoy): se muestran los últimos 7 días
  return v.anterior ? { desde: v.anterior, primera: false } : { desde: new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10), primera: true };
}

// lo que sigues, agrupado: «Para ti» y un grupo por cliente
function grupos({ vCartera, actions, desde }) {
  const g = [];
  const mias = cartera.busquedas().filter((b) => !b.cliente), orgs = cartera.lista();
  if (mias.length || orgs.length) g.push({ titulo: 'Para ti', items: [
    ...mias.map((b) => ({ id: b.id, n: b.nombre, tipo: { lic: 'Licitaciones', sub: 'Subvenciones', mercado: 'Mercado', servicio: 'Servicio' }[b.fuente], f: () => vCartera.novedadesBusqueda(b, desde), abrir: () => actions.openEspacio(b.fuente) })),
    ...orgs.map((x) => ({ id: x.id, n: x.nombre || x.id, tipo: 'Organismo', f: () => vCartera.novedadesOrganismo(x, desde), abrir: () => actions.openEspacio('seguimiento') })),
  ] });
  for (const c of clientes.lista()) {
    const bus = cartera.busquedas().filter((b) => b.cliente === c.id);
    g.push({ titulo: `Cliente · ${c.nombre}`, items: [
      { id: 'perfil-' + c.id, n: 'Subvenciones que le aplican (perfil)', tipo: 'Perfil', f: () => novedadesCliente(c, desde), abrir: () => actions.openEspacio('clientes', c.id) },
      ...bus.map((b) => ({ id: b.id, n: b.nombre, tipo: b.fuente === 'lic' ? 'Licitaciones' : 'Subvenciones', f: () => vCartera.novedadesBusqueda(b, desde), abrir: () => actions.openEspacio('clientes', c.id) })),
    ] });
  }
  return g;
}

// estado de la última comprobación (la ventana se pinta con esto, sin volver a consultar)
const E = { estado: 'nada', total: 0, grupos: [], desde: '', primera: false, visto: false };

function pintaBoton(btn) {
  if (!btn) return;
  const b = btn.querySelector('.novbadge') || btn.appendChild(Object.assign(document.createElement('i'), { className: 'novbadge' }));
  btn.classList.toggle('girando', E.estado === 'comprobando');
  btn.classList.toggle('connov', E.estado === 'listo' && E.total > 0 && !E.visto);
  b.textContent = E.estado === 'listo' && E.total && !E.visto ? (E.total > 99 ? '99+' : E.total) : '';
  const cuando = E.primera ? 'en los últimos 7 días' : `desde tu última visita (${fecha(E.desde)})`;
  btn.title = E.estado === 'comprobando' ? `Comprobando en segundo plano lo nuevo ${cuando}…`
    : E.estado === 'listo' && E.total && !E.visto ? `${E.total} novedades ${cuando}: pulsa para verlas`
      : E.estado === 'listo' ? `Sin novedades pendientes ${cuando}. Pulsa para recargar todo desde cero`
        : 'Actualizar: vuelve a cargar todo desde cero y comprueba lo nuevo desde tu última visita';
}

// comprobación en segundo plano; no abre nada
export async function revisaNovedades({ vCartera, actions, desde, primera, boton, forzar = false }) {
  Object.assign(E, { estado: 'comprobando', total: 0, desde, primera, visto: false, grupos: grupos({ vCartera, actions, desde }) });
  const todos = E.grupos.flatMap((g) => g.items);
  if (!todos.length) { E.estado = 'listo'; pintaBoton(boton); return E; }
  pintaBoton(boton);
  // de una en una para no saturar la BDNS (las consultas van en su cola con prioridad baja)
  for (const it of todos) {
    try { it.r = await it.f(); E.total += it.r.nuevas || 0; } catch (e) { it.error = e.message; }
  }
  E.estado = 'listo';
  pintaBoton(boton);
  if (E.total) toast('novedades', `${num(E.total)} novedades en lo que sigues`, { ir: () => abreNovedades({ actions, boton }), irTexto: 'Ver' });
  else if (forzar) toast('novedades', 'Todo actualizado: sin novedades en lo que sigues.');
  return E;
}

// ¿el botón debe abrir la ventana (hay novedades sin ver) o recargar?
export const hayPendientes = () => E.estado === 'listo' && E.total > 0 && !E.visto;

// ventana con los resultados ya calculados
export function abreNovedades({ actions, boton }) {
  document.querySelector('.novbg')?.remove();
  E.visto = true;
  pintaBoton(boton);
  const todos = E.grupos.flatMap((g) => g.items);
  const cuando = E.primera ? 'en los últimos 7 días' : `desde tu última visita (${fecha(E.desde)})`;
  const fila = (it) => {
    const r = it.r || {};
    const est = it.error ? `<span class="b" title="${esc(it.error)}">no se pudo comprobar</span>` : !it.r ? '<span class="b">comprobando…</span>'
      : r.nuevas ? `<span class="b mrr">${num(r.nuevas)} nueva${r.nuevas > 1 ? 's' : ''}</span>` : '<span class="b">sin novedades</span>';
    return `<div class="novi ${r.nuevas ? 'con' : ''}"><div class="novt"><span class="tag t-ins">${esc(it.tipo)}</span><b>${esc(it.n)}</b><span class="novn">${est}</span><button class="btn mini" data-abre="${esc(it.id)}">Abrir</button></div>
      <div class="novl">${(r.ultimas || []).slice(0, 3).map((x) => `<div class="cc-i" ${x.conv ? `data-conv="${x.conv}"` : x.lic ? `data-lic="${esc(x.lic)}"` : ''}>${esc(String(x.t).slice(0, 120))}${x.s ? ` <small>${esc(String(x.s).slice(0, 50))}</small>` : ''}${x.imp ? ` <b>${eur(x.imp)}</b>` : ''}</div>`).join('')}</div></div>`;
  };
  // primero lo que tiene novedades
  const orden = (l) => [...l].sort((a, b) => (b.r?.nuevas || 0) - (a.r?.nuevas || 0));
  const dlg = document.createElement('div');
  dlg.className = 'modal-bg novbg';
  dlg.innerHTML = `<div class="modal novmodal"><div class="novhead"><div><div class="kicker"><span class="live-dot"></span>Comprobado en las fuentes oficiales al abrir ATLAS</div>
      <h3>Lo nuevo ${cuando}</h3></div><button class="pclose" data-n="cerrar" title="Cerrar (Esc)">×</button></div>
    ${todos.length ? `<div class="note info">${E.estado === 'comprobando' ? 'Aún comprobando en segundo plano…' : E.total ? `<b>${num(E.total)}</b> novedades en lo que sigues.` : 'Sin novedades en lo que sigues.'}</div>`
      + E.grupos.map((g) => `<section class="novg"><h4>${esc(g.titulo)}</h4>${orden(g.items).map(fila).join('')}</section>`).join('')
      : '<div class="cvacia" style="padding:22px">Todavía no sigues nada. Sigue búsquedas de <b>Licitaciones</b> o <b>Subvenciones</b> (☆ Seguir), organismos desde su ficha, o crea un <b>cliente</b> en Mi espacio: aquí verás lo nuevo cada vez que entres.</div>'}
    <div class="novpie"><span class="srcline" style="padding:0">Subvenciones: BDNS en directo (por fecha de registro). Licitaciones: Plataforma de Contratación sincronizada a diario y TED (por fecha de publicación).</span>
      <button class="btn" data-n="recargar" title="Vuelve a cargar todo desde cero y comprueba otra vez">↻ Recargar desde cero</button></div></div>`;
  document.body.appendChild(dlg);
  const cierra = () => dlg.remove();
  const mapa = new Map(todos.map((it) => [it.id, it]));
  dlg.onclick = (e) => {
    if (e.target === dlg || e.target.closest('[data-n=cerrar]')) return cierra();
    if (e.target.closest('[data-n=recargar]')) return recargar();
    const ab = e.target.closest('[data-abre]');
    if (ab) { cierra(); return mapa.get(ab.dataset.abre)?.abrir(); }
    const cv = e.target.closest('[data-conv]');
    if (cv) { cierra(); return actions.showConvocatoria(cv.dataset.conv, -1); }
    const li = e.target.closest('[data-lic]');
    if (li) { cierra(); return actions.showTender(li.dataset.lic); }
  };
}

// recarga la web como recién abierta; al volver, se comprueban las novedades otra vez
export function recargar() {
  sessionStorage.setItem('atlas.refrescar', '1');
  history.replaceState(null, '', location.pathname + location.search);
  location.reload();
}
