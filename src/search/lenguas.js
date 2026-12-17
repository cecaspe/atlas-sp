// Equivalencias entre castellano, catalán/valenciano, gallego y euskera para buscar organismos,
// y variantes de topónimos. Cada término se reduce a una forma canónica antes de indexar y de buscar.
import { normalize } from '../util.js';

const GRUPOS = [
  // tipos de órgano
  ['consejeria', 'conselleria', 'conselleira', 'sailburutza', 'saila'],
  ['departamento', 'departament', 'departamentu'],
  ['ayuntamiento', 'concello', 'ajuntament', 'udala', 'udaletxea', 'ayto', 'aytos', 'municipio'],
  ['diputacion', 'diputacio', 'deputacion', 'aldundia'],
  ['direccion', 'direccio', 'zuzendaritza'],
  ['general', 'xeral', 'nagusia'],
  ['secretaria', 'secretaria', 'idazkaritza'],
  ['subdireccion', 'subdireccio'],
  ['servicio', 'servei', 'servizo', 'zerbitzua', 'zerbitzu'],
  ['instituto', 'institut', 'institutua'],
  ['agencia', 'agencia', 'agentzia'],
  ['gobierno', 'govern', 'goberno', 'jaurlaritza'],
  ['vicepresidencia', 'vicepresidencia', 'lehendakariordetza'],
  ['presidencia', 'presidencia', 'lehendakaritza'],
  ['universidad', 'universitat', 'universidade', 'unibertsitatea'],
  ['fundacion', 'fundacio', 'fundazioa'],
  ['consorcio', 'consorci', 'partzuergoa'],
  ['mancomunidad', 'mancomunitat', 'mancomunidade', 'mankomunitatea'],
  // materias
  ['industria', 'industria', 'industriaren'],
  ['economia', 'economia', 'ekonomia'],
  ['hacienda', 'hisenda', 'facenda', 'ogasuna'],
  ['empleo', 'ocupacio', 'treball', 'emprego', 'enplegu', 'lan'],
  ['educacion', 'educacio', 'hezkuntza', 'ensenanza', 'ensenyament'],
  ['sanidad', 'sanitat', 'sanidade', 'osasun', 'osasuna'],
  ['salud', 'salut', 'saude'],
  ['cultura', 'kultura'],
  ['turismo', 'turisme', 'turismoa'],
  ['medio', 'medi', 'ingurumen'],
  ['ambiente', 'ambient'],
  ['vivienda', 'habitatge', 'vivenda', 'etxebizitza'],
  ['agricultura', 'agricultura', 'nekazaritza'],
  ['innovacion', 'innovacio', 'berrikuntza'],
  ['comercio', 'comerc', 'comercio', 'merkataritza'],
  ['energia', 'energia', 'energia'],
  ['justicia', 'justicia', 'xustiza', 'justizia'],
  ['bienestar', 'benestar', 'benestar'],
  ['derechos', 'drets', 'dereitos'],
  ['sociales', 'socials'],
  ['igualdad', 'igualtat', 'igualdade', 'berdintasun'],
  ['territorio', 'territori'],
  ['transporte', 'transport', 'transportes'],
  ['movilidad', 'mobilitat', 'mobilidade', 'mugikortasun'],
  ['infraestructuras', 'infraestructures', 'infraestruturas', 'azpiegitura'],
  ['digital', 'digitala'],
  ['juventud', 'joventut', 'xuventude', 'gazteria'],
  ['deportes', 'esports', 'deportes', 'kirol'],
  // territorios
  ['valencia', 'valenciana', 'valencians', 'comunitat'],
  ['cataluna', 'catalunya', 'catalonia', 'catalana'],
  ['vasco', 'euskadi', 'basque', 'vasca'],
  ['galicia', 'galiza', 'galega', 'gallega'],
  ['baleares', 'balears', 'balear'],
  ['navarra', 'nafarroa', 'navarro'],
  ['alicante', 'alacant'],
  ['castellon', 'castello'],
  ['girona', 'gerona'],
  ['lleida', 'lerida'],
  ['ourense', 'orense'],
  ['gipuzkoa', 'guipuzcoa'],
  ['bizkaia', 'vizcaya'],
  ['alava', 'araba'],
  ['coruna', 'corunha'],
  ['andalucia', 'andaluza', 'andaluz'],
  ['aragon', 'aragonesa'],
  ['asturias', 'asturies', 'principado'],
  ['canarias', 'canaria', 'canario'],
  ['castilla', 'castellana'],
  ['leon', 'leonesa'],
  ['madrid', 'madrilena'],
  ['murcia', 'murciana'],
  ['extremadura', 'extremena'],
  ['rioja', 'riojana'],
  ['cantabria', 'cantabra'],
];

const CANON = new Map();
for (const g of GRUPOS) for (const t of g) CANON.set(normalize(t).replace(/[^a-z0-9]/g, ''), g[0]);

// palabras vacías (en las cuatro lenguas) que no deben exigirse en una búsqueda AND
export const VACIAS = new Set('de del la las el los y e i en para por a al o u d l da do das dos des els les et eta ko ren'.split(' '));

export function canon(t) {
  const n = normalize(t).replace(/[^a-z0-9.]/g, '');
  if (!n || VACIAS.has(n)) return null;
  return CANON.get(n) || n;
}

// Nombres de comunidad (por código INE) con sus variantes, para el campo de contexto territorial
export const CCAA_VARIANTES = {
  '01': 'Andalucía Junta de Andalucía', '02': 'Aragón Gobierno de Aragón', '03': 'Asturias Principado de Asturias',
  '04': 'Illes Balears Baleares Govern', '05': 'Canarias Gobierno de Canarias', '06': 'Cantabria Gobierno de Cantabria',
  '07': 'Castilla y León Junta de Castilla y León', '08': 'Castilla-La Mancha Junta de Comunidades', '09': 'Cataluña Catalunya Generalitat de Catalunya',
  '10': 'Comunitat Valenciana Comunidad Valenciana Valencia Generalitat Valenciana', '11': 'Extremadura Junta de Extremadura',
  '12': 'Galicia Xunta de Galicia', '13': 'Comunidad de Madrid Madrid', '14': 'Región de Murcia Murcia', '15': 'Navarra Nafarroa Gobierno de Navarra',
  '16': 'País Vasco Euskadi Gobierno Vasco', '17': 'La Rioja Gobierno de La Rioja', '18': 'Ceuta', '19': 'Melilla',
};

// términos territoriales (se buscan también en el contexto, no se exigen en el nombre)
export const TERRITORIALES = new Set(GRUPOS.slice(GRUPOS.findIndex((g) => g[0] === 'valencia')).map((g) => g[0]));
