import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import Probe from './Probe.js';

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

const CENTER = new THREE.Vector3(0, -18, 8);
const DIST = 330;
/** Camera directions in MNI space (x = right, y = anterior, z = superior). */
export const VIEWS = {
  'left-lateral': { dir: [-1, 0, 0], hemis: { L: true, R: true } },
  'right-lateral': { dir: [1, 0, 0], hemis: { L: true, R: true } },
  'left-medial': { dir: [1, 0, 0], hemis: { L: true, R: false } },
  'right-medial': { dir: [-1, 0, 0], hemis: { L: false, R: true } },
  dorsal: { dir: [0, -0.02, 1], up: [0, 1, 0], hemis: { L: true, R: true } },
  ventral: { dir: [0, 0.02, -1], up: [0, 1, 0], hemis: { L: true, R: true } },
  anterior: { dir: [0, 1, 0], hemis: { L: true, R: true } },
  posterior: { dir: [0, -1, 0], hemis: { L: true, R: true } },
  oblique: { dir: [-0.85, 0.35, 0.4], hemis: { L: true, R: true } },
};
const ORIENT = [['A', [0, 95, 8]], ['P', [0, -128, 8]], ['S', [0, -18, 96]], ['I', [0, -18, -72]], ['L', [-88, -18, 8]], ['R', [88, -18, 8]]];

const BASE = { cortex: [0.74, 0.72, 0.70], subcortex: [0.62, 0.60, 0.60], context: [0.38, 0.42, 0.50] };

