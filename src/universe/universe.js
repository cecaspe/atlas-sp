import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ADMIN_STYLE } from '../util.js';

const NODE_VS = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  uniform float uScale;
  uniform float uPulse;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float s = aSize * uScale / max(1.0, -mv.z);
    s *= (aAlpha > 1.5 ? 1.0 + 0.25 * uPulse : 1.0);
    gl_PointSize = clamp(s, 1.2, 90.0);
    vColor = aColor;
    vAlpha = min(aAlpha, 1.0) * smoothstep(0.6, 2.4, s);
    gl_Position = projectionMatrix * mv;
  }`;
const NODE_FS = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5) discard;
    // disco con borde nítido, ligero relieve y halo suave (fondo claro, mezcla normal)
    float disk = smoothstep(0.5, 0.40, d);
    float rim = smoothstep(0.30, 0.42, d) * disk;
    float hi = smoothstep(0.22, 0.0, length(c - vec2(-0.12, -0.12)));
    vec3 col = mix(vColor, vColor * 0.72, rim) + vec3(1.0) * hi * 0.35;
    gl_FragColor = vec4(col, disk * vAlpha);
  }`;
const EDGE_VS = /* glsl */ `
  attribute float aAlpha;
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = aColor; vAlpha = aAlpha;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const EDGE_FS = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() { gl_FragColor = vec4(vColor, vAlpha); }`;

export class Universe {
  constructor(container, graph, { onHover, onSelect } = {}) {
    this.g = graph;
    this.N = graph.ids.length;
    this.onHover = onHover;
    this.onSelect = onSelect;
    this.container = container;
    this.filter = { soloLicitadores: false, ca: null, admin: null };
    this.highlightSet = null;
    this.selected = -1;
    this.hovered = -1;
    this.tickers = new Set();

    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.setClearColor(0x000000, 0);
    container.appendChild(r.domElement);
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xeef2f8, 0.00012);
    this.camera = new THREE.PerspectiveCamera(52, 1, 0.5, 60000);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.rotateSpeed = 0.6;
    this.controls.zoomSpeed = 1.1;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.18;
    this.controls.addEventListener('start', () => (this.controls.autoRotate = false));

    this.#computeStyle();
    this.#buildEdges();
    this.#buildNodes();
    this.#buildExtraLinks();
    this.#initLabels();
    this.#initPicking();
    this.resize();
    window.addEventListener('resize', () => this.resize());

