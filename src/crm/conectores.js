// Conectores de contactos PÚBLICOS de cargos y unidades, publicados por las propias administraciones.
// Cada conector devuelve [{ nombre, cargo, unidad, tel, email, web, fuente, url }].
// Para añadir una comunidad: escribir una función y registrarla en CONECTORES con su código INE.
import { normalize } from '../util.js';
import { detail } from '../data/provider.js';

// Directorios municipales abiertos (Aragón, Cataluña, Euskadi), descargados en la sincronización diaria
let EELL = null;
const eell = () => (EELL ??= fetch(new URL('data/contactos_eell.json', document.baseURI)).then((r) => (r.ok ? r.json() : {})).catch(() => ({})));
export const MUNICIPALES = 'Directorios municipales (Aragón, Cataluña, Euskadi, Hacienda · BDGEL), webs oficiales y fuentes colaborativas';
// resto de entes locales (diputaciones, mancomunidades, consorcios, organismos y sociedades locales) por NIF
let NIF = null;
const porNif = () => (NIF ??= fetch(new URL('data/contactos_nif.json', document.baseURI)).then((r) => (r.ok ? r.json() : {})).catch(() => ({})));
// contactos publicados en las webs oficiales (rastreo de contacto, transparencia, organigrama…) por dominio
let WEB = null;
const webs = () => (WEB ??= fetch(new URL('data/contactos_web.json', document.baseURI)).then((r) => (r.ok ? r.json() : {})).catch(() => ({})));
// directorios autonómicos descargados (Euskadi: cargos públicos; Cataluña: electos de entes locales)
let CCAA = null;
const ccaa = () => (CCAA ??= fetch(new URL('data/contactos_ccaa.json', document.baseURI)).then((r) => (r.ok ? r.json() : {})).catch(() => ({})));
const host = (w) => {
  if (!w) return '';
  try { const h = new URL(/^https?:/.test(w) ? w : 'http://' + w).hostname.toLowerCase(); return h.startsWith('www.') ? h.slice(4) : h; } catch { return ''; }
};
// fuentes NO oficiales: se marcan y se pueden excluir desde el CRM
export const NO_OFICIAL = { wd: 'Wikidata (colaborativa)', osm: 'OpenStreetMap (colaborativa)' };
export const usaNoOficiales = () => localStorage.getItem('atlas.crm.nooficiales') !== '0';

const VACIAS = new Set(('de del la las el los y e en para por a al consejeria conselleria direccion general servicio instituto agencia ' +
  'castilla leon junta comunidad catalunya cataluna generalitat govern departament departamento').split(' '));
const clave = (s) => normalize(s).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 3 && !VACIAS.has(w));

// ---------------------------------------------------------------- Castilla y León
// «Directorio de la Administración General e Institucional de la Comunidad» (datos abiertos JCyL, API Opendatasoft, CORS abierto)
const JCYL = 'https://analisis.datosabiertos.jcyl.es/api/explore/v2.1/catalog/datasets/directorio-de-la-administracion-general-e-institucional-de-la-comunidad/records';
async function castillaYLeon(nombres) {
  const out = new Map();
  for (const n of nombres.slice(0, 8)) {
    const ks = clave(n).slice(0, 3);
    if (!ks.length) continue;
    const where = ks.map((k) => `search("${k}")`).join(' AND ');
    const r = await fetch(`${JCYL}?where=${encodeURIComponent(where)}&limit=60`).then((x) => x.json()).catch(() => null);
    for (const x of r?.results || []) {
      const id = `${x.nombre_del_organismo}|${x.datos_personales || ''}`;
      if (out.has(id)) continue;
      out.set(id, {
        nombre: x.datos_personales || '', cargo: x.nombre_del_organismo || '', unidad: x.descripcion || '',
        tel: x.telefono || '', email: x.e_mail || '', web: x.paginas_de_internet || '',
        fuente: 'Directorio de la Junta de Castilla y León (datos abiertos)', url: 'https://datosabiertos.jcyl.es',
      });
    }
  }
  return [...out.values()];
}

