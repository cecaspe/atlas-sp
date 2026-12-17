// Recomendador de los campos semánticos (sin IA, síncrono: responde al instante con datos ya cargados).
//
// Objetivo: que no se escape ninguna licitación o subvención porque el título usa otra palabra para lo mismo,
// o habla de una pieza concreta de lo que buscas (lo abstracto contiene lo concreto).
//
// Cada término ACTIVO del campo propone candidatos, de más a menos fiable:
//   1. Plantilla (núcleo curado de un servicio o familia: «plan de actuación integrado» → EDIL, PAI, DUSI…)
//   2. Tesauro curado: sinónimos (sustituibles), lo que incluye (piezas concretas) y mismo universo
//   3. Mapa semántico de co-apariciones (solo con plantilla y varios términos de núcleo: así era fiable)
//   4. Modelo de sustituibles aprendido de 447.000 títulos (solo si lo curado da poco), filtrado por tema
// Un candidato propuesto por varios términos del campo sube. Pulsar una sugerencia la activa y despliega
// las suyas: el mapa crece o se reduce a golpe de clic. «Más» / «Menos» cambia cuántas se ven.
import { frase, clave } from './modelo.js';
import { conceptos } from './tesauro.js';
import { candidatos as delModelo } from './sustitutos.js';

const PESO = { nucleo: 1, sin: 0.95, inc: 0.8, relacionado: 0.62, cerca: 0.6, mapa: 0.45, modelo: 0.42, ajena: 0.36 };
const GENERICAS = new Set(('organismos organismo administracion ministerio confederacion hidrografica extraordinaria extraordinario territorial ' +
  'accion acciones plan planes eje ejes programa programas proyecto proyectos actuaciones actuacion mejora apoyo destino destinos materia ' +
  'ambito sector sectores tipo nivel fondo fondos colaboracion espana servicio servicios contrato suministro obras lote lotes ' +
  'estrategico estrategica general municipal municipales publico publica integral nuevo nueva diversos diversas otros otras').split(' '));

// trozos de redacción administrativa que el modelo confunde con temas («proyecto podrá», «a través de»)
const FRAGMENTO = /(^| )(podra|podran|traves|termino|mediante|dicho|dicha|cuyo|cuya|siguiente|siguientes|presente|citado|citada|objeto|parte|caso)( |$)/;

// ¿c ya lo encuentra la búsqueda porque contiene un término activo? Igual que busca condTermino: los de más de
// 4 letras, en cualquier parte («enoturismo» ⊃ «turismo»); los cortos, como palabra entera («PAI»)
const cubre = (c, activos) => activos.some((y) => (y.length > 4 ? c.includes(y) : (` ${c} `).includes(` ${y} `)));

// vector temático de un término (modelo de sustituibles): el suyo o la media de sus palabras
function vector(SUS, t) {
  if (!SUS?.tema) return null;
  const K = SUS.tema.k;
  const idx = (k) => SUS.idx.get(k);
  let ids = [idx(SUS.clave(t))].filter((i) => i != null);
  if (!ids.length) ids = SUS.clave(t).split(' ').map(idx).filter((i) => i != null);
  if (!ids.length) return null;
  const v = new Float32Array(K);
  for (const i of ids) for (let k = 0; k < K; k++) v[k] += SUS.tema.v[i * K + k];
  return v;
}
const coseno = (a, b) => { let p = 0, na = 0, nb = 0; for (let k = 0; k < a.length; k++) { p += a[k] * b[k]; na += a[k] * a[k]; nb += b[k] * b[k]; } return na && nb ? p / Math.sqrt(na * nb) : 0; };

// Plantillas cuyo nombre o núcleo encaja con un término
function plantillasDe(t, plantillas) {
  const f = frase(t), k = ` ${clave(t)} `;
  return plantillas.filter((p) => [p.nombre, ...p.nucleo].some((x) => { const m = frase(x); return m === f || (m.includes(' ') && f.includes(m)) || (f.includes(' ') && m.includes(f)) || (clave(x).length > 3 && k.includes(` ${clave(x)} `) && clave(x).includes(' ')); }));
}

// Sinónimos (sustituibles) de un término: se activan solos al añadirlo
export function sinonimos(t, plantillas = []) {
  const f = frase(t);
  const out = new Map();
  for (const g of conceptos(t)) for (const [x, m] of g.sin) if (m !== f) out.set(m, x);
  return [...out.values()];
}

