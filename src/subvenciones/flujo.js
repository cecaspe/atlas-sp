// Flujo del dinero de UNA convocatoria: fondo (UE) → autoridad nacional → administración → órgano → beneficiarios.
// Importes: presupuesto oficial de la convocatoria y concesiones reales registradas en BDNS (en directo).
import { eur, num } from '../util.js';

// fondo europeo declarado en la convocatoria -> id de flujos.json
export function fondoDeConvocatoria(c) {
  const t = [(c.fondos || []).map((f) => f.descripcion).join(' '), c.mrr ? 'MRR' : ''].join(' ').toUpperCase();
  if (/MRR|RECUPERACI|NEXT ?GEN/.test(t)) return 'MRR';
  if (/FEDER|DESARROLLO REGIONAL/.test(t)) return 'FEDER';
  if (/FSE|SOCIAL EUROPEO/.test(t)) return 'FSE+';
  if (/FEADER|AGR[IÍ]COLA DE DESARROLLO/.test(t)) return 'FEADER';
  if (/FEMP|MAR[IÍ]TIMO/.test(t)) return 'FEMPA';
  return null;
}

export function flujoConvocatoria(g, flujos, c, orgIdx, conc) {
  const fid = fondoDeConvocatoria(c);
  const F0 = fid ? flujos.find((f) => f.id === fid) : null;
  const ruta = [];
  if (F0) {
    for (const id of [F0.origen, F0.autoridad]) if (id && g.index.has(id)) ruta.push(g.index.get(id));
  }
  // cadena administrativa hasta el órgano convocante, desde su administración (sin agrupaciones)
  const anc = [];
  for (let p = orgIdx; p >= 0; p = g.parent[p]) anc.unshift(p);
  const grp = new Set(['GRP', 'RAIZ']);
  const desde = anc.findIndex((n) => !grp.has(g.tipos[g.tipo[n]]));
  for (const n of anc.slice(Math.max(0, desde))) if (!ruta.includes(n)) ruta.push(n);
  const imp = c.presupuestoTotal || 0;
  const edges = [];
  for (let k = 0; k < ruta.length - 1; k++) edges.push([ruta[k], ruta[k + 1], imp, 1]);
  const benef = (c.tiposBeneficiarios || []).map((b) => b.descripcion.toLowerCase()).join(', ');
  return {
    id: fid || 'CONV',
    name: c.descripcion,
    origen: g.ids[ruta[0]],
    edges,
    ejecutores: [],
    salidas: [{
      i: orgIdx,
      titulo: 'Beneficiarios',
      texto: conc && conc.n ? `${num(conc.n)} concesiones · ${eur(conc.suma)}` : `${eur(imp)} convocados`,
      title: `Beneficiarios: ${benef}`,
    }],
  };
}
