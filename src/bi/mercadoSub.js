// Análisis del mercado de SUBVENCIONES (BDNS en directo) con los mismos campos semánticos y criterios comunes que el de
// licitaciones: organismo financiador, tipo de administración, comunidad, provincia, importe, fondos UE y periodo.
// La BDNS no admite OR de frases: se consulta un término por petición (los más específicos del primer campo), los demás
// campos y criterios se comprueban aquí y el detalle oficial de cada convocatoria aporta presupuesto, regiones y fondos.
import { bdns } from '../data/provider.js';
import { esc, num, fecha, normalize, estadoConv, titulo, descargarCSV } from '../util.js';
import { activos, cumpleCampos, consultaPrimerGrupo } from '../servicios/campos.js';
import { fondoDeConvocatoria } from '../subvenciones/flujo.js';
import { fmt } from './graficos.js';

// NUTS2 de la BDNS → código de comunidad autónoma (el mismo que usan las licitaciones)
export const NUTS_CA = { ES61: '01', ES24: '02', ES12: '03', ES53: '04', ES70: '05', ES13: '06', ES41: '07', ES42: '08', ES51: '09', ES52: '10', ES43: '11', ES11: '12', ES30: '13', ES62: '14', ES22: '15', ES21: '16', ES23: '17', ES63: '18', ES64: '19' };
const ADM = { AGE: 'C', CCAA: 'A', EELL: 'L', OTROS: 'O' };
const NIVEL = { ESTADO: 'AGE', AUTONOMICA: 'CCAA', LOCAL: 'EELL', OTROS: 'OTROS' };
export const ORIGEN = { UE: ['Fondos europeos', '#1b4f9c'], AGE: ['Estado', '#b8892a'], CCAA: ['Autonómico', '#0e8a7f'], EELL: ['Local', '#7a4fd0'], UNIV: ['Universidades', '#b8407f'], OTROS: ['Otros entes', '#8a97ad'] };
const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MAX = 220;

