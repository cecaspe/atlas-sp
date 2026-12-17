// «Estado de las fuentes»: comprobación en directo de cada API y cobertura de lo sincronizado.
import { bdns, tedRecientes, boeSumario, API_BASE } from '../data/provider.js';
import { num, esc, fecha } from '../util.js';

async function mide(fn) {
  const t = performance.now();
  try {
    const r = await fn();
    return { ok: true, ms: Math.round(performance.now() - t), ...r };
  } catch (e) {
    return { ok: false, ms: Math.round(performance.now() - t), nota: e.message };
  }
}

export async function abreEstado(meta) {
  let m = document.querySelector('#estado');
  if (!m) {
    m = document.createElement('div');
    m.id = 'estado';
    document.body.appendChild(m);
    m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-cerrar]')) m.classList.remove('on'); });
  }
  const c = meta.cobertura || {};
  const ms = c.placsp_meses || [];
  const filas = [
    { id: 'bdns', n: 'BDNS · Base Nacional de Subvenciones', tipo: 'En directo' },
    { id: 'ted', n: 'TED · Diario Oficial de la UE', tipo: 'En directo' },
    { id: 'boe', n: 'BOE · datos abiertos (sumario de hoy)', tipo: 'En directo' },
    { id: 'placsp', n: 'PLACSP · feed de sindicación', tipo: 'Sincronización diaria' },
  ];
  m.innerHTML = `<div class="emodal"><button class="pclose" data-cerrar>×</button>
    <div class="kicker">Transparencia de los datos</div><h2>Estado de las fuentes</h2>
    <p class="sub">Comprobado ahora mismo desde tu navegador. Si una fuente no responde, la aplicación lo indica en cada ficha en lugar de mostrar datos dudosos.</p>
    <table class="etab"><tr><th>Fuente</th><th>Modo</th><th>Estado</th><th>Respuesta</th><th>Último dato</th></tr>
    ${filas.map((f) => `<tr data-f="${f.id}"><td>${f.n}</td><td>${f.tipo}</td><td class="es"><span class="dot" style="background:#cfd8e5"></span> comprobando…</td><td class="ms"></td><td class="ul"></td></tr>`).join('')}</table>
    <h3>Datos sincronizados</h3>
    <dl class="dl">
      <dt>Última sincronización</dt><dd>${esc(c.sincronizado || meta.generado || '—')}</dd>
      <dt>DIR3 (organismos)</dt><dd>${num(meta.nodos)} unidades y entes</dd>
      <dt>Plataforma de Contratación</dt><dd>${num(meta.licitaciones)} expedientes · meses ${ms.length ? `${ms[0].slice(4)}/${ms[0].slice(0, 4)} a ${ms.at(-1).slice(4)}/${ms.at(-1).slice(0, 4)}` : '—'}${c.feed_vivo ? ' + feed diario' : ''}</dd>
      <dt>Plataformas autonómicas</dt><dd>${(c.agregadas_meses || []).length ? `${c.agregadas_meses.length} meses` : '<span style="color:var(--warn)">pendiente de incorporar (Galicia, Cataluña, Madrid, Andalucía, País Vasco, Navarra…)</span>'}</dd>
      <dt>BOE (nombramientos)</dt><dd>últimos ${c.boe_dias || 120} días</dd>
    </dl></div>`;
  m.classList.add('on');
  const pinta = (id, r, ok, ul) => {
    const tr = m.querySelector(`[data-f="${id}"]`);
    tr.querySelector('.es').innerHTML = `<span class="dot" style="background:${ok ? 'var(--ok)' : 'var(--bad)'}"></span> ${ok ? 'Operativa' : 'No responde'}${!ok && r.nota ? ` <small>${esc(r.nota.slice(0, 60))}</small>` : ''}`;
    tr.querySelector('.ms').textContent = `${num(r.ms)} ms`;
    tr.querySelector('.ul').innerHTML = ul || '';
  };
  const hoy = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  mide(() => bdns.convocatorias({ pageSize: 1 }).then((x) => ({ fecha: x.content?.[0]?.fechaRecepcion, total: x.totalElements })))
    .then((r) => pinta('bdns', r, r.ok, r.ok ? `${fecha(r.fecha)} · ${num(r.total)} convocatorias` : ''));
  mide(() => tedRecientes({ limit: 1, dias: 5 }).then((x) => ({ fecha: x.notices?.[0]?.publicado })))
    .then((r) => pinta('ted', r, r.ok, r.ok ? fecha(r.fecha) : ''));
  mide(() => boeSumario(hoy).then((x) => ({ n: x?.data?.sumario?.diario?.length })))
    .then((r) => pinta('boe', r, r.ok || /404/.test(r.nota || ''), r.ok ? 'BOE de hoy publicado' : /404/.test(r.nota || '') ? 'Hoy no hay BOE (festivo o domingo)' : ''));
  mide(async () => {
    const res = await fetch(`${API_BASE}/placsp/sindicacion_643/licitacionesPerfilesContratanteCompleto3.atom`);
    const rd = res.body.getReader();
    const { value } = await rd.read();
    rd.cancel();
    const txt = new TextDecoder().decode(value || new Uint8Array());
    if (!txt.startsWith('<?xml')) throw new Error('el servidor de Hacienda rechaza la conexión');
    return { fecha: (txt.match(/<updated>([^<]+)/) || [])[1] };
  }).then((r) => pinta('placsp', r, r.ok, r.ok ? fecha((r.fecha || '').slice(0, 10)) : 'se usa la última sincronización'));
}
