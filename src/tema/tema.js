// Búsqueda por competencias: «industria» → todos los organismos cuyo nombre se refiere a esa materia,
// agrupados por administración en un mapa radial 2D (D3), con filtros, lista con contexto y selección para el CRM.
import * as d3 from 'd3';
import { ADMIN_STYLE, eur, num, esc, normalize, descargarCSV } from '../util.js';
import { canon, TERRITORIALES, CCAA_VARIANTES } from '../search/lenguas.js';
import { crm } from '../crm/crm.js';
import { contextoCorto, caDe } from '../contexto.js';
import { chipsRol } from '../roles.js';

const GRUPO = { AGE: 'Administración General del Estado', UNIV: 'Universidades', INST: 'Órganos constitucionales', UE: 'Unión Europea', OTROS: 'Otros convocantes', PLACSP: 'Órganos de contratación sin DIR3' };
const ADM_CORTO = { AGE: 'Estado', CCAA: 'Autonómica', EELL: 'Local', UNIV: 'Universidades', INST: 'Constitucionales', UE: 'UE', OTROS: 'Otros', PLACSP: 'Otros contratantes' };
const MAX_MAPA = 360;
const ORDEN = { actividad: 'Más actividad', lic: 'Más licitaciones', sub: 'Más convocatorias', nombre: 'Nombre (A-Z)' };
const filtrosVacios = () => ({ adm: new Set(), ca: '', lic: false, sub: false, nocrm: false, texto: '', orden: 'actividad' });