/**
 * @param s campo { incl, propios, deriv, plantilla, excl, orig: {frase: {tipo, padre}}, nsug, ultimo }
 * @param ctx { plantilla (la del campo), plantillas (todas, como conocimiento), S (semantica.json), SUS (modelo de sustituibles) }
 * @returns { nodos: [{ id, label, tipo, padre, on, df, sc, por }], total }
 */
export function recomienda(s, { plantilla: p = null, plantillas, S, SUS }) {
  const T = S?.terminos || {};
  const nodos = new Map();
  const activos = [...new Set((s.incl || []).map(frase).filter(Boolean))];
  const act = new Set(activos);
  const excl = (s.excl || []).map(frase).filter(Boolean);
  const df = (t) => T[clave(t)]?.df || 0;

  // ---- nodos activos (y la plantilla completa, aunque haya términos desactivados)
  const pone = (t, tipo, padre = null, extra = {}) => {
    const k = frase(t);
    if (!k || nodos.has(k)) return;
    nodos.set(k, { id: k, label: t, tipo, padre, df: df(t), on: act.has(k), ...extra });
  };
  for (const t of s.propios || []) pone(t, 'propio');
  for (const t of p?.nucleo || []) pone(t, 'nucleo');
  const padreDer = new Map();
  for (const [base, ds] of Object.entries(s.deriv || {})) for (const d of ds) padreDer.set(frase(d), base);
  for (const t of s.incl || []) {
    const k = frase(t);
    const o = s.orig?.[k];
    if (padreDer.has(k)) pone(t, 'derivada', padreDer.get(k));
    else pone(t, o?.tipo || 'propio', o?.padre || null);
  }
  for (const t of p?.relacionados || []) pone(t, 'relacionado');

  // ---- candidatos: cada término activo propone los suyos
  const pool = new Map(); // frase → { t, tipo, sc, por:Set, padre, best }
  const propone = (c, tipo, desde, w) => {
    const m = frase(c);
    if (!m || act.has(m) || nodos.has(m) || cubre(m, activos) || excl.some((e) => m.includes(e))) return;
    const x = pool.get(m) || { t: c, tipo, sc: 0, por: new Set(), padre: desde, best: 0 };
    x.sc += w;
    x.por.add(desde);
    if (w > x.best) { x.best = w; x.padre = desde; if (PESO[tipo] >= PESO[x.tipo]) x.tipo = tipo; }
    pool.set(m, x);
  };
  const semillas = activos.filter((k) => !padreDer.has(k)); // las variantes no proponen: repetirían lo mismo
  const centro = (() => { // tema del campo: media de los vectores de sus términos activos
    const vs = semillas.map((k) => vector(SUS, k)).filter(Boolean);
    if (!vs.length) return null;
    const v = new Float32Array(vs[0].length);
    for (const x of vs) { const n = Math.hypot(...x) || 1; for (let k = 0; k < v.length; k++) v[k] += x[k] / n; }
    return v;
  })();
  const porTermino = new Map();
  for (const k of semillas) {
    const nodo = nodos.get(k);
    const wP = nodo?.tipo === 'propio' || nodo?.tipo === 'nucleo' ? 1 : 0.8; // lo que escribiste pesa algo más
    let n = 0;
    const lista = [];
    // solo cuenta lo que aportaría algo (no lo ya activo ni lo que la búsqueda ya encuentra)
    const util = (c) => { const m = frase(c); return m && !act.has(m) && !nodos.has(m) && !cubre(m, activos); };
    const mete = (c, tipo, r) => { if (!util(c)) return; lista.push([c, tipo, wP * PESO[tipo] / (1 + r * 0.07)]); n++; };
    // 1) plantillas
    //    la del campo manda; otra plantilla que comparte términos solo aporta «mismo universo», con poco peso
    for (const pl of plantillasDe(k, plantillas)) {
      const propia = p && pl.id === p.id && pl.nombre === p.nombre;
      // otra plantilla solo si comparte al menos dos términos activos con el campo (si no, es casualidad)
      if (!propia && pl.nucleo.filter((x) => act.has(frase(x))).length < 2) continue;
      if (propia) {
        pl.nucleo.forEach((c, r) => mete(c, 'nucleo', r));
        (pl.relacionados || []).forEach((c, r) => mete(c, 'relacionado', r));
      } else pl.nucleo.filter(util).slice(0, 3).forEach((c, r) => mete(c, 'ajena', r)); // solo lo más central de esa otra plantilla
    }
    // 2) tesauro
    for (const g of conceptos(k)) {
      g.sin.forEach(([c], r) => mete(c, 'sin', r));
      g.inc.forEach(([c], r) => mete(c, 'inc', r));
      g.cerca.forEach(([c], r) => mete(c, 'cerca', r));
    }
    // 4) modelo aprendido, solo si lo curado se queda corto, y solo lo que es del mismo tema que el campo
    if (n < 4 && SUS) {
      const cs = delModelo(SUS, [nodo?.label || k], { excl: s.excl || [], max: 16, reciproco: true });
      let r = 0;
      for (const c of cs) {
        const fc = frase(c.t);
        if (c.t.split(' ').length > 4 || fc.split(' ').every((w) => GENERICAS.has(w)) || FRAGMENTO.test(fc)) continue;
        // una palabra suelta que ya está dentro de un término activo es un trozo de él («urbana» de «agenda urbana»)
        if (!fc.includes(' ') && activos.some((y) => (` ${y} `).includes(` ${fc} `))) continue;
        const v = vector(SUS, c.t);
        const tema = centro && v ? coseno(v, centro) : null;
        if (tema != null && tema < UMBRAL_TEMA) continue;
        lista.push([c.t, 'modelo', wP * PESO.modelo * (0.5 + c.s) / (1 + r * 0.1)]);
        r++;
      }
    }
    porTermino.set(k, lista);
    for (const [c, tipo, w] of lista) propone(c, tipo, k, w);
  }
  // 3) mapa semántico: con plantilla y ≥3 términos de núcleo, lo que se asocia con VARIOS de ellos (así era fiable)
  const nucleo = semillas.filter((k) => ['propio', 'nucleo'].includes(nodos.get(k)?.tipo));
  if (nucleo.length >= 3) {
    const claves = new Set(nucleo.map(clave));
    const palabras = new Set(activos.flatMap((k) => clave(k).split(' ')));
    const cand = new Map();
    for (const k of nucleo) for (const [r, sc] of T[clave(k)]?.rel || []) {
      if ((T[r]?.df || 0) < 30 || r.split(' ').some((w) => w.length < 4 || palabras.has(w) || GENERICAS.has(w))) continue;
      if (!(T[r]?.rel || []).some(([x]) => claves.has(x))) continue;
      const c = cand.get(r) || { sc: 0, n: 0, de: k };
      c.sc += sc; c.n++;
      cand.set(r, c);
    }
    const lista = [...cand.entries()].filter(([, c]) => c.n >= 2).sort((a, b) => b[1].sc * b[1].n - a[1].sc * a[1].n).slice(0, 10);
    lista.forEach(([r, c], i) => propone(r, 'mapa', c.de, PESO.mapa / (1 + i * 0.08)));
  }

  // ---- qué se ve: las N mejores + las primeras del último término que activaste (para que se note el clic)
  const orden = [...pool.entries()].map(([m, x]) => ({ m, ...x, sc: x.sc * (1 + 0.15 * (x.por.size - 1)) })).sort((a, b) => b.sc - a.sc);
  const N = s.nsug ?? 14;
  const ver = new Set(orden.slice(0, N).map((x) => x.m));
  const ult = s.ultimo && frase(s.ultimo);
  if (ult && porTermino.has(ult)) {
    let n = 0;
    for (const [c] of porTermino.get(ult)) { const m = frase(c); if (pool.has(m) && !ver.has(m)) { ver.add(m); if (++n >= 5) break; } }
  }
  for (const x of orden) if (ver.has(x.m)) {
    const tipo = { sin: 'tesauro', inc: 'incluido', cerca: 'relacionado', relacionado: 'relacionado', ajena: 'relacionado', nucleo: 'nucleo' }[x.tipo] || 'aprendido';
    nodos.set(x.m, { id: x.m, label: x.t, tipo, rel: x.tipo, padre: x.padre, df: df(x.t), on: false, sc: x.sc, por: [...x.por] });
  }
  return { nodos: [...nodos.values()], total: pool.size, vistas: ver.size };
}

export const UMBRAL_TEMA = 0.4;
