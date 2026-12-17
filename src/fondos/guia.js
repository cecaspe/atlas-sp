// Guía de la financiación europea para España: tipos de gestión, programas, quién los gestiona aquí y cómo se accede.
// Las convocatorias de gestión directa se leen en directo del Portal de Financiación y Licitaciones de la UE.
import { euConvocatorias } from '../data/provider.js';
import { esc, num, fecha, diasHasta, normalize, debounce, descargarCSV, FONDO_COLOR } from '../util.js';

export const TIPOS = [
  { id: 'compartida', nombre: 'Gestión compartida', color: '#2f6fd6',
    resumen: 'La Comisión transfiere el dinero a España y lo gestionan el Estado y las comunidades a través de programas plurianuales (2021-2027). Llega en forma de convocatorias autonómicas o estatales (BDNS) y de licitaciones cofinanciadas (PLACSP).' },
  { id: 'mrr', nombre: 'Mecanismo de Recuperación (Next Generation EU)', color: '#17825a',
    resumen: 'Subvenciones y préstamos ligados a reformas e inversiones del Plan de Recuperación (PRTR). España recibe pagos por hitos; los ministerios, comunidades y ayuntamientos convocan y licitan.' },
  { id: 'directa', nombre: 'Gestión directa', color: '#7a4fd0',
    resumen: 'La Comisión o sus agencias ejecutivas convocan directamente en Bruselas. Se presentan proyectos, normalmente en consorcio europeo, en el Portal de Financiación y Licitaciones de la UE.' },
  { id: 'financiera', nombre: 'Instrumentos financieros', color: '#b8892a',
    resumen: 'Préstamos, garantías y capital del Grupo BEI (BEI y FEI) e InvestEU, canalizados por el ICO, CERSA, bancos y fondos. No son subvenciones: financian proyectos que generan retorno.' },
];