const dmy = (d) => d.toISOString().slice(0, 10).split('-').reverse().join('/');
const dias = (a, b) => (a && b ? (Date.parse(b) - Date.parse(a)) / 864e5 : null);
const mediana = (xs) => { const v = xs.filter((x) => x != null && !isNaN(x)).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
const pc = (x) => (x == null || isNaN(x) ? '—' : `${Math.round(x * 100)} %`);
export const pagadorSub = (x) => (x.nivel1 === 'LOCAL' ? x.nivel3 || x.nivel2 : x.nivel2 || x.nivel3) || '—';

// Convocatorias del mercado con su detalle. onProg(vistas, total) para la barra de progreso.
export async function convocatoriasMercado(S, { onProg = () => {}, vivo = () => true } = {}) {
  if (!activos(S.campos).length) return { items: [], terminos: [] };
  const { esp, resto: otros, excl: exL } = await consultaPrimerGrupo(S.campos, 8);
  const lider = { excl: exL };
  const per = S.periodo === 'cob' || S.periodo === 'todo' || !S.periodo ? 730 : +S.periodo;
  const base = { descripcionTipoBusqueda: 1, pageSize: 120, page: 0, fechaDesde: dmy(new Date(Date.now() - per * 864e5)),
    tipoAdministracion: ADM[S.admin] || undefined, mrr: S.fondo === 'PRTR' ? 'true' : undefined };
  const oblig = normalize(S.texto || '').split(/[\s,]+/).filter((w) => w.length > 2);
  const excl = String(S.excluir || '').split(/[,;]/).map((x) => normalize(x).trim()).filter((x) => x.length > 2);
  const orgT = normalize(S.pagador || '').trim();
  const vistos = new Map();
  for (const t of esp) {
    const r = await bdns.convocatorias({ ...base, descripcion: t }).catch(() => ({ content: [] }));
    if (!vivo()) return null;
    for (const x of r.content || []) {
      if (vistos.has(x.numeroConvocatoria)) continue;
      const d = normalize(x.descripcion || '');
      if (lider.excl.some((e) => d.includes(e)) || !cumpleCampos(otros, x.descripcion)) continue;
      if (oblig.some((w) => !d.includes(w)) || excl.some((w) => d.includes(w))) continue;
      if (orgT && !normalize(`${x.nivel2} ${x.nivel3}`).includes(orgT)) continue;
      if (S.competitiva !== false && /nominativ/i.test(x.descripcion)) continue;
      vistos.set(x.numeroConvocatoria, { x, t });
    }
  }
  const lista = [...vistos.values()].sort((a, b) => b.x.fechaRecepcion.localeCompare(a.x.fechaRecepcion)).slice(0, MAX);
  let hechas = 0;
  onProg(0, lista.length);
  const dets = await Promise.all(lista.map((it) => bdns.detalle(it.x.numeroConvocatoria, { prioridad: 'alta' })
    .then((c) => { hechas++; if (hechas % 10 === 0) onProg(hechas, lista.length); return { ...it, c }; }).catch(() => null)));
  if (!vivo()) return null;
  const items = dets.filter(Boolean).filter(({ c }) => {
    if (S.competitiva !== false && /^Concesi[oó]n directa/i.test(c.tipoConvocatoria || '')) return false;
    const p = c.presupuestoTotal || 0;
    if (S.min && p < +S.min) return false;
    if (S.max && p > +S.max) return false;
    const cods = (c.regiones || []).map((r) => r.descripcion.split(' - ')[0].trim());
    if (S.ca && !cods.some((k) => NUTS_CA[k.slice(0, 4)] === S.ca)) return false;
    if (S.provNuts?.length && !cods.some((k) => S.provNuts.includes(k.slice(0, 5)))) return false;
    const f = fondoDeConvocatoria(c);
    if (S.fondo === 'UE' && !f) return false;
    if (S.fondo && S.fondo !== 'UE' && f !== { PRTR: 'MRR' }[S.fondo] && f !== S.fondo) return false;
    return true;
  });
  return { items, terminos: esp, revisadas: vistos.size };
}

// Pinta el análisis en box. Devuelve un resumen para el modo «ambos».
export async function analizaSub(box, S, { g, a, meta, vivo = () => true }) {
  box.innerHTML = '<div class="note info sprog">Buscando convocatorias en la BDNS…</div>';
  const R = await convocatoriasMercado(S, {
    vivo,
    onProg: (h, n) => { const p = box.querySelector('.sprog'); if (p) p.innerHTML = `Leyendo en directo el detalle oficial de ${num(n)} convocatorias: ${num(h)}…<div class="pbar"><i style="width:${n ? (100 * h) / n : 3}%"></i></div>`; },
  });
  if (!R || !vivo()) return null;
  const it = R.items;
  if (!it.length) { box.innerHTML = '<div class="bi-vacio">Ninguna convocatoria encaja con estos campos y criterios.</div>'; return { n: 0, imp: 0, ue: 0 }; }
  const P = (x) => x.c.presupuestoTotal || 0;
  const tot = it.reduce((s, x) => s + P(x), 0);
  const hoy = new Date().toISOString().slice(0, 10);
  const est = it.map((x) => estadoConv(x.c));
  const abiertas = it.filter((x, k) => est[k].abierta === true || est[k].proxima);
  const fon = it.map((x) => fondoDeConvocatoria(x.c));
  const impUE = it.reduce((s, x, k) => s + (fon[k] ? P(x) : 0), 0);
  // agregados
  const agrupa = (clave) => {
    const m = new Map();
    it.forEach((x, k) => { for (const c of [].concat(clave(x, k))) { if (!c) continue; const v = m.get(c) || { k: c, n: 0, imp: 0 }; v.n++; v.imp += P(x); m.set(c, v); } });
    return [...m.values()].sort((p, q) => q.imp - p.imp || q.n - p.n);
  };
  const ori = agrupa((x, k) => (fon[k] ? 'UE' : NIVEL[x.c.organo?.nivel1 || x.x.nivel1] || 'OTROS'));
  const pag = agrupa((x) => titulo(pagadorSub(x.x)));
  const cas = agrupa((x) => {
    const cods = (x.c.regiones || []).map((r) => r.descripcion.split(' - ')[0].trim());
    const cs = [...new Set(cods.map((c) => (c === 'ES' ? 'ES' : NUTS_CA[c.slice(0, 4)])).filter(Boolean))];
    return cs.length ? cs[0] : null;
  });
  const ben = agrupa((x) => (x.c.tiposBeneficiarios || []).map((b) => titulo(b.descripcion.replace(/\s+QUE\s.*$/i, '').trim())));
  const finl = agrupa((x) => x.c.descripcionFinalidad || null);
  const fondos = agrupa((x, k) => fon[k]);
  // lectura táctica
  const cr3 = pag.slice(0, 3).reduce((s, x) => s + x.imp, 0) / (tot || 1);
  const recurr = pag.filter((x) => x.n >= 2);
  const meses = new Map();
  it.forEach((x) => { const m = +x.x.fechaRecepcion.slice(5, 7); meses.set(m, (meses.get(m) || 0) + 1); });
  const ms = [...meses.entries()].sort((p, q) => q[1] - p[1]);
  const plazo = mediana(it.map((x) => dias(x.c.fechaInicioSolicitud, x.c.fechaFinSolicitud)));
  const ticket = mediana(it.map(P).filter((p) => p > 0));
  const ultMes = it.filter((x) => x.x.fechaRecepcion >= new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10)).length;

  const barras = (filas, et, color, attr = () => '') => {
    const max = Math.max(1, ...filas.map((x) => x.imp || 0));
    return filas.slice(0, 10).map((x) => `<div class="bar" ${attr(x)} title="${esc(et(x))}: ${fmt(x.imp, 'eur')} · ${num(x.n)} convocatorias"><span class="bl">${esc(et(x))}</span><span class="bt"><i style="width:${(100 * (x.imp || 0)) / max}%;background:${color}"></i></span><span class="bv">${fmt(x.imp, 'eur')} · ${num(x.n)}</span></div>`).join('') || '<div class="bi-vacio">Sin datos.</div>';
  };
  const k = (v, l, ayuda) => `<div class="bi-kpi"><b>${v}</b><span>${l}</span>${ayuda ? `<span class="bi-q" title="${esc(ayuda)}">?</span>` : ''}</div>`;
  const c = (cls, tit, v, txt, ayuda) => `<div class="bi-tc ${cls}"><span>${tit}</span><b>${v}</b><i>${txt}</i><span class="bi-q" title="${esc(ayuda)}">?</span></div>`;
  const totO = ori.reduce((s, x) => s + x.imp, 0) || 1;
  const ordenO = Object.keys(ORIGEN);
  ori.sort((p, q) => ordenO.indexOf(p.k) - ordenO.indexOf(q.k));
  const per = S.periodo === 'cob' || S.periodo === 'todo' || !S.periodo ? 'últimos 2 años' : `últimos ${S.periodo} días`;
  box.innerHTML = `<div class="note info">BDNS en directo · ${per} · ${num(it.length)} convocatorias${S.competitiva !== false ? ' de concurrencia (sin nominativas ni concesiones directas)' : ''} · búsqueda con ${R.terminos.map((t) => `<b>${esc(t)}</b>`).join(', ')}${it.length >= MAX ? `. Se analizan las ${MAX} más recientes; afina con más campos o criterios.` : '.'}</div>
    <div class="bi-kpis">
      ${k(num(it.length), 'Convocatorias')}
      ${k(fmt(tot, 'eur'), 'Presupuesto convocado', 'Suma del presupuesto total declarado en cada convocatoria (detalle oficial BDNS).')}
      ${k(num(abiertas.length), 'Abiertas o próximas ahora', 'Fecha fin de solicitudes no vencida, abierta según la BDNS o con apertura anunciada.')}
      ${k(pc(impUE / (tot || 1)), 'Con fondos europeos (importe)', 'Parte del presupuesto en convocatorias que declaran MRR, FEDER, FSE+, FEADER o FEMPA.')}
      ${k(fmt(ticket, 'eur'), 'Presupuesto mediano')}
      ${k(num(pag.length), 'Organismos convocantes')}
    </div>
    <div class="bi-sec">Lectura táctica <span class="bi-q" title="Indicadores para decidir dónde y cuándo buscar financiación. Verde: oportunidad; ámbar: a vigilar; rojo: dificultad.">?</span></div>
    <div class="bi-tact">
      ${c(abiertas.length ? 'alto' : 'bajo', 'Ventana abierta', num(abiertas.length), abiertas.length ? `Convocatorias en plazo o a punto de abrir (${fmt(abiertas.reduce((s, x) => s + P(x), 0), 'eur')}).` : 'Nada abierto ahora: prepara para la próxima convocatoria.', 'Convocatorias con plazo de solicitud abierto o próximo según el detalle oficial.')}
      ${c(cr3 > 0.6 ? 'medio' : 'alto', 'Concentración de financiadores', `${pc(cr3)} en 3 organismos`, cr3 > 0.6 ? 'Pocos organismos concentran el dinero: síguelos de cerca.' : 'Financiación repartida entre muchos organismos.', 'Parte del presupuesto que convocan los 3 organismos con más importe.')}
      ${c(recurr.length ? 'alto' : '', 'Convocantes recurrentes', `${num(recurr.length)} de ${num(pag.length)}`, recurr.length ? `Repiten convocatoria: ${recurr.slice(0, 3).map((x) => esc(x.k)).join(', ')}…` : 'Ningún organismo repite en el periodo.', 'Organismos con dos o más convocatorias en el periodo: es probable que vuelvan a convocar.')}
      ${c('', 'Cuándo se convoca', ms.length ? MES[ms[0][0] - 1] : '—', ms.length > 1 ? `Después, ${MES[ms[1][0] - 1]}.` : '', 'Mes con más convocatorias registradas en el periodo analizado.')}
      ${c(plazo != null && plazo < 20 ? 'bajo' : 'medio', 'Plazo de solicitud', plazo != null ? `${Math.round(plazo)} días` : '—', plazo != null && plazo < 20 ? 'Plazos cortos: ten la documentación preparada.' : 'Mediana entre apertura y cierre de solicitudes.', 'Mediana de días entre el inicio y el fin del plazo de solicitud (cuando la convocatoria los fija).')}
      ${c(fondos.length ? 'alto' : '', 'Fondos europeos', fondos.length ? esc(fondos[0].k) : '—', fondos.length ? fondos.slice(0, 3).map((x) => `${esc(x.k)} ${fmt(x.imp, 'eur')}`).join(' · ') : 'Sin fondos europeos declarados.', 'Fondo europeo declarado en cada convocatoria (MRR, FEDER, FSE+, FEADER, FEMPA).')}
      ${c('', 'Actividad reciente', num(ultMes), 'Convocatorias registradas en los últimos 90 días.', 'Número de convocatorias del mercado registradas en los últimos 90 días.')}
    </div>
    <div class="bi-grid2">
      <div class="bi-card"><div class="bi-ch"><span class="bi-tt">Origen del dinero <span class="bi-q" title="«Fondos europeos» si la convocatoria declara MRR, FEDER, FSE+, FEADER o FEMPA; si no, el nivel de la administración que convoca.">?</span></span></div><div class="bi-cb">
        <div class="xorig" style="height:14px">${ori.map((x) => `<i style="flex:${x.imp / totO};background:${ORIGEN[x.k][1]}"></i>`).join('')}</div>${barras(ori, (x) => `${ORIGEN[x.k][0]} (${Math.round((100 * x.imp) / totO)} %)`, '#1b4f9c')}</div></div>
      <div class="bi-card"><div class="bi-ch"><span class="bi-tt">Quién paga: organismo financiador <span class="bi-q" title="Administración que convoca: el ministerio o la comunidad autónoma; en el ámbito local, el ayuntamiento o la diputación.">?</span></span></div><div class="bi-cb">${barras(pag, (x) => x.k, '#b8892a')}</div></div>
      <div class="bi-card"><div class="bi-ch"><span class="bi-tt">Por comunidad autónoma <span class="bi-q" title="Ámbito territorial de la convocatoria (primera región declarada). «Nacional» si es para toda España.">?</span></span></div><div class="bi-cb">${barras(cas, (x) => (x.k === 'ES' ? 'Nacional' : meta.ccaa[x.k] || x.k), '#0e8a7f')}</div></div>
      <div class="bi-card"><div class="bi-ch"><span class="bi-tt">Quién puede pedirlas</span></div><div class="bi-cb">${barras(ben, (x) => x.k, '#7a4fd0')}</div></div>
      <div class="bi-card"><div class="bi-ch"><span class="bi-tt">Finalidad</span></div><div class="bi-cb">${barras(finl, (x) => x.k, '#b8407f')}</div></div>
      <div class="bi-card"><div class="bi-ch"><span class="bi-tt">Abiertas o próximas</span><button class="btn mini" data-csvsub style="margin-left:auto">CSV convocatorias</button></div><div class="bi-cb">${abiertas.sort((p, q) => (p.c.fechaFinSolicitud || '9').localeCompare(q.c.fechaFinSolicitud || '9')).slice(0, 25).map((x) => `<div class="trow" data-conv="${esc(x.x.numeroConvocatoria)}"><div class="tt">${esc(x.x.descripcion)}</div><div class="tm"><span>${esc(titulo(pagadorSub(x.x)))}</span>${P(x) ? `<b>${fmt(P(x), 'eur')}</b>` : ''}<span class="plazo">${x.c.fechaFinSolicitud ? `hasta ${fecha(x.c.fechaFinSolicitud)}` : esc(estadoConv(x.c).txt || '')}</span></div></div>`).join('') || '<div class="bi-vacio">Ninguna abierta ahora.</div>'}</div></div>
    </div>`;
  box.onclick = (e) => {
    if (e.target.closest('[data-csvsub]')) return descargarCSV(`subvenciones_mercado_${hoy}.csv`, it.map((x) => ({ convocatoria: x.x.numeroConvocatoria, titulo: x.x.descripcion, organismo: pagadorSub(x.x), organo: x.x.nivel3, registrada: x.x.fechaRecepcion, presupuesto: P(x), fondo: fondoDeConvocatoria(x.c) || '', fin_solicitudes: x.c.fechaFinSolicitud || '', finalidad: x.c.descripcionFinalidad || '', enlace: bdns.urlConvocatoria(x.x.numeroConvocatoria) })));
    const r = e.target.closest('[data-conv]');
    if (r) a.showConvocatoria(r.dataset.conv, -1);
  };
  void g;
  return { n: it.length, imp: tot, ue: impUE, ori, cas };
}