export class Tema {
  constructor(svgEl, sideEl, { graph, meta, actions }) {
    this.svg = d3.select(svgEl);
    this.side = sideEl;
    this.g = graph;
    this.meta = meta;
    this.a = actions;
    this.sel = new Set();
    this.tokens = null;
    this.f = filtrosVacios();
    this.foco = null; // grupo del mapa en el que se ha entrado
    this.side.addEventListener('click', (e) => this.#click(e));
    this.side.addEventListener('change', (e) => this.#cambio(e));
    this.side.addEventListener('input', (e) => {
      if (e.target.name === 'tm-texto') { clearTimeout(this.ti); this.ti = setTimeout(() => { this.f.texto = e.target.value; this.#aplica({ foco: false, conservaTexto: true }); }, 200); }
    });
    this.side.addEventListener('keydown', (e) => {
      if (e.target.name === 'tm-q' && e.key === 'Enter' && e.target.value.trim()) this.a.showTema(e.target.value.trim());
    });
    this.side.addEventListener('mouseover', (e) => { const r = e.target.closest('[data-row]'); this.#marca(r ? +r.dataset.row : -1); });
    this.side.addEventListener('mouseleave', () => this.#marca(-1));
  }

  // tokens canónicos de cada nombre (se calculan una vez)
  #indice() {
    if (this.tokens) return;
    this.tokens = this.g.names.map((n) => new Set(n.split(/[\s,.()\-/'’]+/).map(canon).filter(Boolean)));
  }

  // organismos cuyo nombre contiene todos los términos temáticos de la consulta (y en su caso el territorio)
  buscar(q) {
    this.#indice();
    const g = this.g;
    const ts = q.split(/\s+/).map(canon).filter(Boolean);
    const tem = ts.filter((t) => !TERRITORIALES.has(t));
    const ter = ts.filter((t) => TERRITORIALES.has(t));
    if (!tem.length) return [];
    const ccaaDe = Object.entries(CCAA_VARIANTES).filter(([, v]) => ter.some((t) => v.split(/\s+/).map(canon).includes(t))).map(([k]) => k);
    const out = [];
    for (let i = 0; i < g.ids.length; i++) {
      const tk = this.tokens[i];
      const ok = tem.every((t) => tk.has(t) || (t.length >= 5 && [...tk].some((x) => x.startsWith(t))));
      if (!ok) continue;
      if (ter.length && !(ccaaDe.includes(g.ca[i]) || ter.every((t) => tk.has(t)))) continue;
      const tp = g.tipos[g.tipo[i]];
      if (tp === 'GRP' || tp === 'RAIZ') continue;
      out.push(i);
    }
    return out;
  }

  #peso(i) {
    const g = this.g;
    return Math.log10(1 + g.tot_imp[i]) * 2 + Math.log10(1 + (g.desc[i] || 0)) + (g.sub_n[i] ? 1 : 0);
  }

  show(q, idxs, titulo = 'Búsqueda por competencias') {
    if (q !== this.q) { this.f = filtrosVacios(); this.foco = null; this.sel.clear(); }
    this.q = q;
    this.titulo = titulo;
    this.base = [...idxs].sort((a, b) => this.#peso(b) - this.#peso(a));
    this.#cabecera();
    this.#aplica();
  }

  // ---------------------------------------------------------------- filtros
  #filtra() {
    const g = this.g, f = this.f;
    const t = normalize(f.texto.trim());
    let l = this.base.filter((i) => {
      const adm = g.admins[g.admin[i]];
      if (f.adm.size && !f.adm.has(adm)) return false;
      if (f.ca && caDe(g, this.meta, i) !== f.ca) return false;
      if (f.lic && !g.lic_n[i] && !g.tot_imp[i]) return false;
      if (f.sub && !g.sub_n[i]) return false;
      if (f.nocrm && crm.tiene(g.ids[i])) return false;
      if (t && !normalize(g.names[i] + ' ' + contextoCorto(g, this.meta, i)).includes(t)) return false;
      return true;
    });
    if (f.orden === 'lic') l = [...l].sort((a, b) => g.lic_n[b] - g.lic_n[a] || g.tot_imp[b] - g.tot_imp[a]);
    if (f.orden === 'sub') l = [...l].sort((a, b) => g.sub_n[b] - g.sub_n[a]);
    if (f.orden === 'nombre') l = [...l].sort((a, b) => g.names[a].localeCompare(g.names[b], 'es'));
    return l;
  }

  #enFoco(i) {
    const k = this.#grupo(i).key;
    return this.foco.keys ? this.foco.keys.includes(k) : k === this.foco.key;
  }

  #grupo(i) {
    const g = this.g;
    const adm = g.admins[g.admin[i]];
    const ca = caDe(g, this.meta, i);
    if (adm === 'CCAA') return { key: `CCAA ${ca}`, name: this.meta.ccaa[ca] || (ca ? `Comunidad ${ca}` : 'Otras autonómicas'), adm };
    if (adm === 'EELL') return this.eellPorCa && ca ? { key: `EELL ${ca}`, name: `Local · ${this.meta.ccaa[ca] || ''}`, adm } : { key: 'EELL', name: 'Entidades locales', adm };
    return { key: adm, name: GRUPO[adm] || adm, adm };
  }

  #aplica({ foco = true, conservaTexto = false } = {}) {
    this.todos = this.#filtra();
    if (!foco) this.foco = null;
    // las entidades locales se separan por comunidad cuando son muchas
    this.eellPorCa = this.todos.filter((i) => this.g.admins[this.g.admin[i]] === 'EELL').length > 80;
    if (this.foco && !this.todos.some((i) => this.#enFoco(i))) this.foco = null;
    this.#filtros(conservaTexto);
    this.#lista();
    this.#mapa();
    this.a.resaltaUniverso?.(this.todos);
  }

  #cabecera() {
    this.side.innerHTML = `<div class="colh"><div class="kicker">${esc(this.titulo)}</div>
      <div class="tm-q"><input name="tm-q" value="${esc(this.q)}" title="Cambia la materia y pulsa Intro (admite territorio: «industria Galicia»)"><button class="btn mini" data-t="cerrar" title="Cerrar (Esc)">✕</button></div>
      <p class="tm-res"></p>
      <div class="tm-fil"></div>
      <div class="tm-acc"></div></div>
      <div class="tm-list"></div>`;
  }

  #filtros(conservaTexto) {
    const g = this.g, f = this.f, base = this.base;
    const cuenta = (fn) => base.reduce((s, i) => s + (fn(i) ? 1 : 0), 0);
    const adms = [...new Set(base.map((i) => g.admins[g.admin[i]]))].map((a) => [a, cuenta((i) => g.admins[g.admin[i]] === a)]).sort((a, b) => b[1] - a[1]);
    const cas = [...new Set(base.map((i) => caDe(g, this.meta, i)).filter(Boolean))].map((c) => [c, cuenta((i) => caDe(g, this.meta, i) === c)]).sort((a, b) => (this.meta.ccaa[a[0]] || '').localeCompare(this.meta.ccaa[b[0]] || '', 'es'));
    const activos = f.adm.size + (f.ca ? 1 : 0) + f.lic + f.sub + f.nocrm + (f.texto ? 1 : 0);
    this.side.querySelector('.tm-res').innerHTML = `<b>${num(this.todos.length)}</b>${this.todos.length !== base.length ? ` de ${num(base.length)}` : ''} organismos${this.titulo.startsWith('Búsqueda') ? ` con «${esc(this.q)}» en su denominación` : ''}${this.todos.length > MAX_MAPA ? `. El mapa muestra los ${MAX_MAPA} con más actividad` : ''}.`;
    const box = this.side.querySelector('.tm-fil');
    // al escribir en «Afinar» no se repinta el campo (perdería el foco)
    if (conservaTexto && box.querySelector('[name=tm-texto]')) {
      box.querySelector('.tm-limpia').innerHTML = activos ? '<button class="btn mini" data-t="limpiar">Quitar filtros</button>' : '';
      return this.#acciones();
    }
    box.innerHTML = `
      <div class="tm-chips">${adms.map(([a, n]) => `<button class="fchip ${f.adm.has(a) ? 'on' : ''}" data-adm="${a}" title="Mostrar solo esta administración (puedes combinar varias)"><span class="dot" style="background:${ADMIN_STYLE[a]?.color || '#888'}"></span>${ADM_CORTO[a] || a} ${n}</button>`).join('')}</div>
      <div class="tm-row2">
        <select name="tm-ca"><option value="">Todas las comunidades</option>${cas.map(([c, n]) => `<option value="${c}" ${c === f.ca ? 'selected' : ''}>${esc(this.meta.ccaa[c] || c)} (${n})</option>`).join('')}</select>
        <select name="tm-orden">${Object.entries(ORDEN).map(([k, v]) => `<option value="${k}" ${k === f.orden ? 'selected' : ''}>${v}</option>`).join('')}</select>
      </div>
      <div class="tm-row2">
        <label class="tm-chk"><input type="checkbox" name="tm-lic" ${f.lic ? 'checked' : ''}> Licitan</label>
        <label class="tm-chk"><input type="checkbox" name="tm-sub" ${f.sub ? 'checked' : ''}> Dan subvenciones</label>
        <label class="tm-chk"><input type="checkbox" name="tm-nocrm" ${f.nocrm ? 'checked' : ''}> Fuera de mi CRM</label>
      </div>
      <div class="tm-row2"><input name="tm-texto" placeholder="Afinar: «dirección general», «Huesca»…" value="${esc(f.texto)}"><span class="tm-limpia">${activos ? '<button class="btn mini" data-t="limpiar">Quitar filtros</button>' : ''}</span></div>`;
    this.#acciones();
  }

  #acciones() {
    const n = this.sel.size;
    this.side.querySelector('.tm-acc').innerHTML = `<button class="btn mini primary" data-t="crm" ${n ? '' : 'disabled'}>${n ? `Añadir ${n} al CRM` : 'Selecciona para añadir al CRM'}</button>
      <button class="btn mini" data-t="todos" title="Selecciona todos los resultados filtrados">Seleccionar ${num(Math.min(this.todos.length, 500))}</button>${n ? '<button class="btn mini" data-t="ninguno">Quitar selección</button>' : ''}
      <button class="btn mini" data-t="csv">CSV</button>`;
  }

  #lista() {
    const g = this.g;
    const filas = (this.foco ? this.todos.filter((i) => this.#enFoco(i)) : this.todos).slice(0, 500);
    this.side.querySelector('.tm-list').innerHTML = (this.foco ? `<div class="tm-foco">Viendo <b>${esc(this.foco.name)}</b> <button class="lnkb" data-t="salir">← todos los grupos</button></div>` : '')
      + (filas.map((i) => {
        const enCrm = crm.tiene(g.ids[i]);
        return `<div class="tm-row ${this.sel.has(i) ? 'on' : ''}" data-row="${i}"><input type="checkbox" data-i="${i}" ${this.sel.has(i) ? 'checked' : ''} title="Seleccionar">
        <span class="dot" style="background:${ADMIN_STYLE[g.admins[g.admin[i]]]?.color}"></span>
        <span class="tm-n">${esc(g.names[i])}<small>${esc(contextoCorto(g, this.meta, i))}</small>
          <span class="tm-tags">${chipsRol(i)}${g.lic_n[i] ? `<i class="l">${num(g.lic_n[i])} licit.</i>` : ''}${g.sub_n[i] ? `<i class="s">${num(g.sub_n[i])} conv.</i>` : ''}${enCrm ? '<i class="c">En CRM</i>' : ''}</span></span>
        <span class="tm-v">${g.tot_imp[i] ? eur(g.tot_imp[i]) : ''}</span><button class="tm-fi" data-ficha="${i}" title="Abrir la ficha">Ficha ›</button></div>`;
      }).join('') || '<div class="hint small" style="padding:14px">Ningún organismo con estos filtros.</div>')
      + (filas.length === 500 ? '<div class="hint small" style="padding:8px">Se muestran los 500 primeros: usa los filtros para acotar.</div>' : '');
  }

  #cambio(e) {
    const t = e.target, f = this.f;
    if (t.dataset.i) { this.#alterna(+t.dataset.i); return; }
    if (t.name === 'tm-ca') f.ca = t.value;
    else if (t.name === 'tm-orden') f.orden = t.value;
    else if (t.name === 'tm-lic') f.lic = t.checked;
    else if (t.name === 'tm-sub') f.sub = t.checked;
    else if (t.name === 'tm-nocrm') f.nocrm = t.checked;
    else return;
    this.#aplica({ foco: false });
  }

  #click(e) {
    const g = this.g;
    if (e.target.closest('input, select, label')) return;
    const ad = e.target.closest('[data-adm]');
    if (ad) { const a = ad.dataset.adm; if (this.f.adm.has(a)) this.f.adm.delete(a); else this.f.adm.add(a); return this.#aplica({ foco: false }); }
    const fi = e.target.closest('[data-ficha]');
    if (fi) return this.a.ficha(+fi.dataset.ficha);
    const b = e.target.closest('[data-t]');
    const row = e.target.closest('[data-row]');
    if (row && !b) return this.#alterna(+row.dataset.row);
    if (!b) return;
    const t = b.dataset.t;
    if (t === 'crm') { for (const i of this.sel) crm.añade(g.ids[i], g.names[i]); this.a.openEspacio('crm'); }
    if (t === 'todos') { this.todos.slice(0, 500).forEach((i) => this.sel.add(i)); this.#refrescaSel(); }
    if (t === 'ninguno') { this.sel.clear(); this.#refrescaSel(); }
    if (t === 'limpiar') { const o = this.f.orden; this.f = filtrosVacios(); this.f.orden = o; this.#aplica({ foco: false }); }
    if (t === 'salir') this.#sal();
    if (t === 'cerrar') this.a.cerrarTema();
    if (t === 'csv') descargarCSV(`competencia_${normalize(this.q).replace(/\W+/g, '_')}.csv`, this.todos.map((i) => ({ organismo: g.names[i], dir3: g.ids[i], depende_de: contextoCorto(g, this.meta, i, 3), administracion: ADMIN_STYLE[g.admins[g.admin[i]]]?.label || '', comunidad: this.meta.ccaa[caDe(g, this.meta, i)] || '', licitaciones: g.lic_n[i], importe_rama: g.tot_imp[i], convocatorias: g.sub_n[i], en_crm: crm.tiene(g.ids[i]) ? 'sí' : '' })));
  }

  // Esc dentro de un grupo vuelve a todos los grupos; si no, cierra la búsqueda (lo decide main.js)
  sal() { if (!this.foco) return false; this.#sal(); return true; }
  #sal() { this.foco = null; this.#lista(); this.#mapa(); }
  #entra(d) { this.foco = { key: d.data.key, name: d.data.name, keys: d.data.key === '__otros' ? this.otros : null }; this.#lista(); this.#mapa(); this.side.querySelector('.tm-list').scrollTop = 0; }

  #alterna(i) {
    if (this.sel.has(i)) this.sel.delete(i); else this.sel.add(i);
    this.#refrescaSel();
  }

  #refrescaSel() {
    this.side.querySelectorAll('[data-row]').forEach((r) => { const on = this.sel.has(+r.dataset.row); r.classList.toggle('on', on); r.querySelector('input').checked = on; });
    this.svg.selectAll('circle.hoja').classed('tsel', (d) => this.sel.has(d.data.i));
    this.#acciones();
  }

  // resalta en el mapa el organismo bajo el ratón en la lista
  #marca(i) {
    if (!this.nodos) return;
    this.nodos.classed('marcado', (d) => d.depth === 2 && d.data.i === i);
    this.nodos.filter((d) => d.depth === 2 && d.data.i === i).raise();
  }

  // ---------------------------------------------------------------- mapa radial
  #mapa() {
    const g = this.g;
    const grupos = new Map();
    const fuente = this.foco ? this.todos.filter((i) => this.#enFoco(i)) : this.todos;
    for (const i of fuente.slice(0, MAX_MAPA)) {
      const gr = this.#grupo(i);
      if (!grupos.has(gr.key)) grupos.set(gr.key, { name: gr.name, key: gr.key, adm: gr.adm, children: [] });
      grupos.get(gr.key).children.push({ name: g.names[i], i, adm: gr.adm });
    }
    // en la vista general, los grupos de 1-2 organismos se juntan en «Otros» para que el mapa se lea
    let lista = [...grupos.values()];
    if (!this.foco && lista.length > 12) {
      const peq = lista.filter((x) => x.children.length <= 2);
      if (peq.length > 2) {
        lista = lista.filter((x) => x.children.length > 2);
        lista.push({ name: `Otros grupos (${peq.length})`, key: '__otros', adm: 'OTROS', children: peq.flatMap((x) => x.children), otros: peq.map((x) => x.key) });
      }
    }
    this.otros = lista.find((x) => x.key === '__otros')?.otros || [];
    const root = d3.hierarchy({ name: this.q, children: lista.sort((a, b) => b.children.length - a.children.length) });
    this.#dibuja(root);
  }

  #dibuja(root) {
    const svg = this.svg, g = this.g;
    svg.selectAll('*').remove();
    this.nodos = null;
    const el = svg.node();
    const W = el.clientWidth || 1100, H = el.clientHeight || 800;
    const IZQ = 450; // columna de resultados a la izquierda
    if (!root.children?.length) {
      svg.append('text').attr('x', IZQ + (W - IZQ) / 2).attr('y', H / 2).attr('text-anchor', 'middle').attr('class', 'tgrp').text('Ningún organismo con estos filtros');
      return;
    }
    const R = Math.max(150, Math.min(W - IZQ - 120, H - 60) / 2 - 140);
    d3.cluster().size([2 * Math.PI, R]).separation((a, b) => (a.parent === b.parent ? 1 : 2.2) / Math.max(1, a.depth))(root);
    const gz = svg.append('g');
    const cx = IZQ + (W - IZQ) / 2, cy = H / 2;
    const z = d3.zoom().scaleExtent([0.4, 5]).on('zoom', (e) => gz.attr('transform', e.transform));
    svg.call(z).call(z.transform, d3.zoomIdentity.translate(cx, cy)).on('dblclick.zoom', null);
    const col = (d) => ADMIN_STYLE[d.data.adm]?.color || '#1b4f9c';
    const pt = (a, r) => [Math.cos(a - Math.PI / 2) * r, Math.sin(a - Math.PI / 2) * r];
    gz.append('g').selectAll('path').data(root.links()).join('path')
      .attr('class', 'tlink').attr('stroke', (d) => col(d.target)).attr('stroke-opacity', 0.35).attr('fill', 'none')
      .attr('d', d3.linkRadial().angle((d) => d.x).radius((d) => d.y))
      .attr('stroke-dasharray', function () { return this.getTotalLength(); }).attr('stroke-dashoffset', function () { return this.getTotalLength(); })
      .transition().duration(700).delay((d) => d.target.depth * 180).attr('stroke-dashoffset', 0);
    const nodes = gz.append('g').selectAll('g').data(root.descendants()).join('g')
      .attr('class', (d) => `tn d${d.depth}`)
      .attr('transform', (d) => `translate(${pt(d.x, d.y)})`).style('cursor', (d) => (d.depth || this.foco ? 'pointer' : 'default'));
    this.nodos = nodes;
    nodes.append('circle')
      .attr('class', (d) => (d.depth === 2 ? `hoja ${this.sel.has(d.data.i) ? 'tsel' : ''}` : ''))
      .attr('r', (d) => (d.depth === 0 ? 34 : d.depth === 1 ? 7 + Math.sqrt(d.children.length) : 3 + Math.min(9, Math.log10(1 + g.tot_imp[d.data.i]) * 1.3)))
      .attr('fill', (d) => (d.depth === 0 ? '#1b4f9c' : d.depth === 1 ? '#fff' : col(d)))
      .attr('stroke', (d) => (d.depth === 1 ? col(d.children[0]) : '#fff')).attr('stroke-width', (d) => (d.depth === 1 ? 2.5 : 1.5))
      .attr('opacity', 0).transition().duration(400).delay((d) => d.depth * 200 + Math.random() * 200).attr('opacity', 1);
    nodes.filter((d) => d.depth === 0).append('text').attr('text-anchor', 'middle').attr('dy', 4).attr('fill', '#fff').attr('font-weight', 700).attr('font-size', 12)
      .text((d) => (this.foco ? '← todos' : d.data.name.slice(0, 14)));
    // etiquetas: todos los grupos y los organismos con más peso (todos si se ha entrado en un grupo pequeño)
    const hojas = root.leaves();
    const nEt = this.foco ? (hojas.length <= 90 ? hojas.length : 50) : 24;
    // se etiquetan los de más importe, sin dos etiquetas demasiado juntas (separación angular mínima)
    const conEtiqueta = new Set();
    const minAng = this.foco && hojas.length <= 90 ? 0 : 14 / R;
    for (const h of [...hojas].sort((a, b) => g.tot_imp[b.data.i] - g.tot_imp[a.data.i])) {
      if (conEtiqueta.size >= nEt) break;
      if ([...conEtiqueta].some((o) => Math.abs(o.x - h.x) < minAng)) continue;
      conEtiqueta.add(h);
    }
    nodes.filter((d) => d.depth === 1 || conEtiqueta.has(d)).append('text')
      .attr('class', (d) => (d.depth === 1 ? 'tgrp' : 'tlbl'))
      .attr('transform', (d) => { const deg = (d.x * 180) / Math.PI - 90; return `rotate(${deg}) translate(${d.depth === 1 ? 14 : 9},0) ${deg > 90 ? 'rotate(180)' : ''}`; })
      .attr('text-anchor', (d) => ((d.x * 180) / Math.PI - 90 > 90 ? 'end' : 'start')).attr('dy', 3)
      .text((d) => (d.depth === 1 ? `${d.data.name} (${d.children.length})` : d.data.name.length > 46 ? d.data.name.slice(0, 44) + '…' : d.data.name));
    // interacción: grupo → entrar; centro → salir; organismo → seleccionar y localizar en la lista
    nodes.filter((d) => d.depth === 1).append('title').text((d) => `${d.data.name}: ${d.children.length} organismos. Pulsa para ver solo este grupo.`);
    nodes.filter((d) => d.depth === 1).on('click', (e, d) => this.#entra(d));
    nodes.filter((d) => d.depth === 0).on('click', () => { if (this.foco) this.#sal(); });
    nodes.filter((d) => d.depth === 2)
      .on('mousemove', (e, d) => this.a.hover?.(d.data.i, e)).on('mouseleave', () => this.a.hover?.(-1))
      .on('click', (e, d) => {
        this.#alterna(d.data.i);
        const r = this.side.querySelector(`[data-row="${d.data.i}"]`);
        if (r) { r.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); r.classList.add('flash'); setTimeout(() => r.classList.remove('flash'), 900); }
      })
      .on('dblclick', (e, d) => this.a.ficha(d.data.i));
    // leyenda, ayuda y miga de pan
    const adms = [...new Set(hojas.map((d) => d.data.adm))];
    const ley = svg.append('g').attr('class', 'tley').attr('transform', `translate(${IZQ + 14},${H - 34 - adms.length * 18})`);
    adms.forEach((a, k) => {
      const r = ley.append('g').attr('transform', `translate(0,${k * 18})`);
      r.append('circle').attr('r', 5).attr('cx', 5).attr('fill', ADMIN_STYLE[a]?.color || '#888');
      r.append('text').attr('x', 16).attr('dy', 4).text(ADMIN_STYLE[a]?.label || a);
    });
    ley.append('text').attr('y', adms.length * 18 + 4).attr('dy', 4).attr('class', 'tayuda').text('Tamaño del punto: importe licitado de su rama');
    svg.append('text').attr('class', 'tayuda').attr('x', W - 20).attr('y', H - 14).attr('text-anchor', 'end')
      .text(this.foco ? 'Pulsa el centro o «←» para volver · un organismo lo selecciona (doble clic: ficha) · rueda: zoom'
        : 'Pulsa un grupo para entrar en él · un organismo lo selecciona (doble clic: ficha) · rueda: zoom · arrastra para mover');
    if (this.foco) {
      const txt = `← «${this.q}»  ›  ${this.foco.name}`;
      const b = svg.append('g').attr('class', 'tmiga').attr('transform', `translate(${IZQ + 14},64)`).style('cursor', 'pointer').on('click', () => this.#sal());
      const rect = b.append('rect').attr('rx', 8).attr('height', 30);
      const t = b.append('text').attr('x', 12).attr('y', 20).text(txt);
      rect.attr('width', t.node().getComputedTextLength() + 24);
    }
  }
}
