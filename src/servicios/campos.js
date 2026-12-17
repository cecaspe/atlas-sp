// «Campos semánticos» de búsqueda: el mismo sistema en Licitaciones, Subvenciones y Mercado.
// Un campo = un servicio o familia de keywords guardado y/o keywords sueltas. Sus términos son ALTERNATIVAS
// (sustituibles o de interés equivalente): basta con que aparezca uno.
// Los campos se encadenan con un conector:
//   «O bien» → alternativa al campo anterior (forma bloque con él)
//   «Y además» → abre un bloque nuevo que también tiene que cumplirse
// Lectura: los «O» agrupan y los «Y» separan los grupos. A · O bien B · Y además C  ⇒  (A o B) y C.
// Los CPV no filtran: se reservan para la búsqueda ampliada por CPV.
import { servicios, terminos, frase, condTermino, condCpv, nombreCpv, opcionesPerfiles, especificos, semantica } from './modelo.js';
import { loadCpv, lit } from '../data/provider.js';
import { esc, normalize } from '../util.js';

export const AYUDA_CAMPOS = 'Cada campo semántico agrupa términos sustituibles o de interés equivalente: basta con que aparezca UNO en el título. '
  + 'Al añadir otro campo eliges cómo se combina: «Y además» exige también un término de ese campo; «O bien» lo hace alternativa del anterior. '
  + 'Los «O» se agrupan entre sí y los «Y» separan los grupos: A · O bien B · Y además C se lee (A o B) y C. El resumen de arriba muestra la búsqueda. '
  + 'Los códigos CPV no filtran: se usan en la búsqueda ampliada por CPV.';
export const AYUDA_CPV = 'Búsqueda ampliada por CPV: busca las licitaciones cuyo código CPV coincide con los de tus campos semánticos y los que hayas elegido en el buscador. '
  + 'Todas las keywords (de todos los campos y las palabras obligatorias) pasan a ser opcionales: arriba salen las que más coinciden. Sirve para encontrar lo que se titula de otra forma.';

const vacio = (op = 'y') => ({ sv: '', kw: '', op });
const items = (kw) => String(kw || '').split(/[,;]/).map((x) => normalize(x).trim()).filter((x) => x.length > 1);

// Campos a partir del estado (nuevo: s.campos; antiguo: servicio/kw1/servicio2/kw2 o servicio/terminos)
export function normalizaCampos(s = {}) {
  const viejo = [[s.servicio, s.kw1 ?? s.terminos], [s.servicio2, s.kw2]].map(([sv, kw]) => ({ sv: sv || '', kw: kw || '', op: 'y' }));
  const hayViejo = viejo.some((c) => c.sv || c.kw);
  let campos = hayViejo ? [...viejo, ...(s.mas || [])] : (s.campos || []).map((c) => ({ sv: c.sv || '', kw: c.kw || '', op: c.op === 'o' ? 'o' : 'y' }));
  // los campos vacíos sobran (salvo uno para empezar a escribir)
  campos = campos.filter((c, k) => k === 0 || c.sv || c.kw);
  if (!campos.length) campos.push(vacio());
  return campos;
}
// quita los campos antiguos del estado una vez convertidos
export function limpiaViejos(s) { for (const k of ['servicio', 'kw1', 'servicio2', 'kw2', 'terminos', 'mas']) if (k in s) s[k] = k === 'mas' ? [] : ''; }

// términos, exclusiones y CPV de un campo
export function contenido(c) {
  const sv = c?.sv && servicios.get(c.sv);
  return { sv, terms: [...new Set([...(sv ? terminos(sv) : []), ...items(c?.kw)])], excl: (sv?.excl || []).map(frase).filter(Boolean), cpv: sv?.cpv || [] };
}
export const activos = (campos) => (campos || []).map(contenido).filter((x) => x.terms.length);
export const hayCampos = (campos) => activos(campos).length > 0;
export const cpvsCampos = (campos) => [...new Set((campos || []).flatMap((c) => contenido(c).cpv))];
export const terminosCampos = (campos) => [...new Set(activos(campos).flatMap((x) => x.terms))];

// Grupos de la búsqueda: [[{c, k, x}…], …]. Dentro de un grupo, O; entre grupos, Y. Los campos vacíos no cuentan.
export function grupos(campos) {
  const G = [];
  (campos || []).forEach((c, k) => {
    const x = contenido(c);
    if (!x.terms.length) return;
    if (!G.length || c.op !== 'o') G.push([]);
    G[G.length - 1].push({ c, k, x });
  });
  return G;
}
// campos del primer grupo y el resto (para APIs que solo admiten una lista de términos: BDNS, TED)
export function partePrimerGrupo(campos) {
  const G = grupos(campos);
  if (!G.length) return { primero: [], resto: [] };
  const desde = G[1]?.[0]?.k ?? Infinity;
  return { primero: G[0].map((y) => y.x), resto: (campos || []).filter((c, k) => k >= desde).map((c, i) => (i === 0 ? { ...c, op: 'y' } : c)) };
}

