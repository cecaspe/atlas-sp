// Otras fuentes de financiación para un cliente, además de la BDNS:
//  · Convocatorias de la UE abiertas o próximas (Portal de Financiación y Licitaciones, en directo) que encajan con sus
//    intereses. Los títulos están en inglés: los intereses se traducen con un glosario de temas.
//  · Instrumentos públicos de financiación permanentes (ENISA, CDTI, ICO) según el tipo de entidad. Sin importes: cambian y
//    se consultan en la web oficial.
// Los boletines autonómicos y provinciales no se consultan aparte: desde 2016 toda convocatoria se registra en la BDNS,
// que publica su extracto en el diario oficial (art. 20.8 de la Ley 38/2003, General de Subvenciones).
import { euConvocatorias } from '../data/provider.js';
import { esc, fecha, normalize, diasHasta } from '../util.js';

const GLOSARIO = {
  digital: ['digital', 'digitalisation', 'digitalization'], digitalizacion: ['digital', 'digitalisation'], 'transformacion digital': ['digital transformation'],
  'inteligencia artificial': ['artificial intelligence', ' ai '], ciberseguridad: ['cybersecurity', 'cyber'], datos: ['data'],
  'eficiencia energetica': ['energy efficiency'], energia: ['energy'], renovable: ['renewable'], autoconsumo: ['self-consumption', 'renewable'],
  hidrogeno: ['hydrogen'], clima: ['climate'], 'cambio climatico': ['climate'], descarbonizacion: ['decarbonisation', 'decarbonization'],
  'economia circular': ['circular'], residuos: ['waste'], agua: ['water'], biodiversidad: ['biodiversity'], 'medio ambiente': ['environment'],
  movilidad: ['mobility'], transporte: ['transport'], edificios: ['building'], rehabilitacion: ['renovation'], construccion: ['construction'],
  turismo: ['tourism'], cultura: ['culture', 'creative'], patrimonio: ['heritage'], audiovisual: ['audiovisual', 'media'],
  salud: ['health'], sanidad: ['health'], envejecimiento: ['ageing', 'aging'], social: ['social'], inclusion: ['inclusion'], igualdad: ['equality', 'gender'],
  educacion: ['education'], formacion: ['skills', 'training'], empleo: ['employment', 'jobs'], juventud: ['youth'], jovenes: ['youth'],
  investigacion: ['research'], innovacion: ['innovation'], emprendimiento: ['entrepreneur', 'start-up', 'startup'], pymes: ['sme'], pyme: ['sme'],
  industria: ['industr', 'manufacturing'], agricultura: ['agri', 'farm'], alimentacion: ['food'], pesca: ['fisher', 'aquaculture'], rural: ['rural'],
  forestal: ['forest'], espacio: ['space'], seguridad: ['security'], defensa: ['defence', 'defense'], migracion: ['migration'],
  ciudades: ['cities', 'urban'], urbano: ['urban'], semiconductores: ['semiconductor', 'chips'], biotecnologia: ['biotech'],
  comercio: ['trade', 'retail'], internacionalizacion: ['internationalisation', 'export'], deporte: ['sport'],
};

function terminosEN(intereses) {
  const out = new Set();
  for (const t of intereses) {
    const n = normalize(t);
    for (const [k, v] of Object.entries(GLOSARIO)) if (n.includes(k)) v.forEach((x) => out.add(x));
    if (/^[a-z0-9 -]+$/.test(n) && n.length > 3 && !Object.keys(GLOSARIO).some((k) => n.includes(k))) out.add(n); // ya en inglés
  }
  return [...out];
}

export async function convocatoriasUE(cli) {
  const int = [...(cli.intereses || []), ...(cli.ampliados || [])];
  const en = terminosEN(int);
  if (!en.length) return { en, l: [] };
  const todas = await euConvocatorias();
  const l = todas.filter((x) => { const t = ` ${(x.titulo + ' ' + x.convocatoria).toLowerCase()} `; return en.some((w) => t.includes(w)); })
    .sort((a, b) => (a.fin || '9999').localeCompare(b.fin || '9999'));
  return { en, l };
}