// ---------------------------------------------------------------- Cataluña
// «Càrrecs i llocs inclosos en les obligacions de transparència» (Transparència Catalunya, Socrata, CORS abierto)
const CAT = 'https://analisi.transparenciacatalunya.cat/resource/37y5-gzur.json';
async function cataluna(nombres) {
  const out = new Map();
  for (const n of nombres.slice(0, 6)) {
    // Socrata distingue tildes: se envían las palabras tal como figuran en el nombre oficial
    const ks = n.replace(/[()',.]/g, ' ').split(/\s+/).filter((w) => w.length > 3 && !VACIAS.has(normalize(w))).slice(0, 4);
    if (!ks.length) continue;
    const r = await fetch(`${CAT}?$q=${encodeURIComponent(ks.join(' '))}&$limit=60`).then((x) => x.json()).catch(() => []);
    for (const x of r || []) {
      const id = `${x.nom}|${x.resp}`;
      if (!x.resp || out.has(id)) continue;
      out.set(id, { nombre: `${x.tractament_responsable ? x.tractament_responsable + ' ' : ''}${x.resp}`, cargo: x.carrec || '', unidad: `${x.nom || ''}${x.dep && x.dep !== x.nom ? ' · ' + x.dep : ''}`,
        tel: '', email: '', web: '', fuente: 'Transparència Catalunya (datos abiertos)', url: 'https://analisi.transparenciacatalunya.cat/d/37y5-gzur' });
    }
  }
  return [...out.values()];
}

export const CONECTORES = {
  '07': { nombre: 'Directorio de la Junta de Castilla y León', fn: castillaYLeon, datos: 'nombre, cargo, teléfono y correo' },
  '09': { nombre: 'Transparència Catalunya · cargos', fn: cataluna, datos: 'nombre y cargo' },
};

export const PORTALES = {
  '': ['Portal de la Transparencia (AGE)', 'https://transparencia.gob.es/'],
  '07': ['Gobierno Abierto de Castilla y León', 'https://gobiernoabierto.jcyl.es/'],
  '09': ['Govern Obert de Catalunya', 'https://governobert.gencat.cat/'],
  '10': ['GVA Oberta', 'https://gvaoberta.gva.es/'],
  '12': ['Transparencia de la Xunta de Galicia', 'https://transparencia.xunta.gal/'],
};

// Reúne contactos de todas las fuentes disponibles para un organismo
export async function buscarContactos(g, i, d) {
  const fuentes = [];
  const contactos = [];
  const hoy = new Date().toISOString().slice(0, 10);
  const sitios = new Set(); // webs oficiales conocidas del organismo (para los contactos publicados en ellas)
  if (d.lic?.web) sitios.add(host(d.lic.web));
  // BOE: nombramientos vigentes (se descartan los cesados después)
  const cesados = new Set((d.cargos || []).filter((c) => c.tipo === 'cese').map((c) => normalize(c.persona)));
  const boe = (d.cargos || []).filter((c) => c.tipo === 'nombramiento' && !cesados.has(normalize(c.persona)));
  for (const c of boe) contactos.push({ nombre: c.persona, cargo: c.cargo, unidad: '', tel: '', email: '', web: '', fuente: `BOE ${c.fecha}`, url: c.url });
  fuentes.push({ n: 'BOE · nombramientos (2 años, sin los cesados)', ok: true, k: boe.length });
  // PLACSP: contacto del órgano de contratación
  if (d.lic?.email || d.lic?.tel) {
    contactos.push({ nombre: '', cargo: 'Órgano de contratación', unidad: g.names[i], tel: d.lic.tel || '', email: d.lic.email || '', web: d.lic.web || '', fuente: 'Plataforma de Contratación', url: d.lic.perfil || '' });
  }
  fuentes.push({ n: 'Plataforma de Contratación · órgano de contratación', ok: true, k: d.lic?.email || d.lic?.tel ? 1 : 0 });
  // DIR3: correo institucional (entidades locales)
  if (d.contacto) contactos.push({ nombre: '', cargo: 'Contacto institucional', unidad: g.names[i], tel: '', email: d.contacto, web: '', fuente: 'DIR3', url: '' });
  fuentes.push({ n: 'DIR3 · contacto institucional', ok: true, k: d.contacto ? 1 : 0 });
  // ayuntamientos: alcalde, contacto y concejales con su área (directorios municipales abiertos)
  const geo = g.geo?.[i] || '';
  // el ayuntamiento o una de sus unidades (no una mancomunidad o consorcio que solo tiene sede allí)
  let esAyto = false;
  for (let k = i; k >= 0 && !esAyto; k = g.parent[k]) esAyto = /^L01\d{6}$/.test(g.ids[k]);
  if (geo.startsWith('m') && esAyto) {
    const m = (await eell())[geo.slice(1)];
    if (m?.w) sitios.add(host(m.w));
    if (m) {
      // cada dato con su fuente: lo oficial va junto; lo de fuentes colaborativas, aparte y marcado
      const fs = m.fs || (m.wd ? { a: 'wd', t: 'wd', e: 'wd', w: 'wd' } : {});
      const nof = usaNoOficiales();
      const ofi = (k) => (fs[k] ? '' : m[k] || '');
      const grupos = {};
      for (const k of ['t', 'e', 'w']) if (fs[k] && m[k] && nof) (grupos[fs[k]] ??= {})[k] = m[k];
      const alcOfi = m.a && !fs.a;
      // alcalde/sa con el teléfono y correo oficiales del ayuntamiento
      if (alcOfi || (m.a && nof)) contactos.push({ nombre: m.a, cargo: m.ca || 'Alcalde/sa', unidad: m.n, tel: alcOfi ? ofi('t') : '', email: alcOfi ? ofi('e') : '', web: '', fuente: alcOfi ? m.f : NO_OFICIAL[fs.a], url: alcOfi ? m.u : '', comunitaria: !alcOfi });
      if (!alcOfi && (ofi('t') || ofi('e') || ofi('w'))) contactos.push({ nombre: '', cargo: 'Ayuntamiento · contacto general', unidad: m.n, tel: ofi('t'), email: ofi('e'), web: ofi('w'), dir: m.dir || '', fuente: m.f, url: m.u });
      for (const [src, v] of Object.entries(grupos)) contactos.push({ nombre: '', cargo: 'Ayuntamiento · contacto', unidad: m.n, tel: v.t || '', email: v.e || '', web: v.w || '', fuente: NO_OFICIAL[src], url: '', comunitaria: true });
      for (const [nombre, cargo, area] of m.p.slice(1)) contactos.push({ nombre, cargo, unidad: area, tel: '', email: '', web: '', fuente: m.f, url: m.u, concejal: true });
      fuentes.push({ n: MUNICIPALES, ok: true, k: 1 + Math.max(0, m.p.length - 1), datos: m.p.length ? 'alcalde, contacto y concejales con su área' : Object.keys(fs).length ? 'contacto oficial y datos colaborativos (comprobar)' : 'alcalde y contacto' });
    } else fuentes.push({ n: MUNICIPALES, ok: false, k: 0, err: 'este municipio no está en los directorios abiertos disponibles' });
  }
  // entes locales por NIF (Hacienda · BDGEL): diputaciones, mancomunidades, consorcios, organismos y sociedades
  const nif = g.nif?.[i];
  if (nif && g.admins[g.admin[i]] === 'EELL') {
    const b = (await porNif())[nif];
    if (b?.w) sitios.add(host(b.w));
    const ya = new Set(contactos.flatMap((c) => [c.email, c.tel]).filter(Boolean));
    if (b && !(ya.has(b.e) || ya.has(b.t))) contactos.push({ nombre: '', cargo: 'Contacto de la entidad', unidad: b.n, tel: b.t, email: b.e, web: b.w, dir: b.d, fuente: b.f, url: 'https://serviciostelematicosext.hacienda.gob.es/sgcief/InventarioBDGEL/Home/ConsultaBDGEL' });
    fuentes.push({ n: 'Hacienda · Base de Datos General de Entidades Locales', ok: true, k: b && !(ya.has(b.e) || ya.has(b.t)) ? 1 : 0, datos: 'dirección, teléfono, correo y web' });
  }
  // presidencia autonómica (Wikidata) cuando el organismo es el gobierno de la comunidad
  if (g.admins[g.admin[i]] === 'CCAA' && g.ca[i]) {
    let top = i;
    while (g.parent[top] >= 0 && g.ca[g.parent[top]] === g.ca[i] && g.admins[g.admin[g.parent[top]]] === 'CCAA') top = g.parent[top];
    const p = top === i && usaNoOficiales() ? (await eell())['ca' + g.ca[i]] : null;
    if (p?.a) {
      contactos.push({ nombre: p.a, cargo: p.ca, unidad: p.n, tel: p.t, email: p.e, web: p.w, fuente: p.f, url: p.u, comunitaria: true });
      fuentes.push({ n: 'Wikidata · presidencia autonómica', ok: true, k: 1, datos: 'comprobar vigencia' });
    }
  }
  // órganos de contratación dependientes: cada uno publica su correo y teléfono en la Plataforma
  const deps = [];
  for (let cola = [...g.children[i]], k = 0; k < cola.length && k < 4000; k++) {
    const c = cola[k];
    if (g.lic_n[c] > 0) deps.push(c);
    cola.push(...g.children[c]);
  }
  deps.sort((a, b) => g.lic_n[b] - g.lic_n[a]);
  let nd = 0;
  const vistos = new Set([d.lic?.email].filter(Boolean));
  for (const c of deps.slice(0, 20)) {
    const dc = await detail(g.ids[c]).catch(() => ({}));
    const L = dc.lic;
    if (L?.web && nd < 6) sitios.add(host(L.web));
    if (!L || !(L.email || L.tel) || vistos.has(L.email)) continue;
    vistos.add(L.email);
    contactos.push({ nombre: '', cargo: 'Órgano de contratación', unidad: g.names[c], tel: L.tel || '', email: L.email || '', web: L.web || '', fuente: 'Plataforma de Contratación', url: L.perfil || '' });
    nd++;
  }
  if (deps.length) fuentes.push({ n: 'Plataforma de Contratación · órganos dependientes', ok: true, k: nd, datos: `${deps.length} órganos que licitan` });
  // directorio autonómico en abierto (si existe para su comunidad)
  // el directorio de una comunidad solo tiene sentido para sus propios organismos (no para un ayuntamiento de allí)
  const con = g.admins[g.admin[i]] === 'CCAA' ? CONECTORES[g.ca[i]] : null;
  if (con) {
    // el organismo y sus principales unidades dependientes
    const hijos = [...g.children[i]].sort((a, b) => (g.desc[b] || 0) - (g.desc[a] || 0)).slice(0, 6).map((c) => g.names[c]);
    try {
      const r = await con.fn([g.names[i], ...hijos]);
      contactos.push(...r);
      fuentes.push({ n: con.nombre, ok: true, k: r.length, datos: con.datos });
    } catch (e) {
      fuentes.push({ n: con.nombre, ok: false, k: 0, err: e.message });
    }
  } else {
    fuentes.push({ n: 'Directorio autonómico en datos abiertos', ok: false, k: 0, err: g.ca[i] ? 'todavía no hay conector para esta comunidad' : 'no aplica (Administración del Estado)' });
  }
  // directorios autonómicos descargados: el organismo (o sus unidades) por coincidencia de nombre
  const filas = g.ca[i] ? (await ccaa())[g.ca[i]] || [] : [];
  if (filas.length) {
    const ks = clave(g.names[i]).slice(0, 4);
    const quiere = ks.length ? (u) => { const cu = ` ${clave(u).join(' ')} `; return ks.every((k) => cu.includes(` ${k} `)); } : () => false;
    const sel = filas.filter((f) => quiere(f[0])).slice(0, 80);
    for (const [unidad, nombre, cargo, area, tel, email, url, fuente] of sel) contactos.push({ nombre, cargo, unidad: area && area !== unidad ? `${unidad} · ${area}` : unidad, tel, email, web: '', fuente, url });
    fuentes.push({ n: g.ca[i] === '16' ? 'Open Data Euskadi · cargos públicos' : 'Transparència Catalunya · electos de entes locales', ok: true, k: sel.length, datos: 'nombre, cargo y contacto' });
  }
  // publicado en su web oficial (contacto, transparencia, organigrama, corporación…)
  sitios.delete('');
  if (sitios.size) {
    const W = await webs();
    const ya = new Set(contactos.map((c) => c.email).filter(Boolean));
    const yaN = new Set(contactos.map((c) => normalize(c.nombre)).filter(Boolean));
    let k = 0;
    for (const h of sitios) {
      const w = W[h];
      if (!w) continue;
      const f = `Web oficial · ${h} (${w.f})`;
      for (const [nombre, cargo, area, email, tel, url] of w.p || []) {
        // fuera de un ayuntamiento, los alcaldes y concejales de su web son de otros municipios (p. ej. la diputación los lista)
        if (!esAyto && /alcald|concejal|regidor|teniente|tinent/i.test(cargo)) continue;
        if (yaN.has(normalize(nombre))) continue;
        yaN.add(normalize(nombre));
        contactos.push({ nombre, cargo, unidad: area, tel, email, web: '', fuente: f, url });
        if (email) ya.add(email);
        k++;
      }
      const genericos = (w.e || []).filter(([e]) => !ya.has(e));
      for (const [email, url] of genericos.slice(0, 8)) {
        ya.add(email);
        contactos.push({ nombre: '', cargo: 'Correo publicado en su web', unidad: g.names[i], tel: '', email, web: w.u || '', fuente: f, url });
        k++;
      }
      if (w.t?.length && !contactos.some((c) => c.tel === w.t[0])) { contactos.push({ nombre: '', cargo: 'Teléfono publicado en su web', unidad: g.names[i], tel: w.t.join(' · '), email: '', web: w.u || '', fuente: f, url: w.u || '' }); k++; }
    }
    fuentes.push({ n: 'Webs oficiales · contacto, transparencia y organigrama', ok: true, k, datos: `${[...sitios].filter((h) => W[h]).length} de ${sitios.size} webs con datos publicados` });
  }
  // prioridad: cargos directivos primero
  const peso = (c) => (/alcalde|alcaldesa|alcaldessa|director|directora|subdirector|subdirectora|secretari|president|gerente|jefe|jefa|delegad|consejer|conseller|viceconsejer|tinent|teniente/i.test(c.cargo) ? 0 : 1) + (c.nombre ? 0 : 1) + (c.email ? 0 : 0.5) + (c.concejal ? 0.2 : 0);
  contactos.sort((a, b) => peso(a) - peso(b));
  return { contactos, fuentes, fecha: hoy };
}