export const PROGRAMAS = [
  // gestión compartida
  { id: 'FEDER', tipo: 'compartida', nombre: 'Fondo Europeo de Desarrollo Regional (FEDER)', flujo: 'FEDER',
    que: 'Innovación, digitalización, pymes, transición verde, movilidad urbana y desarrollo urbano sostenible (EDIL).',
    gestiona: 'Ministerio de Hacienda (D. G. de Fondos Europeos) y las comunidades autónomas con sus programas regionales; ayuntamientos como organismos intermedios.',
    quien: 'Administraciones, empresas, centros de investigación y entidades.', como: 'Convocatorias autonómicas y estatales (BDNS) y licitaciones cofinanciadas (PLACSP, marca FEDER).', bdns: 'FEDER' },
  { id: 'FSE', tipo: 'compartida', nombre: 'Fondo Social Europeo Plus (FSE+)', flujo: 'FSE+',
    que: 'Empleo, formación, inclusión social, igualdad y garantía infantil.',
    gestiona: 'Unidad Administradora del FSE (Ministerio de Trabajo) y comunidades autónomas.', quien: 'Administraciones, entidades sociales, centros de formación.', como: 'Convocatorias de empleo y formación (BDNS) y contratos públicos de servicios.', bdns: 'Fondo Social Europeo' },
  { id: 'FEADER', tipo: 'compartida', nombre: 'Fondo Europeo Agrícola de Desarrollo Rural (FEADER)', flujo: 'FEADER',
    que: 'Desarrollo rural, modernización agraria, medio ambiente rural, LEADER.',
    gestiona: 'Ministerio de Agricultura (FEGA) y consejerías de agricultura; LEADER a través de los Grupos de Acción Local.', quien: 'Explotaciones, cooperativas, ayuntamientos rurales, GAL.', como: 'Convocatorias autonómicas y de los GAL (BDNS).', bdns: 'FEADER' },
  { id: 'FEMPA', tipo: 'compartida', nombre: 'Fondo Europeo Marítimo, de Pesca y Acuicultura (FEMPA)', flujo: 'FEMPA',
    que: 'Pesca sostenible, acuicultura, economía azul y comunidades costeras.', gestiona: 'Secretaría General de Pesca y consejerías; grupos de acción local pesquera.', quien: 'Sector pesquero, cofradías, entidades costeras.', como: 'Convocatorias estatales y autonómicas (BDNS).', bdns: 'FEMP' },
  { id: 'FTJ', tipo: 'compartida', nombre: 'Fondo de Transición Justa (FTJ)',
    que: 'Diversificación económica de territorios dependientes del carbón y de industrias intensivas en emisiones.', gestiona: 'Ministerio para la Transición Ecológica e Instituto para la Transición Justa, con comunidades afectadas.', quien: 'Empresas, ayuntamientos y entidades de las zonas de transición justa.', como: 'Convocatorias (BDNS) en los territorios elegibles.', bdns: 'Transición Justa' },
  { id: 'INTERREG', tipo: 'compartida', nombre: 'Interreg · cooperación territorial europea',
    que: 'Proyectos transfronterizos y transnacionales: POCTEP (España-Portugal), POCTEFA (España-Francia-Andorra), SUDOE, Euro-MED, Espacio Atlántico, Interreg Europe, URBACT.', gestiona: 'Secretarías conjuntas de cada programa; en España coordina el Ministerio de Hacienda.', quien: 'Administraciones, universidades, agencias y entidades en consorcio con socios de otros países.', como: 'Convocatorias propias de cada programa (webs de cada Interreg).', bdns: 'Interreg' },
  { id: 'INTERIOR', tipo: 'compartida', nombre: 'Fondos de interior (FAMI, FSI, IGFV)',
    que: 'Asilo y migración, seguridad interior, gestión de fronteras.', gestiona: 'Ministerio del Interior y Ministerio de Inclusión.', quien: 'Administraciones y entidades sociales.', como: 'Convocatorias estatales (BDNS).', bdns: 'Asilo' },
  // MRR
  { id: 'MRR', tipo: 'mrr', nombre: 'Plan de Recuperación (MRR · Next Generation EU)', flujo: 'MRR',
    que: '31 componentes: rehabilitación, movilidad, digitalización de la administración y las pymes, renovables, ciencia, formación, turismo…', gestiona: 'Secretaría General de Fondos Europeos (autoridad responsable); IGAE (control); cada ministerio gestiona sus componentes.', quien: 'Administraciones, empresas, entidades (según convocatoria).', como: 'Convocatorias marcadas MRR en BDNS y licitaciones con marca PRTR en PLACSP.', bdns: 'MRR' },
  // gestión directa (prefijo de identificador en el Portal de la UE)
  { id: 'HORIZON', tipo: 'directa', prefijos: ['HORIZON', 'ERC', 'EIC', 'MSCA'], nombre: 'Horizonte Europa', flujo: 'HORIZONTE',
    que: 'Investigación e innovación: clústeres temáticos, misiones UE, Consejo Europeo de Innovación (EIC), becas MSCA y ERC.', gestiona: 'Comisión y agencias (REA, HaDEA, CINEA, EISMEA, ERCEA). En España: CDTI y Agencia Estatal de Investigación (puntos nacionales de contacto).', quien: 'Universidades, centros tecnológicos, empresas y administraciones en consorcio.', como: 'Portal de Financiación y Licitaciones de la UE.' },
  { id: 'LIFE', tipo: 'directa', prefijos: ['LIFE'], nombre: 'Programa LIFE (medio ambiente y clima)', flujo: 'LIFE',
    que: 'Naturaleza y biodiversidad, economía circular, mitigación y adaptación al cambio climático, transición a energía limpia.', gestiona: 'CINEA (agencia de la Comisión). En España: Ministerio para la Transición Ecológica (punto nacional de contacto LIFE).', quien: 'Administraciones, empresas, ONG y centros de investigación, solos o en consorcio.', como: 'Convocatoria anual en el Portal de Financiación y Licitaciones de la UE.' },
  { id: 'CEF', tipo: 'directa', prefijos: ['CEF'], nombre: 'Mecanismo Conectar Europa (CEF)', flujo: 'CEF',
    que: 'Infraestructuras europeas de transporte (TEN-T), energía y conectividad digital.', gestiona: 'CINEA y HaDEA. En España: ministerios de Transportes, Transición Ecológica y Transformación Digital.', quien: 'Administraciones, gestores de infraestructuras (ADIF, Puertos, REE…) y empresas.', como: 'Portal de Financiación y Licitaciones de la UE.' },
  { id: 'DIGITAL', tipo: 'directa', prefijos: ['DIGITAL'], nombre: 'Programa Europa Digital',
    que: 'Supercomputación, inteligencia artificial, ciberseguridad, competencias digitales y polos europeos de innovación digital.', gestiona: 'HaDEA y Centro Europeo de Competencia en Ciberseguridad. En España: Ministerio para la Transformación Digital.', quien: 'Empresas, administraciones y centros tecnológicos.', como: 'Portal de Financiación y Licitaciones de la UE.' },
  { id: 'ERASMUS', tipo: 'directa', prefijos: ['ERASMUS', 'ESC'], nombre: 'Erasmus+ y Cuerpo Europeo de Solidaridad',
    que: 'Educación, formación profesional, juventud y deporte.', gestiona: 'EACEA (parte centralizada). En España, la parte descentralizada la gestionan SEPIE e INJUVE.', quien: 'Centros educativos, universidades, entidades juveniles y deportivas, administraciones.', como: 'Portal de la UE (centralizada) y convocatorias de SEPIE e INJUVE (descentralizada).' },
  { id: 'CREA', tipo: 'directa', prefijos: ['CREA'], nombre: 'Europa Creativa', que: 'Cultura y sector audiovisual.', gestiona: 'EACEA. En España: Oficina Europa Creativa España.', quien: 'Entidades culturales, productoras, administraciones culturales.', como: 'Portal de Financiación y Licitaciones de la UE.' },
  { id: 'EU4H', tipo: 'directa', prefijos: ['EU4H'], nombre: 'EU4Health (salud)', que: 'Sistemas sanitarios, prevención, preparación ante crisis sanitarias.', gestiona: 'HaDEA. En España: Ministerio de Sanidad.', quien: 'Administraciones sanitarias, hospitales, ONG.', como: 'Portal de Financiación y Licitaciones de la UE.' },
  { id: 'SMP', tipo: 'directa', prefijos: ['SMP', 'COSME'], nombre: 'Programa para el Mercado Único', que: 'Competitividad de pymes, clústeres, normalización, protección del consumidor.', gestiona: 'EISMEA.', quien: 'Pymes, clústeres, agencias de desarrollo.', como: 'Portal de Financiación y Licitaciones de la UE.' },
  { id: 'INNOV', tipo: 'directa', prefijos: ['INNOVFUND'], nombre: 'Fondo de Innovación', que: 'Tecnologías limpias a gran escala: hidrógeno, almacenamiento, captura de carbono, industria descarbonizada.', gestiona: 'CINEA.', quien: 'Empresas y consorcios industriales.', como: 'Portal de Financiación y Licitaciones de la UE.' },
  { id: 'CERV', tipo: 'directa', prefijos: ['CERV', 'JUST'], nombre: 'Ciudadanía, Igualdad, Derechos y Valores (CERV) y Justicia', que: 'Igualdad, derechos, participación democrática, hermanamientos de ciudades, justicia.', gestiona: 'EACEA y Comisión.', quien: 'Ayuntamientos, ONG, administraciones.', como: 'Portal de Financiación y Licitaciones de la UE.' },
  { id: 'TSI', tipo: 'directa', prefijos: ['TSI'], nombre: 'Instrumento de Apoyo Técnico (TSI)', flujo: 'IAT',
    que: 'Asistencia técnica de la Comisión a administraciones para diseñar y aplicar reformas. Oportunidad directa para consultoras.', gestiona: 'DG REFORM. En España: Secretaría General de Fondos Europeos coordina las solicitudes.', quien: 'Las administraciones lo solicitan; la Comisión contrata la asistencia (licitaciones de la UE).', como: 'Solicitud anual de las administraciones a través del Estado miembro.' },
  { id: 'OTROS', tipo: 'directa', prefijos: [], nombre: 'Otros programas de gestión directa', que: 'Euratom, defensa (EDF), protección civil (UCPM), agricultura (promoción), pesca (EMFAF directa), etc.', gestiona: 'Comisión y agencias.', quien: 'Según programa.', como: 'Portal de Financiación y Licitaciones de la UE.' },
  // instrumentos financieros
  { id: 'BEI', tipo: 'financiera', nombre: 'Préstamos del Banco Europeo de Inversiones (BEI)', que: 'Grandes proyectos públicos y privados: infraestructuras, vivienda asequible, energía, agua, I+D.', gestiona: 'BEI, directamente o a través de bancos e ICO. Asistencia técnica gratuita: JASPERS, ELENA, Advisory Hub.', quien: 'Administraciones (comunidades, grandes ayuntamientos), empresas públicas y privadas.', como: 'Negociación directa con el BEI o con bancos intermediarios.' },
  { id: 'INVESTEU', tipo: 'financiera', nombre: 'InvestEU y Fondo Europeo de Inversiones (FEI)', que: 'Garantías y capital para pymes, innovación, infraestructuras sostenibles y capacidades.', gestiona: 'FEI y socios ejecutores (ICO, CERSA, sociedades de garantía, fondos de capital).', quien: 'Pymes y empresas a través de su banco o fondo.', como: 'Productos financieros de entidades intermediarias.' },
];

