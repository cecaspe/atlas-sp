// Territorio: comunidades, provincias y municipios de España conectados con el universo de organismos.
// Sin mapa base externo (coste cero, sin claves): límites del INE vía es-atlas.
import { eur, num, esc, normalize, ADMIN_STYLE } from '../util.js';
import { caDe } from '../contexto.js';
import { botonesVista } from '../visor.js';
import { chipsRol } from '../roles.js';

const METRICAS = {
  lic_imp: { label: 'Importe licitado (lugar de ejecución)', fmt: eur, color: ['#e3ecfb', '#9dbcf0', '#2f6fd6', '#123e86'] },
  abiertas_imp: { label: 'Licitaciones en plazo (importe)', fmt: eur, color: ['#e3f4ec', '#94d3b5', '#17825a', '#0b4a33'] },
  prtr_imp: { label: 'Licitado con fondos PRTR', fmt: eur, color: ['#e3f4ec', '#94d3b5', '#17825a', '#0b4a33'] },
  feder_imp: { label: 'Licitado con FEDER', fmt: eur, color: ['#e3ecfb', '#9dbcf0', '#2f6fd6', '#123e86'] },
  lic_n: { label: 'Nº de licitaciones', fmt: num, color: ['#fbf1dc', '#e8c27a', '#b8892a', '#6b4a0c'] },
  sub_n: { label: 'Convocatorias de ayudas de EELL (12 m)', fmt: num, color: ['#f8e6ef', '#e09cc0', '#b8407f', '#6a1d45'] },
  orgs: { label: 'Órganos que licitan', fmt: num, color: ['#eee7fb', '#bea6ec', '#7a4fd0', '#3e2380'] },
};
const CANARIAS = new Set(['35', '38']);
const mover = (coords) => coords.map((c) => (typeof c[0] === 'number' ? [c[0] + 6.5, c[1] + 7.2] : mover(c)));
const bbox = (geom) => {
  let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
  const rec = (c) => (typeof c[0] === 'number' ? ((x0 = Math.min(x0, c[0])), (y0 = Math.min(y0, c[1])), (x1 = Math.max(x1, c[0])), (y1 = Math.max(y1, c[1]))) : c.forEach(rec));
  rec(geom.coordinates);
  return [[x0, y0], [x1, y1]];
};

export class SpainMap {
  constructor(el, { graph, meta, actions }) {
    this.el = el;
    this.g = graph;
    this.meta = meta;
    this.a = actions;
    this.metric = 'lic_imp';
    this.ready = null;
    // índices territorio → organismos
    this.porMuni = new Map(); // ine5 -> [idx]
    this.porProv = new Map(); // prov -> [idx]
    this.ayto = new Map(); // ine5 -> idx del ayuntamiento
    graph.geo.forEach((gcode, i) => {
      if (!gcode) return;
      if (gcode[0] === 'm') {
        const m = gcode.slice(1);
        (this.porMuni.get(m) || this.porMuni.set(m, []).get(m)).push(i);
        if (/^L01\d{6}$/.test(graph.ids[i])) this.ayto.set(m, i);
        const p = m.slice(0, 2);
        (this.porProv.get(p) || this.porProv.set(p, []).get(p)).push(i);
      } else (this.porProv.get(gcode.slice(1)) || this.porProv.set(gcode.slice(1), []).get(gcode.slice(1))).push(i);
    });
  }

  async show() {
    this.ready ??= this.#init();
    await this.ready;
    this.map.resize();
  }