export default class BrainView {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.localClippingEnabled = true;
    this.renderer.setClearColor(0x000000, 0);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 1, 1, 3000);
    this.camera.up.set(0, 0, 1);
    this.scene.add(this.camera);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.target.copy(CENTER);
    this.controls.minDistance = 90;
    this.controls.maxDistance = 900;

    this.scene.add(new THREE.HemisphereLight(0xe8eeff, 0x20242e, 1.1));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(0.4, 0.8, 1);
    this.camera.add(key);
    const rim = new THREE.DirectionalLight(0x9db8ff, 0.5);
    rim.position.set(-1, -0.4, -0.6);
    this.camera.add(rim);

    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.probe = new Probe();
    this.scene.add(this.probe.group);
    this.hoverMarker = new THREE.Mesh(
      new THREE.SphereGeometry(1.2, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false }),
    );
    this.hoverMarker.renderOrder = 8;
    this.hoverMarker.visible = false;
    this.scene.add(this.hoverMarker);

    this.clipPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0);
    this.state = {
      inflation: 0, cortexOpacity: 1, hemis: { L: true, R: true }, clip: null, showContext: true,
      lut: null, threshold: 0.05, range: [0, 1],
    };
    this.meshes = [];
    this.values = null;
    this.listeners = { hover: [], pick: [] };
    this.raycaster = new THREE.Raycaster();
    this.raycaster.firstHitOnly = true;
    this.pointer = new THREE.Vector2();
    this.tween = null;

    this.buildOrientationLabels();
    this.bindEvents();
    this.resize();
    this.setView('oblique', false);
    this.clock = new THREE.Clock();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  on(evt, fn) { this.listeners[evt].push(fn); }

  emit(evt, payload) { this.listeners[evt].forEach((fn) => fn(payload)); }

  /* ------------------------------------------------------------- brain */

  setBrain(brain) {
    this.meshes.forEach(({ mesh }) => { mesh.geometry.disposeBoundsTree(); mesh.geometry.dispose(); mesh.material.dispose(); });
    this.root.clear();
    this.brain = brain;
    this.meshes = brain.meshes.map((d) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(d.position), 3));
      geo.setIndex(new THREE.BufferAttribute(d.index, 1));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(d.vertexCount * 3), 3));
      geo.computeVertexNormals();
      geo.computeBoundsTree();
      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: d.kind === 'cortex' ? 0.78 : 0.6, metalness: 0,
        side: d.kind === 'cortex' ? THREE.FrontSide : THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.userData.data = d;
      this.root.add(mesh);
      return { mesh, data: d };
    });
    this.applyGeometryState();
    this.applyMaterialState();
    this.paint();
  }

  /** values: array (one per mesh) of Float32Array in [0,1] or NaN; null = anatomy only. */
  setValues(values) {
    this.values = values;
    this.paint();
  }

  setDisplay({ lut, threshold, range }) {
    if (lut !== undefined) this.state.lut = lut;
    if (threshold !== undefined) this.state.threshold = threshold;
    if (range !== undefined) this.state.range = range;
    this.paint();
  }

  paint() {
    if (!this.meshes.length) return;
    const { lut, threshold, range } = this.state;
    const [lo, hi] = range;
    const span = Math.max(1e-6, hi - lo);
    this.meshes.forEach(({ mesh, data }, mi) => {
      const col = mesh.geometry.attributes.color.array;
      const vals = this.values?.[mi];
      const base = BASE[data.kind];
      const n = data.vertexCount;
      for (let v = 0; v < n; v += 1) {
        let r = base[0];
        let g = base[1];
        let b = base[2];
        if (data.sulc) {
          const k = 1.08 - (data.sulc[v] / 255) * 0.42; // gyri light, sulci dark
          r *= k; g *= k; b *= k;
        }
        const x = vals ? vals[v] : NaN;
        if (lut && !Number.isNaN(x)) {
          const t = Math.min(1, Math.max(0, (x - lo) / span));
          const a = t <= threshold ? 0 : Math.min(1, (t - threshold) / 0.06);
          if (a > 0) {
            const j = Math.round(0.12 * 255 + t * 0.88 * 255) * 3; // skip the near-black end of the LUT
            r = r * (1 - a) + lut[j] * a;
            g = g * (1 - a) + lut[j + 1] * a;
            b = b * (1 - a) + lut[j + 2] * a;
          }
        }
        col[v * 3] = r;
        col[v * 3 + 1] = g;
        col[v * 3 + 2] = b;
      }
      mesh.geometry.attributes.color.needsUpdate = true;
    });
  }

  /* -------------------------------------------------------------- state */

  setInflation(t) {
    this.state.inflation = t;
    this.applyGeometryState();
  }

  setCortexOpacity(a) {
    this.state.cortexOpacity = a;
    this.applyMaterialState();
  }

  setHemisphere(h, on) {
    this.state.hemis[h] = on;
    this.applyMaterialState();
  }

  setShowContext(on) {
    this.state.showContext = on;
    this.applyMaterialState();
  }

  /** axis: null | 'x' | 'y' | 'z'; keeps the part of the cortex below `pos` (or above if flip). */
  setClip(axis, pos = 0, flip = false) {
    this.state.clip = axis ? { axis, pos, flip } : null;
    if (axis) {
      const n = new THREE.Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0);
      if (!flip) n.negate();
      this.clipPlane.set(n, flip ? -pos : pos);
    }
    this.applyMaterialState();
  }

  applyGeometryState() {
    const t = this.state.inflation;
    this.meshes.forEach(({ mesh, data }) => {
      if (data.kind !== 'cortex') return;
      const pos = mesh.geometry.attributes.position.array;
      const a = data.position;
      const b = data.inflated;
      for (let i = 0; i < pos.length; i += 1) pos[i] = a[i] + (b[i] - a[i]) * t;
      mesh.geometry.attributes.position.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
      mesh.geometry.computeBoundingSphere();
      mesh.geometry.boundsTree.refit();
    });
    this.applyMaterialState();
  }

  applyMaterialState() {
    const { cortexOpacity, hemis, clip, inflation, showContext } = this.state;
    const deepVisible = inflation < 0.02;
    this.meshes.forEach(({ mesh, data }) => {
      const m = mesh.material;
      if (data.kind === 'cortex') {
        mesh.visible = hemis[data.hemi] && cortexOpacity > 0.01;
        m.transparent = cortexOpacity < 0.999;
        m.opacity = cortexOpacity;
        m.depthWrite = !m.transparent;
        mesh.renderOrder = m.transparent ? 2 : 0;
      } else if (data.kind === 'context') {
        mesh.visible = deepVisible && showContext;
        m.transparent = cortexOpacity < 0.999;
        m.opacity = Math.max(0.15, cortexOpacity);
        m.depthWrite = !m.transparent;
      } else {
        mesh.visible = deepVisible && (data.hemi === 'M' || hemis[data.hemi]);
      }
      m.clippingPlanes = clip ? [this.clipPlane] : [];
      if (data.kind === 'cortex') m.side = clip ? THREE.DoubleSide : THREE.FrontSide;
      m.needsUpdate = true;
    });
  }

  /* ------------------------------------------------------------- camera */

  setView(name, animate = true) {
    const v = VIEWS[name];
    if (!v) return;
    Object.assign(this.state.hemis, v.hemis);
    this.applyMaterialState();
    const dir = new THREE.Vector3(...v.dir).normalize();
    const to = CENTER.clone().addScaledVector(dir, DIST);
    const up = new THREE.Vector3(...(v.up || [0, 0, 1]));
    if (!animate) {
      this.camera.position.copy(to);
      this.camera.up.copy(up);
      this.controls.target.copy(CENTER);
      this.controls.update();
      return;
    }
    this.tween = { from: this.camera.position.clone(), to, fromUp: this.camera.up.clone(), up, t: 0 };
  }

  /* ------------------------------------------------------------ picking */

  bindEvents() {
    const el = this.renderer.domElement;
    let down = null;
    el.addEventListener('pointermove', (e) => {
      this.setPointer(e);
      this.hoverPending = true;
    });
    el.addEventListener('pointerleave', () => { this.hoverMarker.visible = false; this.emit('hover', null); });
    el.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    el.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
      this.setPointer(e);
      const hit = this.pick();
      if (hit) {
        this.probe.place(hit.point, hit.normal);
        this.emit('pick', hit);
      }
    });
    window.addEventListener('resize', () => this.resize());
  }

  setPointer(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  pick() {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const visible = this.meshes.filter(({ mesh }) => mesh.visible).map(({ mesh }) => mesh);
    const hits = this.raycaster.intersectObjects(visible, false)
      .filter((h) => !this.state.clip || this.clipPlane.distanceToPoint(h.point) >= -1e-3);
    // a translucent cortex should not block picking of the deep structures behind it
    let hit = hits[0];
    if (hit && this.state.cortexOpacity < 0.6) hit = hits.find((h) => h.object.userData.data.kind !== 'cortex') || hit;
    if (!hit) return null;
    const d = hit.object.userData.data;
    const pos = hit.object.geometry.attributes.position;
    const { a, b, c } = hit.face;
    const tmp = new THREE.Vector3();
    let best = a;
    let bestD = Infinity;
    for (const vi of [a, b, c]) {
      const dist = tmp.fromBufferAttribute(pos, vi).distanceToSquared(hit.point);
      if (dist < bestD) { bestD = dist; best = vi; }
    }
    const src = d.mni || d.position;
    const mni = [src[best * 3], src[best * 3 + 1], src[best * 3 + 2]];
    const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    const meshIndex = this.meshes.findIndex(({ mesh }) => mesh === hit.object);
    return {
      meshIndex, mesh: d, vertex: best, point: hit.point.clone(), normal, mni,
      region: this.brain.regions[d.region[best]],
    };
  }

  /* -------------------------------------------------------------- frame */

  buildOrientationLabels() {
    this.overlay = document.createElement('div');
    this.overlay.className = 'ls-orient';
    this.orientEls = ORIENT.map(([label, p]) => {
      const el = document.createElement('div');
      el.textContent = label;
      this.overlay.appendChild(el);
      return { el, p: new THREE.Vector3(...p) };
    });
    this.container.appendChild(this.overlay);
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  frame() {
    const t = this.clock.getElapsedTime();
    if (this.tween) {
      const tw = this.tween;
      tw.t = Math.min(1, tw.t + 0.045);
      const e = tw.t < 0.5 ? 2 * tw.t * tw.t : 1 - (-2 * tw.t + 2) ** 2 / 2;
      // slerp the direction so the camera swings around the brain, not through it
      const a = tw.from.clone().sub(CENTER);
      const b = tw.to.clone().sub(CENTER);
      const q = new THREE.Quaternion().setFromUnitVectors(a.clone().normalize(), b.clone().normalize());
      const qe = new THREE.Quaternion().slerp(q, e);
      const len = a.length() + (b.length() - a.length()) * e;
      this.camera.position.copy(CENTER).add(a.normalize().applyQuaternion(qe).multiplyScalar(len));
      this.camera.up.copy(tw.fromUp).lerp(tw.up, e).normalize();
      this.controls.target.lerp(CENTER, e);
      if (tw.t >= 1) this.tween = null;
    }
    this.controls.update();
    if (this.hoverPending) {
      this.hoverPending = false;
      const hit = this.pick();
      this.hoverMarker.visible = !!hit;
      if (hit) this.hoverMarker.position.copy(hit.point);
      this.emit('hover', hit);
    }
    this.probe.pulse(t);
    const w = this.renderer.domElement.clientWidth;
    const h = this.renderer.domElement.clientHeight;
    this.orientEls.forEach(({ el, p }) => {
      const s = p.clone().project(this.camera);
      el.style.transform = `translate(${((s.x + 1) / 2) * w}px, ${((1 - s.y) / 2) * h}px)`;
      el.style.opacity = s.z < 1 ? '1' : '0';
    });
    this.renderer.render(this.scene, this.camera);
  }

  snapshot() {
    return this.renderer.domElement.toDataURL('image/png');
  }
}
