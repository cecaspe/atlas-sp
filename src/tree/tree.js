// Mapa de dependencias: organigrama 2D animado (D3) centrado en un organismo.
//   izquierda → derecha: cadena jerárquica (raíz … organismo) y, a su derecha, sus dependientes
//   agrupados por naturaleza: entes con personalidad propia, unidades internas, órganos de contratación.
import * as d3 from 'd3';
import { ADMIN_STYLE, eur, num } from '../util.js';
import { licita, ayudas } from '../roles.js';

const W = 280, H = 68, DX = 330, DY = 80;
// tipos DIR3 que suelen ser «unidad interna» de su administración
const INTERNOS = new Set(['ZZ', 'MN', 'CA']);

export class DepTree {
  constructor(svgEl, graph, { onSelect, onHover } = {}) {
    this.g = graph;
    this.onSelect = onSelect;
    this.onHover = onHover;
    this.svg = d3.select(svgEl);
    this.root = this.svg.append('g');
    this.linksG = this.root.append('g');
    this.nodesG = this.root.append('g');
    this.zoom = d3.zoom().scaleExtent([0.2, 2.2]).on('zoom', (e) => this.root.attr('transform', e.transform));
    this.svg.call(this.zoom).on('dblclick.zoom', null);
    this.limits = new Map(); // grupo -> nº visibles
    this.prev = new Map();   // posiciones previas para transiciones
    this.focus = -1;
    this.#defs();
  }