  async #init() {
    const [mlMod, workerMod, topo, mun, datos] = await Promise.all([
      import('maplibre-gl'),
      import('maplibre-gl/dist/maplibre-gl-worker.mjs?url'),
      import('topojson-client'),
      import('es-atlas/es/municipalities.json'),
      fetch(new URL('data/mapa.json', document.baseURI)).then((r) => r.json()),
      import('maplibre-gl/dist/maplibre-gl.css'),
    ]);
    const maplibregl = mlMod.default?.Map ? mlMod.default : mlMod;
    maplibregl.setWorkerUrl?.(workerMod.default);
    const T = mun.default || mun;
    const prov = topo.feature(T, T.objects.provinces);
    const ccaa = topo.feature(T, T.objects.autonomous_regions);
    const munis = topo.feature(T, T.objects.municipalities);
    const g = this.g;
    for (const f of prov.features) {
      if (CANARIAS.has(f.id)) f.geometry.coordinates = mover(f.geometry.coordinates);
      const d = datos.provincias[f.id] || {};
      f.properties = { ...f.properties, ine: f.id, ...Object.fromEntries(Object.keys(METRICAS).map((k) => [k, d[k] || 0])) };
    }
    for (const f of ccaa.features) if (f.id === '05') f.geometry.coordinates = mover(f.geometry.coordinates);
    for (const f of munis.features) {
      if (CANARIAS.has(f.id.slice(0, 2))) f.geometry.coordinates = mover(f.geometry.coordinates);
      const i = this.ayto.get(f.id);
      f.properties = { ...f.properties, ine: f.id, rama: i != null ? g.tot_imp[i] : 0, conv: i != null ? g.sub_n[i] : 0, n: (this.porMuni.get(f.id) || []).length };
    }
    this.prov = prov; this.ccaa = ccaa; this.munis = munis; this.datos = datos;
    // índice de búsqueda territorial
    this.lugares = [
      ...ccaa.features.map((f) => ({ t: 'ccaa', id: f.id, n: f.properties.name, f })),
      ...prov.features.map((f) => ({ t: 'prov', id: f.id, n: f.properties.name, f })),
      ...munis.features.map((f) => ({ t: 'muni', id: f.id, n: f.properties.name, f, p: prov.features.find((p) => p.id === f.id.slice(0, 2))?.properties.name })),
    ].map((l) => ({ ...l, k: normalize(l.n) }));

    this.el.innerHTML = `<div class="mapc"></div>
      <div class="mapctl"><div class="kicker">Territorio</div><h3>España, de la comunidad al municipio</h3>
        <div class="mapbusca"><input type="search" placeholder="Buscar municipio, provincia o comunidad…"><div class="mapsug"></div></div>
        <label class="hint small" style="padding:0">Color de las provincias</label>
        <select class="metric">${Object.entries(METRICAS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select>
        <div class="maplegend"></div>
        <div class="hint small" style="padding:0">Acércate para ver los municipios (color: importe licitado por su ayuntamiento y dependientes). Pulsa cualquier territorio para ver sus organismos.</div></div>
      <div class="mapcard"></div>
      <div class="maptip"></div>`;
    this.tip = this.el.querySelector('.maptip');
    this.el.querySelector('.metric').addEventListener('change', (e) => this.setMetric(e.target.value));
    this.#buscador();

