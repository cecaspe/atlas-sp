// Utilidades de formato y paleta compartidas.

export const ADMIN_STYLE = {
  ES:     { color: '#0f2742', label: 'Sector público' },
  AGE:    { color: '#c08412', label: 'Administración General del Estado' },
  CCAA:   { color: '#0e8a7f', label: 'Comunidades autónomas' },
  EELL:   { color: '#2f6fd6', label: 'Administración local' },
  UNIV:   { color: '#7a4fd0', label: 'Universidades' },
  INST:   { color: '#c2413a', label: 'Órganos constitucionales' },
  UE:     { color: '#1f3f99', label: 'Unión Europea' },
  OTROS:  { color: '#b8407f', label: 'Otros convocantes (BDNS)' },
  PLACSP: { color: '#6b7c93', label: 'Órganos de contratación sin DIR3' },
};

export const FONDO_COLOR = {
  MRR: '#17825a', FEDER: '#2f6fd6', 'FSE+': '#d06a12', FEADER: '#5f8f1c', FEMPA: '#0f8aa8',
  HORIZONTE: '#7a4fd0', CEF: '#c2413a', LIFE: '#2e9d5b', IAT: '#b8892a', CONV: '#b8407f',
};

// Estado del plazo de solicitud de una convocatoria BDNS, sin suponer nada que el dato no diga
export function estadoConv(c) {
  const hoy = new Date().toISOString().slice(0, 10);
  const ini = c.fechaInicioSolicitud, fin = c.fechaFinSolicitud;
  if (fin && fin < hoy) return { cls: '', txt: 'Cerrada', abierta: false };
  if (ini && ini > hoy) return { cls: 'est-PRE', txt: `Abre el ${fecha(ini)}`, abierta: false, proxima: true };
  // BDNS a veces mantiene «abierta» una convocatoria antigua sin fecha de fin: se avisa en lugar de afirmarlo
  if (c.abierto && !fin && c.fechaRecepcion && c.fechaRecepcion < new Date(Date.now() - 730 * 864e5).toISOString().slice(0, 10))
    return { cls: 'est-EV', txt: 'Abierta según BDNS · revisar', abierta: true, nota: `BDNS la marca como abierta, pero no tiene fecha de fin y se registró el ${fecha(c.fechaRecepcion)}. Compruebe las bases.` };
  if (c.abierto || (fin && fin >= hoy)) {
    const d = fin ? diasHasta(fin) : null;
    return { cls: 'est-abierta', txt: d != null ? `Abierta · ${d} d` : 'Abierta', abierta: true };
  }
  // concesión directa sin plazo (subvención nominativa a un beneficiario concreto): no es una oportunidad para terceros
  const txt = `${c.textInicio || ''} ${c.textFin || ''}`;
  if (!fin && (/sin plazo/i.test(txt) || /^Concesión directa/i.test(c.tipoConvocatoria || '') && !c.abierto))
    return { cls: '', txt: 'Concesión directa', abierta: false, nota: 'Subvención directa a un beneficiario determinado: no admite solicitudes de terceros.' };
  if (!fin && (c.textFin || c.textInicio)) return { cls: 'est-EV', txt: 'Plazo según bases', abierta: null, nota: c.textFin || c.textInicio };
  return { cls: '', txt: 'Sin plazo abierto', abierta: false };
}

// Descarga un CSV (separador «;», compatible con Excel en español)
export function descargarCSV(nombre, filas) {
  if (!filas.length) return;
  const cols = Object.keys(filas[0]);
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const txt = '﻿' + [cols.join(';'), ...filas.map((f) => cols.map((c) => q(f[c])).join(';'))].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' }));
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// Etiqueta de procedencia y frescura de un dato
export function fuente(nombre, { vivo = false, fecha: f = null, aviso = false } = {}) {
  if (vivo) return `<span class="src vivo"><span class="live-dot"></span>En directo · ${nombre}</span>`;
  if (aviso) return `<span class="src aviso">${nombre}</span>`;
  return `<span class="src">${nombre}${f ? ' · ' + f : ''}</span>`;
}

const nf0 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

export function eur(v, compact = true) {
  if (v == null || isNaN(v)) return '—';
  if (!compact) return nf0.format(v) + ' €';
  const a = Math.abs(v);
  if (a >= 1e9) return nf1.format(v / 1e9) + ' mil M€';
  if (a >= 1e6) return nf1.format(v / 1e6) + ' M€';
  if (a >= 1e3) return nf0.format(v / 1e3) + ' k€';
  return nf0.format(v) + ' €';
}
export const num = (v) => (v == null ? '—' : nf0.format(v));

export function fecha(s) {
  if (!s) return '—';
  const d = new Date(s.length === 10 ? s + 'T00:00:00' : s);
  if (isNaN(d)) return s;
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function diasHasta(s) {
  if (!s) return null;
  const d = new Date(String(s).slice(0, 10) + 'T23:59:59');
  if (isNaN(d)) return null;
  return Math.ceil((d - new Date()) / 86400000);
}

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function normalize(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

export function debounce(fn, ms) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

export function el(tag, attrs = {}, html = '') {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  if (html) e.innerHTML = html;
  return e;
}

// Título tipo "Ministerio De Hacienda" para textos que vienen en mayúsculas (BDNS)
export function titulo(s) {
  if (!s) return '';
  if (s !== s.toUpperCase()) return s;
  const menores = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'e', 'en', 'para', 'por', 'a', 'al']);
  return s
    .toLowerCase()
    .split(/(\s+)/)
    .map((w, i) => (i > 0 && menores.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join('');
}

// Avisos breves de confirmación (abajo a la derecha). Los avisos con la misma clave se agrupan:
// añadir 30 organismos al CRM de golpe produce un solo aviso «30 organismos añadidos».
const avisos = new Map();
export function toast(clave, texto, { ir, irTexto } = {}) {
  let box = document.querySelector('#toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
  let a = avisos.get(clave);
  if (a) { a.n++; clearTimeout(a.t); } else { a = { n: 1, el: document.createElement('div') }; a.el.className = 'toast'; box.appendChild(a.el); avisos.set(clave, a); }
  a.el.innerHTML = `<span>${typeof texto === 'function' ? texto(a.n) : texto}</span>${ir ? `<button>${irTexto || 'Ver'}</button>` : ''}`;
  if (ir) a.el.querySelector('button').onclick = () => { ir(); cierra(); };
  const cierra = () => { a.el.classList.add('fuera'); setTimeout(() => a.el.remove(), 300); avisos.delete(clave); };
  a.t = setTimeout(cierra, 4200);
}