  #defs() {
    const defs = this.svg.append('defs');
    defs.append('marker').attr('id', 'flecha').attr('viewBox', '0 0 10 10').attr('refX', 9).attr('refY', 5)
      .attr('markerWidth', 6).attr('markerHeight', 6).attr('orient', 'auto')
      .append('path').attr('d', 'M0,0 L10,5 L0,10 z').attr('fill', '#1b4f9c');
  }

  // ---------------------------------------------------------------- modelo
  #clasifica(parent, c) {
    const g = this.g, t = g.tipos[g.tipo[c]], tp = g.tipos[g.tipo[parent]];
    if (t === 'PL') return 'contratacion';
    if (t === 'GRP') return 'agrupacion';
    if (INTERNOS.has(t) && (t === tp || tp === 'GRP' || tp === 'RAIZ')) return 'interna';
    if (INTERNOS.has(t)) return 'interna';
    return 'ente';
  }

  #orden = (a, b) => {
    const g = this.g;
    return (g.tot_imp[b] - g.tot_imp[a]) || ((g.desc[b] || 0) - (g.desc[a] || 0)) || (g.sub_n[b] - g.sub_n[a]) || g.names[a].localeCompare(g.names[b]);
  };

  #modelo(i) {
    const g = this.g;
    const anc = [];
    for (let p = i; p >= 0; p = g.parent[p]) anc.unshift(p);
    const mk = (idx, extra = {}) => ({ id: `n${idx}`, idx, children: [], ...extra });
    const root = mk(anc[0], { anc: true });
    let cur = root;
    for (let k = 1; k < anc.length; k++) {
      const p = anc[k - 1];
      const herm = g.children[p].length - 1;
      const nodo = mk(anc[k], { anc: k < anc.length - 1 });
      cur.children.push(nodo);
      if (herm > 0) cur.children.push({ id: `h${p}`, grp: true, label: `+${num(herm)} unidades más`, sub: 'al mismo nivel', target: p, children: [] });
      cur = nodo;
    }
    cur.sel = true;
    // dependientes del organismo, agrupados
    const grupos = { ente: [], interna: [], contratacion: [], agrupacion: [] };
    for (const c of g.children[i]) grupos[this.#clasifica(i, c)].push(c);
    const adscritas = (g.edp || []).filter(([, b]) => b === i).map(([a]) => a).filter((a) => g.parent[a] !== i);
    const nombres = {
      ente: 'Entes dependientes (personalidad jurídica propia)',
      interna: 'Unidades orgánicas internas',
      contratacion: 'Órganos de contratación (PLACSP)',
      agrupacion: 'Agrupaciones',
      adscrita: 'Entidades adscritas',
    };
    let primero = true;
    const add = (key, lista, extra = {}) => {
      if (!lista.length) return;
      lista.sort(this.#orden);
      // solo el primer grupo se abre de inicio; el resto, al pulsar su cabecera
      const lim = this.limits.get(`${i}:${key}`) ?? (primero ? 8 : 0);
      primero = false;
      const gnode = { id: `g${i}:${key}`, grp: true, head: true, label: nombres[key], gkey: `${i}:${key}`, abierto: lim > 0,
        sub: `${num(lista.length)} en total · ${lim > 0 ? 'pulsa para plegar' : 'pulsa para desplegar'}`, children: [], key };
      for (const c of lista.slice(0, lim)) gnode.children.push(mk(c, extra));
      if (lim > 0 && lista.length > lim) gnode.children.push({ id: `m${i}:${key}`, grp: true, more: true, label: `Mostrar ${Math.min(20, lista.length - lim)} más`, sub: `quedan ${num(lista.length - lim)}`, gkey: `${i}:${key}`, children: [] });
      cur.children.push(gnode);
    };
    // si solo hay un tipo de dependiente no hace falta el nivel de agrupación
    const tipos = Object.entries(grupos).filter(([, l]) => l.length);
    // ramas pequeñas: se despliegan varios niveles para ver la estructura completa de un vistazo
    let presupuesto = 70;
    const expande = (nodo, prof) => {
      if (prof <= 0) return;
      const hijos = [...g.children[nodo.idx]].sort(this.#orden).slice(0, 12);
      if (!hijos.length || hijos.length > presupuesto) return;
      presupuesto -= hijos.length;
      for (const c of hijos) {
        const h = mk(c, { sub: true });
        nodo.children.push(h);
        expande(h, prof - 1);
      }
      const resto = g.children[nodo.idx].length - hijos.length;
      if (resto > 0) nodo.children.push({ id: `r${nodo.idx}`, grp: true, label: `+${num(resto)} más`, sub: 'ver en su ficha', target: nodo.idx, children: [] });
    };
    if (tipos.length === 1 && !adscritas.length && tipos[0][1].length <= 12) {
      for (const c of tipos[0][1].sort(this.#orden)) cur.children.push(mk(c));
      if ((g.desc[i] || 0) <= 80) for (const h of cur.children) expande(h, 2);
    } else {
      add('ente', grupos.ente);
      add('contratacion', grupos.contratacion);
      add('interna', grupos.interna);
      add('agrupacion', grupos.agrupacion);
      add('adscrita', adscritas, { edp: true });
    }
    return root;
  }

  // ---------------------------------------------------------------- dibujo
  show(i, { fit = true } = {}) {
    if (this.focus !== i) this.limits.clear();
    this.focus = i;
    const g = this.g;
    const data = this.#modelo(i);
    const h = d3.hierarchy(data);
    d3.tree().nodeSize([DY, DX]).separation((a, b) => (a.parent === b.parent ? 1 : 1.25))(h);
    const nodes = h.descendants(), links = h.links();
    const T = d3.transition().duration(650).ease(d3.easeCubicInOut);
    const selNode = nodes.find((n) => n.data.sel);
    const origin = (d) => this.prev.get(d.parent?.data.id) || this.prev.get(d.data.id) || { x: selNode.x, y: selNode.y };

    // enlaces
    const lk = d3.linkHorizontal().x((d) => d.y).y((d) => d.x);
    const path = (s, t) => lk({ source: { x: s.x, y: s.y + W / 2 }, target: { x: t.x, y: t.y - W / 2 } });
    const L = this.linksG.selectAll('path').data(links, (d) => d.target.data.id);
    L.join(
      (en) => en.append('path').attr('class', (d) => this.#linkClass(d)).attr('d', (d) => { const o = origin(d.target); return path(o, o); }).attr('opacity', 0)
        .call((e) => e.transition(T).attr('d', (d) => path(d.source, d.target)).attr('opacity', 1)),
      (up) => up.attr('class', (d) => this.#linkClass(d)).call((u) => u.transition(T).attr('d', (d) => path(d.source, d.target))),
      (ex) => ex.call((x) => x.transition(T).attr('opacity', 0).remove()),
    ).attr('marker-end', (d) => (d.target.data.anc || d.target.data.sel ? 'url(#flecha)' : null));

    // nodos
    const N = this.nodesG.selectAll('g.tnode').data(nodes, (d) => d.data.id);
    const self = this;
    N.join(
      (en) => {
        const e = en.append('g').attr('class', (d) => this.#nodeClass(d)).attr('opacity', 0)
          .attr('transform', (d) => { const o = origin(d); return `translate(${o.y - W / 2},${o.x - H / 2})`; });
        e.each(function (d) { self.#card(d3.select(this), d); });
        e.on('click', (ev, d) => this.#click(d))
          .on('mousemove', (ev, d) => d.data.idx != null && this.onHover?.(d.data.idx, ev))
          .on('mouseleave', () => this.onHover?.(-1));
        e.transition(T).attr('opacity', 1).attr('transform', (d) => `translate(${d.y - W / 2},${d.x - H / 2})`);
        return e;
      },
      (up) => {
        up.attr('class', (d) => this.#nodeClass(d));
        up.each(function (d) { d3.select(this).selectAll('*').remove(); self.#card(d3.select(this), d); });
        up.transition(T).attr('opacity', 1).attr('transform', (d) => `translate(${d.y - W / 2},${d.x - H / 2})`);
        return up;
      },
      (ex) => ex.transition(T).attr('opacity', 0).remove(),
    );
    this.prev = new Map(nodes.map((d) => [d.data.id, { x: d.x, y: d.y }]));
    this.bounds = nodes;
    if (fit) this.fit(selNode);
  }

  #linkClass(d) {
    if (d.target.data.edp) return 'tlink edp';
    return d.target.data.anc || d.target.data.sel ? 'tlink anc' : 'tlink';
  }
  #nodeClass(d) {
    return 'tnode' + (d.data.sel ? ' sel' : '') + (d.data.anc ? ' anc' : '') + (d.data.grp ? ' grp' : '');
  }

  #card(s, d) {
    const g = this.g, D = d.data;
    const r = s.append('rect').attr('class', 'card').attr('width', W).attr('height', H).attr('rx', 9);
    if (D.grp) {
      if (D.head) r.attr('height', H - 12).attr('y', 6);
      s.append('text').attr('class', 'nm').attr('x', 14).attr('y', D.head ? 31 : 30).text(trunc(D.label, 42));
      s.append('text').attr('class', 'mt').attr('x', 14).attr('y', D.head ? 47 : 46).text(D.sub || '');
      if (D.more) s.append('text').attr('class', 'tp').attr('x', W - 14).attr('y', 38).attr('text-anchor', 'end').text('＋');
      return;
    }
    const i = D.idx;
    const adm = g.admins[g.admin[i]];
    const color = ADMIN_STYLE[adm]?.color || '#6b7c93';
    s.append('rect').attr('class', 'bar').attr('width', 5).attr('height', H).attr('rx', 2).attr('fill', color);
    const tipo = (g.tipos_nombre[g.tipos[g.tipo[i]]] || '').toUpperCase();
    const nChips = (g.flags[i] & 4 ? 1 : 0) + (g.flags[i] & 8 ? 1 : 0) + (ayudas(i) ? 1 : 0) + (licita(i) ? 1 : 0);
    s.append('text').attr('class', 'tp').attr('x', 15).attr('y', 15).text(trunc(tipo, nChips >= 3 ? 12 : nChips === 2 ? 22 : nChips ? 30 : 42));
    const [l1, l2] = wrap(g.names[i], D.sel ? 34 : 36);
    s.append('text').attr('class', 'nm').attr('x', 15).attr('y', 31).text(l1);
    const meta = [];
    if (g.lic_n[i]) meta.push(`${num(g.lic_n[i])} lic. · ${eur(g.lic_imp[i])}`);
    if (g.sub_n[i]) meta.push(`${num(g.sub_n[i])} conv.`);
    if (!meta.length && g.tot_imp[i]) meta.push(`rama: ${eur(g.tot_imp[i])}`);
    if (g.desc[i] && !D.sel) meta.push(`▸ ${num(g.desc[i])} dep.`);
    if (l2) s.append('text').attr('class', 'nm').attr('x', 15).attr('y', 45).text(l2);
    s.append('text').attr('class', 'mt').attr('x', 15).attr('y', l2 ? 60 : 50).text(meta.join('  ·  '));
    // indicadores en la esquina
    let x = W - 10;
    const chip = (txt, col) => {
      const w = txt.length * 6 + 10;
      x -= w;
      s.append('rect').attr('x', x).attr('y', 6).attr('width', w).attr('height', 14).attr('rx', 7).attr('fill', col).attr('opacity', 0.14);
      s.append('text').attr('class', 'tchip').attr('x', x + w / 2).attr('y', 16).attr('text-anchor', 'middle').attr('fill', col).attr('font-size', 9).attr('font-weight', 700).text(txt);
      x -= 4;
    };
    if (ayudas(i)) chip('AYUDAS', '#b8407f');
    if (licita(i)) chip('LICITA', '#1b4f9c');
    if (g.flags[i] & 4) chip('PRTR', '#17825a');
    if (g.flags[i] & 8) chip('EN PLAZO', '#0e8a7f');
  }

  #click(d) {
    const D = d.data;
    if (D.more) {
      this.limits.set(D.gkey, (this.limits.get(D.gkey) ?? 8) + 20);
      this.show(this.focus, { fit: false });
    } else if (D.head) {
      this.limits.set(D.gkey, D.abierto ? 0 : 10);
      this.show(this.focus, { fit: true });
    } else if (D.target != null) this.onSelect?.(D.target);
    else if (D.idx != null && !D.sel) this.onSelect?.(D.idx);
  }

  fit(selNode) {
    const el = this.svg.node();
    const w = el.clientWidth || 1200, h = el.clientHeight || 800;
    // foco: el organismo, su superior inmediato y todo lo que cuelga de él
    const foco = this.bounds.filter((d) => !selNode || d === selNode || d === selNode.parent || d.depth > selNode.depth);
    const xs = foco.map((d) => d.y), ys = foco.map((d) => d.x);
    const minX = Math.min(...xs) - W / 2 - 30, maxX = Math.max(...xs) + W / 2 + 30;
    const minY = Math.min(...ys) - H, maxY = Math.max(...ys) + H;
    const libre = w - (this.insetRight || 0) - 20;
    const k = Math.max(0.62, Math.min(1, (libre - 40) / (maxX - minX), (h - 80) / (maxY - minY)));
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const t = d3.zoomIdentity.translate(20 + libre / 2 - cx * k, h / 2 + 20 - cy * k).scale(k);
    this.svg.transition().duration(750).ease(d3.easeCubicInOut).call(this.zoom.transform, t);
  }
}

function trunc(s, n) {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}
function wrap(s, n) {
  if (s.length <= n) return [s, ''];
  let cut = s.lastIndexOf(' ', n);
  if (cut < n * 0.5) cut = n;
  return [s.slice(0, cut), trunc(s.slice(cut).trim(), n)];
}
