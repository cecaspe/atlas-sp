// Qué hace un organismo, con independencia de que lo esté haciendo ahora mismo:
//  LICITA → tiene licitaciones en la base o es órgano de contratación registrado en la Plataforma de Contratación
//  AYUDAS → ha convocado ayudas o figura como órgano convocante en la BDNS
import { esc } from './util.js';

let G = null, BDNS = new Set(), PL = -1, CB = -1;
export function iniciaRoles(g, bdnsMap) {
  G = g;
  BDNS = new Set(Object.values(bdnsMap || {}).filter((v) => v != null && v >= 0));
  PL = g.tipos.indexOf('PL');
  CB = g.tipos.indexOf('BDNS');
}
export const licita = (i) => !!G && i >= 0 && (!!(G.flags[i] & 1) || G.tipo[i] === PL);
export const ayudas = (i) => !!G && i >= 0 && (!!(G.flags[i] & 2) || BDNS.has(i) || G.tipo[i] === CB);

export const TXT_LICITA = 'Licita: tiene licitaciones en la Plataforma de Contratación o es órgano de contratación registrado en ella (no tiene por qué estar licitando ahora).';
export const TXT_AYUDAS = 'Gestiona ayudas: ha convocado subvenciones o figura como órgano convocante en la BDNS (no tiene por qué tener una convocatoria abierta ahora).';

// Etiquetas HTML (fichas, listas, buscador)
export function chipsRol(i) {
  return (licita(i) ? `<span class="rol lic" title="${esc(TXT_LICITA)}">LICITA</span>` : '') + (ayudas(i) ? `<span class="rol sub" title="${esc(TXT_AYUDAS)}">AYUDAS</span>` : '');
}