const PREFIJO_A_PROGRAMA = {};
for (const p of PROGRAMAS) for (const x of p.prefijos || []) PREFIJO_A_PROGRAMA[x] = p.id;
// el estado del Portal a veces queda desfasado: se recalcula con las fechas y se descartan las ya cerradas
async function vigentes() {
  const hoy = new Date().toISOString().slice(0, 10);
  return (await euConvocatorias()).filter((c) => !c.fin || c.fin.slice(0, 10) >= hoy)
    .map((c) => ({ ...c, estado: c.inicio && c.inicio.slice(0, 10) > hoy ? 'Próxima' : 'Abierta' }));
}
export const programaDe = (c) => PREFIJO_A_PROGRAMA[c.prefijo] || (c.prefijo === 'ESC' ? 'ERASMUS' : 'OTROS');

export class GuiaFondos {
  constructor(col, { panel, flujos, actions }) {
    this.col = col;
    this.panel = panel;
    this.flujos = flujos;
    this.a = actions;
    this.modo = 'guia';
  }

  pinta() {
    const tarjetasFlujo = this.flujos.filter((f) => f.ejecutores.length).map((f) => {
      const tot = f.ejecutores.reduce((s, e) => s + e[2] + e[5], 0);
      return `<div class="fcard" data-f="${f.id}" style="--c:${FONDO_COLOR[f.id]}"><b>${esc(f.name)}</b><div class="m">${(tot / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 0 })} M€ · ${num(f.ejecutores.length)} organismos ejecutores</div></div>`;
    }).join('');
    this.col.innerHTML = `<div class="colh"><div class="kicker">Fondos europeos</div><h3>Dinero europeo para España</h3>
      <div class="segs" style="margin-top:10px"><button data-m="guia" class="${this.modo === 'guia' ? 'on' : ''}">Guía</button><button data-m="conv" class="${this.modo === 'conv' ? 'on' : ''}">Convocatorias UE</button><button data-m="flujos" class="${this.modo === 'flujos' ? 'on' : ''}">Flujos</button></div></div>
      <div class="fbody">${this.modo === 'guia' ? TIPOS.map((t) => `<div class="ftipo" style="--c:${t.color}"><b>${esc(t.nombre)}</b><p>${esc(t.resumen)}</p>
          ${PROGRAMAS.filter((p) => p.tipo === t.id).map((p) => `<button class="fprog" data-p="${p.id}">${esc(p.nombre)}<span class="eu-n" data-n="${p.id}"></span></button>`).join('')}</div>`).join('')
        : this.modo === 'flujos' ? `<p class="hint small" style="padding:6px 12px">Elige un fondo para animar su recorrido por las administraciones hasta los contratos con el sector privado.</p>${tarjetasFlujo}`
        : `<div class="ftipo" style="--c:#7a4fd0"><b>Cómo presentarse</b><p>Las convocatorias de gestión directa se piden en el Portal de Financiación y Licitaciones de la UE, casi siempre en consorcio con socios de varios países. El listado de la derecha se lee en directo de ese portal; pulsa una para abrir su ficha oficial.</p>
          <a class="fprog" href="https://ec.europa.eu/info/funding-tenders/opportunities/portal/screen/home" target="_blank" rel="noopener">Portal de Financiación y Licitaciones ↗</a>
          <a class="fprog" href="https://ec.europa.eu/info/funding-tenders/opportunities/portal/screen/how-to-participate/partner-search" target="_blank" rel="noopener">Búsqueda de socios ↗</a>
          <a class="fprog" href="https://www.horizonteeuropa.es/" target="_blank" rel="noopener">Horizonte Europa en España (CDTI) ↗</a>
          <a class="fprog" href="https://www.miteco.gob.es/es/ministerio/servicios/ayudas-subvenciones/programa-life.html" target="_blank" rel="noopener">Punto de contacto LIFE (MITECO) ↗</a>
          <a class="fprog" href="https://www.sepie.es/" target="_blank" rel="noopener">Erasmus+ descentralizado (SEPIE) ↗</a></div>
          <div class="ftipo" style="--c:#2f6fd6"><b>Y el resto del dinero europeo</b><p>FEDER, FSE+, FEADER y Plan de Recuperación llegan como convocatorias españolas: búscalas en Subvenciones (BDNS) o en las licitaciones con financiación UE.</p></div>`}</div>`;
    this.col.onclick = (e) => {
      const m = e.target.closest('[data-m]');
      if (m) { this.modo = m.dataset.m; this.pinta(); if (this.modo === 'conv') this.convocatorias(); return; }
      const p = e.target.closest('[data-p]');
      if (p) return this.programa(p.dataset.p);
      const f = e.target.closest('[data-f]');
      if (f) this.a.showFlow(f.dataset.f);
    };
    if (this.modo === 'guia') this.#contadores();
  }

