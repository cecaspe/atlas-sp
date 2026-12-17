// Ficha lateral: organismo (con pestañas), licitación, anuncio TED, convocatoria BDNS y fondo.
// Principio: lo que puede consultarse en directo se consulta en directo; lo sincronizado lleva su fecha.
import { ADMIN_STYLE, FONDO_COLOR, eur, num, esc, fecha, diasHasta, titulo, fuente, estadoConv } from '../util.js';
import { botonesVista } from '../visor.js';
import { detail, bdns, loadCpv, tedComprador, sql, lit } from '../data/provider.js';
import { tarjetaConv, pintaDetalle, corto } from '../subvenciones/subv.js';
import { fondoDeConvocatoria } from '../subvenciones/flujo.js';
import { cartera } from '../cartera/cartera.js';
import { crm } from '../crm/crm.js';
import { fichaOportunidad, eligeClienteFicha } from '../informe/ficha.js';
import { clientes } from '../clientes/clientes.js';
import { chipsRol } from '../roles.js';

export class Panel {
  constructor(el, { graph, meta, flujos, actions }) {
    this.el = el;
    this.g = graph;
    this.meta = meta;
    this.flujos = flujos;
    this.a = actions;
    this.body = el.querySelector('.pbody');
    el.querySelector('.pclose').addEventListener('click', () => this.close());
    // historial del panel: cada ficha abierta se apila; «← Volver» reabre la anterior tal como estaba
    this.pila = [];
    this.nav = document.createElement('div');
    this.nav.className = 'pnav';
    el.insertBefore(this.nav, this.body);
    this.nav.addEventListener('click', (e) => { if (e.target.closest('[data-back]')) this.atras(); });
    for (const m of ['showEntity', 'showTender', 'showTed', 'showConvocatoria', 'showFlow', 'showFlujoConvocatoria']) {
      const orig = this[m].bind(this);
      this[m] = (...args) => { this.#apila(m, args, orig); const r = orig(...args); Promise.resolve(r).finally(() => this.#barra()); this.#barra(); return r; };
    }
    this.body.addEventListener('click', (e) => this.#click(e));
    const c = meta.cobertura || {};
    this.syncTxt = c.sincronizado ? fecha(c.sincronizado.slice(0, 10)) : fecha(meta.generado);
  }

  open() { this.el.classList.add('open'); }
  // contenido pintado por otros módulos (guía de fondos, etc.): se registra para poder volver a él
  externo(titulo, fn) { this.#apila('externo:' + titulo, [], fn); setTimeout(() => this.#barra(), 0); }
  #apila(m, args, fn) {
    if (this.volviendo) return;
    const top = this.pila.at(-1);
    // la misma ficha (p. ej. otra pestaña del mismo organismo) sustituye a la anterior en vez de apilarse
    if (top && top.m === m && JSON.stringify(top.args[0] ?? null) === JSON.stringify(args[0] ?? null)) { top.args = args; return; }
    this.pila.push({ m, args, fn, titulo: '' });
    if (this.pila.length > 20) this.pila.shift();
  }
  #barra() {
    const top = this.pila.at(-1);
    const h2 = this.body.querySelector('.phead h2');
    if (top && h2) top.titulo = ([...h2.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim())?.textContent || h2.textContent).trim().replace(/\s+/g, ' ').slice(0, 70);
    const prev = this.pila.at(-2);
    this.nav.innerHTML = prev ? `<button data-back title="Volver a la ficha anterior">← Volver a <b>${esc(prev.titulo || 'la ficha anterior')}</b></button>` : '';
    this.el.classList.toggle('connav', !!prev);
  }
  atras() {
    if (this.pila.length < 2) return this.close();
    this.pila.pop();
    const e = this.pila.at(-1);
    this.volviendo = true;
    try { const r = e.fn(...e.args); Promise.resolve(r).finally(() => this.#barra()); } finally { this.volviendo = false; }
    this.#barra();
  }
  cargando(msg) {
    this.current = null;
    this.body.innerHTML = `<div class="phead"><div class="kicker">${fuente('BDNS', { vivo: true })}</div><h2>${esc(msg)}</h2></div><div class="loadingbar"></div>`;
    this.open();
  }
  aviso(msg) {
    this.body.innerHTML = `<div class="phead"><h2>No disponible</h2></div><div class="bin" style="padding-top:12px"><div class="note">${msg}</div></div>`;
    this.open();
  }
  close() { this.el.classList.remove('open'); this.pila = []; this.#barra(); this.a.onPanelClose?.(); }
  get isOpen() { return this.el.classList.contains('open'); }

  #click(e) {
    const fl = e.target.closest('[data-flujo]');
    if (fl) { e.stopPropagation(); return this.a.flujoConvocatoria(fl.dataset.flujo, fl.dataset.org === '' || fl.dataset.org == null ? -1 : +fl.dataset.org); }
    const fo = e.target.closest('[data-fichaop]');
    if (fo) {
      const l = clientes.lista();
      return l.length ? eligeClienteFicha(fo, l, (cli) => fichaOportunidad(fo.dataset.fichaop, { cliente: cli })) : fichaOportunidad(fo.dataset.fichaop);
    }
    const ta = e.target.closest('[data-tact]');
    if (ta) return this.tAct?.(ta.dataset.tact);
    const em = e.target.closest('[data-emp]');
    if (em) return this.a.openIntel('empresas', { empresa: { clave: em.dataset.emp, nombre: em.dataset.nom } });
    const eb = e.target.closest('[data-empbus]');
    if (eb) return this.a.openIntel('empresas', { buscar: eb.dataset.empbus });
    const sg = e.target.closest('[data-seguir]');
    if (sg) { const i = +sg.dataset.seguir; cartera.alterna(this.g.ids[i], this.g.names[i]); sg.outerHTML = this.#botonSeguir(i); return; }
    const vb = e.target.closest('[data-vista]');
    if (vb && this.current >= 0) return this.a.verComo(vb.dataset.vista, this.current);
    const t = e.target.closest('[data-node],[data-tender],[data-conv],[data-act],[data-cpv],[data-tab],[data-ted]');
    if (!t) return;
    if (t.dataset.tab) return this.#tab(t.dataset.tab);
    if (t.dataset.node) this.a.selectNode(+t.dataset.node);
    else if (t.dataset.tender) this.a.showTender(t.dataset.tender, +t.dataset.org);
    else if (t.dataset.ted) this.a.showTed(this.tedCache.get(t.dataset.ted), this.current ?? -1);
    else if (t.dataset.conv) this.a.showConvocatoria(t.dataset.conv, this.current ?? -1);
    else if (t.dataset.cpv) this.a.openExplorer({ cpv: [t.dataset.cpv] });
    else if (t.dataset.act === 'explorer') this.a.openExplorer({ org: this.current });
    else if (t.dataset.act === 'subv') this.a.openSubvenciones({ org: this.current });
    else if (t.dataset.act === 'ayudas-todas') this.#ayudasAbiertas(this.current, this.d, this.body, true);
    else if (t.dataset.act === 'flow') this.a.showFlow(t.dataset.f);
    else if (t.dataset.act === 'tree') this.a.showTree(this.current);
    else if (t.dataset.act === 'crm') this.a.enviarCRM(this.current);
    else if (t.dataset.act === 'mapa') this.a.verEnMapa(this.current);
    else if (t.dataset.act === 'toggle') t.closest('.blk').classList.toggle('collapsed');
  }

  #kpi(label, value, f = '') {
    return `<div class="kpi"><div class="v">${value}</div><div class="l">${label}</div>${f ? `<div class="f">${f}</div>` : ''}</div>`;
  }
  #blk(title, inner, { cls = '', open = true, src = '' } = {}) {
    return `<section class="blk ${cls} ${open ? '' : 'collapsed'}"><h3 data-act="toggle">${title}${src ? ' ' + src : ''}<span class="chev">▾</span></h3><div class="bin">${inner}</div></section>`;
  }
  #placsp() { return fuente('PLACSP', { fecha: this.syncTxt }); }

  // ================================================================ ORGANISMO
  async showEntity(i, tab = 'resumen') {
    this.current = i;
    const g = this.g;
    const adm = g.admins[g.admin[i]];
    const st = ADMIN_STYLE[adm] || {};
    const tipo = g.tipos_nombre[g.tipos[g.tipo[i]]] || g.tipos[g.tipo[i]];
    const crumbs = [];
    for (let p = g.parent[i]; p >= 0; p = g.parent[p]) crumbs.unshift(p);
    // siglas reales: las curadas y las que figuran entre paréntesis en el nombre oficial
    const sig = [...new Set([...Object.entries(g.acronimos || {}).filter(([, v]) => v === i).map(([k]) => k),
      ...(g.names[i].match(/\(([A-Z][A-Za-z.\-]{1,14})\)/g) || []).map((x) => x.slice(1, -1))])].slice(0, 2);
    this.body.innerHTML = `
      <div class="phead" style="--c:${st.color}">
        <div class="kicker"><span class="dot" style="background:${st.color}"></span>${esc(st.label || adm)} · ${esc(tipo)}</div>
        <h2>${esc(g.names[i])} ${sig.map((s) => `<span class="b sig">${esc(s)}</span>`).join(' ')}</h2>
        ${chipsRol(i) ? `<div class="roles">${chipsRol(i)}</div>` : ''}
        <div style="margin:-2px 0 8px;display:flex;gap:6px">${this.#botonSeguir(i)}<button class="btn mini ${crm.tiene(g.ids[i]) ? 'primary' : ''}" data-act="crm">${crm.tiene(g.ids[i]) ? '✓ En mi CRM' : 'Enviar a mi CRM'}</button></div>${botonesVista(g, this.meta, i)}
        <div class="crumbs">${crumbs.map((c) => `<a data-node="${c}">${esc(g.names[c])}</a>`).join('<span>›</span>')}</div>
      </div>
      <div class="ptabs">
        <button data-tab="resumen">Resumen</button>
        <button data-tab="lic">Licitaciones<i>${g.lic_n[i] ? num(g.lic_n[i]) : ''}</i></button>
        <button data-tab="sub">Subvenciones<i class="livecount"></i></button>
        <button data-tab="contacto">Contacto y cargos</button>
      </div>
      <div class="ptab-body"><div class="loadingbar"></div></div>`;
    this.open();
    this.d = await detail(g.ids[i]);
    if (this.current !== i) return;
    this.#tab(tab);
    // recuento en directo de convocatorias del órgano
    if (this.d.bdns) {
      bdns.convocatorias({ organos: this.d.bdns.join(','), pageSize: 1 }).then((r) => {
        if (this.current === i) this.body.querySelector('.livecount').textContent = num(r.totalElements);
      }).catch(() => {});
    }
  }

  #tab(t) {
    const top = this.pila.at(-1);
    if (top?.m === 'showEntity') top.args = [top.args[0], t];
    this.body.querySelectorAll('.ptabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    const box = this.body.querySelector('.ptab-body');
    const i = this.current, d = this.d || {};
    if (t === 'resumen') box.innerHTML = this.#resumen(i, d);
    if (t === 'lic') { box.innerHTML = this.#licitaciones(i, d); this.#tedVivo(i, box); this.#cpvAsync(d, box); }
    if (t === 'sub') { box.innerHTML = this.#subvenciones(i, d); this.#bdnsVivo(i, d, box); }
    if (t === 'contacto') box.innerHTML = this.#contacto(i, d);
    if (t === 'resumen') { this.#vencenAsync(i, d, box); this.#ayudasAbiertas(i, d, box); }
  }

  // ---------------------------------------------------------------- resumen
  #resumen(i, d) {
    const g = this.g, L = d.lic;
    const html = [];
    html.push(`<div class="kpis">
      ${this.#kpi('Licitaciones', num(g.lic_n[i]), this.#placsp())}
      ${g.lic_n[i] || !g.tot_imp[i] ? this.#kpi('Importe licitado', eur(g.lic_imp[i]), '<span class="src">sin IVA · propio</span>') : this.#kpi('Licitado en su rama', eur(g.tot_imp[i]), '<span class="src">dependientes · sin IVA</span>')}
      ${this.#kpi('En plazo ahora', num(L?.abiertas || 0), '<span class="src">plazo no vencido</span>')}
      ${this.#kpi('Dependientes', num(g.desc?.[i] || 0), `<a class="src" data-act="tree">ver mapa ›</a>`)}
    </div>`);
    html.push(this.#cobertura(i, d));
    html.push(this.#lectura(i, d));
    if (L?.serie?.length > 2) html.push(this.#tendencia(L.serie));
    if (d.bdns) html.push(this.#blk('Ayudas que gestiona', '<div class="ayudas-slot panel-convs"><div class="loadingbar"></div></div>', { src: fuente('BDNS', { vivo: true }) }));
    html.push('<div class="vencen-slot"></div>');
    html.push(this.#identidad(i, d));
    if (L?.fondos && Object.keys(L.fondos).length) html.push(this.#fondos(L.fondos, L.n));
    return html.join('');
  }

  // Avisos de cobertura: evitar que un 0 parezca un dato
  #cobertura(i, d) {
    const g = this.g, c = this.meta.cobertura || {};
    const adm = g.admins[g.admin[i]];
    const notas = [];
    if (!g.lic_n[i] && !g.tot_imp[i] && ['CCAA', 'EELL', 'UNIV'].includes(adm) && !(c.agregadas_meses || []).length)
      notas.push(['', 'Sin licitaciones en los datos cargados. Varias comunidades (Galicia, Cataluña, Madrid, Andalucía, País Vasco, Navarra…) y sus entes publican en plataformas propias que PLACSP agrega en otra sindicación, <b>todavía no incorporada</b>. En la pestaña Licitaciones, TED se consulta en directo.']);
    else if (!g.lic_n[i] && g.tot_imp[i])
      notas.push(['info', `No licita directamente: lo hacen sus unidades dependientes (${eur(g.tot_imp[i])} en su rama). <a data-act="tree">Ver el mapa de dependencias</a>.`]);
    const meses = c.placsp_meses || [];
    if (meses.length) notas.push(['info', `Cobertura de PLACSP: ${meses[0].slice(4)}/${meses[0].slice(0, 4)} a ${meses.at(-1).slice(4)}/${meses.at(-1).slice(0, 4)}${c.feed_vivo ? ' y novedades del feed diario' : ''}; sincronizado el ${this.syncTxt}. BDNS, TED y BOE se consultan en directo en sus pestañas.`]);
    return `<div class="bin" style="padding-top:12px;padding-bottom:4px">${notas.map(([cls, n]) => `<div class="note ${cls}">${n}</div>`).join('')}</div>`;
  }

  #lectura(i, d) {
    const g = this.g, L = d.lic, out = [];
    if (L) {
      if (L.abiertas) out.push(`<b>${L.abiertas}</b> licitaciones en plazo (fecha límite no vencida).`);
      const eu = Object.values(L.fondos || {}).reduce((s, n) => s + n, 0);
      if (eu) out.push(`<b>${Math.round((100 * eu) / L.n)}%</b> de sus expedientes declaran financiación europea (${Object.keys(L.fondos).join(', ')}).`);
      if (L.adjud?.length && L.adj > 0) {
        const s = (100 * L.adjud[0].imp) / L.adj;
        if (s > 25) out.push(`Concentración: <b>${esc(L.adjud[0].nombre)}</b> acumula el <b>${Math.round(s)}%</b> del importe adjudicado.`);
      }
      const p = g.parent[i];
      if (p >= 0) {
        const sib = g.children[p].filter((c) => g.lic_imp[c] > 0).sort((a, b) => g.lic_imp[b] - g.lic_imp[a]);
        const r = sib.indexOf(i);
        if (r >= 0 && sib.length > 3) out.push(`Es el <b>nº ${r + 1} de ${sib.length}</b> en importe licitado dentro de ${esc(g.names[p])}.`);
      }
      if (L.vencen?.length) out.push(`<b>${L.vencen.length}</b> contratos de duración ≥ 6 meses vencen en los próximos 18 meses: posibles relicitaciones.`);
      const prox = (L.recientes || []).filter((t) => t.estado === 'PUB' && t.plazo && diasHasta(t.plazo) >= 0).sort((a, b) => (a.plazo > b.plazo ? 1 : -1))[0];
      if (prox) out.push(`Próximo cierre: <a data-tender="${esc(prox.id)}" data-org="${i}">${esc(prox.titulo.slice(0, 80))}</a> en <b>${diasHasta(prox.plazo)} días</b>.`);
    }
    if (d.sub?.n) out.push(`Ha publicado <b>${d.sub.n}</b> convocatorias de ayudas en 12 meses${d.sub.mrr ? `, <b>${d.sub.mrr}</b> con fondos MRR` : ''}.`);
    if (!out.length) {
      const desc = g.desc?.[i] || 0;
      out.push(desc ? `Su rama agrupa <b>${num(desc)}</b> unidades y <b>${eur(g.tot_imp[i])}</b> licitados. <a data-act="tree">Ver el mapa de dependencias</a>.` : 'Sin licitaciones ni convocatorias propias en los datos cargados.');
    }
    return this.#blk('Lectura estratégica', `<ul class="insights">${out.map((x) => `<li>${x}</li>`).join('')}</ul>`, { cls: 'lect' });
  }

  #identidad(i, d) {
    const g = this.g, rows = [];
    const id = g.ids[i];
    if (/^[A-Z]{1,2}\d/.test(id)) rows.push(['Código DIR3', `<code>${esc(id)}</code>`]);
    if (d.dir3_placsp) rows.push(['DIR3 usado en PLACSP', `<code>${esc(d.dir3_placsp)}</code>`]);
    if (d.nif) rows.push(['NIF', `<code>${esc(d.nif)}</code>`]);
    if (d.nivel != null) rows.push(['Nivel jerárquico', d.nivel]);
    const edp = (g.edp || []).filter(([a]) => a === i).map(([, b]) => b);
    if (edp.length) rows.push(['Adscrita a', edp.map((b) => `<a data-node="${b}">${esc(g.names[b])}</a>`).join(', ')]);
    const ads = (g.edp || []).filter(([, b]) => b === i).map(([a]) => a);
    if (ads.length) rows.push([`Entidades adscritas (${ads.length})`, ads.slice(0, 12).map((a) => `<a data-node="${a}">${esc(g.names[a])}</a>`).join(' · ')]);
    if (d.desc) rows.push(['Descripción', esc(d.desc)]);
    if (d.bdns) rows.push(['Órgano en BDNS', d.bdns.map((b) => `<code>${b}</code>`).join(' ')]);
    if (!rows.length) return '';
    return this.#blk('Identidad', `<dl class="dl">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`, { src: fuente('DIR3', { fecha: this.syncTxt }) });
  }

  #tendencia(serie) {
    const max = Math.max(...serie.map(([, n]) => n));
    const Wd = 440, Hh = 74, bw = Wd / serie.length;
    const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    const bars = serie.map(([m, n], k) => {
      const h = Math.max(2, (n / max) * (Hh - 18));
      return `<g><rect x="${k * bw + 2}" y="${Hh - 15 - h}" width="${bw - 4}" height="${h}" rx="2" fill="#2f6fd6" opacity="${0.35 + 0.65 * (n / max)}"><title>${m}: ${n} licitaciones</title></rect>
        <text x="${k * bw + bw / 2}" y="${Hh - 3}" text-anchor="middle">${meses[+m.slice(5, 7) - 1] || ''}</text></g>`;
    }).join('');
    const ult = serie.slice(-3).reduce((s, [, n]) => s + n, 0), prev = serie.slice(-6, -3).reduce((s, [, n]) => s + n, 0);
    const delta = prev ? Math.round((100 * (ult - prev)) / prev) : null;
    return this.#blk(`Tendencia de licitación ${delta != null ? `<small>${delta >= 0 ? '+' : ''}${delta}% último trimestre</small>` : ''}`,
      `<svg class="spark" viewBox="0 0 ${Wd} ${Hh}" preserveAspectRatio="none">${bars}</svg><div class="hint small" style="padding:4px 0 0">Por mes de publicación. Los meses no cargados aparecen vacíos.</div>`, { src: this.#placsp() });
  }

  async #vencenAsync(i, d, box) {
    const list = d.lic?.vencen;
    const slot = box.querySelector('.vencen-slot');
    if (!list?.length || !slot) return;
    const C = await loadCpv();
    slot.outerHTML = this.#blk(`Contratos que vencen <small>relicitación probable · 18 meses</small>`, list.map((v) => {
      const dias = diasHasta(v.fin);
      return `<div class="trow" data-tender="${esc(v.id)}" data-org="${i}"><div class="tt">${esc(v.titulo)}</div>
        <div class="tm"><span class="plazo vence">vence ${fecha(v.fin)}${dias != null ? ` · ${dias < 60 ? dias + ' días' : Math.round(dias / 30) + ' meses'}` : ''}</span>
        ${(v.cpv || []).map((c) => `<span title="${esc(C.nombres[c] || '')}"><code>${c}</code></span>`).join('')}<b>${eur(v.importe)}</b></div>
        ${v.adjudicatario ? `<div class="adj">Adjudicatario actual: ${esc(v.adjudicatario)}</div>` : ''}</div>`;
    }).join('') + '<div class="hint small" style="padding:4px 0 0">Fin estimado: fin declarado, o inicio (o adjudicación) más la duración. No incluye prórrogas.</div>', { src: this.#placsp(), open: false });
  }

  #fondos(F, n) {
    const tot = Object.values(F).reduce((a, b) => a + b, 0);
    const items = Object.entries(F).sort((a, b) => b[1] - a[1]).map(([k, v]) => {
      const fid = k === 'PRTR' || k === 'REU' ? 'MRR' : k === 'FEMP' ? 'FEMPA' : k;
      const label = this.meta.codigos.financiacion[k] || k;
      return `<div class="bar" ${this.flujos.find((f) => f.id === fid) ? `data-act="flow" data-f="${fid}"` : ''}>
        <span class="bl">${esc(label)}</span><span class="bt"><i style="width:${(100 * v) / tot}%;background:${FONDO_COLOR[fid] || '#6b7c93'}"></i></span><span class="bv">${v}</span></div>`;
    });
    return this.#blk(`Fondos europeos en sus licitaciones <small>${tot} de ${n}</small>`, items.join('') + '<div class="hint small" style="padding:4px 0 0">Pulsa un fondo para ver su flujo de dinero.</div>', { src: this.#placsp() });
  }

  // ---------------------------------------------------------------- licitaciones
  #licitaciones(i, d) {
    const L = d.lic;
    const est = this.meta.codigos.estado;
    const html = [];
    html.push(this.#blk('Anuncios en el Diario Oficial de la UE (TED)', '<div class="ted-slot"><div class="loadingbar"></div></div>', { src: fuente('TED', { vivo: true }) }));
    if (L) {
      const rows = (L.recientes || []).map((t) => {
        const dias = t.estado === 'PUB' ? diasHasta(t.plazo) : null;
        const vencida = t.estado === 'PUB' && dias != null && dias < 0;
        return `<div class="trow" data-tender="${esc(t.id)}" data-org="${i}">
          <div class="tt">${esc(t.titulo)}</div>
          <div class="tm"><span class="est est-${vencida ? 'EV' : t.estado}">${esc(vencida ? 'Plazo vencido' : est[t.estado] || t.estado)}</span>
            <span>${fecha(t.publicado)}</span>
            ${dias != null && dias >= 0 ? `<span class="plazo">cierra en ${dias} d</span>` : ''}
            ${(t.fondos || []).map((f) => `<span class="b fon" style="--c:${FONDO_COLOR[f === 'PRTR' ? 'MRR' : f] || '#6b7c93'}">${f}</span>`).join('')}
            <b>${eur(t.importe)}</b></div>
          ${t.adjudicatario ? `<div class="adj">→ ${esc(t.adjudicatario)} · ${eur(t.adjudicado)}</div>` : ''}
        </div>`;
      });
      html.push(this.#blk(`Plataforma de Contratación <small>${num(L.n)} expedientes · ${eur(L.imp)}</small>`,
        rows.join('') + `<button class="more" data-act="explorer">Ver todas y filtrar en el explorador →</button>` +
        (L.perfil ? `<a class="more" href="${esc(L.perfil)}" target="_blank" rel="noopener">Comprobar en su perfil de contratante (PLACSP, en directo) ↗</a>` : ''), { src: this.#placsp() }));
      html.push('<div class="cpv-slot"></div>');
      if (L.adjud?.length) {
        const max = L.adjud[0].imp || 1;
        html.push(this.#blk('Principales adjudicatarios', L.adjud.map((a) =>
          `<div class="bar emp" data-emp="${esc(a.nif || a.nombre.toUpperCase())}" data-nom="${esc(a.nombre)}" title="Ver la empresa en Competencia"><span class="bl">${esc(a.nombre)} <small>${esc(a.nif || '')}</small></span><span class="bt"><i style="width:${(100 * a.imp) / max}%;background:#b86200"></i></span><span class="bv">${eur(a.imp)} · ${a.n}</span></div>`).join(''), { src: this.#placsp(), open: false }));
      }
    } else {
      html.push(`<div class="bin" style="padding-top:12px"><div class="note">No hay expedientes de PLACSP asignados a este organismo en los datos sincronizados (${this.syncTxt}). Puede licitar a través de sus unidades dependientes o de una plataforma autonómica no incorporada todavía.</div></div>`);
    }
    return html.join('');
  }

  async #cpvAsync(d, box) {
    const list = d.lic?.cpv;
    const slot = box.querySelector('.cpv-slot');
    if (!list?.length || !slot) return;
    const C = await loadCpv();
    const max = list[0][1];
    slot.outerHTML = this.#blk('Qué contrata (CPV más frecuentes)', list.map(([c, n]) =>
      `<div class="bar" data-cpv="${c}"><span class="bl"><code>${c}</code> ${esc(C.nombres[c] || '')}</span><span class="bt"><i style="width:${(100 * n) / max}%"></i></span><span class="bv">${n}</span></div>`).join(''), { src: this.#placsp(), open: false });
  }

  async #tedVivo(i, box) {
    const slot = box.querySelector('.ted-slot');
    try {
      const r = await tedComprador(this.g.names[i], { limit: 8 });
      if (this.current !== i || !slot.isConnected) return;
      this.tedCache = new Map(r.notices.map((n) => [n.id, n]));
      slot.innerHTML = r.notices.length ? r.notices.map((n) => {
        const dias = diasHasta(n.plazo);
        return `<div class="trow" data-ted="${esc(n.id)}"><div class="tt">${esc(n.titulo)}</div>
          <div class="tm"><span class="est ${dias >= 0 ? 'est-PUB' : ''}">${dias >= 0 ? 'En plazo' : 'Publicado'}</span><span>${fecha(n.publicado)}</span>
          ${dias >= 0 ? `<span class="plazo">cierra en ${dias} d</span>` : ''}<span>${esc(n.comprador.slice(0, 50))}</span><b>${eur(n.importe)}</b></div></div>`;
      }).join('') : '<div class="hint small" style="padding:0">Sin anuncios en TED a nombre de este organismo en los últimos 2 años (solo contratos de importe armonizado).</div>';
    } catch (e) {
      slot.innerHTML = `<div class="note">TED no responde ahora (${esc(e.message)}).</div>`;
    }
  }

  // ---------------------------------------------------------------- subvenciones (BDNS en directo)
  #subvenciones(i, d) {
    if (!d.bdns && !d.nif) return `<div class="bin" style="padding-top:12px"><div class="note info">Este organismo no figura como órgano convocante en la BDNS ni tiene NIF propio en DIR3.</div></div>`;
    return (d.bdns ? this.#blk('Convocatorias publicadas', '<div class="conv-slot"><div class="loadingbar"></div></div><button class="more" data-act="subv">Abrir en el buscador de subvenciones con todos los filtros →</button>', { src: fuente('BDNS', { vivo: true }) }) : '') +
      (d.nif ? this.#blk(`Ayudas recibidas por su NIF <small>${esc(d.nif)}</small>`, '<div class="conc-slot"><div class="loadingbar"></div></div>', { src: fuente('BDNS', { vivo: true }) }) : '') +
      '<div class="srcline">Sistema Nacional de Publicidad de Subvenciones y Ayudas Públicas. Según su aviso legal, los datos son dinámicos y pueden corregirse.</div>';
  }

  async #bdnsVivo(i, d, box) {
    const conv = box.querySelector('.conv-slot'), conc = box.querySelector('.conc-slot');
    const fila = (c) => `<div class="trow" data-conv="${c.numeroConvocatoria}"><div class="tt">${esc(c.descripcion)}</div>
      <div class="tm"><span class="code">BDNS ${c.numeroConvocatoria}</span><span>${fecha(c.fechaRecepcion)}</span>${c.mrr ? '<span class="b mrr">MRR</span>' : ''}<span class="det" data-n="${c.numeroConvocatoria}"></span></div></div>`;
    if (conv) {
      try {
        const r = await bdns.convocatorias({ organos: d.bdns.join(','), pageSize: 12 });
        if (this.current !== i) return;
        conv.classList.add('panel-convs');
        conv.innerHTML = `<div class="hint small" style="padding:0 0 8px">${num(r.totalElements)} convocatorias registradas · las 12 más recientes:</div>` + (r.content || []).map((x) => tarjetaConv(x, i)).join('');
        conv.querySelectorAll('.scard[data-n]').forEach((row) => bdns.detalle(row.dataset.n).then((c) => pintaDetalle(row, c)).catch(() => {}));
      } catch (e) { conv.innerHTML = `<div class="note">BDNS no responde ahora (${esc(e.message)}).</div>`; }
    }
    if (conc) {
      try {
        const r = await bdns.concesiones({ nifCif: d.nif, pageSize: 10 });
        if (this.current !== i) return;
        const tot = (r.content || []).reduce((s, c) => s + (c.importe || 0), 0);
        conc.innerHTML = (r.content || []).length ? `<div class="hint small" style="padding:0 0 8px">${num(r.totalElements)} concesiones · suma de las ${r.content.length} más recientes: <b>${eur(tot)}</b></div>` + r.content.map((c) =>
          `<div class="trow" data-conv="${c.numeroConvocatoria}"><div class="tt">${esc(c.convocatoria)}</div><div class="tm"><span>${fecha(c.fechaConcesion)}</span><span>${esc(titulo(c.nivel3 || c.nivel2))}</span><b>${eur(c.importe)}</b></div></div>`).join('')
          : '<div class="hint small" style="padding:0">No consta como beneficiario de ayudas.</div>';
      } catch (e) { conc.innerHTML = `<div class="note">BDNS no responde ahora (${esc(e.message)}).</div>`; }
    }
  }

  // completa cada convocatoria con presupuesto y estado del plazo (detalle en directo)
  async #detalles(scope) {
    for (const el of scope.querySelectorAll('.det[data-n]')) {
      bdns.detalle(el.dataset.n).then((c) => {
        const e = estadoConv(c);
        el.outerHTML = `<span class="est ${e.cls}">${esc(e.txt)}</span>${c.fechaFinSolicitud ? `<span>fin ${fecha(c.fechaFinSolicitud)}</span>` : ''}<b>${eur(c.presupuestoTotal)}</b>`;
      }).catch(() => {});
    }
  }

  // ---------------------------------------------------------------- contacto y cargos
  #contacto(i, d) {
    const rows = [];
    const L = d.lic || {};
    if (L.perfil) rows.push(['Perfil de contratante', `<a href="${esc(L.perfil)}" target="_blank" rel="noopener">Abrir en PLACSP ↗</a>`]);
    if (L.web) rows.push(['Web', `<a href="${esc(L.web)}" target="_blank" rel="noopener">${esc(L.web)}</a>`]);
    if (L.email) rows.push(['Email del órgano de contratación', `<a href="mailto:${esc(L.email)}">${esc(L.email)}</a>`]);
    if (L.tel) rows.push(['Teléfono', esc(L.tel)]);
    if (d.contacto) rows.push(['Contacto institucional (DIR3)', esc(d.contacto)]);
    if (d.oficinas) rows.push(['Oficinas de registro', d.oficinas.map((o) => `${esc(o.name)} <code>${o.id}</code>`).join('<br>')]);
    const name = this.g.names[i];
    const boe = `https://www.boe.es/buscar/boe.php?campo%5B0%5D=TITULOS&dato%5B0%5D=${encodeURIComponent(name.replace(/\(.*\)/, '').slice(0, 60))}&operador%5B0%5D=and&sort_field%5B0%5D=FPU&sort_order%5B0%5D=desc&accion=Buscar`;
    rows.push(['Buscar en el BOE', `<a href="${boe}" target="_blank" rel="noopener">Disposiciones que lo citan ↗</a>`]);
    const cargos = d.cargos?.length ? d.cargos.map((c) =>
      `<div class="cargo"><span class="ct ${c.tipo}">${c.tipo === 'cese' ? 'Cese' : 'Nombramiento'}</span> <b>${esc(c.persona)}</b> — ${esc(c.cargo)} <small>${fecha(c.fecha)}</small> ${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">BOE ↗</a>` : ''}</div>`).join('')
      : `<div class="hint small" style="padding:0">Sin nombramientos ni ceses de altos cargos publicados en los últimos ${Math.round((this.meta.cobertura?.boe_dias || 730) / 365 * 10) / 10} años para esta unidad (se descuentan los ceses).</div>`;
    return this.#blk('Contacto institucional', `<dl class="dl">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`, { src: fuente('DIR3 · PLACSP', { fecha: this.syncTxt }) }) +
      this.#blk('Nombramientos y ceses', cargos, { src: fuente('BOE', { fecha: `${Math.round((this.meta.cobertura?.boe_dias || 730) / 365 * 10) / 10} años` }) }) +
      '<div class="srcline">Solo datos publicados oficialmente por las administraciones (RGPD): contactos institucionales y nombramientos del BOE.</div>';
  }

  #botonSeguir(i) {
    const on = cartera.sigue(this.g.ids[i]);
    return `<button class="btn mini ${on ? 'primary' : ''}" data-seguir="${i}" title="Añadir a «Mi cartera» para vigilar sus novedades">${on ? '★ En mi cartera' : '☆ Seguir'}</button>`;
  }

  // Ayudas abiertas del órgano (BDNS en directo). Primero sus 40 convocatorias más recientes;
  // a petición, todas las registradas (las antiguas pueden seguir abiertas, p. ej. concurrencia no competitiva).
  async #ayudasAbiertas(i, d, box, completo = false) {
    const slot = box.querySelector('.ayudas-slot');
    if (!slot) return;
    try {
      const primera = await bdns.convocatorias({ organos: d.bdns.join(','), pageSize: completo ? 300 : 40 });
      if (this.current !== i || !slot.isConnected) return;
      let lista = primera.content || [];
      if (completo && primera.totalElements > lista.length) {
        for (let pg = 1; lista.length < Math.min(primera.totalElements, 900); pg++) {
          const r = await bdns.convocatorias({ organos: d.bdns.join(','), pageSize: 300, page: pg });
          if (!(r.content || []).length) break;
          lista = lista.concat(r.content);
        }
      }
      let hechas = 0;
      const prog = () => { if (completo && slot.isConnected) slot.innerHTML = `<div class="note info">Revisando el plazo de ${num(lista.length)} convocatorias en BDNS: ${num(hechas)}…<div class="pbar"><i style="width:${(100 * hechas) / lista.length}%"></i></div></div>`; };
      prog();
      const dets = await Promise.all(lista.map((x) => bdns.detalle(x.numeroConvocatoria, { prioridad: 'alta' }).then((c) => { hechas++; if (hechas % 10 === 0) prog(); return [x, c]; }).catch(() => null)));
      if (this.current !== i || !slot.isConnected) return;
      const vivas = dets.filter(Boolean).filter(([, c]) => { const e = estadoConv(c); return e.abierta === true || e.proxima; })
        .sort((a2, b2) => (a2[1].fechaFinSolicitud || '9999').localeCompare(b2[1].fechaFinSolicitud || '9999'));
      // primero las confirmadas (con fecha), después las que BDNS marca abiertas sin fecha de fin
      vivas.sort((p1, p2) => (estadoConv(p1[1]).cls === 'est-EV') - (estadoConv(p2[1]).cls === 'est-EV'));
      const dudosas = vivas.filter(([, c]) => estadoConv(c).cls === 'est-EV').length;
      const pres = vivas.reduce((t, [, c]) => t + (c.presupuestoTotal || 0), 0);
      const total = primera.totalElements;
      const ambito = completo ? `entre sus ${num(lista.length)} convocatorias registradas` : `entre sus ${Math.min(40, total)} convocatorias más recientes`;
      slot.innerHTML = `<div class="hint small" style="padding:0 0 8px">${vivas.length ? `<b>${vivas.length - dudosas}</b> abiertas o próximas con plazo confirmado${dudosas ? ` y <b>${dudosas}</b> que BDNS marca abiertas sin fecha de fin (revisar)` : ''} · ${eur(pres)} ${ambito}` : `Ninguna abierta ${ambito}`} · ${num(total)} registradas en BDNS.</div>` +
        vivas.slice(0, completo ? 20 : 6).map(([x]) => tarjetaConv(x, i)).join('') +
        (!completo && total > 40 ? `<button class="more" data-act="ayudas-todas">Revisar las ${num(total)} convocatorias (las antiguas pueden seguir abiertas) →</button>` : '') +
        `<button class="more" data-act="subv">Ver todas sus convocatorias en el buscador de subvenciones →</button>`;
      const filas = slot.querySelectorAll('.scard');
      vivas.slice(0, completo ? 20 : 6).forEach(([, c], k) => pintaDetalle(filas[k], c));
    } catch (e) {
      slot.innerHTML = `<div class="note">BDNS no responde ahora (${esc(e.message)}).</div>`;
    }
  }

  // ================================================================ FLUJO DE UNA CONVOCATORIA
  showFlujoConvocatoria(c, org, conc, F) {
    this.current = org;
    const g = this.g;
    const fid = fondoDeConvocatoria(c);
    const ruta = [];
    for (const [a] of F.edges) ruta.push(a);
    if (F.edges.length) ruta.push(F.edges.at(-1)[1]);
    const pct = c.presupuestoTotal && conc?.suma ? Math.round((100 * conc.suma) / c.presupuestoTotal) : null;
    const top = {};
    for (const x of conc?.items || []) { const k = x.beneficiario; (top[k] ||= { n: 0, imp: 0 }); top[k].n++; top[k].imp += x.importe || 0; }
    const tops = Object.entries(top).sort((a, b) => b[1].imp - a[1].imp).slice(0, 15);
    const max = tops[0]?.[1].imp || 1;
    const e = estadoConv(c);
    const col = FONDO_COLOR[F.id] || '#b8407f';
    this.body.innerHTML = `
      <div class="phead" style="--c:${col}"><div class="kicker">Flujo de una convocatoria · BDNS ${esc(c.codigoBDNS)} ${fuente('BDNS', { vivo: true })}</div>
        <h2 class="${c.descripcion.length > 110 ? 'largo' : ''}">${esc(c.descripcion)}</h2>
        <div class="crumbs">${ruta.map((n) => `<a data-node="${n}">${esc(g.names[n])}</a>`).join('<span>→</span>')}<span>→</span><b>Beneficiarios</b></div></div>
      <div class="kpis">
        ${this.#kpi('Presupuesto convocado', eur(c.presupuestoTotal))}
        ${this.#kpi('Concesiones', conc ? num(conc.n) : '—')}
        ${this.#kpi('Concedido', conc ? eur(conc.suma) + (conc.completo ? '' : '*') : '—')}
        ${pct != null ? this.#kpi('Ejecutado', pct + ' %', `<span class="src">${pct > 100 ? 'supera el presupuesto inicial' : 'concedido / presupuesto'}</span>`) : ''}
        ${this.#kpi('Solicitud', `<span class="est ${e.cls}" style="font-size:12px">${esc(e.txt)}</span>`)}
      </div>
      <div class="bin" style="padding-top:12px"><div class="note info">La animación sigue la ruta ${fid ? `del fondo europeo <b>${esc(fid)}</b> (Comisión → autoridad nacional) y después ` : ''}la cadena administrativa hasta el órgano convocante. La etiqueta «Beneficiarios» resume las concesiones registradas en BDNS.${conc && !conc.completo ? ' *Suma de las primeras 1.000 concesiones.' : ''}${pct > 100 ? ` Lo concedido supera el presupuesto registrado (${eur(c.presupuestoTotal)}): la convocatoria se ha ampliado o modificado${(c.anuncios || []).length ? ` (${c.anuncios.length} anuncios de modificación en BDNS)` : ''}.` : ''}</div></div>
      ${this.#blk('A quién se dirige', `<div class="sc-tags">${(c.tiposBeneficiarios || []).map((b) => `<span class="tag t-ben">${esc(corto(b.descripcion))}</span>`).join('')}${(c.regiones || []).map((r) => `<span class="tag t-reg">${esc(titulo(r.descripcion.replace(/^ES\w* - /, '')))}</span>`).join('')}${c.descripcionFinalidad ? `<span class="tag t-fin">${esc(c.descripcionFinalidad)}</span>` : ''}</div>`)}
      ${tops.length ? this.#blk(`Principales beneficiarios <small>${num(conc.n)} concesiones</small>`, tops.map(([nm, v]) =>
        `<div class="bar"><span class="bl">${esc(nm)}</span><span class="bt"><i style="width:${(100 * v.imp) / max}%;background:${col}"></i></span><span class="bv">${eur(v.imp)}${v.n > 1 ? ` · ${v.n}` : ''}</span></div>`).join(''), { src: fuente('BDNS', { vivo: true }) })
        : this.#blk('Concesiones', '<div class="hint small" style="padding:0">Todavía no hay concesiones registradas para esta convocatoria.</div>')}
      <div class="bin"><button class="more" data-conv="${c.codigoBDNS}">Ver el detalle completo de la convocatoria →</button>
        <a class="more" href="${bdns.urlConvocatoria(c.codigoBDNS)}" target="_blank" rel="noopener">Abrir en infosubvenciones.es ↗</a></div>`;
    this.open();
  }

  // ================================================================ LICITACIÓN
  async showTender(t, orgIdx) {
    this.current = orgIdx;
    const C = await loadCpv();
    const m = this.meta.codigos;
    const g = this.g;
    const dias = t.estado === 'PUB' ? diasHasta(t.plazo) : null;
    const vencida = dias != null && dias < 0;
    this.body.innerHTML = `
      <div class="phead"><div class="kicker">Licitación · ${esc(m.tipo[t.tipo] || '')} · ${esc(m.procedimiento[t.proc] || '')}</div>
        <h2>${esc(t.titulo)}</h2>
        <div class="crumbs"><a data-node="${orgIdx}">${esc(g.names[orgIdx] || t.org_nombre)}</a></div>
        <div class="pacc">${orgIdx >= 0 ? '<button class="btn mini" data-tact="org">Ficha del órgano</button>' : ''}
          ${t.cpv?.length ? '<button class="btn mini" data-tact="similares">Licitaciones similares</button><button class="btn mini" data-tact="mercado">Analizar su mercado</button>' : ''}
          <a class="btn mini" href="${esc(t.url)}" target="_blank" rel="noopener">Abrir en la Plataforma ↗</a></div></div>
      <div class="kpis">
        ${this.#kpi('Importe (sin IVA)', eur(t.importe))}
        ${this.#kpi('Estado', esc(vencida ? 'Plazo vencido' : m.estado[t.estado] || t.estado))}
        ${this.#kpi('Publicada', fecha(t.publicado))}
        ${this.#kpi(dias != null && dias >= 0 ? `Cierra en ${dias} días` : 'Fin de plazo', fecha(t.plazo))}
        ${t.adjudicado ? this.#kpi('Adjudicado', eur(t.adjudicado)) : ''}
      </div>
      ${vencida ? '<div class="bin" style="padding-top:12px"><div class="note">El estado sincronizado es «en plazo» pero la fecha límite ya ha pasado: compruebe el estado actual en la Plataforma.</div></div>' : ''}
      ${this.#blk('Detalle', `<dl class="dl">
        ${t.adjudicatario ? `<dt>Adjudicatario</dt><dd><a data-empbus="${esc(t.adjudicatario)}" title="Ver la empresa en Competencia">${esc(t.adjudicatario)} →</a></dd>` : ''}
        <dt>CPV</dt><dd>${(t.cpv || []).map((c) => `<a data-cpv="${c}"><code>${c}</code> ${esc(C.nombres[c] || '')}</a>`).join('<br>')}</dd>
        ${t.fondos?.length ? `<dt>Financiación UE</dt><dd>${t.fondos.map((f) => esc(m.financiacion[f] || f)).join(', ')}</dd>` : ''}
        ${t.programas ? `<dt>Programa</dt><dd>${esc(t.programas)}</dd>` : ''}
        ${t.nuts ? `<dt>Lugar (NUTS)</dt><dd>${esc(t.nuts)} · ${esc(this.meta.nuts[t.nuts] || '')}</dd>` : ''}
      </dl>
      <a class="more" href="${esc(t.url)}" target="_blank" rel="noopener">Ver el expediente actualizado en la Plataforma de Contratación ↗</a>`, { src: this.#placsp() })}
      <div class="adj-slot"></div>`;
    this.open();
    this.tAct = (a) => {
      const cpv = (t.cpv || [])[0] || '';
      if (a === 'org') this.showEntity(orgIdx);
      if (a === 'similares') this.a.openExplorer({ cpv: [cpv.slice(0, 5)], estados: ['PUB'] });
      if (a === 'mercado') this.a.openIntel('mercado', { mercado: { nombre: `CPV ${cpv.slice(0, 5)} · ${(C.nombres[cpv] || '').split(/[,.]/)[0]}`, terminos: '', servicio: '', cpv: cpv.slice(0, 5), ca: '', tipo: '', fondo: '', periodo: 'todo' } });
    };
    // resultado de la adjudicación por lote: ofertas y baja (si consta)
    sql(`SELECT lote, empresa, nif, importe, base, baja, ofertas, ofertas_pyme FROM adj WHERE id = ${lit(t.id)} ORDER BY lote`).then((r) => {
      const box = this.body.querySelector('.adj-slot');
      if (!r.length || !box) return;
      box.innerHTML = this.#blk('Resultado de la adjudicación', `<table class="ctab"><tr><th>Lote</th><th>Adjudicatario</th><th>Importe</th><th>Baja</th><th>Ofertas</th></tr>
        ${r.map((x) => `<tr><td>${esc(x.lote || '—')}</td><td><a data-emp="${esc(x.nif || (x.empresa || '').toUpperCase())}" data-nom="${esc(x.empresa)}">${esc(x.empresa)}</a></td><td>${eur(x.importe)}</td><td>${x.baja != null ? (x.baja * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' %' : '—'}</td><td>${x.ofertas ?? '—'}</td></tr>`).join('')}</table>`, { src: this.#placsp() });
    }).catch(() => {});
  }

  // ================================================================ ANUNCIO TED
  async showTed(n, orgIdx) {
    this.current = orgIdx;
    const C = await loadCpv();
    const dias = diasHasta(n.plazo);
    this.body.innerHTML = `
      <div class="phead" style="--c:#1f3f99"><div class="kicker">Diario Oficial de la UE · ${esc(n.id)}</div>
        <h2>${esc(n.titulo)}</h2>
        <div class="crumbs">${orgIdx >= 0 ? `<a data-node="${orgIdx}">${esc(this.g.names[orgIdx])}</a>` : esc(n.comprador)}</div></div>
      <div class="kpis">
        ${this.#kpi('Valor estimado', eur(n.importe))}
        ${this.#kpi('Publicado', fecha(n.publicado))}
        ${this.#kpi(dias != null && dias >= 0 ? `Cierra en ${dias} días` : 'Fin de plazo', fecha(n.plazo))}
      </div>
      ${this.#blk('Detalle', `<dl class="dl"><dt>Comprador</dt><dd>${esc(n.comprador)}</dd><dt>Objeto</dt><dd>${esc(n.tipoCpv || '')}</dd>
        <dt>CPV</dt><dd>${n.cpv.map((c) => `<a data-cpv="${c}"><code>${c}</code> ${esc(C.nombres[c] || '')}</a>`).join('<br>')}</dd>
        <dt>Tipo de anuncio</dt><dd>${esc(n.tipo || '')}</dd></dl>
        <a class="more" href="${esc(n.url)}" target="_blank" rel="noopener">Abrir el anuncio en TED ↗</a>`, { src: fuente('TED', { vivo: true }) })}`;
    this.open();
  }

  // ================================================================ CONVOCATORIA BDNS
  async showConvocatoria(num_, orgIdx) {
    this.current = orgIdx;
    this.body.innerHTML = `<div class="phead" style="--c:#b8407f"><div class="kicker">Convocatoria BDNS ${esc(num_)}</div><h2>Consultando BDNS…</h2></div><div class="loadingbar"></div>`;
    this.open();
    let c;
    try { c = await bdns.convocatoria(num_); } catch (e) {
      this.body.innerHTML = `<div class="phead"><h2>BDNS no responde</h2></div><div class="bin"><div class="note">${esc(e.message)}</div></div>`;
      return;
    }
    const g = this.g;
    const dias = c.fechaFinSolicitud ? diasHasta(c.fechaFinSolicitud) : null;
    this.body.innerHTML = `
      <div class="phead" style="--c:#b8407f"><div class="kicker">Convocatoria BDNS ${esc(c.codigoBDNS)} · ${esc(c.tipoConvocatoria || '')} ${fuente('BDNS', { vivo: true })}</div>
        <h2 class="${c.descripcion.length > 110 ? 'largo' : ''}">${esc(c.descripcion)}</h2>
        <div class="crumbs">${orgIdx >= 0 ? `<a data-node="${orgIdx}">${esc(g.names[orgIdx])}</a> · ` : ''}${esc([c.organo?.nivel1, c.organo?.nivel2, c.organo?.nivel3].filter(Boolean).map(titulo).join(' › '))}</div></div>
      <div class="kpis">
        ${this.#kpi('Presupuesto', eur(c.presupuestoTotal))}
        ${this.#kpi('Solicitud', `<span class="est ${estadoConv(c).cls}" style="font-size:12px">${esc(estadoConv(c).txt)}</span>`)}
        ${this.#kpi('Inicio', esc(c.fechaInicioSolicitud ? fecha(c.fechaInicioSolicitud) : c.textInicio || '—'))}
        ${this.#kpi(dias != null && dias >= 0 ? `Fin · quedan ${dias} días` : 'Fin', esc(c.fechaFinSolicitud ? fecha(c.fechaFinSolicitud) : c.textFin || '—'))}
      </div>
      ${this.#blk('Detalle', `<dl class="dl">
        <dt>Finalidad</dt><dd>${esc(c.descripcionFinalidad || '—')}</dd>
        <dt>Beneficiarios</dt><dd>${esc((c.tiposBeneficiarios || []).map((b) => b.descripcion).join(', ') || '—')}</dd>
        <dt>Instrumento</dt><dd>${esc((c.instrumentos || []).map((b) => b.descripcion).join(', ') || '—')}</dd>
        <dt>Sectores</dt><dd>${esc((c.sectores || []).map((b) => b.descripcion).join(', ') || '—')}</dd>
        <dt>Regiones</dt><dd>${esc((c.regiones || []).map((b) => b.descripcion).join(', ') || '—')}</dd>
        ${c.fondos?.length ? `<dt>Fondos</dt><dd>${esc(c.fondos.map((f) => f.descripcion).join(', '))}</dd>` : ''}
        <dt>Bases reguladoras</dt><dd>${c.urlBasesReguladoras ? `<a href="${esc(c.urlBasesReguladoras)}" target="_blank" rel="noopener">${esc(c.descripcionBasesReguladoras || 'Ver')}</a>` : esc(c.descripcionBasesReguladoras || '—')}</dd>
        ${c.sedeElectronica ? `<dt>Sede electrónica</dt><dd><a href="${esc(c.sedeElectronica)}" target="_blank" rel="noopener">${esc(c.sedeElectronica)}</a></dd>` : ''}
      </dl>
      ${(c.documentos || []).length ? `<h4 style="font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:var(--ink2);margin:14px 0 6px">Documentos</h4>${c.documentos.map((d) => `<div class="hint small" style="padding:2px 0">${esc(d.descripcion || d.nombreFic)} · ${fecha(d.datPublicacion)}</div>`).join('')}` : ''}
      <button class="more" data-fichaop="${c.codigoBDNS}">Ficha de oportunidad para un cliente (PDF o Word) →</button>
      <button class="more" data-flujo="${c.codigoBDNS}" data-org="${orgIdx}">Ver el flujo del dinero de esta convocatoria →</button>
      <a class="more" href="${bdns.urlConvocatoria(c.codigoBDNS)}" target="_blank" rel="noopener">Abrir en infosubvenciones.es (documentos y extracto) ↗</a>`)}
      <div class="srcline">Fuente: BDNS / SNPSAP, consultada en directo. Datos dinámicos sujetos a corrección.</div>`;
  }

  // ================================================================ FONDO
  showFlow(F) {
    this.current = null;
    const g = this.g;
    const totLic = F.ejecutores.reduce((s, e) => s + e[2], 0);
    const totAdj = F.ejecutores.reduce((s, e) => s + e[3], 0);
    const totSub = F.ejecutores.reduce((s, e) => s + e[5], 0);
    const nLic = F.ejecutores.reduce((s, e) => s + e[1], 0);
    const nSub = F.ejecutores.reduce((s, e) => s + e[4], 0);
    const comp = {};
    for (const e of F.ejecutores) for (const [k, v] of Object.entries(e[6] || {})) comp[k] = (comp[k] || 0) + v;
    const compRows = Object.entries(comp).sort((a, b) => b[1] - a[1]);
    const maxC = compRows[0]?.[1] || 1;
    const top = F.ejecutores.slice(0, 30);
    const maxE = Math.max(1, ...top.map((e) => e[2] + e[5]));
    const porCa = {};
    for (const e of F.ejecutores) { const ca = g.ca[e[0]] || '—'; porCa[ca] = (porCa[ca] || 0) + e[2] + e[5]; }
    const caRows = Object.entries(porCa).filter(([k]) => k !== '—').sort((a, b) => b[1] - a[1]);
    const maxCa = caRows[0]?.[1] || 1;
    const col = FONDO_COLOR[F.id];
    this.body.innerHTML = `
      <div class="phead" style="--c:${col}"><div class="kicker">Fondo europeo · ${esc(F.id)}</div><h2>${esc(F.name)}</h2>
        <div class="crumbs">${esc(F.desc)}</div></div>
      <div class="kpis">
        ${this.#kpi('Licitado con el fondo', eur(totLic), this.#placsp())}
        ${this.#kpi('Adjudicado', eur(totAdj))}
        ${this.#kpi('Licitaciones', num(nLic))}
        ${nSub ? this.#kpi('Convocatorias MRR', num(nSub), fuente('BDNS', { fecha: this.syncTxt })) : ''}
        ${totSub ? this.#kpi('Presupuesto convocado', eur(totSub)) : ''}
        ${this.#kpi('Organismos ejecutores', num(F.ejecutores.length))}
      </div>
      <div class="bin" style="padding-top:12px"><div class="note info">Cómo leer el flujo: suma importes de licitación (PLACSP) y presupuestos de convocatorias (BDNS) marcados con este fondo, y los dibuja por la ruta UE → autoridad nacional → ministerio, comunidad o entidad local → organismo ejecutor. No son transferencias contables. Las etiquetas «Licitador» marcan dónde el dinero sale al sector privado por contrato.</div></div>
      ${compRows.length ? this.#blk('Componentes del PRTR detectados', compRows.map(([k, v]) =>
        `<div class="bar"><span class="bl"><code>${k}</code> ${esc(this.meta.componentes[k]?.name || '')}</span><span class="bt"><i style="width:${(100 * v) / maxC}%;background:${col}"></i></span><span class="bv">${v}</span></div>`).join('')) : ''}
      ${this.#blk('Principales organismos ejecutores', top.map((e) =>
        `<div class="bar" data-node="${e[0]}"><span class="bl">${esc(g.names[e[0]])}</span><span class="bt"><i style="width:${(100 * (e[2] + e[5])) / maxE}%;background:${col}"></i></span><span class="bv">${eur(e[2] + e[5])}</span></div>`).join(''))}
      ${caRows.length ? this.#blk('Reparto por comunidad autónoma', caRows.map(([k, v]) =>
        `<div class="bar"><span class="bl">${esc(this.meta.ccaa[k] || k)}</span><span class="bt"><i style="width:${(100 * v) / maxCa}%;background:${col}"></i></span><span class="bv">${eur(v)}</span></div>`).join(''), { open: false }) : ''}`;
    this.open();
  }
}
