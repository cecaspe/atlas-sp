// Ficha de oportunidad de una convocatoria para enviar a un cliente: una página con los datos clave (BDNS en directo),
// quién puede pedirla, el encaje con el cliente, documentación habitual (orientativa) y notas editables del consultor.
// Se abre como documento aparte: «Imprimir / Guardar PDF» o «Descargar Word». Lleva la marca de la consultora.
import { bdns } from '../data/provider.js';
import { esc, eur, fecha, titulo, estadoConv } from '../util.js';
import { corto } from '../subvenciones/subv.js';
import { fondoDeConvocatoria } from '../subvenciones/flujo.js';

const KM = 'atlas.marca';
export const marca = {
  get: () => { try { return JSON.parse(localStorage.getItem(KM)) || {}; } catch { return {}; } },
  set: (m) => localStorage.setItem(KM, JSON.stringify(m)),
};

// documentación que suelen pedir las bases (orientativa; se confirma siempre en las bases y la convocatoria)
function documentacion(c, cli) {
  const empresa = !cli || ['autonomo', 'micro', 'pequena', 'mediana', 'grande'].includes(cli.tipo);
  const mrr = fondoDeConvocatoria(c) === 'MRR';
  const minimis = /minimis/i.test(c.reglamento?.descripcion || '');
  return [
    `Solicitud por la sede electrónica del órgano convocante${c.sedeElectronica ? ` (<a href="${esc(c.sedeElectronica)}">${esc(c.sedeElectronica)}</a>)` : ''}.`,
    'Acreditación de la identidad y de la representación (NIF, escrituras o estatutos y poderes del firmante).',
    'Certificados de estar al corriente con la Agencia Tributaria y la Seguridad Social, o autorización para que el órgano los consulte.',
    'Declaración responsable de no estar en ninguna de las prohibiciones del art. 13 de la Ley General de Subvenciones.',
    'Memoria técnica del proyecto o actividad y presupuesto detallado.',
    'Declaración de otras ayudas pedidas o recibidas para el mismo fin' + (minimis ? ' y de las ayudas de minimis de los tres últimos años.' : '.'),
    'Certificado de titularidad de la cuenta bancaria.',
    ...(empresa ? ['Declaración del tamaño de la empresa (pyme o gran empresa) cuando se exija.'] : []),
    ...(mrr ? ['Al ser Plan de Recuperación: declaración de ausencia de conflicto de intereses (DACI), compromiso de cumplir el principio de no causar un perjuicio significativo (DNSH) y de cesión de datos (Orden HFP/1030/2021).'] : []),
  ];
}

