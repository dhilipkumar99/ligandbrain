import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Procedural #11 scalpel used as the probe cursor.
 * Adapted from Brainiact's Scalpel.js (same geometry, updated for current three.js
 * and scaled to millimetres). The group's origin is the blade tip; it extends along +Y.
 */
export default class Probe {
  constructor(scale = 0.32) {
    this.group = new THREE.Group();
    this.group.name = 'probe';
    this.instrument = new THREE.Group();
    this.instrument.add(Probe.buildBlade(), Probe.buildHandle());
    this.instrument.scale.setScalar(scale);
    this.group.add(this.instrument);
    this.tipMarker = Probe.buildTip();
    this.group.add(this.tipMarker);
    this.group.traverse((o) => { o.frustumCulled = false; });
    this.group.visible = false;
  }

  static steel(color, roughness = 0.35) {
    return new THREE.MeshStandardMaterial({ color, metalness: 0.85, roughness, side: THREE.DoubleSide });
  }

  static buildBlade() {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.lineTo(-1.6, 38);
    s.lineTo(-1.6, 44);
    s.lineTo(1.2, 44);
    s.lineTo(1.2, 54);
    s.lineTo(4.4, 54);
    s.lineTo(4.4, 44);
    s.lineTo(6.8, 44);
    s.quadraticCurveTo(6.8, 26, 0, 0);
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: 0.7, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.25, bevelSegments: 1, curveSegments: 16,
    });
    geo.translate(0, 0, -0.35);
    return new THREE.Mesh(geo, Probe.steel(0xb8c2cc, 0.22));
  }

  static buildHandle() {
    const g = new THREE.Group();
    const handleMat = Probe.steel(0x5c6876, 0.4);
    const gripMat = Probe.steel(0x2a323d, 0.6);
    const bolster = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 2.2, 8, 20), handleMat);
    bolster.position.y = 54;
    g.add(bolster);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.2, 112, 20), handleMat);
    shaft.position.y = 114;
    shaft.scale.z = 0.55;
    g.add(shaft);
    for (let i = 0; i < 9; i += 1) {
      const ridge = new THREE.Mesh(new THREE.TorusGeometry(4.5, 0.55, 6, 24), gripMat);
      ridge.rotation.x = Math.PI / 2;
      ridge.scale.y = 0.55;
      ridge.position.y = 72 + i * 4.5;
      g.add(ridge);
    }
    const cap = new THREE.Mesh(new THREE.SphereGeometry(4.2, 20, 12), handleMat);
    cap.position.y = 170;
    cap.scale.set(1, 0.6, 0.55);
    g.add(cap);
    return g;
  }

  static buildTip() {
    const g = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.7, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xff3355, depthTest: false, transparent: true }),
    );
    core.renderOrder = 10;
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(1.9, 20, 14),
      new THREE.MeshBasicMaterial({ color: 0xff3355, transparent: true, opacity: 0.28, depthWrite: false, depthTest: false }),
    );
    halo.renderOrder = 9;
    g.add(core, halo);
    g.userData.halo = halo;
    return g;
  }

  /** Put the tip at `point` with the handle leaning out along `normal`. */
  place(point, normal) {
    this.group.position.copy(point);
    const dir = normal.clone().normalize();
    // tilt a little off-normal so the blade reads as an instrument, not a pin
    dir.add(new THREE.Vector3(0, 0, 0.35)).normalize();
    this.group.quaternion.setFromUnitVectors(UP, dir);
    this.group.visible = true;
  }

  pulse(t) {
    const s = 1 + 0.25 * Math.sin(t * 4);
    this.tipMarker.userData.halo.scale.setScalar(s);
  }
}
