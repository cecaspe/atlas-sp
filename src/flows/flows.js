import * as THREE from 'three';
import { FONDO_COLOR, eur } from '../util.js';

const P_VS = /* glsl */ `
  attribute vec3 aP0; attribute vec3 aP1; attribute vec3 aP2;
  attribute float aPhase; attribute float aSpeed; attribute float aStage; attribute float aSize;
  uniform float uTime; uniform float uReveal; uniform float uScale;
  varying float vA;
  void main() {
    float t = fract(uTime * aSpeed + aPhase);
    vec3 p = mix(mix(aP0, aP1, t), mix(aP1, aP2, t), t);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float on = clamp(uReveal - aStage, 0.0, 1.0);
    vA = on * smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.88, 1.0, t));
    gl_PointSize = clamp(aSize * uScale / max(1.0, -mv.z), 1.5, 26.0);
    gl_Position = projectionMatrix * mv;
  }`;
const P_FS = /* glsl */ `
  uniform vec3 uColor; varying float vA;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float core = smoothstep(0.5, 0.15, d);
    gl_FragColor = vec4(uColor * (0.85 + 0.3 * smoothstep(0.3, 0.0, d)), core * vA);
  }`;

export class Flows {
  constructor(universe, { onLicitador } = {}) {
    this.u = universe;
    this.onLicitador = onLicitador;
    this.group = new THREE.Group();
    universe.scene.add(this.group);
    this.tags = [];
    this.layer = document.getElementById('flowtags');
    this.tick = this.tick.bind(this);
  }

  clear() {
    this.group.clear();
    this.u.tickers.delete(this.tick);
    this.layer.innerHTML = '';
    this.tags = [];
    this.active = null;
  }

