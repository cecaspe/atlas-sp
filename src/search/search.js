import MiniSearch from 'minisearch';
import { ADMIN_STYLE, FONDO_COLOR, eur, num, esc, fecha, normalize, debounce, titulo } from '../util.js';
import { bdns, sql, lit, loadCpv, tedSearch } from '../data/provider.js';
import { canon, CCAA_VARIANTES, TERRITORIALES } from './lenguas.js';
import { chipsRol } from '../roles.js';

const TABS = [
  ['todo', 'Todo'], ['ent', 'Entidades'], ['lic', 'Licitaciones'], ['sub', 'Subvenciones'], ['fon', 'Fondos'], ['cpv', 'CPV'],
];

export class Search {
  constructor(root, { graph, flujos, meta, bdnsMap, actions }) {
    this.g = graph;
    this.flujos = flujos;
    this.meta = meta;
    this.bdnsMap = bdnsMap;
    this.a = actions; // { selectNode, showTender, showConvocatoria, showFlow, openExplorer, showCpv }
    this.tab = 'todo';
    this.root = root;
    this.input = root.querySelector('input');
    this.box = root.querySelector('.results');
    this.tabsEl = root.querySelector('.tabs');
    this.tabsEl.innerHTML = TABS.map(([k, l]) => `<button data-t="${k}" class="${k === 'todo' ? 'on' : ''}">${l}</button>`).join('');
    this.tabsEl.addEventListener('click', (e) => {
      const t = e.target.closest('button')?.dataset.t;
      if (!t) return;
      this.tab = t;
      this.tabsEl.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
      this.run(true);
      this.input.focus();
    });
    this.input.addEventListener('input', () => this.runSoon());
    this.input.addEventListener('focus', () => this.run());
    fetch(new URL('data/cargos.json', document.baseURI)).then((r) => (r.ok ? r.json() : [])).then((c) => (this.cargos = c)).catch(() => {});
    this.input.addEventListener('keydown', (e) => this.#keys(e));
    document.addEventListener('pointerdown', (e) => !root.contains(e.target) && this.close());
    window.addEventListener('keydown', (e) => {
      if (e.key === '/' && document.activeElement !== this.input) { e.preventDefault(); this.input.focus(); }
    });
    this.runSoon = debounce(() => this.run(), 160);
    this.#buildIndex();
    this.seq = 0;
  }

  #buildIndex() {
    const g = this.g;
    const acr = {};
    for (const [k, i] of Object.entries(g.acronimos || {})) (acr[i] ||= []).push(k);
    const grp = g.tipos.indexOf('GRP');
    // nombre + siglas + contexto (administración a la que pertenece y comunidad, con variantes lingüísticas):
    // «consejería de industria de valencia» encuentra la Conselleria aunque «Valencia» no esté en su nombre
    this.ms = new MiniSearch({
      fields: ['name', 'acr', 'ctx'],
      idField: 'i',
      processTerm: (t) => canon(t),
      searchOptions: {
        boost: { acr: 3, name: 1, ctx: 0.2 },
        prefix: true,
        fuzzy: (t) => (t.length > 4 ? 0.2 : false),
        combineWith: 'AND',
        boostDocument: (i) =>
          1 + Math.log10(1 + g.lic_n[i]) * 0.5 + Math.log10(1 + (g.desc?.[i] || 0)) * 0.25 + (g.tipo[i] === grp ? -0.3 : 0),
      },
    });
    const docs = [];
    // siglas curadas + siglas del nombre oficial (paréntesis e iniciales, p. ej. ICECYL)
    const raiz = (i) => {
      // primera entidad con nombre propio por encima (ministerio, gobierno autonómico, ayuntamiento…)
      let p = g.parent[i], last = '';
      while (p >= 0) { const t = g.tipos[g.tipo[p]]; if (t !== 'GRP' && t !== 'RAIZ') last = g.names[p]; p = g.parent[p]; }
      return last;
    };
    for (let i = 0; i < g.ids.length; i++) {
      docs.push({ i, name: g.names[i], acr: [...(acr[i] || []), g.siglas?.[i] || ''].join(' '),
        ctx: `${CCAA_VARIANTES[g.ca[i]] || ''} ${g.parent[i] >= 0 ? g.names[g.parent[i]] : ''} ${raiz(i)}` });
    }
    this.nifIdx = new Map();
    (g.nif || []).forEach((n, i) => { if (n && !this.nifIdx.has(n)) this.nifIdx.set(n, i); });
    this.ms.addAll(docs);
  }