const EMPRESAS = ['autonomo', 'micro', 'pequena', 'mediana', 'grande'];
export const PERMANENTES = [
  { n: 'Préstamos participativos', org: 'ENISA (Ministerio de Industria y Turismo)', url: 'https://www.enisa.es/', para: ['micro', 'pequena', 'mediana'],
    d: 'Financiación sin garantías ni avales para pymes y empresas emergentes con un proyecto viable, con líneas para emprendedores y para crecimiento. Exige forma societaria y fondos propios.' },
  { n: 'Proyectos de I+D (PID)', org: 'CDTI', url: 'https://www.cdti.es/', para: EMPRESAS.filter((x) => x !== 'autonomo'),
    d: 'Ayuda parcialmente reembolsable para proyectos empresariales de investigación y desarrollo, individuales o en cooperación. Se puede pedir durante todo el año; hay que solicitarla antes de empezar el proyecto.' },
  { n: 'Línea Directa de Innovación (LIC)', org: 'CDTI', url: 'https://www.cdti.es/', para: EMPRESAS.filter((x) => x !== 'autonomo'),
    d: 'Préstamo para incorporar y adaptar tecnologías novedosas que mejoren la competitividad de la empresa.' },
  { n: 'Líneas de mediación', org: 'ICO (Instituto de Crédito Oficial)', url: 'https://www.ico.es/', para: EMPRESAS,
    d: 'Préstamos para inversión y liquidez de autónomos y empresas, que se piden a través de los bancos adheridos.' },
];

export function permanentes(cli) { return PERMANENTES.filter((p) => p.para.includes(cli.tipo)); }

export async function pintaOtras(box, cli) {
  const perm = permanentes(cli);
  box.innerHTML = `<div class="cliotras">
    <div class="clio"><h4>Convocatorias europeas abiertas o próximas <small>Portal de Financiación y Licitaciones de la UE · en directo</small></h4><div class="clieu"><div class="skeleton"></div></div></div>
    <div class="clio"><h4>Financiación pública permanente <small>todo el año · ${perm.length ? 'según su tipo de entidad' : 'no aplica a este tipo de entidad'}</small></h4>
      ${perm.map((p) => `<div class="cliperm"><b>${esc(p.n)}</b> · <span>${esc(p.org)}</span><p>${esc(p.d)}</p><a href="${p.url}" target="_blank" rel="noopener">Condiciones e importes vigentes en la web oficial ↗</a></div>`).join('') || '<div class="hint small">ENISA, CDTI e ICO se dirigen a autónomos y empresas.</div>'}
    </div></div>
    <div class="hint small" style="margin-top:6px">Los boletines autonómicos y provinciales no se consultan por separado: desde 2016 todas las convocatorias se registran en la BDNS, que publica su extracto en el diario oficial (art. 20.8 de la Ley General de Subvenciones), así que ya están en el listado de arriba. Las Cámaras de Comercio publican también sus programas en la BDNS.</div>`;
  const eu = box.querySelector('.clieu');
  try {
    const { en, l } = await convocatoriasUE(cli);
    if (!eu.isConnected) return;
    if (!en.length) { eu.innerHTML = '<div class="hint small">Añade intereses al cliente para buscar convocatorias europeas (se traducen al inglés: digitalización → digital…).</div>'; return; }
    eu.innerHTML = `<div class="hint small" style="margin-bottom:4px">Buscado en inglés: ${en.slice(0, 8).map(esc).join(', ')}. Suelen pedir consorcio internacional: revisa los requisitos.</div>` + (l.slice(0, 8).map((x) => {
      const d = diasHasta(x.fin);
      return `<a class="clieui" href="${esc(x.url)}" target="_blank" rel="noopener"><span class="tag ${x.estado === 'Abierta' ? 't-reg' : 't-tipo'}">${esc(x.estado)}</span> ${esc(x.titulo)} <small>${esc(x.prefijo)} · ${x.fin ? `cierra ${fecha(x.fin)}${d >= 0 ? ` (${d} d)` : ''}` : ''}</small></a>`;
    }).join('') || '<div class="hint small">Ninguna convocatoria europea abierta encaja ahora con sus intereses.</div>') + (l.length > 8 ? `<div class="hint small">y ${l.length - 8} más: búscalas en Fondos europeos › Convocatorias UE.</div>` : '');
  } catch (e) {
    if (eu.isConnected) eu.innerHTML = `<div class="note">El portal de la UE no responde ahora (${esc(e.message)}).</div>`;
  }
}