    const map = (this.map = new maplibregl.Map({
      container: this.el.querySelector('.mapc'),
      style: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f2f4f8' } }] },
      center: [-4.2, 39.2], zoom: 5.1, pitch: 40, bearing: -10, attributionControl: false, maxZoom: 13,
    }));
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.addControl(new maplibregl.AttributionControl({ customAttribution: 'Límites: INE vía es-atlas · Datos: PLACSP, BDNS, DIR3' }));
    await new Promise((r) => map.on('load', r));
    map.addSource('prov', { type: 'geojson', data: prov, promoteId: 'ine' });
    map.addSource('ccaa', { type: 'geojson', data: ccaa, promoteId: 'id' });
    map.addSource('muni', { type: 'geojson', data: munis, promoteId: 'ine' });
    map.addLayer({ id: 'base', type: 'fill', source: 'prov', paint: { 'fill-color': '#e6ebf2' } });
    map.addLayer({ id: 'ext', type: 'fill-extrusion', source: 'prov', maxzoom: 6.6, paint: {} });
    // municipios: aparecen al acercarse
    const maxR = Math.max(1, ...munis.features.map((f) => f.properties.rama));
    map.addLayer({ id: 'muni-fill', type: 'fill', source: 'muni', minzoom: 6.2, paint: {
      'fill-color': ['case', ['boolean', ['feature-state', 'sel'], false], '#b8892a', ['boolean', ['feature-state', 'hover'], false], '#f0d9a6',
        ['interpolate', ['linear'], ['sqrt', ['/', ['get', 'rama'], maxR]], 0, '#eef2f8', 0.05, '#c9daf6', 0.2, '#7fa6e8', 1, '#123e86']],
      'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6.2, 0, 7, 0.95] } });
    map.addLayer({ id: 'muni-line', type: 'line', source: 'muni', minzoom: 6.8, paint: { 'line-color': '#ffffff', 'line-width': 0.4 } });
    map.addLayer({ id: 'muni-sel', type: 'line', source: 'muni', paint: { 'line-color': '#b8892a', 'line-width': ['case', ['boolean', ['feature-state', 'sel'], false], 3, 0] } });
    map.addLayer({ id: 'lines', type: 'line', source: 'prov', paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.8, 8, 2] } });
    map.addLayer({ id: 'ccaa-line', type: 'line', source: 'ccaa', paint: { 'line-color': '#1b4f9c', 'line-width': 1.3, 'line-opacity': 0.5 } });
    map.addLayer({ id: 'ccaa-sel', type: 'line', source: 'ccaa', paint: { 'line-color': '#b8892a', 'line-width': ['case', ['boolean', ['feature-state', 'sel'], false], 3, 0] } });
    map.addLayer({ id: 'prov-sel', type: 'line', source: 'prov', paint: { 'line-color': '#b8892a', 'line-width': ['case', ['boolean', ['feature-state', 'sel'], false], 3, 0] } });
    map.addSource('conj', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'conj', type: 'circle', source: 'conj', paint: {
      'circle-radius': ['+', 5, ['*', 3.2, ['sqrt', ['get', 'n']]]], 'circle-color': ['match', ['get', 'tipo'], 'ca', '#1baf7a', '#2a78d6'],
      'circle-opacity': 0.78, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5, 'circle-pitch-alignment': 'map' } });
    this.setMetric(this.metric);
    this.#eventos();
  }

  #eventos() {
    const map = this.map;
    let hov = null;
    const capa = () => (map.getZoom() >= 6.8 ? 'muni-fill' : 'base');
    map.on('mousemove', (e) => {
      const fs = map.queryRenderedFeatures(e.point, { layers: [capa()] });
      const f = fs[0];
      if (hov) map.setFeatureState(hov, { hover: false });
      if (!f) { hov = null; this.tip.style.display = 'none'; map.getCanvas().style.cursor = ''; return; }
      hov = { source: f.source, id: f.id };
      map.setFeatureState(hov, { hover: true });
      map.getCanvas().style.cursor = 'pointer';
      if (f.source === 'muni') {
        const i = this.ayto.get(f.id);
        this.tip.innerHTML = `<b>${esc(f.properties.name)}</b><div>${i != null ? `${num(this.g.lic_n[i])} licitaciones del ayuntamiento · rama ${eur(this.g.tot_imp[i])}` : 'Sin ayuntamiento en DIR3'}</div><div>${num(f.properties.n)} unidades y entes locales</div>`;
      } else {
        const d = this.datos.provincias[f.id] || {};
        this.tip.innerHTML = `<b>${esc(f.properties.name)}</b><div>${num(d.lic_n)} licitaciones · ${eur(d.lic_imp)}</div><div>${num(d.abiertas)} en plazo · PRTR ${eur(d.prtr_imp)}</div><div>${num((this.porProv.get(f.id) || []).length)} entes locales</div>`;
      }
      this.tip.style.display = 'block';
      this.tip.style.transform = `translate(${e.point.x + 16}px, ${e.point.y + 16}px)`;
    });
    map.on('click', (e) => {
      const cf = map.queryRenderedFeatures(e.point, { layers: ['conj'] })[0];
      if (cf) return cf.properties.tipo === 'ca' ? this.comunidad(cf.properties.id) : this.provincia(cf.properties.id);
      const f = map.queryRenderedFeatures(e.point, { layers: [capa()] })[0];
      if (!f) return;
      if (f.source === 'muni') this.municipio(f.id);
      else this.provincia(f.id);
    });
  }

  #buscador() {
    const inp = this.el.querySelector('.mapbusca input'), sug = this.el.querySelector('.mapsug');
    inp.addEventListener('input', () => {
      const q = normalize(inp.value.trim());
      if (q.length < 2) return (sug.innerHTML = '');
      const res = this.lugares.filter((l) => l.k.includes(q)).sort((a, b) => (a.k.startsWith(q) ? 0 : 1) - (b.k.startsWith(q) ? 0 : 1) || a.k.length - b.k.length).slice(0, 8);
      sug.innerHTML = res.map((l) => `<button data-t="${l.t}" data-id="${l.id}"><b>${esc(l.n)}</b><small>${l.t === 'muni' ? `municipio · ${esc(l.p || '')}` : l.t === 'prov' ? 'provincia' : 'comunidad autónoma'}</small></button>`).join('') || '<div class="hint small">Sin coincidencias</div>';
    });
    sug.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      sug.innerHTML = '';
      inp.value = b.querySelector('b').textContent;
      if (b.dataset.t === 'muni') this.municipio(b.dataset.id);
      else if (b.dataset.t === 'prov') this.provincia(b.dataset.id);
      else this.comunidad(b.dataset.id);
    });
  }

  #selecciona(source, id) {
    for (const s of ['muni', 'prov', 'ccaa']) if (this.sel?.[s] != null) this.map.setFeatureState({ source: s, id: this.sel[s] }, { sel: false });
    this.sel = { [source]: id };
    this.map.setFeatureState({ source, id }, { sel: true });
  }

  // ---------------------------------------------------------------- fichas territoriales
  municipio(ine) {
    const f = this.munis.features.find((x) => x.id === ine);
    if (!f) return;
    this.#selecciona('muni', ine);
    this.map.fitBounds(bbox(f.geometry), { padding: { top: 140, bottom: 140, left: 340, right: 440 }, maxZoom: 9.6, duration: 1200, pitch: 30 });
    const g = this.g, i = this.ayto.get(ine);
    const nodos = this.porMuni.get(ine) || [];
    const prov = this.prov.features.find((p) => p.id === ine.slice(0, 2))?.properties.name;
    const deps = nodos.filter((n) => n !== i).sort((a, b) => g.tot_imp[b] - g.tot_imp[a]).slice(0, 12);
    this.#card(`<div class="kicker">Municipio · ${esc(prov || '')} · INE ${ine}</div><h3>${esc(f.properties.name)}</h3>
      ${i != null && chipsRol(i) ? `<div class="roles">${chipsRol(i)}</div>` : ''}
      ${i != null ? `<div class="mc-kpis"><div><b>${num(g.lic_n[i])}</b><span>licitaciones</span></div><div><b>${eur(g.tot_imp[i])}</b><span>licitado en su rama</span></div><div><b>${num(g.sub_n[i])}</b><span>convocatorias 12 m</span></div><div><b>${num(g.desc[i] || 0)}</b><span>unidades y entes</span></div></div>
        <div class="mc-acc"><button class="btn mini primary" data-a="ficha" data-i="${i}">Ficha del ayuntamiento</button><button class="btn mini" data-a="lic" data-i="${i}">Licitaciones</button>
        <button class="btn mini" data-a="ayudas" data-i="${i}">Ayudas</button><button class="btn mini" data-a="crm" data-i="${i}">A mi CRM</button></div>
        <div class="mc-vistas" data-i="${i}">${botonesVista(g, this.meta, i, { actual: 'terr' })}</div>` : '<div class="note">Este municipio no tiene ayuntamiento propio en DIR3 (puede ser una entidad sin código o un concejo agrupado).</div>'}
      ${deps.length ? `<h4>Organismos del municipio</h4>${deps.map((n) => this.#fila(n)).join('')}` : ''}`);
  }

  provincia(id) {
    const f = this.prov.features.find((x) => x.id === id);
    if (!f) return;
    this.#selecciona('prov', id);
    this.map.fitBounds(bbox(f.geometry), { padding: 120, duration: 1200, pitch: 35 });
    const g = this.g, nodos = this.porProv.get(id) || [];
    const d = this.datos.provincias[id] || {};
    const diput = nodos.find((n) => /^Diputaci|^Cabildo|^Consell Insular|^Diputació|^Deputación/i.test(g.names[n]) && g.tipos[g.tipo[n]] === 'DP') ?? nodos.find((n) => g.tipos[g.tipo[n]] === 'DP');
    const aytos = [...this.ayto.entries()].filter(([m]) => m.startsWith(id)).map(([, n]) => n).sort((a, b) => g.tot_imp[b] - g.tot_imp[a]).slice(0, 10);
    const nuts = Object.entries(this.datos.nuts2ine).filter(([, v]) => v === id).map(([k]) => k);
    this.#card(`<div class="kicker">Provincia</div><h3>${esc(f.properties.name)}</h3>
      <div class="mc-kpis"><div><b>${num(d.lic_n)}</b><span>licitaciones ejecutadas</span></div><div><b>${eur(d.lic_imp)}</b><span>importe</span></div><div><b>${num(d.abiertas)}</b><span>en plazo</span></div><div><b>${num(nodos.length)}</b><span>entes locales</span></div></div>
      <div class="mc-acc">${diput != null ? `<button class="btn mini primary" data-a="ficha" data-i="${diput}">${esc(g.names[diput].slice(0, 34))}</button>` : ''}
        <button class="btn mini" data-a="lic-prov" data-nuts="${nuts.join(',')}" data-nombre="${esc(f.properties.name)}">Licitaciones en la provincia</button>
</div>${this.#vistasSet('p' + id, f.properties.name, nodos.length)}
      <h4>Ayuntamientos que más licitan</h4>${aytos.map((n) => this.#fila(n)).join('')}`);
  }

  comunidad(id) {
    const f = this.ccaa.features.find((x) => x.id === id);
    if (!f) return;
    this.#selecciona('ccaa', id);
    this.map.fitBounds(bbox(f.geometry), { padding: 100, duration: 1200 });
    const g = this.g;
    const ca = String(id).padStart(2, '0');
    const gov = g.ids.findIndex((x, i) => g.ca[i] === ca && g.admins[g.admin[i]] === 'CCAA' && g.parent[i] >= 0 && g.ids[g.parent[i]] === 'A99999999');
    const top = [];
    for (let i = 0; i < g.ids.length; i++) if (g.ca[i] === ca && g.lic_n[i]) top.push(i);
    top.sort((a, b) => g.lic_imp[b] - g.lic_imp[a]);
    this.#card(`<div class="kicker">Comunidad autónoma</div><h3>${esc(f.properties.name)}</h3>
      <div class="mc-acc">${gov >= 0 ? `<button class="btn mini primary" data-a="ficha" data-i="${gov}">${esc(g.names[gov])}</button><button class="btn mini" data-a="arbol" data-i="${gov}">Mapa de dependencias</button>` : ''}
<button class="btn mini" data-a="lic-ca" data-ca="${ca}">Licitaciones</button></div>${this.#vistasSet('c' + ca, f.properties.name, this.nodosDe('c' + ca).length)}
      <h4>Organismos que más licitan</h4>${top.slice(0, 12).map((n) => this.#fila(n)).join('')}`);
  }

  // enfoca el territorio de un organismo (desde su ficha)
  async enfoca(i) {
    await this.show();
    const gcode = this.g.geo[i];
    if (gcode?.[0] === 'm') return this.municipio(gcode.slice(1));
    if (gcode?.[0] === 'p') return this.provincia(gcode.slice(1));
    const ca = caDe(this.g, this.meta, i);
    if (ca) return this.comunidad(ca);
  }

  // enfoca un territorio por su código (m28079, p22, c07)
  async enfocaCodigo(cod) {
    await this.show();
    const t = cod[0], id = cod.slice(1);
    if (t === 'm') return this.municipio(id);
    if (t === 'p') return this.provincia(id);
    return this.comunidad(id);
  }

  // un conjunto de organismos sobre el mapa: círculos por provincia (locales) y por comunidad (autonómicos)
  async marcaConjunto(idxs, titulo = '') {
    if (!idxs) {
      if (this.map?.getSource('conj')) {
        this.map.getSource('conj').setData({ type: 'FeatureCollection', features: [] });
        this.map.setLayoutProperty('ext', 'visibility', 'visible');
        if (this.conConjunto) { this.conConjunto = false; this.setMetric(this.metric); }
      }
      return;
    }
    await this.show();
    const g = this.g, porProv = new Map(), porCa = new Map();
    let sinTerr = 0;
    for (const i of idxs) {
      const gc = g.geo[i] || '';
      const p = gc[0] === 'm' ? gc.slice(1, 3) : gc[0] === 'p' ? gc.slice(1) : '';
      const ca = caDe(g, this.meta, i);
      if (p) (porProv.get(p) || porProv.set(p, []).get(p)).push(i);
      else if (ca) (porCa.get(ca) || porCa.set(ca, []).get(ca)).push(i);
      else sinTerr++;
    }
    const centro = (f) => { const [[a, b], [c, d]] = bbox(f.geometry); return [(a + c) / 2, (b + d) / 2]; };
    const feats = [];
    for (const [p, l] of porProv) { const f = this.prov.features.find((x) => x.id === p); if (f) feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: centro(f) }, properties: { n: l.length, tipo: 'prov', id: p } }); }
    for (const [ca, l] of porCa) {
      const f = this.ccaa.features.find((x) => String(x.id).padStart(2, '0') === ca);
      if (f) { const [x, y] = centro(f); feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [x + 0.35, y + 0.25] }, properties: { n: l.length, tipo: 'ca', id: f.id } }); }
    }
    this.map.getSource('conj').setData({ type: 'FeatureCollection', features: feats });
    // sin relieve: los círculos se leen mejor sobre el mapa plano
    this.map.setLayoutProperty('ext', 'visibility', 'none');
    this.map.setPaintProperty('base', 'fill-color', ['case', ['boolean', ['feature-state', 'hover'], false], '#f0d9a6', '#dde3ec']);
    this.conConjunto = true;
    this.map.easeTo({ center: [-4.2, 39.2], zoom: 5.1, pitch: 0, bearing: 0, duration: 900 });
    const nombreProv = (p) => this.prov.features.find((x) => x.id === p)?.properties.name || p;
    const filas = [...porCa].sort((a, b) => b[1].length - a[1].length).map(([ca, l]) => `<div class="bar" data-a="ca" data-ca="${ca}" style="cursor:pointer"><span class="bl"><span class="dot" style="background:#1baf7a"></span>${esc(this.meta.ccaa[ca] || ca)}</span><span class="bv">${l.length} autonómicos</span></div>`).join('');
    const filasP = [...porProv].sort((a, b) => b[1].length - a[1].length).slice(0, 15).map(([p, l]) => `<div class="bar" data-a="prov" data-p="${p}" style="cursor:pointer"><span class="bl"><span class="dot" style="background:#2a78d6"></span>${esc(nombreProv(p))}</span><span class="bv">${l.length} locales</span></div>`).join('');
    this.#card(`<div class="kicker">Búsqueda en el territorio</div><h3>${esc(titulo)}</h3>
      <p class="hint small" style="padding:0">${num(idxs.length)} organismos. Círculos <b style="color:#1baf7a">verdes</b>: autonómicos por comunidad; <b style="color:#2a78d6">azules</b>: entidades locales por provincia${sinTerr ? `. ${num(sinTerr)} son de ámbito estatal y no se sitúan en el mapa` : ''}.</p>
      ${filas ? `<h4>Por comunidad autónoma</h4>${filas}` : ''}${filasP ? `<h4>Entidades locales por provincia</h4>${filasP}` : ''}`);
  }

  // conjunto de nodos de un territorio (para resaltarlos en el universo)
  nodosDe(codigo) {
    const t = codigo[0], id = codigo.slice(1);
    if (t === 'm') return this.porMuni.get(id) || [];
    if (t === 'p') return this.porProv.get(id) || [];
    const out = [];
    this.g.ca.forEach((c, i) => c === id && out.push(i));
    return out;
  }

  // las tres formas para los organismos de un territorio
  #vistasSet(cod, nombre, n) {
    return `<div class="vmini vset"><span>Sus ${num(n)} entes en</span>
      <button data-vista="dep" data-set="${cod}" data-nombre="${esc(nombre)}">Esquema</button><button data-vista="u3d" data-set="${cod}" data-nombre="${esc(nombre)}">Universo 3D</button><button class="on" disabled>Territorio</button></div>`;
  }

  #fila(n) {
    const g = this.g, col = ADMIN_STYLE[g.admins[g.admin[n]]]?.color;
    return `<div class="bar" data-a="ficha" data-i="${n}"><span class="bl"><span class="dot" style="background:${col}"></span>${esc(g.names[n])}</span><span class="bv">${g.tot_imp[n] ? eur(g.tot_imp[n]) : g.desc[n] ? num(g.desc[n]) + ' ud.' : ''}</span></div>`;
  }

  #card(html) {
    const c = this.el.querySelector('.mapcard');
    c.innerHTML = `<button class="pclose" data-a="cerrar">×</button>${html}`;
    c.classList.add('on');
    c.onclick = (e) => {
      const b = e.target.closest('[data-a],[data-vista]');
      if (!b) return;
      const i = b.dataset.i != null ? +b.dataset.i : null;
      const a = b.dataset.a;
      if (a === 'cerrar') return c.classList.remove('on');
      const iv = b.closest('[data-i]')?.dataset.i;
      if (b.dataset.vista) return iv != null && !b.dataset.set ? this.a.verComo(b.dataset.vista, +iv) : b.dataset.set ? this.a.verConjunto(this.nodosDe(b.dataset.set), b.dataset.nombre, b.dataset.vista, { terr: b.dataset.set }) : null;
      if (a === 'ca') return this.comunidad(this.ccaa.features.find((x) => String(x.id).padStart(2, '0') === b.dataset.ca)?.id);
      if (a === 'prov') return this.provincia(b.dataset.p);
      if (a === 'ficha') this.a.fichaEnMapa(i);
      if (a === 'arbol') this.a.verComo('dep', i);
      if (a === 'lic') this.a.openExplorer({ org: i });
      if (a === 'ayudas') this.a.openSubvenciones({ org: i });
      if (a === 'crm') this.a.enviarCRM(i);
      if (a === 'lic-prov') this.a.openExplorer({ nuts: b.dataset.nuts.split(','), nutsName: b.dataset.nombre, estados: [] });
      if (a === 'lic-ca') this.a.openExplorer({ params: { ca: b.dataset.ca, estados: ['PUB'] } });
    };
  }

  setMetric(k) {
    this.metric = k;
    const M = METRICAS[k];
    const vals = this.prov.features.map((f) => f.properties[k]).filter((v) => v > 0).sort((a, b) => a - b);
    const max = vals[vals.length - 1] || 1;
    const q = (p) => vals[Math.floor(p * (vals.length - 1))] || 0;
    const stops = [0, q(0.33), q(0.66), max].map((v, i, a) => (i && v <= a[i - 1] ? a[i - 1] + 1e-6 : v));
    const color = ['interpolate', ['linear'], ['get', k], ...stops.flatMap((s, i) => [s, M.color[i]])];
    this.map.setPaintProperty('ext', 'fill-extrusion-color', ['case', ['boolean', ['feature-state', 'hover'], false], '#b8892a', color]);
    this.map.setPaintProperty('ext', 'fill-extrusion-height', ['*', ['sqrt', ['/', ['get', k], max]], 160000]);
    this.map.setPaintProperty('ext', 'fill-extrusion-opacity', 0.92);
    this.map.setPaintProperty('base', 'fill-color', ['case', ['boolean', ['feature-state', 'hover'], false], '#f0d9a6', color]);
    const top = [...this.prov.features].sort((a, b) => b.properties[k] - a.properties[k]).slice(0, 5);
    this.el.querySelector('.maplegend').innerHTML =
      `<div class="grad" style="background:linear-gradient(90deg,${M.color.join(',')})"></div><div class="gl"><span>0</span><span>${M.fmt(max)}</span></div>` +
      top.map((f) => `<div class="bar" style="cursor:pointer" data-prov="${f.id}"><span class="bl">${esc(f.properties.name)}</span><span class="bv">${M.fmt(f.properties[k])}</span></div>`).join('');
    this.el.querySelector('.maplegend').onclick = (e) => { const p = e.target.closest('[data-prov]'); if (p) this.provincia(p.dataset.prov); };
  }
}