  async #contadores() {
    try {
      const todas = await vigentes();
      const n = {};
      for (const c of todas) { const p = programaDe(c); n[p] = (n[p] || 0) + 1; }
      this.col.querySelectorAll('[data-n]').forEach((s) => { const k = n[s.dataset.n]; if (k) s.textContent = `${k} abiertas o próximas`; });
    } catch { /* sin conexión: la guía sigue siendo útil */ }
  }

  // ficha de un programa en el panel derecho
  async programa(id) {
    this.panel.externo(id, () => this.programa(id));
    const p = PROGRAMAS.find((x) => x.id === id);
    const t = TIPOS.find((x) => x.id === p.tipo);
    const el = this.panel.body;
    el.innerHTML = `<div class="phead" style="--c:${t.color}"><div class="kicker">${esc(t.nombre)}</div><h2>${esc(p.nombre)}</h2></div>
      <div class="bin" style="padding-top:14px"><dl class="dl">
        <dt>Qué financia</dt><dd>${esc(p.que)}</dd><dt>Quién lo gestiona en España</dt><dd>${esc(p.gestiona)}</dd>
        <dt>Quién puede optar</dt><dd>${esc(p.quien)}</dd><dt>Cómo se accede</dt><dd>${esc(p.como)}</dd></dl>
        <div class="fp-acc">${p.flujo ? `<button class="btn mini primary" data-fp="flujo">Ver su flujo de dinero</button>` : ''}
        ${p.bdns ? `<button class="btn mini" data-fp="bdns">Convocatorias en España (BDNS)</button><button class="btn mini" data-fp="lic">Licitaciones cofinanciadas</button>` : ''}</div></div>
      ${p.tipo === 'directa' ? '<div class="bin"><h4 class="fp-h">Convocatorias abiertas y próximas <span class="src vivo"><span class="live-dot"></span>Portal de la UE en directo</span></h4><div class="fp-list"><div class="loadingbar"></div></div></div>' : ''}`;
    this.panel.open();
    el.onclick = (e) => {
      const b = e.target.closest('[data-fp]');
      if (!b) return;
      if (b.dataset.fp === 'flujo') this.a.showFlow(p.flujo);
      if (b.dataset.fp === 'bdns') this.a.openSubvenciones({ s: { modo_busq: 'conv', organos: null, organoNombre: '', texto: p.id === 'MRR' ? '' : p.bdns, situacion: 'abiertas', modo: '1', servicio: '', mrr: p.id === 'MRR' } });
      if (b.dataset.fp === 'lic') this.a.openExplorer({ params: { fondo: { FEDER: 'FEDER', FSE: 'FSE+', FEADER: 'FEADER', FEMPA: 'FEMP', MRR: 'PRTR' }[p.id] || 'OFE', estados: ['PUB'] } });
    };
    if (p.tipo === 'directa') {
      try {
        const lista = (await vigentes()).filter((c) => programaDe(c) === id).sort((a, b) => (a.fin || '9').localeCompare(b.fin || '9'));
        el.querySelector('.fp-list').innerHTML = lista.slice(0, 60).map((c) => this.#fila(c)).join('') || '<div class="hint small">Ninguna abierta ahora mismo.</div>';
      } catch (e) {
        el.querySelector('.fp-list').innerHTML = `<div class="note">El Portal de la UE no responde (${esc(e.message)}).</div>`;
      }
    }
  }

  #fila(c) {
    const d = diasHasta(c.fin);
    return `<a class="trow" href="${esc(c.url)}" target="_blank" rel="noopener" style="display:block;text-decoration:none"><div class="tt">${esc(c.titulo)}</div>
      <div class="tm"><span class="est ${c.estado === 'Abierta' ? 'est-abierta' : 'est-PRE'}">${c.estado}${c.estado === 'Próxima' && c.inicio ? ` · abre ${fecha(c.inicio)}` : ''}</span>
      <code>${esc(c.id)}</code>${c.fin ? `<span class="plazo">cierra ${fecha(c.fin)}${d != null && d >= 0 ? ` · ${d} d` : ''}</span>` : ''}</div>
      ${c.convocatoria ? `<div class="adj" style="color:var(--ink3)">${esc(c.convocatoria)}</div>` : ''}</a>`;
  }

  // buscador de convocatorias UE en el panel derecho
  async convocatorias() {
    this.panel.externo('convocatorias-ue', () => this.convocatorias());
    const el = this.panel.body;
    el.innerHTML = `<div class="phead" style="--c:#7a4fd0"><div class="kicker">Gestión directa · ${'<span class="src vivo"><span class="live-dot"></span>Portal de la UE en directo</span>'}</div><h2>Convocatorias europeas abiertas y próximas</h2></div>
      <div class="bin" style="padding-top:12px"><div class="grid2"><input type="search" name="eu-q" placeholder="Palabras: climate, digital, mobility, water…">
        <select name="eu-p"><option value="">Todos los programas</option>${PROGRAMAS.filter((p) => p.tipo === 'directa').map((p) => `<option value="${p.id}">${esc(p.nombre)}</option>`).join('')}</select></div>
        <div class="grid2" style="margin-top:8px"><select name="eu-e"><option value="">Abiertas y próximas</option><option>Abierta</option><option>Próxima</option></select>
        <button class="btn" data-csv>Exportar CSV</button></div>
        <div class="hint small" style="padding:8px 0 0">Los textos de la Comisión están en inglés: busca en inglés (p. ej. «circular», «heritage», «health»).</div></div>
      <div class="bin"><div class="eu-res"><div class="loadingbar"></div></div></div>`;
    this.panel.open();
    let todas = [];
    const filtra = () => {
      const q = normalize(el.querySelector('[name=eu-q]').value.trim());
      const p = el.querySelector('[name=eu-p]').value, e = el.querySelector('[name=eu-e]').value;
      const r = todas.filter((c) => (!p || programaDe(c) === p) && (!e || c.estado === e) && (!q || q.split(/\s+/).every((w) => normalize(`${c.titulo} ${c.convocatoria} ${c.id}`).includes(w))))
        .sort((a, b) => (a.fin || '9').localeCompare(b.fin || '9'));
      this.res = r;
      el.querySelector('.eu-res').innerHTML = `<div class="hint small" style="padding:0 0 8px"><b>${num(r.length)}</b> de ${num(todas.length)} convocatorias</div>` + r.slice(0, 120).map((c) => this.#fila(c)).join('');
    };
    try {
      todas = await vigentes();
      filtra();
    } catch (e) {
      el.querySelector('.eu-res').innerHTML = `<div class="note">El Portal de la UE no responde (${esc(e.message)}).</div>`;
    }
    el.oninput = debounce(filtra, 250);
    el.onclick = (e) => { if (e.target.closest('[data-csv]')) descargarCSV('convocatorias_UE.csv', (this.res || []).map((c) => ({ id: c.id, titulo: c.titulo, convocatoria: c.convocatoria, programa: programaDe(c), estado: c.estado, inicio: c.inicio, fin: c.fin, enlace: c.url }))); };
  }
}