  show(F, { maxEjecutores = 14 } = {}) {
    this.clear();
    this.active = F;
    const g = this.u.g;
    const color = new THREE.Color(FONDO_COLOR[F.id] || '#3ddc97');
    const P = (i) => new THREE.Vector3().fromArray(g.pos, i * 3);

    // etapas (profundidad desde el origen) para la cascada
    const out = new Map();
    for (const [a, b] of F.edges) (out.get(a) || out.set(a, []).get(a)).push(b);
    const stage = new Map();
    const origin = g.index.get(F.origen);
    const q = [[origin, 0]];
    stage.set(origin, 0);
    while (q.length) {
      const [n, s] = q.shift();
      for (const m of out.get(n) || []) if (!stage.has(m)) { stage.set(m, s + 1); q.push([m, s + 1]); }
    }
    const maxImp = Math.max(1, ...F.edges.map((e) => e[2]));

    // curvas
    const linePos = [], lineAlpha = [];
    const p0s = [], p1s = [], p2s = [], ph = [], sp = [], st = [], sz = [];
    const SEG = 20;
    for (const [a, b, imp] of F.edges) {
      const A = P(a), B = P(b);
      const len = A.distanceTo(B);
      const mid = A.clone().add(B).multiplyScalar(0.5);
      const dir = B.clone().sub(A).normalize();
      let nrm = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0));
      if (nrm.lengthSq() < 1e-4) nrm = new THREE.Vector3(1, 0, 0);
      nrm.normalize().add(new THREE.Vector3(0, 0.6, 0)).normalize();
      const C = mid.add(nrm.multiplyScalar(len * 0.18));
      let prev = A;
      for (let s = 1; s <= SEG; s++) {
        const t = s / SEG;
        const p = A.clone().multiplyScalar((1 - t) ** 2).add(C.clone().multiplyScalar(2 * (1 - t) * t)).add(B.clone().multiplyScalar(t * t));
        linePos.push(prev.x, prev.y, prev.z, p.x, p.y, p.z);
        prev = p;
      }
      const w = Math.log10(1 + imp) / Math.log10(1 + maxImp);
      const n = Math.max(2, Math.min(28, Math.round(2 + 26 * w)));
      const s0 = stage.get(a) ?? 0;
      for (let k = 0; k < n; k++) {
        p0s.push(A.x, A.y, A.z); p1s.push(C.x, C.y, C.z); p2s.push(B.x, B.y, B.z);
        ph.push(k / n + Math.random() * 0.05);
        sp.push((0.18 + 0.12 * Math.random()) * Math.min(1.6, 120 / Math.max(40, len)) + 0.05);
        st.push(s0);
        sz.push(2.2 + 4 * w);
      }
      lineAlpha.push(0.15 + 0.6 * w);
    }
    const lgeo = new THREE.BufferGeometry();
    lgeo.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
    const lmat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: F.salidas ? 0.8 : 0.32, depthWrite: false });
    const lines = new THREE.LineSegments(lgeo, lmat);
    lines.frustumCulled = false;
    this.group.add(lines);

    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(p0s, 3));
    pg.setAttribute('aP0', new THREE.Float32BufferAttribute(p0s, 3));
    pg.setAttribute('aP1', new THREE.Float32BufferAttribute(p1s, 3));
    pg.setAttribute('aP2', new THREE.Float32BufferAttribute(p2s, 3));
    pg.setAttribute('aPhase', new THREE.Float32BufferAttribute(ph, 1));
    pg.setAttribute('aSpeed', new THREE.Float32BufferAttribute(sp, 1));
    pg.setAttribute('aStage', new THREE.Float32BufferAttribute(st, 1));
    pg.setAttribute('aSize', new THREE.Float32BufferAttribute(sz, 1));
    this.pmat = new THREE.ShaderMaterial({
      vertexShader: P_VS, fragmentShader: P_FS,
      uniforms: { uTime: { value: 0 }, uReveal: { value: 0 }, uScale: this.u.nodeMat.uniforms.uScale, uColor: { value: color } },
      transparent: true, depthWrite: false,
    });
    const parts = new THREE.Points(pg, this.pmat);
    parts.frustumCulled = false;
    this.group.add(parts);
    this.t0 = null;

    // salidas al sector privado: «Licitador» (contratos) o salidas a medida (p. ej. «Beneficiarios» de una ayuda)
    const salidas = F.salidas || F.ejecutores.filter((e) => e[1] > 0).slice(0, maxEjecutores).map((e) => ({
      i: e[0], titulo: 'Licitador', texto: `${e[1]} lic. · ${eur(e[2])}`,
      title: `${g.names[e[0]]} — licitaciones ${F.id}: ${e[1]} (${eur(e[2])} licitado, ${eur(e[3])} adjudicado)`,
      onClick: () => this.onLicitador?.(e[0], F),
    }));
    for (const sa of salidas) {
      const i = sa.i;
      const pos = P(i);
      const par = g.parent[i] >= 0 ? P(g.parent[i]) : new THREE.Vector3();
      const outDir = pos.clone().sub(par).normalize();
      const sink = pos.clone().add(outDir.multiplyScalar(F.salidas ? 40 : 26));
      // pequeño haz exec -> licitador
      const sg = new THREE.BufferGeometry().setFromPoints([pos, sink]);
      const sl = new THREE.Line(sg, new THREE.LineDashedMaterial({ color: 0x17825a, dashSize: 2, gapSize: 2, transparent: true, opacity: 0.7 }));
      sl.computeLineDistances();
      this.group.add(sl);
      const tag = document.createElement('button');
      tag.className = 'ltag';
      tag.innerHTML = `<b>${sa.titulo}</b><span>${sa.texto}</span>`;
      tag.title = sa.title || '';
      tag.addEventListener('click', (ev) => { ev.stopPropagation(); sa.onClick?.(); });
      this.layer.appendChild(tag);
      this.tags.push({ el: tag, pos: sink, stage: (stage.get(i) ?? 4) + 1 });
    }
    this.maxStage = Math.max(1, ...stage.values()) + 1;
    this.u.tickers.add(this.tick);

    // resaltar nodos implicados
    const set = new Set();
    for (const [a, b] of F.edges) set.add(a), set.add(b);
    const labels = [...stage.entries()].filter(([, s]) => s <= 3).map(([n, s]) => [n, 70 - s]);
    for (const sa of salidas.slice(0, 12)) labels.push([sa.i, 58]);
    this.u.highlight(set, { labels });
    return { nodos: set.size, aristas: F.edges.length };
  }

  tick(t) {
    if (!this.active) return;
    this.t0 ??= t;
    const el = t - this.t0;
    this.pmat.uniforms.uTime.value = t;
    const reveal = Math.min(this.maxStage + 1, el * 1.1);
    this.pmat.uniforms.uReveal.value = reveal;
    const cam = this.u.camera, W = this.u.w, H = this.u.h, v = new THREE.Vector3();
    const used = [];
    for (const tg of this.tags) {
      v.copy(tg.pos).project(cam);
      const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
      // sin solapes: las etiquetas van ordenadas por importe, gana la mayor
      const vis = v.z < 1 && reveal > tg.stage && !used.some(([a, b]) => Math.abs(a - x) < 118 && Math.abs(b - y) < 34);
      tg.el.style.display = vis ? '' : 'none';
      if (vis) {
        used.push([x, y]);
        tg.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      }
    }
  }
}