  open() { this.root.classList.add('open'); }
  close() { this.root.classList.remove('open'); }

  setQuery(q, tab) {
    this.input.value = q;
    if (tab) this.tabsEl.querySelector(`[data-t="${tab}"]`)?.click();
    else this.run(true);
  }

  // ---------------------------------------------------------------- consultas
  entidades(q, n) {
    if (!q) return [];
    const g = this.g;
    const up = q.trim().toUpperCase();
    const res = [];
    if (g.acronimos?.[up] !== undefined) res.push(g.acronimos[up]);
    // NIF exacto (organismos con NIF propio: el de menor nivel que lo usa)
    if (/^[A-Z]\d{7}[A-Z0-9]$/.test(up) && this.nifIdx.has(up)) res.push(this.nifIdx.get(up));
    // siglas exactas primero (ICECYL, IVACE…)
    if (/^[A-Z]{3,9}$/.test(up)) for (const r of this.ms.search(q, { fields: ['acr'], prefix: false, fuzzy: false })) {
      if (res.length >= 3) break;
      if (!res.includes(r.id)) res.push(r.id);
    }
    for (const r of this.ms.search(q)) {
      if (res.length >= n) break;
      if (!res.includes(r.id)) res.push(r.id);
    }
    // reordenar: primero los que tienen en su PROPIO nombre los términos no territoriales de la consulta
    const qt = q.split(/\s+/).map(canon).filter(Boolean).filter((t) => !TERRITORIALES.has(t));
    if (qt.length > 1 && res.length > 1) {
      const enNombre = (i) => { const ns = new Set(g.names[i].split(/[\s,.()\-/']+/).map(canon).filter(Boolean)); return qt.filter((t) => ns.has(t) || [...ns].some((x) => x.startsWith(t))).length; };
      const extra = this.ms.search(q).slice(0, 60).map((r) => r.id).filter((id) => !res.includes(id));
      const todos = [...res, ...extra];
      const orden = new Map(todos.map((id, k) => [id, k]));
      todos.sort((a, b) => enNombre(b) - enNombre(a) || orden.get(a) - orden.get(b));
      res.splice(0, res.length, ...todos.slice(0, n));
    }
    if (res.length < 3) for (const r of this.ms.search(q, { combineWith: 'OR' })) {
      if (res.length >= n) break;
      if (!res.includes(r.id)) res.push(r.id);
    }
    return res;
  }

  fondos(q) {
    const nq = normalize(q).toUpperCase().replace(/\s+/g, ' ').trim();
    if (!nq) return [];
    return this.flujos.filter(
      (f) => f.alias.some((a) => a.startsWith(nq) || nq.startsWith(a) || nq.includes(a)) || normalize(f.name).toUpperCase().includes(nq),
    );
  }

  async cpv(q, n) {
    const C = await loadCpv();
    const nq = normalize(q).trim();
    if (!nq) return [];
    const words = nq.split(/\s+/).filter((w) => w.length > 2);
    const out = [];
    for (const [code, name] of Object.entries(C.nombres)) {
      const nn = normalize(name);
      if (code.startsWith(nq.replace(/\D/g, '')) && /^\d{2,}/.test(nq)) out.push([code, name, 1000 + (C.freq[code] || 0)]);
      else if (words.length && words.every((w) => nn.includes(w))) out.push([code, name, (C.freq[code] || 0) + (8 - code.replace(/0+$/, '').length) * 50]);
    }
    return out.sort((a, b) => b[2] - a[2]).slice(0, n);
  }

  async licitaciones(q, n) {
    const words = normalize(q).split(/\s+/).filter((w) => w.length > 2).slice(0, 6);
    if (!words.length) return [];
    const where = words.map((w) => `strip_accents(lower(titulo)) LIKE ${lit('%' + w + '%')}`).join(' AND ');
    return sql(`SELECT id, titulo, org, org_nombre, estado, importe, publicado, plazo, fondos, url
                FROM lic WHERE ${where} ORDER BY (estado='PUB') DESC, publicado DESC LIMIT ${n}`);
  }

  async subvenciones(q, n) {
    if (q.trim().length < 3) return [];
    const d = await bdns.convocatorias({ descripcion: q.trim(), pageSize: n });
    return d.content || [];
  }

  // ---------------------------------------------------------------- render
  async run(force = false) {
    const q = this.input.value.trim();
    const seq = ++this.seq;
    if (!q) { this.box.innerHTML = this.#ayuda(); this.open(); this.#bind(); return; }
    this.open();
    const t = this.tab, all = t === 'todo';
    const n = all ? 5 : 40;
    const parts = [];
    if (all || t === 'fon') {
      const f = this.fondos(q);
      if (f.length) parts.push(this.#sec('Fondos y flujos de dinero', f.map((x) => this.#rowFondo(x)).join('')));
    }
    if ((all || t === 'ent') && q.length >= 4 && !/^[A-Z0-9]{3,9}$/.test(q)) {
      const n = this.a.contarTema?.(q) || 0;
      if (n >= 3) parts.push(this.#sec('Competencia', `<div class="row" data-tema="${esc(q)}"><span class="dot" style="background:var(--gold)"></span>
        <div class="main"><div class="t">Ver los <b>${num(n)}</b> organismos con competencias de «${esc(q)}»</div><div class="s">Mapa temático 2D y universo 3D · seleccionables para tu CRM</div></div></div>`));
    }
    if (all || t === 'ent') {
      const e = this.entidades(q, all ? 7 : 50);
      parts.push(this.#sec(`Entidades y órganos`, e.map((i) => this.#rowEnt(i)).join('') || '<div class="empty">Sin coincidencias</div>'));
    }
    if ((all || t === 'ent') && q.length >= 4) {
      parts.push(this.#sec('Empresas', `<div class="row" data-empresa="${esc(q)}"><span class="dot" style="background:#2a78d6"></span>
        <div class="main"><div class="t">Buscar «${esc(q)}» como empresa adjudicataria</div><div class="s">Contratos ganados, bajas, clientes, competidores, TED y ayudas BDNS</div></div></div>`));
    }
    this.box.innerHTML = parts.join('') + (all || ['lic', 'sub', 'cpv'].includes(t) ? '<div class="sec loading">Consultando licitaciones, subvenciones y CPV…</div>' : '');
    this.#bind();
    const later = [];
    if (all || t === 'cpv') later.push(this.cpv(q, all ? 4 : 40).then((r) => r.length ? this.#sec('Códigos CPV', r.map((c) => this.#rowCpv(c)).join('')) : ''));
    if (all || t === 'lic')
      later.push(
        this.licitaciones(q, n)
          .then((r) => this.#sec('Licitaciones · Plataforma de Contratación (sincronizada)', (r.map((x) => this.#rowLic(x)).join('') || '<div class="empty">Sin resultados</div>') +
            `<button class="more" data-act="explorer">Abrir explorador de licitaciones con filtros y CPV →</button>`))
          .catch((e) => this.#sec('Licitaciones', `<div class="empty">${/magic bytes|HTTP|404/.test(e.message) ? 'El índice de licitaciones aún no está generado (npm run data).' : 'No disponible: ' + esc(e.message)}</div>`)),
      );
    if (all || t === 'lic')
      later.push(
        tedSearch(q, { limit: all ? 4 : 25 })
          .then((r) => (r.notices.length ? this.#sec('Licitaciones europeas · TED en vivo (últimos 120 días)', r.notices.map((x) => this.#rowTed(x)).join('')) : ''))
          .catch(() => ''),
      );
    if (all || t === 'sub')
      later.push(
        this.subvenciones(q, all ? 5 : 30)
          .then((r) => this.#sec('Subvenciones · BDNS en directo', (r.map((x) => this.#rowSub(x)).join('') || '<div class="empty">Sin resultados</div>') + '<button class="more" data-act="subv">Abrir el buscador de subvenciones con filtros →</button>'))
          .catch((e) => this.#sec('Subvenciones', `<div class="empty">BDNS no responde (${esc(e.message)})</div>`)),
      );
    const res = await Promise.all(later);
    if (seq !== this.seq) return;
    this.box.innerHTML = parts.join('') + res.join('');
    this.#bind();
  }

  #ayuda() {
    const ej = ['ADIF', 'Concello de Carballo', 'PRTR', 'FEDER', 'consultoría', 'ciberseguridad', 'Diputación de Sevilla', 'SEPE'];
    const radar = (this.cargos || []).slice(0, 7).map((c) =>
      `<div class="row" data-ent="${c.node}"><span class="ct ${c.tipo}">${c.tipo === 'cese' ? 'Cese' : 'Nombr.'}</span>
        <div class="main"><div class="t">${esc(c.persona)} — ${esc(c.cargo)}</div><div class="s">${esc(this.g.names[c.node])} · ${fecha(c.fecha)}</div></div></div>`).join('');
    return `<div class="sec"><div class="hint">Busca cualquier cosa del sector público. Prueba:</div>
      <div class="chips">${ej.map((e) => `<button class="chip" data-q="${esc(e)}">${esc(e)}</button>`).join('')}</div>
      <div class="hint small">Atajo: pulsa <kbd>/</kbd> para buscar · <kbd>Esc</kbd> para cerrar</div></div>
      ${radar ? `<div class="sec"><div class="sec-t">Radar comercial · últimos cambios de cargo en el BOE</div>${radar}</div>` : ''}`;
  }

  #sec(title, html) {
    return `<div class="sec"><div class="sec-t">${title}</div>${html}</div>`;
  }

  #crumb(i) {
    const g = this.g, out = [];
    let p = g.parent[i];
    while (p >= 0 && out.length < 3) { out.unshift(g.names[p]); p = g.parent[p]; }
    return out.slice(-2).join(' › ');
  }

  #rowEnt(i) {
    const g = this.g, adm = g.admins[g.admin[i]];
    const color = ADMIN_STYLE[adm]?.color || '#999';
    const badges = [];
    if (g.lic_n[i]) badges.push(`<span class="b lic">${g.lic_n[i]} lic · ${eur(g.lic_imp[i])}</span>`);
    if (g.sub_n[i]) badges.push(`<span class="b sub">${g.sub_n[i]} conv.</span>`);
    if (g.flags[i] & 4) badges.push(`<span class="b prtr">PRTR</span>`);
    badges.push(chipsRol(i));
    const q = this.input.value.trim().toUpperCase();
    const sig = (g.siglas?.[i] || '').split(' ').find((s) => s && s === q) || Object.entries(g.acronimos || {}).find(([, v]) => v === i)?.[0];
    if (sig) badges.unshift(`<span class="b sig">${esc(sig)}</span>`);
    return `<div class="row" data-ent="${i}"><span class="dot" style="background:${color}"></span>
      <div class="main"><div class="t">${esc(g.names[i])}</div><div class="s">${esc(this.#crumb(i))}</div></div>
      <div class="badges">${badges.join('')}</div></div>`;
  }
  #rowFondo(f) {
    const tot = f.ejecutores.reduce((s, e) => s + e[2] + e[5], 0);
    return `<div class="row" data-fondo="${f.id}"><span class="dot" style="background:${FONDO_COLOR[f.id]}"></span>
      <div class="main"><div class="t">${esc(f.name)}</div><div class="s">Animar el flujo de dinero · ${f.ejecutores.length} organismos ejecutores</div></div>
      <div class="badges"><span class="b fon">${eur(tot)}</span></div></div>`;
  }
  #rowCpv([code, name]) {
    return `<div class="row" data-cpv="${code}"><span class="code">${code}</span><div class="main"><div class="t">${esc(name)}</div></div></div>`;
  }
  #rowLic(x) {
    const vencida = x.estado === 'PUB' && x.plazo && x.plazo < new Date().toISOString().slice(0, 10);
    const est = vencida ? 'Plazo vencido' : this.meta.codigos.estado[x.estado] || x.estado;
    const fondos = (x.fondos || []).map((f) => `<span class="b fon">${f}</span>`).join('');
    return `<div class="row" data-lic="${esc(x.id)}" data-org="${x.org}"><span class="est est-${vencida ? 'EV' : x.estado}">${esc(est)}</span>
      <div class="main"><div class="t">${esc(x.titulo)}</div><div class="s">${esc(x.org_nombre || '')} · ${fecha(x.publicado)}</div></div>
      <div class="badges"><span class="b lic">${eur(x.importe)}</span>${fondos}</div></div>`;
  }
  #rowTed(x) {
    const abierta = x.plazo && x.plazo >= new Date().toISOString().slice(0, 10);
    (this.tedCache ||= new Map()).set(x.id, x);
    return `<div class="row" data-ted="${esc(x.id)}"><span class="est ${abierta ? 'est-PUB' : ''}">${abierta ? 'En plazo' : 'TED'}</span>
      <div class="main"><div class="t">${esc(x.titulo)}</div><div class="s">${esc(x.comprador)} · ${fecha(x.publicado)}${abierta ? ` · cierra ${fecha(x.plazo)}` : ''}</div></div>
      <div class="badges">${x.importe ? `<span class="b lic">${eur(x.importe)}</span>` : ''}<span class="b fon" style="--c:#ffd84d">UE</span></div></div>`;
  }

  #rowSub(x) {
    const key = `${x.nivel1}|${x.nivel2}|${x.nivel3}`;
    const node = this.bdnsMap[key] ?? this.bdnsMap[`${x.nivel1}|${x.nivel2}|${x.nivel2}`];
    return `<div class="row" data-conv="${x.numeroConvocatoria}" data-org="${node ?? ''}"><span class="code">BDNS ${x.numeroConvocatoria}</span>
      <div class="main"><div class="t">${esc(x.descripcion)}</div><div class="s">${esc(titulo(x.nivel3 || x.nivel2))} · ${fecha(x.fechaRecepcion)}</div></div>
      <div class="badges">${x.mrr ? '<span class="b prtr">MRR</span>' : ''}</div></div>`;
  }

  #bind() {
    this.box.querySelectorAll('[data-empresa]').forEach((r) => r.addEventListener('click', () => { this.a.openIntel('empresas', { buscar: r.dataset.empresa }); this.close(); }));
    this.box.querySelectorAll('[data-tema]').forEach((r) => r.addEventListener('click', () => { this.a.showTema(r.dataset.tema); this.close(); }));
    this.box.querySelectorAll('[data-ent]').forEach((r) => r.addEventListener('click', () => { this.a.selectNode(+r.dataset.ent); this.close(); }));
    this.box.querySelectorAll('[data-fondo]').forEach((r) => r.addEventListener('click', () => { this.a.showFlow(r.dataset.fondo); this.close(); }));
    this.box.querySelectorAll('[data-cpv]').forEach((r) => r.addEventListener('click', () => { this.a.openExplorer({ cpv: [r.dataset.cpv] }); this.close(); }));
    this.box.querySelectorAll('[data-lic]').forEach((r) => r.addEventListener('click', () => { this.a.showTender(r.dataset.lic, +r.dataset.org); this.close(); }));
    this.box.querySelectorAll('[data-conv]').forEach((r) => r.addEventListener('click', () => {
      this.a.showConvocatoria(r.dataset.conv, r.dataset.org === '' ? -1 : +r.dataset.org); this.close();
    }));
    this.box.querySelectorAll('[data-ted]').forEach((r) => r.addEventListener('click', () => {
      const n = this.tedCache?.get(r.dataset.ted);
      if (n) this.a.showTed(n, this.entidades(n.comprador, 1)[0] ?? -1);
      this.close();
    }));
    this.box.querySelector('[data-act="subv"]')?.addEventListener('click', () => { this.a.openSubvenciones({ s: { texto: this.input.value.trim(), modo_busq: 'conv', organos: null } }); this.close(); });
    this.box.querySelector('[data-act="explorer"]')?.addEventListener('click', () => { this.a.openExplorer({ texto: this.input.value }); this.close(); });
  }

  #keys(e) {
    if (e.key === 'Escape') { this.close(); this.input.blur(); return; }
    const rows = [...this.box.querySelectorAll('.row')];
    if (!rows.length) return;
    let k = rows.findIndex((r) => r.classList.contains('kb'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      rows[k]?.classList.remove('kb');
      k = e.key === 'ArrowDown' ? Math.min(rows.length - 1, k + 1) : Math.max(0, k - 1);
      rows[k].classList.add('kb');
      rows[k].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      (rows[k] || rows[0]).click();
    }
  }

  bindChips() {
    this.box.addEventListener('click', (e) => {
      const c = e.target.closest('[data-q]');
      if (c) this.setQuery(c.dataset.q);
    });
  }
}
