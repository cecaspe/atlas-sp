// Modelo compartido de «Mis servicios»: almacenamiento y traducción del mapa semántico a filtros de búsqueda.
import { lit } from '../data/provider.js';
import { normalize } from '../util.js';

const CLAVE = 'atlas.servicios.v1';
const STOP = new Set('a al de del la las el los y e en para por con sin o u un una unos unas su sus'.split(' '));
export const clave = (t) => normalize(t).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w)).join(' ');
export const frase = (t) => normalize(t).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

const escuchas = new Set();
const almacen = (clave) => ({
  lista: () => { try { return JSON.parse(localStorage.getItem(clave)) || []; } catch { return []; } },
  guarda: (l) => { localStorage.setItem(clave, JSON.stringify(l)); escuchas.forEach((f) => f(l)); },
  onCambio: (f) => escuchas.add(f),
});
// «Familias de keywords»: mismos campos que un servicio (incl, propios, cpv, plantilla) más exclusiones (excl)
export const familias = { ...almacen('atlas.familias.v1') };
familias.get = (id) => familias.lista().find((s) => s.id === id);
export const servicios = { ...almacen(CLAVE) };
// get busca en servicios y en familias: cualquiera de los dos sirve como filtro en todos los buscadores
servicios.get = (id) => servicios.lista().find((s) => s.id === id) || familias.get(id);

// <option> agrupadas para los selectores «Mi servicio / familia»
export function opcionesPerfiles(sel, vacio = 'Ninguno') {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const op = (x) => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''}>${esc(x.nombre)}</option>`;
  const s = servicios.lista(), f = familias.lista();
  return `<option value="">${esc(vacio)}</option>` + (s.length ? `<optgroup label="Mis servicios">${s.map(op).join('')}</optgroup>` : '') + (f.length ? `<optgroup label="Familias de keywords">${f.map(op).join('')}</optgroup>` : '');
}
// ¿El texto contiene alguna exclusión de la familia?
export const excluido = (s, texto) => (s?.excl || []).some((t) => normalize(texto).includes(frase(t)));

export const terminos = (s) => [...new Set((s?.incl || []).map(frase))].filter(Boolean);

// Condición SQL de un término sobre una columna de texto normalizado: las siglas cortas, como palabra completa
export function condTermino(t, col = 'strip_accents(lower(titulo))') {
  return t.length <= 4
    ? `regexp_matches(${col}, ${lit('(^|[^a-z0-9])' + t.replace(/[^a-z0-9 ]/g, '') + '([^a-z0-9]|$)')})`
    : `${col} LIKE ${lit('%' + t + '%')}`;
}
export const condCpv = (cpv) => (cpv?.length ? `len(list_filter(cpv, x -> ${cpv.map((c) => `starts_with(x, ${lit(String(c).replace(/0+$/, '').padEnd(2, '0'))})`).join(' OR ')})) > 0` : 'false');

// Condición SQL (DuckDB) de un servicio o familia: basta con que aparezca UNO de sus términos (son alternativas).
// Los CPV no filtran (solo se usan en la búsqueda ampliada por CPV): cond = términos; condConCpv = términos o CPV.
// score: 2 por término encontrado + 3 si encaja el CPV (para ordenar).
export function sqlServicio(s, col = 'strip_accents(lower(titulo))') {
  const conds = terminos(s).map((t) => condTermino(t, col));
  const cpvCond = condCpv(s?.cpv || []);
  const excl = (s?.excl || []).map(frase).filter(Boolean).map((t) => `${col} LIKE ${lit('%' + t + '%')}`);
  const no = excl.length ? ` AND NOT (${excl.join(' OR ')})` : '';
  return {
    cond: `((${conds.join(' OR ') || 'false'})${no})`,
    condConCpv: `((${conds.join(' OR ') || 'false'} OR ${cpvCond})${no})`,
    score: `((${conds.map((c) => `CASE WHEN ${c} THEN 1 ELSE 0 END`).join(' + ') || '0'}) * 2 + CASE WHEN ${cpvCond} THEN 3 ELSE 0 END)`,
    cpvCond,
  };
}

// Nombre oficial de un código o prefijo CPV («79411» → «Servicios generales de consultoría en gestión»)
export function nombreCpv(nombres, c) {
  if (!nombres || !c) return '';
  const k = String(c).replace(/\D/g, '');
  const n = nombres[k.padEnd(8, '0')] || nombres[Object.keys(nombres).find((x) => x.startsWith(k)) || ''] || '';
  return n.replace(/\.$/, '');
}

// Términos más específicos (menos frecuentes en los datos) para APIs que no admiten muchas palabras (BDNS, TED)
export function especificos(s, sem, n = 6) {
  return terminos(s).filter((t) => t.length > 3)
    .sort((a, b) => (sem?.terminos?.[clave(a)]?.df || 99999) - (sem?.terminos?.[clave(b)]?.df || 99999))
    .slice(0, n);
}

let SEM = null;
export const semantica = () => (SEM ??= fetch(new URL('data/semantica.json', document.baseURI)).then((r) => r.json()));