// Para APIs de una sola lista de términos (BDNS, TED): los términos más específicos del primer grupo (repartidos
// entre sus campos), sus exclusiones y el resto de la búsqueda, que se comprueba después en el título.
export async function consultaPrimerGrupo(campos, n = 8) {
  const { primero, resto } = partePrimerGrupo(campos);
  const S = await semantica().catch(() => null);
  const por = Math.max(2, Math.ceil(n / Math.max(1, primero.length)));
  const esp = [...new Set(primero.flatMap((x) => (x.sv ? especificos(x.sv, S, por) : x.terms.slice(0, por))))].slice(0, n);
  return { esp, resto, excl: [...new Set(primero.flatMap((x) => x.excl))], n: grupos(campos).length };
}

// SQL: cada grupo = (algún término de alguno de sus campos); todos los grupos a la vez; ninguna exclusión de sus familias
export function sqlCampos(campos, col = 'strip_accents(lower(titulo))') {
  const G = grupos(campos);
  if (!G.length) return null;
  const w = G.map((g) => `(${[...new Set(g.flatMap((y) => y.x.terms))].map((t) => condTermino(t, col)).join(' OR ')})`);
  const ex = [...new Set(G.flat().flatMap((y) => y.x.excl))];
  if (ex.length) w.push(`NOT (${ex.map((t) => `${col} LIKE ${lit('%' + t + '%')}`).join(' OR ')})`);
  return `(${w.join(' AND ')})`;
}
// nº de términos que aparecen (para ordenar por coincidencias)
export function scoreTerminos(ts, col = 'strip_accents(lower(titulo))') {
  return ts.length ? `(${ts.map((t) => `CASE WHEN ${condTermino(t, col)} THEN 1 ELSE 0 END`).join(' + ')})` : '0';
}
// búsqueda ampliada: cualquier CPV de los campos o del buscador
export const sqlCpvAmpliada = (campos, cpvExtra = []) => condCpv([...new Set([...cpvsCampos(campos), ...cpvExtra])]);

// lo mismo en JS, para resultados de APIs (BDNS, TED)
export function cumpleCampos(campos, texto) {
  const nt = normalize(texto || '');
  const n = ` ${nt.replace(/[^a-z0-9]+/g, ' ')} `;
  const tiene = (t) => (t.length <= 4 ? n.includes(` ${t.replace(/[^a-z0-9 ]/g, '')} `) : nt.includes(t));
  const G = grupos(campos);
  return G.every((g) => g.some((y) => y.x.terms.some(tiene))) && !G.flat().some((y) => y.x.excl.some((e) => nt.includes(e)));
}

const etiqueta = (c, x) => x.sv?.nombre || (c.kw || '').split(',')[0].trim();
export function nombreCampos(campos) {
  return grupos(campos).map((g) => g.map((y) => etiqueta(y.c, y.x)).join(' o ')).join(' + ');
}
// resumen legible: «(A o B) y C»
export function resumenCampos(campos) {
  const G = grupos(campos);
  return G.map((g) => (g.length > 1 && G.length > 1 ? `(${g.map((y) => etiqueta(y.c, y.x)).join(' o ')})` : g.map((y) => etiqueta(y.c, y.x)).join(' o '))).join(' y ');
}

// ---------------------------------------------------------------- editor (UI)
// box: contenedor · get(): campos actuales · set(campos): guarda y relanza la búsqueda · onEditar(id): abre el mapa semántico
let NOMBRES = null;
loadCpv().then((C) => { NOMBRES = C.nombres; }).catch(() => {});
export const tituloCpv = (c) => `CPV ${c}${NOMBRES ? ` · ${nombreCpv(NOMBRES, c)}` : ''}`;

const OP = {
  y: { t: 'Y además', s: 'también un término de este campo', title: 'Y además: el resultado tiene que tener también un término de este campo. Pulsa para cambiar a «O bien».' },
  o: { t: 'O bien', s: 'o un término de este campo, en vez del anterior', title: 'O bien: este campo es una alternativa al anterior (basta con uno de los dos). Pulsa para cambiar a «Y además».' },
};

