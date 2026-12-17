// Variantes de la misma palabra para los campos semánticos (sin IA): género, número y derivadas próximas
// (turismo → turismos, turista, turistas, turístico, turística, turísticos, turísticas…).
// Se agrupan por una raíz morfológica sencilla del español y solo se proponen palabras que existen de verdad
// en los títulos de las licitaciones de la base (y en el vocabulario del modelo de sustituibles).
import { sql, lit } from '../data/provider.js';
import { normalize } from '../util.js';

// 1) flexión: plural y género → forma base
function base(w) {
  if (w.length > 6 && /(c|s)iones$/.test(w)) w = w.slice(0, -5) + 'ion';
  else if (w.length > 4 && w.endsWith('ces')) w = w.slice(0, -3) + 'z';
  else if (w.length > 5 && /or(es|as|a)$/.test(w)) w = w.replace(/or(es|as|a)$/, 'or');
  else if (w.length >= 5 && /[lrndj]es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 4 && /[aeiou]s$/.test(w)) w = w.slice(0, -1);
  if (w.length > 4 && /[oae]$/.test(w)) w = w.slice(0, -1);
  return w;
}
// 2) derivación próxima (sufijos seguros: no se usan -al, -idad, -cion… porque juntan palabras distintas)
const DERIV = [['ibilidad', 4], ['izacion', 4], ['izador', 4], ['izad', 4], ['izar', 4], ['amient', 4], ['imient', 4], ['istic', 3], ['ism', 3], ['ist', 3], ['ibl', 4]];
// sufijos que permiten emparejar con la palabra sin derivar (digital ↔ digitalización, asesor ↔ asesoramiento);
// -ismo/-ista/-ístico solo emparejan entre sí (turismo ↔ turista ↔ turístico, pero no social ↔ socialista)
const PUENTE = new Set(['ibilidad', 'izacion', 'izador', 'izad', 'izar', 'amient', 'imient', 'ibl']);
function analiza(w) {
  const b = base(normalize(w));
  for (const [s, min] of DERIV) if (b.endsWith(s) && b.length - s.length >= min) return { r: b.slice(0, -s.length), suf: s };
  return { r: b, suf: '' };
}
export const raiz = (w) => analiza(w).r;
// misma familia: misma raíz y, si solo una de las dos es derivada, un sufijo «puente» y una raíz larga (poco ambigua)
const GRUPO = { ibilidad: 1, ibl: 1, izacion: 2, izador: 2, izad: 2, izar: 2, amient: 3, imient: 3, istic: 4, ism: 4, ist: 4 };
function familia(a, b) {
  if (a.r !== b.r) return false;
  if (a.suf && b.suf) return GRUPO[a.suf] === GRUPO[b.suf]; // sostenibilidad ↔ sostenible, pero no ↔ sostenimiento
  if (!a.suf && !b.suf) return true;
  return PUENTE.has(a.suf || b.suf) && a.r.length >= 6;
}
const claveFrase = (t) => normalize(t).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean).map(raiz).join(' ');

// Variantes de un término: palabras (o expresiones del mismo largo) con la misma raíz, ordenadas por frecuencia
const CACHE = new Map();
export async function derivadas(t, { sus = null, max = 12 } = {}) {
  const f = normalize(t).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!f) return [];
  if (CACHE.has(f)) return CACHE.get(f);
  const palabras = f.split(' ');
  const k = claveFrase(f);
  const cuenta = new Map();
  if (palabras.length === 1) {
    const A = analiza(f), r = A.r;
    if (r.length >= 3) {
      // palabras reales de los títulos que empiezan por la raíz, con sus tildes («turístico», no «turistico»):
      // de cada palabra se queda la grafía más usada
      const AC = { a: '[aá]', e: '[eé]', i: '[ií]', o: '[oó]', u: '[uúü]', n: '[nñ]' };
      const re = '(^|[^a-z0-9áéíóúüñ])(' + [...r].map((c) => AC[c] || c).join('') + '[a-záéíóúüñ]*)';
      const filas = await sql(`SELECT w, count(*)::INT n FROM (
          SELECT unnest(regexp_extract_all(lower(titulo), ${lit(re)}, 2)) w FROM lic
          WHERE strip_accents(lower(titulo)) LIKE ${lit('%' + r + '%')}) GROUP BY w`).catch(() => []);
      const forma = new Map(), total = new Map();
      for (const x of filas) {
        const nw = normalize(x.w);
        if (nw.length < 4 || !familia(A, analiza(nw))) continue;
        total.set(nw, (total.get(nw) || 0) + x.n);
        if (!forma.has(nw) || forma.get(nw)[1] < x.n) forma.set(nw, [x.w, x.n]);
      }
      for (const [nw, [w]] of forma) cuenta.set(w, total.get(nw));
    }
  }
  // frases: la misma expresión en plural o en singular («agenda urbana» ↔ «agendas urbanas»), si aparece en los títulos
  if (palabras.length > 1) {
    const pl = (w) => (w.length < 3 || /s$/.test(w) ? w : /z$/.test(w) ? w.slice(0, -1) + 'ces' : /cion$/.test(w) ? w.slice(0, -4) + 'ciones' : /[aeiou]$/.test(w) ? w + 's' : w + 'es');
    const sg = (w) => (/ciones$/.test(w) ? w.slice(0, -6) + 'cion' : /ces$/.test(w) ? w.slice(0, -3) + 'z' : /[lrndj]es$/.test(w) && w.length >= 5 ? w.slice(0, -2) : /[aeiou]s$/.test(w) ? w.slice(0, -1) : w);
    const orig = t.toLowerCase().replace(/\s+/g, ' ').trim().split(' '); // con tildes, para mostrarlo bien
    const vs = orig.length === palabras.length ? [...new Set([orig.map(pl).join(' '), orig.map(sg).join(' ')])].filter((v) => normalize(v) !== f) : [];
    for (const v of vs) {
      const [x] = await sql(`SELECT count(*)::INT n FROM lic WHERE strip_accents(lower(titulo)) LIKE ${lit('%' + normalize(v) + '%')}`).catch(() => [{ n: 0 }]);
      if (x?.n) cuenta.set(v, x.n);
    }
  }
  // expresiones del modelo de sustituibles con la misma raíz palabra a palabra (sirve también para frases)
  for (let i = 0; sus && i < sus.t.length; i++) {
    const e = normalize(sus.t[i]).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    if (e.split(' ').length === palabras.length && claveFrase(e) === k && e.split(' ').every((w, j) => familia(analiza(w), analiza(palabras[j])))
      && ![...cuenta.keys()].some((w) => normalize(w) === e)) cuenta.set(sus.t[i].toLowerCase(), sus.df?.[i] || 1);
  }
  for (const w of [...cuenta.keys()]) if (normalize(w).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim() === f) cuenta.delete(w);
  const res = [...cuenta.entries()].filter(([w, n]) => n >= 2 || palabras.length > 1).sort((a, b) => b[1] - a[1]).slice(0, max).map(([w]) => w);
  CACHE.set(f, res);
  return res;
}
