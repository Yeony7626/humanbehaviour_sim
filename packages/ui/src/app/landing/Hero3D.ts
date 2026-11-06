import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Plan } from '@behavior-sim/sim-core';
import { buildLevelModel } from '../../view3d/model';
import { buildLevelMeshes } from '../../view3d/geometry';
import type { HeroActor } from './recording';
import { SHIRT_COLOURS, SKIN_COLOURS } from './pixelPeople';

export interface Hero3D {
  update(actors: readonly HeroActor[], time: number, selected: number): void;
  render(): void;
  resize(width: number, height: number): void;
  setVisible(visible: boolean): void;
  setCloser(closer: boolean): void;
  dispose(): void;
}
interface Figure {
  root: THREE.Group; body: THREE.Group; ring: THREE.Mesh;
  arms: { arm: THREE.Group; elbow: THREE.Group }[];
  legs: { leg: THREE.Group; knee: THREE.Group }[];
}

/** Cutaway presentation of the real level model. It never changes the plan or recorded trajectories. */
export function createHero3D(canvas: HTMLCanvasElement, plan: Plan, raw: unknown, onSelect: (id: number) => void, onChange: () => void): Hero3D {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0xffffff, 1);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xffffff);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xe4e5df, 2.1));
  const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(-30, -45, 75); scene.add(sun);
  const source = buildLevelModel(plan, raw, 0);
  const model = { ...source, walls: source.walls.map(wall => ({ ...wall, top: Math.min(wall.top ?? 2.75, 1.2) })),
    cores: source.cores.map(core => ({ ...core, z1: Math.min(core.z1, 1.2) })) };
  const floor = new THREE.Group(); floor.position.z = source.z; scene.add(floor);
  const materials = {
    slab: new THREE.MeshLambertMaterial({ color: 0xffffff }), wall: new THREE.MeshLambertMaterial({ color: 0xe9ebe5 }),
    glass: new THREE.MeshLambertMaterial({ color: 0xcadbd8, transparent: true, opacity: .2, depthWrite: false, side: THREE.DoubleSide }),
    furniture: new THREE.MeshLambertMaterial({ color: 0xd6d9ce }), structure: new THREE.MeshLambertMaterial({ color: 0xb8bdb1 }),
    core: new THREE.MeshLambertMaterial({ color: 0xc5c9bf }), context: new THREE.MeshLambertMaterial({ color: 0xdcdad3 }),
  };
  const edgeMaterial = new THREE.LineBasicMaterial({ color: 0x858e80, transparent: true, opacity: .45 });
  const geometries: THREE.BufferGeometry[] = [];
  for (const { key, geometry } of buildLevelMeshes(model)) {
    geometries.push(geometry); floor.add(new THREE.Mesh(geometry, materials[key]));
    if (key !== 'glass') { const edges = new THREE.EdgesGeometry(geometry, 30); geometries.push(edges); floor.add(new THREE.LineSegments(edges, edgeMaterial)); }
  }
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 1000); camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = false; controls.screenSpacePanning = true; controls.zoomToCursor = true;
  controls.minPolarAngle = .12; controls.maxPolarAngle = Math.PI / 2 - .1; controls.minZoom = .6; controls.maxZoom = 12; controls.enabled = false;
  const cube = new THREE.BoxGeometry(1, 1, 1);
  const skinMaterials = SKIN_COLOURS.map(color => new THREE.MeshLambertMaterial({ color }));
  const shirtMaterials = SHIRT_COLOURS.map(color => new THREE.MeshLambertMaterial({ color }));
  const trousers = new THREE.MeshLambertMaterial({ color: 0x343b36 }), hair = new THREE.MeshLambertMaterial({ color: 0x302e29 }), shoes = new THREE.MeshLambertMaterial({ color: 0x202723 });
  const ringGeometry = new THREE.RingGeometry(.48, .54, 36), ringMaterial = new THREE.MeshBasicMaterial({ color: 0xbf462d, side: THREE.DoubleSide, depthWrite: false });
  const people = new Map<number, Figure>();
  function block(parent: THREE.Group, material: THREE.Material, position: [number, number, number], size: [number, number, number], id: number) {
    const mesh = new THREE.Mesh(cube, material); mesh.position.set(...position); mesh.scale.set(...size); mesh.userData.personId = id; parent.add(mesh);
  }
  function makePerson(id: number): Figure {
    const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
    const skin = skinMaterials[id % skinMaterials.length], shirt = shirtMaterials[id % shirtMaterials.length];
    block(body, shirt, [0, 0, 1.11], [.38, .24, .5], id); block(body, skin, [0, 0, 1.41], [.13, .13, .12], id);
    block(body, skin, [0, .015, 1.56], [.27, .25, .27], id); block(body, hair, [0, -.015, 1.69], [.29, .26, .08], id);
    block(body, hair, [0, -.12, 1.59], [.28, .055, .2], id);
    const arms: Figure['arms'] = [], legs: Figure['legs'] = [];
    for (const side of [-1, 1]) {
      const arm = new THREE.Group(); arm.position.set(side * .25, 0, 1.3); body.add(arm);
      block(arm, shirt, [0, 0, -.13], [.14, .17, .28], id);
      const elbow = new THREE.Group(); elbow.position.z = -.28; arm.add(elbow); block(elbow, skin, [0, 0, -.14], [.11, .13, .28], id); arms.push({ arm, elbow });
      const leg = new THREE.Group(); leg.position.set(side * .105, 0, .85); body.add(leg); block(leg, trousers, [0, 0, -.2], [.16, .19, .4], id);
      const knee = new THREE.Group(); knee.position.z = -.4; leg.add(knee); block(knee, trousers, [0, 0, -.18], [.14, .16, .36], id);
      block(knee, shoes, [0, .045, -.4], [.17, .29, .1], id); legs.push({ leg, knee });
    }
    const ring = new THREE.Mesh(ringGeometry, ringMaterial); ring.position.z = .02; ring.visible = false; root.add(ring); scene.add(root);
    const person = { root, body, arms, legs, ring }; people.set(id, person); return person;
  }
  let width = 1, height = 1, visible = false, closer = false, disposed = false;
  let latestActors: readonly HeroActor[] = [], selectedId = -1;
  const { x0, y0, x1, y1 } = source.bbox;
  const centre = new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, source.z + .6), direction = new THREE.Vector3(-.8, -1, 1.05).normalize();
  const cafe = plan.rooms.find(room => room.level === source.id && room.tag === 'cafe-kitchen');
  const focus = cafe ? new THREE.Vector3(cafe.polygon.reduce((sum, point) => sum + point[0], 0) / cafe.polygon.length,
    cafe.polygon.reduce((sum, point) => sum + point[1], 0) / cafe.polygon.length, source.z + .6) : centre;
  function fit() {
    const aspect = width / height, right = new THREE.Vector3().crossVectors(direction.clone().negate(), camera.up).normalize();
    const up = new THREE.Vector3().crossVectors(right, direction.clone().negate()).normalize();
    let ex = 0, ey = 0;
    for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [source.z, source.z + 2]) {
      const p = new THREE.Vector3(x, y, z).sub(centre); ex = Math.max(ex, Math.abs(p.dot(right))); ey = Math.max(ey, Math.abs(p.dot(up)));
    }
    const halfH = closer ? Math.max(5, 7 / aspect) : Math.max(ey, ex / aspect, 1) * 1.07;
    const selected = latestActors.find(actor => actor.id === selectedId);
    const target = closer && selected ? new THREE.Vector3(selected.x, selected.y, source.z + .6) : closer ? focus : centre;
    camera.position.copy(target).addScaledVector(direction, 150); camera.zoom = 1;
    Object.assign(camera, { left: -halfH * aspect, right: halfH * aspect, top: halfH, bottom: -halfH });
    camera.lookAt(target); camera.updateProjectionMatrix(); controls.target.copy(target); controls.update(); onChange();
  }
  function update(actors: readonly HeroActor[], time: number, selected: number) {
    latestActors = actors; selectedId = selected;
    for (const person of people.values()) person.root.visible = false;
    for (const actor of actors) {
      const person = people.get(actor.id) ?? makePerson(actor.id);
      person.root.visible = true; person.root.position.set(actor.x, actor.y, source.z + .015); person.root.rotation.z = actor.heading - Math.PI / 2;
      const seated = actor.state === 6, moving = actor.speed > .05 && actor.state <= 3;
      const swing = moving ? Math.sin(time * Math.min(11, 5 + actor.speed * 3) + actor.id) * .48 : 0;
      person.body.position.z = seated ? -.35 : 0; person.body.rotation.x = seated ? -.07 : 0;
      person.arms.forEach(({ arm, elbow }, i) => { arm.rotation.x = seated ? .55 : (i ? -swing : swing) * .7; elbow.rotation.x = seated ? .65 : .12; });
      person.legs.forEach(({ leg, knee }, i) => { leg.rotation.x = seated ? Math.PI / 2 : i ? swing : -swing; knee.rotation.x = seated ? -Math.PI / 2 : -Math.max(0, i ? -swing : swing) * .65; });
      person.ring.visible = actor.id === selected;
    }
  }
  const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();
  let down: { x: number; y: number; id: number } | null = null;
  const pointerDown = (event: PointerEvent) => { if (visible) down = { x: event.clientX, y: event.clientY, id: event.pointerId }; };
  const pointerUp = (event: PointerEvent) => {
    const start = down; down = null;
    if (!visible || !start || event.pointerId !== start.id || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 5) return;
    const rect = canvas.getBoundingClientRect(); if (!rect.width || !rect.height) return;
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    scene.updateMatrixWorld(true); camera.updateMatrixWorld(true); raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects([...people.values()].filter(person => person.root.visible).map(person => person.root), true)
      .find(intersection => Number.isInteger(intersection.object.userData.personId));
    if (hit) onSelect(hit.object.userData.personId as number);
  };
  const cancelPointer = () => { down = null; }, changed = () => { if (visible) onChange(); };
  canvas.addEventListener('pointerdown', pointerDown); canvas.addEventListener('pointerup', pointerUp); canvas.addEventListener('pointercancel', cancelPointer);
  controls.addEventListener('change', changed);
  return {
    update,
    render() { if (visible && !disposed) renderer.render(scene, camera); },
    resize(w, h) { if (disposed || !(w > 0) || !(h > 0)) return; width = w; height = h; renderer.setSize(w, h, false); fit(); },
    setVisible(on) { visible = on; controls.enabled = on; if (on) onChange(); },
    setCloser(on) { closer = on; fit(); },
    dispose() {
      if (disposed) return; disposed = true;
      canvas.removeEventListener('pointerdown', pointerDown); canvas.removeEventListener('pointerup', pointerUp); canvas.removeEventListener('pointercancel', cancelPointer);
      controls.removeEventListener('change', changed); controls.dispose();
      for (const geometry of [...geometries, cube, ringGeometry]) geometry.dispose();
      for (const material of [...Object.values(materials), ...skinMaterials, ...shirtMaterials, edgeMaterial, trousers, hair, shoes, ringMaterial]) material.dispose();
      renderer.dispose(); renderer.forceContextLoss(); people.clear();
    },
  };
}