export class EditorCampos {
  constructor(box, { get, set, onEditar, ph = ['EDUSI, agenda urbana, DUSI…', 'asistencia técnica, oficina técnica…'] }) {
    Object.assign(this, { box, get, set, onEditar, ph });
    box.classList.add('campos');
    // el texto ya se lee al escribir: al salir del campo no se redibuja nada (si no, el clic que lo provoca se perdería)
    box.addEventListener('change', (e) => { if (e.target.name !== 'ckw') this.#lee(e); });
    box.addEventListener('input', (e) => { if (e.target.name === 'ckw') { this.#lee(e, true); this.#resumen(); } });
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-campo]');
      if (!b) return;
      const cs = this.get().map((c) => ({ ...c }));
      const k = +b.dataset.k;
      const accion = b.dataset.campo;
      if (accion === 'y' || accion === 'o') {
        cs.push(vacio(accion));
        this.set(cs); this.pinta();
        setTimeout(() => this.box.querySelector(`.ccampo[data-k="${cs.length - 1}"] input[name=ckw]`)?.focus(), 0);
      }
      if (accion === 'op') { cs[k].op = cs[k].op === 'o' ? 'y' : 'o'; this.set(cs); this.pinta(); }
      if (accion === 'quita') {
        cs.splice(k, 1);
        if (cs[0]) cs[0].op = 'y';
        if (!cs.length) cs.push(vacio());
        this.set(cs); this.pinta();
      }
      if (accion === 'editar') this.onEditar?.(cs[k].sv);
    });
    this.pinta();
  }

  #lee(e, soloTexto = false) {
    const row = e.target.closest('.ccampo');
    if (!row) return;
    const cs = this.get().map((c) => ({ ...c }));
    const k = +row.dataset.k;
    if (e.target.name === 'csv') cs[k].sv = e.target.value;
    if (e.target.name === 'ckw') cs[k].kw = e.target.value;
    this.set(cs);
    if (!soloTexto) { this.#chips(row, cs[k]); this.#resumen(); }
  }

  // resumen de la búsqueda con etiquetas: (A o B) y C · pulsar un conector lo cambia; pulsar ✕ quita el campo
  #resumen() {
    const box = this.box.querySelector('.cresumen');
    if (!box) return;
    const cs = this.get();
    const G = grupos(cs);
    if (!G.length) { box.innerHTML = ''; return; }
    const chip = (y) => `<span class="cchip">${esc(etiqueta(y.c, y.x))}<button type="button" data-campo="quita" data-k="${y.k}" title="Quitar este campo">✕</button></span>`;
    const con = (y, t) => `<button type="button" class="ccon ${t}" data-campo="op" data-k="${y.k}" title="${t === 'o' ? 'Cambiar a «y además»' : 'Cambiar a «o bien»'}">${t}</button>`;
    box.innerHTML = `<span class="cres-l">Busca</span>` + G.map((g, gi) => {
      const dentro = g.map((y, i) => (i ? con(y, 'o') : '') + chip(y)).join('');
      return (gi ? con(g[0], 'y') : '') + (g.length > 1 && G.length > 1 ? `<span class="cgrupo">${dentro}</span>` : dentro);
    }).join('') + `<span class="bi-q" title="${esc(AYUDA_CAMPOS)}">?</span>`;
  }

  pinta() {
    const cs = this.get();
    this.box.innerHTML = `<div class="cresumen"></div>` + cs.map((c, k) => `<div class="ccampo ${k && c.op === 'o' ? 'eso' : ''}" data-k="${k}">
        <div class="xgt">${k ? `<button type="button" class="cop ${c.op === 'o' ? 'o' : 'y'}" data-campo="op" data-k="${k}" title="${esc(OP[c.op === 'o' ? 'o' : 'y'].title)}">${OP[c.op === 'o' ? 'o' : 'y'].t}</button> <small>${OP[c.op === 'o' ? 'o' : 'y'].s}</small>`
          : `<i>1</i>Campo semántico <small>basta con un término</small> <span class="bi-q" title="${esc(AYUDA_CAMPOS)}">?</span>`}
          ${cs.length > 1 ? `<button type="button" class="lnk cquita" data-campo="quita" data-k="${k}" title="Quitar este campo">✕</button>` : ''}</div>
        <select name="csv" aria-label="Servicio o familia del campo ${k + 1}">${opcionesPerfiles(c.sv)}</select>
        <div class="cchips"></div>
        <input name="ckw" type="search" value="${esc(c.kw || '')}" placeholder="o keywords alternativas, separadas por comas: ${esc(this.ph[Math.min(k, this.ph.length - 1)])}">
      </div>`).join('') + `<div class="cmas">
        <button type="button" class="btn mini" data-campo="y" title="Añade un campo que TAMBIÉN tiene que cumplirse (al menos uno de sus términos)">+ Y además</button>
        <button type="button" class="btn mini" data-campo="o" title="Añade un campo ALTERNATIVO al último: basta con un término de uno de los dos">+ O bien</button></div>`;
    this.box.querySelectorAll('.ccampo').forEach((row) => this.#chips(row, cs[+row.dataset.k]));
    this.#resumen();
  }

  #chips(row, c) {
    const sv = c.sv && servicios.get(c.sv);
    const box = row.querySelector('.cchips');
    if (!sv) { box.innerHTML = ''; return; }
    const t = sv.incl || [];
    box.innerHTML = `<div class="svch">${t.slice(0, 12).map((x) => `<span class="tag t-fin">${esc(x)}</span>`).join('')}${t.length > 12 ? `<span class="tag t-ins" title="${esc(t.slice(12).join(', '))}">+${t.length - 12}</span>` : ''}
      ${(sv.cpv || []).map((x) => `<span class="tag t-ben" title="${esc(tituloCpv(x))} — no filtra: solo en la búsqueda ampliada por CPV">CPV ${esc(x)}</span>`).join('')}
      <button type="button" class="btn mini" data-campo="editar" data-k="${row.dataset.k}">Editar mapa semántico</button></div>`;
  }
}