export async function fichaOportunidad(num, { cliente = null, encaje = null } = {}) {
  // la ventana se abre en el clic (si no, el navegador la bloquea) y se rellena al llegar los datos
  const w = window.open('', '_blank');
  if (!w) return alert('El navegador ha bloqueado la ventana: permite las ventanas emergentes de ATLAS.');
  w.document.write('<p style="font:14px system-ui;padding:30px">Preparando la ficha con los datos oficiales de la BDNS…</p>');
  let c;
  try { c = await bdns.convocatoria(num); } catch (e) { w.document.body.innerHTML = `<p style="font:14px system-ui;padding:30px">BDNS no responde ahora (${esc(e.message)}). Inténtalo de nuevo en unos segundos.</p>`; return; }
  if (cliente && !encaje) {
    try { encaje = await (await import('../clientes/clientes.js')).encajeDe(cliente, c); } catch { /* sin encaje */ }
    if (encaje && !encaje.ok) encaje = { motivos: [], avisos: [`Según su perfil no encaja: ${encaje.descarte}`] };
  }
  const m = marca.get();
  const e = estadoConv(c);
  const fondo = fondoDeConvocatoria(c);
  const org = [c.organo?.nivel1, c.organo?.nivel2, c.organo?.nivel3].filter(Boolean).map(titulo).filter((v, i, a) => a.indexOf(v) === i).join(' › ');
  const lista = (l, max = 12) => (l.length > max ? `${l.slice(0, max).map(esc).join(', ')} y ${l.length - max} más` : l.map(esc).join(', ')) || '—';
  const fila = (k, v) => (v ? `<tr><th>${k}</th><td>${v}</td></tr>` : '');
  const hoyTxt = fecha(new Date().toISOString().slice(0, 10));
  const color = m.color || '#1b4f9c';
  const cuerpo = `<div id="doc">
  <header><div><div class="marca">${esc(m.nombre || 'Ficha de oportunidad')}</div>${m.lema ? `<div class="lema">${esc(m.lema)}</div>` : ''}</div>
    <div class="fecha">Ficha de oportunidad · ${hoyTxt}${cliente ? `<br>Preparada para <b>${esc(cliente.nombre)}</b>` : ''}</div></header>
  <div class="kick">${esc(org)}</div>
  <h1>${esc(c.descripcion)}</h1>
  <div class="estado ${e.abierta ? 'ab' : ''}">${esc(e.txt)}${c.fechaFinSolicitud ? ` · fin de solicitudes ${fecha(c.fechaFinSolicitud)}` : ''}</div>
  <h2>Datos clave</h2>
  <table>${fila('Presupuesto total', eur(c.presupuestoTotal))}
    ${fila('Plazo de solicitud', esc([c.fechaInicioSolicitud ? `desde ${fecha(c.fechaInicioSolicitud)}` : c.textInicio, c.fechaFinSolicitud ? `hasta ${fecha(c.fechaFinSolicitud)}` : c.textFin].filter(Boolean).join(' · ')))}
    ${fila('Tipo de ayuda', esc((c.instrumentos || []).map((i) => corto(i.descripcion)).join(', ')))}
    ${fila('Procedimiento', esc(c.tipoConvocatoria || ''))}
    ${fila('Finalidad', esc(c.descripcionFinalidad || ''))}
    ${fila('Financiación europea', fondo ? esc(fondo === 'MRR' ? 'Plan de Recuperación (MRR · NextGenerationEU)' : fondo) : '')}
    ${fila('Régimen de ayudas', esc(c.reglamento?.descripcion || ''))}
    ${fila('Código BDNS', `${esc(c.codigoBDNS)} · <a href="${bdns.urlConvocatoria(c.codigoBDNS)}">ver en infosubvenciones.es</a>`)}</table>
  <h2>Quién puede pedirla</h2>
  <table>${fila('Beneficiarios', lista((c.tiposBeneficiarios || []).map((b) => corto(b.descripcion))))}
    ${fila('Ámbito territorial', lista((c.regiones || []).map((r) => titulo(r.descripcion.replace(/^[A-Z0-9]+ - /, '')))))}
    ${fila('Sectores', (c.sectores || []).length > 15 ? `${c.sectores.length} sectores de actividad` : lista((c.sectores || []).map((s) => s.descripcion)))}</table>
  ${encaje ? `<h2>Encaje con ${esc(cliente?.nombre || 'el cliente')}</h2><ul class="enc">${(encaje.motivos || []).map((x) => `<li class="ok">✓ ${esc(x)}</li>`).join('')}${(encaje.avisos || []).map((x) => `<li class="av">⚠ ${esc(x)}</li>`).join('')}</ul>` : ''}
  <h2>Documentación habitual <small>(orientativa: confírmala en las bases y la convocatoria)</small></h2>
  <ul class="doc">${documentacion(c, cliente).map((d) => `<li>☐ ${d}</li>`).join('')}</ul>
  <h2>Documentos oficiales</h2>
  <ul class="ofi">${c.urlBasesReguladoras ? `<li>Bases reguladoras: <a href="${esc(c.urlBasesReguladoras)}">${esc(c.descripcionBasesReguladoras || c.urlBasesReguladoras)}</a></li>` : c.descripcionBasesReguladoras ? `<li>Bases reguladoras: ${esc(c.descripcionBasesReguladoras)}</li>` : ''}
    ${(c.documentos || []).slice(0, 8).map((d) => `<li>${esc(d.descripcion || d.nombreFic)} · ${fecha(d.datPublicacion)}</li>`).join('')}
    <li>Convocatoria, extracto y documentos: <a href="${bdns.urlConvocatoria(c.codigoBDNS)}">${bdns.urlConvocatoria(c.codigoBDNS)}</a></li></ul>
  <h2>Valoración y próximos pasos</h2>
  <div class="notas" contenteditable="true">Escribe aquí tu valoración para el cliente (encaje, importe que podría pedir, calendario y qué necesitas de él).</div>
  <footer>Datos de la Base de Datos Nacional de Subvenciones (BDNS), consultados el ${hoyTxt}. Información orientativa: prevalecen las bases reguladoras y la convocatoria publicadas en el diario oficial.${m.nombre ? `<br><b>${esc(m.nombre)}</b>${[m.web, m.correo, m.tel].filter(Boolean).length ? ' · ' + [m.web, m.correo, m.tel].filter(Boolean).map(esc).join(' · ') : ''}` : ''}</footer>
</div>`;
  const css = `body{margin:0;background:#eef1f6;font:13px/1.55 'Segoe UI',system-ui,sans-serif;color:#0f2742}
#bar{position:sticky;top:0;background:#0f2742;color:#fff;padding:10px 20px;display:flex;gap:10px;align-items:center;z-index:2}
#bar button{border:0;border-radius:8px;padding:7px 14px;font:600 13px inherit;cursor:pointer}#bar .p{background:#fff;color:#0f2742}#bar .s{background:#33507a;color:#fff}#bar span{margin-left:auto;font-size:12px;opacity:.8}
#doc{max-width:780px;margin:24px auto;background:#fff;padding:40px 48px;box-shadow:0 6px 24px rgba(15,39,66,.1)}
header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid ${color};padding-bottom:12px;margin-bottom:18px}
.marca{font:700 20px Georgia,serif;color:${color}}.lema{font-size:12px;color:#44587a}.fecha{text-align:right;font-size:12px;color:#44587a}
.kick{font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#7d8ca6}h1{font:600 21px/1.3 Georgia,serif;margin:6px 0 10px}
.estado{display:inline-block;background:#eef1f6;border-radius:6px;padding:4px 10px;font-weight:600;font-size:12px}.estado.ab{background:#e4f5ed;color:#17825a}
h2{font:600 15px Georgia,serif;color:${color};margin:22px 0 8px;border-bottom:1px solid #e3e8f0;padding-bottom:4px}h2 small{font:400 11px 'Segoe UI',sans-serif;color:#7d8ca6}
table{width:100%;border-collapse:collapse}th{text-align:left;width:32%;font-weight:600;color:#44587a;vertical-align:top;padding:5px 10px 5px 0}td{padding:5px 0;vertical-align:top}tr+tr th,tr+tr td{border-top:1px solid #f0f3f8}
ul{margin:0;padding-left:0;list-style:none}li{padding:3px 0}.enc .ok{color:#17825a;font-weight:600}.enc .av{color:#b86200}
.notas{border:1px dashed #cfd8e5;border-radius:8px;padding:12px;min-height:80px;background:#fbfcfe}
footer{margin-top:26px;border-top:1px solid #e3e8f0;padding-top:10px;font-size:11px;color:#7d8ca6}a{color:${color}}
@media print{body{background:#fff}#bar{display:none}#doc{box-shadow:none;margin:0;max-width:none;padding:0 6mm}.notas{border:0;padding:0;background:none}@page{margin:16mm}}`;
  const nombreArchivo = `oportunidad_${c.codigoBDNS}${cliente ? '_' + cliente.nombre.replace(/[^\p{L}\p{N}]+/gu, '_') : ''}`;
  w.document.open();
  w.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${esc(nombreArchivo)}</title><style>${css}</style></head><body>
<div id="bar"><button class="p" onclick="print()">Imprimir / Guardar PDF</button><button class="s" id="word">Descargar Word</button><span>Puedes editar el apartado «Valoración y próximos pasos» antes de imprimir.</span></div>
${cuerpo}
<script>
document.getElementById('word').onclick = function () {
  var html = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><style>' + document.querySelector('style').textContent.replace(/@media print[\\s\\S]*$/, '') + '</style></head><body>' + document.getElementById('doc').outerHTML + '</body></html>';
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\\ufeff', html], { type: 'application/msword' }));
  a.download = ${JSON.stringify(nombreArchivo)} + '.doc';
  a.click();
};
</script></body></html>`);
  w.document.close();
}

// elegir para qué cliente es la ficha (o ninguno)
export function eligeClienteFicha(boton, lista, onElegir) {
  document.querySelector('.climenu')?.remove();
  const mnu = document.createElement('div');
  mnu.className = 'climenu';
  mnu.innerHTML = `<div class="hint small">Ficha de oportunidad para:</div>${lista.map((c) => `<button data-c="${c.id}"><b>${esc(c.nombre)}</b></button>`).join('')}<button data-c="" class="nuevo">Sin cliente concreto</button>`;
  document.body.appendChild(mnu);
  const r = boton.getBoundingClientRect();
  mnu.style.top = `${Math.min(innerHeight - 200, r.bottom + 6)}px`;
  mnu.style.left = `${Math.max(8, Math.min(innerWidth - 300, r.left))}px`;
  const fuera = (e) => { if (!mnu.contains(e.target)) { mnu.remove(); document.removeEventListener('mousedown', fuera); } };
  setTimeout(() => document.addEventListener('mousedown', fuera));
  mnu.onclick = (e) => {
    const b = e.target.closest('[data-c]');
    if (!b) return;
    mnu.remove();
    document.removeEventListener('mousedown', fuera);
    onElegir(lista.find((c) => c.id === b.dataset.c) || null);
  };
}