    // Encuadre inicial
    const box = new THREE.Box3().setFromBufferAttribute(this.nodeGeo.getAttribute('position'));
    const sph = box.getBoundingSphere(new THREE.Sphere());
    this.radius = sph.radius;
    this.home = { target: sph.center.clone(), pos: sph.center.clone().add(new THREE.Vector3(0.35, 0.45, 1).normalize().multiplyScalar(sph.radius * 1.55)) };
    this.scene.fog.density = 0.45 / sph.radius;
    this.camera.position.copy(this.home.pos);
    this.controls.target.copy(this.home.target);
    this.clock = new THREE.Timer();
    this.#loop();
  }

  // ------------------------------------------------------------ estilo por nodo
  #computeStyle() {
    const g = this.g;
    const N = this.N;
    this.size = new Float32Array(N);
    this.color = new Float32Array(N * 3);
    this.baseAlpha = new Float32Array(N);
    const tmp = new THREE.Color();
    const adminKeys = g.admins;
    const grp = g.tipos.indexOf('GRP'), raiz = g.tipos.indexOf('RAIZ');
    for (let i = 0; i < N; i++) {
      const adm = adminKeys[g.admin[i]];
      tmp.set(ADMIN_STYLE[adm]?.color || '#9fb3c8');
      const lic = g.flags[i] & 1;
      if (!lic && !(g.flags[i] & 2)) tmp.lerp(new THREE.Color('#b9c3d3'), 0.55);
      this.color.set([tmp.r, tmp.g, tmp.b], i * 3);
      const money = g.tot_imp[i];
      const s1 = money > 0 ? 1.3 * Math.log10(1 + money / 2e4) : 0;
      const s2 = 0.75 * Math.log2(1 + (g.desc?.[i] || 0));
      let s = Math.max(1.4, s1, s2);
      const hojaInactiva = !(g.desc?.[i]) && !(g.flags[i] & 3);
      if (hojaInactiva) s = 0.9;
      if (g.tipo[i] === grp) s = Math.max(s, 5);
      if (g.tipo[i] === raiz) s = 16;
      if (g.parent[i] < 0) s = Math.max(s, 12);
      this.size[i] = s;
      this.baseAlpha[i] = lic ? 0.95 : !(g.desc?.[i]) && !(g.flags[i] & 2) ? 0.35 : 0.8;
    }
  }

  #buildNodes() {
    const geo = (this.nodeGeo = new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(this.g.pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.color, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.alpha = new Float32Array(this.baseAlpha);
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    this.nodeMat = new THREE.ShaderMaterial({
      vertexShader: NODE_VS, fragmentShader: NODE_FS,
      uniforms: { uScale: { value: 300 }, uPulse: { value: 0 } },
      transparent: true, depthWrite: false, blending: THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.nodeMat);
    this.points.frustumCulled = false;
    this.scene.add(this.points);
  }

  #buildEdges() {
    const g = this.g;
    const pairs = [];
    for (let i = 0; i < this.N; i++) if (g.parent[i] >= 0) pairs.push(i, g.parent[i]);
    this.edgePairs = new Uint32Array(pairs);
    const E = pairs.length;
    const pos = new Float32Array(E * 3), col = new Float32Array(E * 3), al = new Float32Array(E);
    for (let k = 0; k < E; k++) {
      const i = pairs[k];
      pos.set(g.pos.subarray(i * 3, i * 3 + 3), k * 3);
      const c = pairs[k - (k % 2)];
      col.set(this.color.subarray(c * 3, c * 3 + 3), k * 3);
    }
    this.edgeAlphaBase = 0.16;
    al.fill(this.edgeAlphaBase);
    const geo = (this.edgeGeo = new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(al, 1));
    const mat = new THREE.ShaderMaterial({ vertexShader: EDGE_VS, fragmentShader: EDGE_FS, transparent: true, depthWrite: false, blending: THREE.NormalBlending });
    this.edges = new THREE.LineSegments(geo, mat);
    this.edges.frustumCulled = false;
    this.scene.add(this.edges);
  }

  // Adscripciones (entidades de derecho público) y enlaces UE -> autoridades de fondos
  #buildExtraLinks() {
    const g = this.g;
    const mk = (pairs, color, opacity) => {
      const pos = new Float32Array(pairs.length * 6);
      pairs.forEach(([a, b], k) => {
        pos.set(g.pos.subarray(a * 3, a * 3 + 3), k * 6);
        pos.set(g.pos.subarray(b * 3, b * 3 + 3), k * 6 + 3);
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const mat = new THREE.LineDashedMaterial({ color, transparent: true, opacity, dashSize: 6, gapSize: 5, depthWrite: false });
      const l = new THREE.LineSegments(geo, mat);
      l.computeLineDistances();
      l.frustumCulled = false;
      this.scene.add(l);
      return l;
    };
    this.edpLines = mk(g.edp || [], 0xb86200, 0.22);
    this.ueLines = mk((g.ue_links || []).map(([a, b]) => [a, b]), 0x1f3f99, 0.45);
  }

  // ------------------------------------------------------------ etiquetas HTML
  #initLabels() {
    this.labelLayer = document.getElementById('labels');
    this.labelPool = [];
    const g = this.g;
    const always = new Set();
    const grp = g.tipos.indexOf('GRP');
    for (let i = 0; i < this.N; i++) {
      const p = g.parent[i];
      if (p < 0) always.add(i);
      else if (g.parent[p] < 0) always.add(i); // primer nivel
      else if ((g.ids[p] === 'EA9999999' || g.ids[p] === 'A99999999') && (g.desc[i] || 0) > 60) always.add(i); // ministerios, gobiernos CCAA
      else if (g.ids[p] === 'UE-COM' && /^DG|Grupo/.test(g.names[i])) always.add(i);
      else if (g.tipo[i] === grp && g.ids[i].startsWith('EL-C')) always.add(i);
    }
    this.alwaysLabels = [...always];
    this.branchLabels = [];
  }

  #label(k) {
    while (this.labelPool.length <= k) {
      const d = document.createElement('div');
      d.className = 'nlabel';
      d.addEventListener('click', (e) => {
        const i = +d.dataset.i;
        if (i >= 0) this.onSelect?.(i);
        e.stopPropagation();
      });
      this.labelLayer.appendChild(d);
      this.labelPool.push(d);
    }
    return this.labelPool[k];
  }

  #updateLabels() {
    const g = this.g, cam = this.camera;
    const W = this.w, H = this.h;
    const v = new THREE.Vector3();
    const cand = [];
    const seen = new Set();
    const push = (i, prio) => {
      if (i < 0 || seen.has(i)) return;
      seen.add(i);
      cand.push([i, prio]);
    };
    if (this.selected >= 0) push(this.selected, 100);
    if (this.hovered >= 0) push(this.hovered, 90);
    for (const [i, p] of this.branchLabels) push(i, p);
    for (const i of this.extraLabels || []) push(i, 60);
    for (const i of this.alwaysLabels) push(i, this.highlightSet ? (this.highlightSet.has(i) ? 50 : 5) : 40);
    cand.sort((a, b) => b[1] - a[1]);
    let k = 0;
    const occupied = [];
    for (const [i, prio] of cand) {
      if (k >= 140) break;
      v.fromArray(g.pos, i * 3).project(cam);
      if (v.z > 1 || v.x < -1.05 || v.x > 1.05 || v.y < -1.05 || v.y > 1.05) continue;
      const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
      // densidad: evita solapes salvo prioridad alta
      const dist = cam.position.distanceTo(v.fromArray(g.pos, i * 3));
      if (prio < 60 && dist > this.radius * 2.2) continue;
      if (prio < 90 && occupied.some(([ox, oy]) => Math.abs(ox - x) < 120 && Math.abs(oy - y) < 16)) continue;
      occupied.push([x, y]);
      const d = this.#label(k++);
      d.dataset.i = i;
      const txt = g.names[i];
      if (d._t !== txt) {
        d.textContent = txt.length > 64 ? txt.slice(0, 62) + '…' : txt;
        d._t = txt;
      }
      d.className = 'nlabel' + (prio >= 100 ? ' sel' : prio >= 90 ? ' hov' : prio >= 50 ? ' br' : '') + (this.highlightSet && !this.highlightSet.has(i) ? ' dim' : '');
      d.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      d.style.display = '';
    }
    for (; k < this.labelPool.length; k++) this.labelPool[k].style.display = 'none';
  }

  // ------------------------------------------------------------ selección por proximidad en pantalla
  #initPicking() {
    const dom = this.renderer.domElement;
    this.screen = new Float32Array(this.N * 3);
    this.screenDirty = true;
    this.controls.addEventListener('change', () => (this.screenDirty = true));
    let down = null;
    dom.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
    dom.addEventListener('pointermove', (e) => {
      if (e.buttons) return;
      const i = this.pick(e.clientX, e.clientY);
      if (i !== this.hovered) {
        this.hovered = i;
        this.onHover?.(i, e);
        dom.style.cursor = i >= 0 ? 'pointer' : 'grab';
      } else if (i >= 0) this.onHover?.(i, e);
    });
    dom.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const i = this.pick(e.clientX, e.clientY);
      if (i >= 0) this.onSelect?.(i);
      else this.onSelect?.(-1);
    });
  }

  #projectAll() {
    const m = new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    const e = m.elements, p = this.g.pos, s = this.screen, W = this.w, H = this.h;
    for (let i = 0; i < this.N; i++) {
      const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
      const w = e[3] * x + e[7] * y + e[11] * z + e[15];
      if (w <= 0) { s[i * 3 + 2] = -1; continue; }
      s[i * 3] = ((e[0] * x + e[4] * y + e[8] * z + e[12]) / w * 0.5 + 0.5) * W;
      s[i * 3 + 1] = (-(e[1] * x + e[5] * y + e[9] * z + e[13]) / w * 0.5 + 0.5) * H;
      s[i * 3 + 2] = w;
    }
    this.screenDirty = false;
  }

  pick(cx, cy) {
    if (this.screenDirty) this.#projectAll();
    const rect = this.renderer.domElement.getBoundingClientRect();
    const x = cx - rect.left, y = cy - rect.top;
    const s = this.screen, scale = this.nodeMat.uniforms.uScale.value;
    let best = -1, bestD = Infinity;
    for (let i = 0; i < this.N; i++) {
      const w = s[i * 3 + 2];
      if (w <= 0 || this.alpha[i] < 0.25) continue;
      const dx = s[i * 3] - x, dy = s[i * 3 + 1] - y;
      const rad = Math.max(5, Math.min(40, (this.size[i] * scale) / w) * 0.45);
      const d2 = dx * dx + dy * dy;
      if (d2 < rad * rad) {
        const score = d2 / (rad * rad) + w / 1e6; // más cerca de la cámara gana en empate
        if (score < bestD) { bestD = score; best = i; }
      }
    }
    return best;
  }

  // ------------------------------------------------------------ resaltado
  ancestors(i) {
    const out = [];
    while (i >= 0) { out.push(i); i = this.g.parent[i]; }
    return out;
  }
  descendants(i, limit = 6000) {
    const out = [], st = [i];
    while (st.length && out.length < limit) {
      const n = st.pop();
      out.push(n);
      for (const c of this.g.children[n]) st.push(c);
    }
    return out;
  }

  highlight(set, { labels = [] } = {}) {
    this.highlightSet = set;
    this.branchLabels = labels;
    this.#applyAlpha();
  }

  setFilter(f) {
    Object.assign(this.filter, f);
    this.#applyAlpha();
  }

  #passesFilter(i) {
    const g = this.g, f = this.filter;
    if (f.soloLicitadores && !(g.flags[i] & 1) && g.tipo[i] !== g.tipos.indexOf('GRP') && g.parent[i] >= 0) return false;
    if (f.ca && g.ca[i] !== f.ca) return false;
    if (f.admin && g.admins[g.admin[i]] !== f.admin) return false;
    return true;
  }

  #applyAlpha() {
    const set = this.highlightSet;
    const ea = this.edgeGeo.getAttribute('aAlpha');
    for (let i = 0; i < this.N; i++) {
      let a = this.#passesFilter(i) ? this.baseAlpha[i] : 0.05;
      if (set) a = set.has(i) ? (i === this.selected ? 2 : 1) : Math.min(a, 0.12);
      this.alpha[i] = a;
    }
    const P = this.edgePairs;
    for (let k = 0; k < P.length; k += 2) {
      const a = P[k], b = P[k + 1];
      let v = this.edgeAlphaBase;
      if (set) v = set.has(a) && set.has(b) ? 0.85 : 0.03;
      else if (this.alpha[a] < 0.2) v = 0.01;
      ea.array[k] = ea.array[k + 1] = v;
    }
    ea.needsUpdate = true;
    this.nodeGeo.getAttribute('aAlpha').needsUpdate = true;
    this.edpLines.material.opacity = set ? 0.06 : 0.22;
  }

  select(i, { fly = true } = {}) {
    this.selected = i;
    if (i < 0) {
      this.highlight(null);
      return;
    }
    const anc = this.ancestors(i);
    const desc = this.descendants(i);
    const set = new Set([...anc, ...desc]);
    // adscripciones (edp) del nodo
    for (const [a, b] of this.g.edp || []) if (a === i || b === i) set.add(a), set.add(b);
    const labels = [...anc.map((n, k) => [n, 80 - k]), ...this.g.children[i].slice(0, 40).map((n) => [n, 55])];
    this.highlight(set, { labels });
    if (fly) this.flyTo(i, desc);
  }

  flyTo(i, desc = null, dur = 1400) {
    const g = this.g;
    const target = new THREE.Vector3().fromArray(g.pos, i * 3);
    let r = 30;
    const list = desc || this.descendants(i, 3000);
    for (const d of list) {
      const dd = target.distanceTo(new THREE.Vector3().fromArray(g.pos, d * 3));
      if (dd > r) r = dd;
    }
    r = Math.min(r, this.radius * 1.2);
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    const endPos = target.clone().add(dir.multiplyScalar(Math.max(60, r * 2.3)));
    this.animateCamera(endPos, target, dur);
  }

  animateCamera(endPos, endTarget, dur = 1400) {
    const p0 = this.camera.position.clone(), t0 = this.controls.target.clone();
    const start = performance.now();
    this.controls.autoRotate = false;
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const tick = () => {
      const t = Math.min(1, (performance.now() - start) / dur);
      const e = ease(t);
      this.camera.position.lerpVectors(p0, endPos, e);
      // arco: se separa un poco a mitad del vuelo
      const lift = Math.sin(Math.PI * e) * p0.distanceTo(endPos) * 0.12;
      this.camera.position.y += lift;
      this.controls.target.lerpVectors(t0, endTarget, e);
      this.screenDirty = true;
      if (t >= 1) this.tickers.delete(tick);
    };
    this.tickers.add(tick);
  }

  goHome() {
    this.animateCamera(this.home.pos.clone(), this.home.target.clone(), 1600);
  }

  // Desplaza el centro óptico cuando un panel lateral tapa parte de la pantalla
  setInsets(left = 0, right = 0) {
    this.insets = [left, right];
    this.resize();
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return; // vista oculta
    this.w = w; this.h = h;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    const [l, r] = this.insets || [0, 0];
    if (l || r) this.camera.setViewOffset(w, h, (r - l) / 2, 0, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.nodeMat.uniforms.uScale.value = h * 0.9 * Math.min(window.devicePixelRatio, 2);
    this.screenDirty = true;
  }

  #loop() {
    if (!this.container.offsetParent || document.body.classList.contains('arbol')) {
      requestAnimationFrame(() => this.#loop());
      return;
    }
    this.clock.update();
    const t = this.clock.getElapsed();
    this.nodeMat.uniforms.uPulse.value = 0.5 + 0.5 * Math.sin(t * 3.2);
    for (const f of [...this.tickers]) f(t);
    this.controls.update();
    this.#updateLabels();
    this.renderer.render(this.scene, this.camera);
    requestAnimationFrame(() => this.#loop());
  }
}
