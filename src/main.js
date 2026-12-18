import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import dust2Url from '../de_dust2_-_cs_map.glb?url';
import desertSoldierUrl from '../desert-soldier.glb?url';
import locomotionUrl from '../a1-locomotion.glb?url';
import idlesUrl from '../a2-idles.glb?url';
import jumpsUrl from '../a4-jumps-climbing.glb?url';
import actionsUrl from '../a6-actions.glb?url';
import combatUrl from '../a8-weapon-combat.glb?url';
import akModelUrl from '../rifle__ak-47_ver.2_weapon_model_cs2.glb?url';
import './style.css';

const root = document.querySelector('#game');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb8c5ca);
scene.fog = new THREE.Fog(0xb8c5ca, 95, 260);
const camera = new THREE.PerspectiveCamera(74, innerWidth / innerHeight, 0.1, 600);
// Camera-mounted first-person arms must be in the scene graph to render.
scene.add(camera);
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.35));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = false;
root.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xe8f2ff, 0x665747, 2.0));
const sun = new THREE.DirectionalLight(0xffe2bd, 2.2);
sun.position.set(-50, 100, 35);
scene.add(sun);

const mapRoot = new THREE.Group();
scene.add(mapRoot);
const colliders = [];
const raycaster = new THREE.Raycaster();
raycaster.far = 2.1;
const downRay = new THREE.Raycaster();
const ceilingRay = new THREE.Raycaster();
const down = new THREE.Vector3(0, -1, 0);
const up = new THREE.Vector3(0, 1, 0);
const normalMatrix = new THREE.Matrix3();
const forward = new THREE.Vector3();
let mapReady = false;
let mapFloorY = 0;
let worldHalf = 75;
let mapMeshes = [];
const STEP_HEIGHT = 0.62;

const loading = document.createElement('div');
loading.id = 'map-loading';
loading.textContent = 'LOADING DUST2 MAP…';
document.body.appendChild(loading);

function finishLoading(message) {
  loading.textContent = message;
  if (message === 'DUST2 READY') setTimeout(() => loading.classList.add('hidden'), 900);
}

new GLTFLoader().load(dust2Url, (gltf) => {
  const model = gltf.scene;
  model.updateMatrixWorld(true);
  const initial = new THREE.Box3().setFromObject(model);
  const size = initial.getSize(new THREE.Vector3());
  const center = initial.getCenter(new THREE.Vector3());
  const maxXZ = Math.max(size.x, size.z);
  const scale = maxXZ > 0 ? 150 / maxXZ : 1;
  model.scale.setScalar(scale);
  model.position.set(-center.x * scale, -initial.min.y * scale, -center.z * scale);
  mapRoot.add(model);
  mapRoot.updateMatrixWorld(true);

  model.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.frustumCulled = true;
    obj.castShadow = false;
    obj.receiveShadow = false;
    if (obj.material) {
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      materials.forEach((m) => {
        if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
        m.side = THREE.DoubleSide;
      });
    }
    mapMeshes.push(obj);
  });

  const bounds = new THREE.Box3().setFromObject(model);
  const scaledSize = bounds.getSize(new THREE.Vector3());
  worldHalf = Math.max(scaledSize.x, scaledSize.z) * 0.52;
  downRay.set(new THREE.Vector3(0, Math.max(30, scaledSize.y + 20), 0), down);
  downRay.far = 500;
  const floorHits = downRay.intersectObjects(mapMeshes, true);
  mapFloorY = floorHits.length ? floorHits[0].point.y : 0;
  camera.position.set(0, mapFloorY + 1.7, 0);
  mapReady = true;
  initializeSpawnZones();
  finishLoading('DUST2 READY');
}, undefined, (error) => {
  console.error('Dust2 map failed to load:', error);
  finishLoading('MAP FAILED TO LOAD — RELOAD');
});

let yaw = Math.PI;
let pitch = 0;
let active = false;
let verticalVelocity = 0;
let grounded = false;
let jumpRequested = false;
const JUMP_SPEED = 8.2;
const player = { x: 0, y: 0, z: 0, speed: 5.4 };
let characterRoot = null;
let characterModel = null;
let characterMixer = null;
let characterActions = {};
let currentCharacterAction = null;

// First-person viewmodel: use the repository's rigged soldier and detailed AK GLB.
const viewArms = new THREE.Group();
camera.add(viewArms);
viewArms.position.set(0, -0.43, -0.68);
viewArms.visible = false;

const rifle = new THREE.Group();
rifle.position.set(0.18, -0.31, -0.88);
rifle.rotation.set(-0.02, -0.16, -0.035);
viewArms.add(rifle);

function makeFallbackArm(side) {
  const group = new THREE.Group();
  group.position.set(side * 0.31, -0.02, 0.02);
  group.rotation.z = side * -0.18;
  const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x77745d, roughness: 0.92 });
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0x9b8062, roughness: 0.9 });
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.62, 12), sleeveMat);
  sleeve.rotation.x = -0.78;
  sleeve.position.set(-side * 0.06, -0.17, -0.02);
  group.add(sleeve);
  const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.025, 8, 16), sleeveMat);
  cuff.rotation.x = -0.78;
  cuff.position.set(-side * 0.12, -0.41, -0.01);
  group.add(cuff);
  const hand = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.22), gloveMat);
  hand.position.set(-side * 0.14, -0.49, -0.02);
  hand.rotation.x = -0.28;
  group.add(hand);
  return group;
}
viewArms.add(makeFallbackArm(-1), makeFallbackArm(1));

async function loadAKViewModel() {
  try {
    const gltf = await new GLTFLoader().loadAsync(akModelUrl);
    const model = gltf.scene;
    model.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const axis = size.x >= size.y && size.x >= size.z ? 'x' : (size.y >= size.z ? 'y' : 'z');
    const length = Math.max(size.x, size.y, size.z);
    const scale = length > 0 ? 1.12 / length : 1;
    model.scale.setScalar(scale);
    model.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
    if (axis === 'x') model.rotation.y = Math.PI / 2;
    else if (axis === 'y') model.rotation.x = Math.PI / 2;
    model.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.frustumCulled = false;
      obj.renderOrder = 30;
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      materials.forEach((mat) => {
        if (!mat) return;
        mat.depthTest = false;
        mat.depthWrite = false;
        mat.needsUpdate = true;
      });
    });
    rifle.clear();
    rifle.add(model);
    // Reposition the imported model as a compact lower-right first-person weapon.
    model.position.x += 0.02;
    model.position.y -= 0.02;
    model.position.z -= 0.02;
  } catch (error) {
    console.error('Repository AK-47 model failed to load:', error);
  }
}
loadAKViewModel();

async function loadSoldierViewArms() {
  try {
    // Build the first-person arms from the exact desert-soldier asset used
    // for the player, rather than mixing in a differently equipped soldier.
    const gltf = await new GLTFLoader().loadAsync(desertSoldierUrl);
    const source = gltf.scene;
    source.updateMatrixWorld(true);
    const armJointIds = new Set([5, 6, 7, 8, 9, 10]);
    let extractedVertices = 0;

    source.traverse((sourceMesh) => {
      if (!sourceMesh.isSkinnedMesh) return;
      const original = sourceMesh.geometry;
      const joints = original.getAttribute('skinIndex');
      const weights = original.getAttribute('skinWeight');
      const positions = original.getAttribute('position');
      if (!joints || !weights || !positions) return;

      const index = original.index;
      const triangles = index ? index.array : Array.from({length: positions.count}, (_, i) => i);
      const selected = [];
      const armInfluence = (vertex) => {
        let total = 0;
        for (let k = 0; k < 4; k++) {
          const joint = k === 0 ? joints.getX(vertex) : k === 1 ? joints.getY(vertex) : k === 2 ? joints.getZ(vertex) : joints.getW(vertex);
          const weight = k === 0 ? weights.getX(vertex) : k === 1 ? weights.getY(vertex) : k === 2 ? weights.getZ(vertex) : weights.getW(vertex);
          if (armJointIds.has(joint)) total += weight;
        }
        return total;
      };

      // Keep triangles whose vertices are weighted to the desert soldier's
      // upper arms, forearms, or hands. This retains the original skin,
      // materials, and skeleton while excluding the torso and legs.
      for (let i = 0; i + 2 < triangles.length; i += 3) {
        const a = triangles[i], b = triangles[i + 1], c = triangles[i + 2];
        if ((armInfluence(a) + armInfluence(b) + armInfluence(c)) / 3 >= 0.48) {
          selected.push(a, b, c);
        }
      }
      if (!selected.length) return;

      const filtered = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(original.attributes)) {
        const values = [];
        for (const vertex of selected) {
          for (let k = 0; k < attribute.itemSize; k++) values.push(attribute.getComponent(vertex, k));
        }
        const array = new attribute.array.constructor(values);
        filtered.setAttribute(name, new THREE.BufferAttribute(array, attribute.itemSize, attribute.normalized));
      }
      filtered.computeBoundingSphere();

      const armsMesh = new THREE.SkinnedMesh(filtered, sourceMesh.material);
      armsMesh.name = 'DesertSoldier_FirstPersonArms';
      armsMesh.position.copy(sourceMesh.position);
      armsMesh.quaternion.copy(sourceMesh.quaternion);
      armsMesh.scale.copy(sourceMesh.scale);
      armsMesh.bindMode = sourceMesh.bindMode;
      armsMesh.bind(sourceMesh.skeleton, sourceMesh.bindMatrix);
      armsMesh.frustumCulled = false;
      armsMesh.renderOrder = 25;
      armsMesh.castShadow = false;
      armsMesh.receiveShadow = false;
      sourceMesh.parent.add(armsMesh);
      sourceMesh.visible = false;
      extractedVertices += selected.length;
    });

    if (!extractedVertices) {
      console.warn('No arm-weighted vertices found in the desert soldier; keeping matching desert-kit fallback arms.');
      return;
    }

    source.updateMatrixWorld(true);
    source.traverse((obj) => {
      if (obj.isSkinnedMesh && obj.visible) {
        obj.material = Array.isArray(obj.material)
          ? obj.material.map((m) => { const copy = m.clone(); copy.depthTest = false; copy.depthWrite = false; return copy; })
          : obj.material.clone();
      }
    });

    const armRoot = new THREE.Group();
    armRoot.add(source);
    armRoot.rotation.y = Math.PI;
    armRoot.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(armRoot);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const scale = size.y > 0 ? 0.72 / size.y : 1;
    armRoot.scale.setScalar(scale);
    armRoot.position.set(-center.x * scale, -center.y * scale - 0.2, -center.z * scale);
    armRoot.traverse((obj) => {
      if (!obj.isSkinnedMesh || !obj.visible) return;
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      materials.forEach((material) => {
        material.depthTest = false;
        material.depthWrite = false;
      });
    });

    const fallback = viewArms.children.filter((child) => child !== rifle);
    fallback.forEach((child) => viewArms.remove(child));
    viewArms.add(armRoot);
  } catch (error) {
    console.warn('Desert soldier first-person arms could not be extracted; keeping fallback arms.', error);
  }
}
loadSoldierViewArms();

async function loadPlayableCharacter() {
  const loader = new GLTFLoader();
  try {
    const soldier = await loader.loadAsync(desertSoldierUrl);
    characterModel = soldier.scene;
    characterModel.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(characterModel);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const scale = size.y > 0 ? 1.78 / size.y : 1;
    characterModel.scale.setScalar(scale);
    characterModel.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
    characterRoot = new THREE.Group();
    characterRoot.add(characterModel);
    characterModel.traverse((obj) => {
      if (obj.isMesh) {
        obj.frustumCulled = true;
        obj.castShadow = false;
        obj.receiveShadow = false;
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => { m.side = THREE.DoubleSide; });
        }
      }
    });
    scene.add(characterRoot);
    characterMixer = new THREE.AnimationMixer(characterModel);
    const packs = [
      {url: locomotionUrl, fallback: soldier.animations},
      {url: idlesUrl}, {url: jumpsUrl}, {url: actionsUrl}, {url: combatUrl}
    ];
    const clips = [...(soldier.animations || [])];
    for (const pack of packs) {
      if (pack.fallback) continue;
      try {
        const gltf = await loader.loadAsync(pack.url);
        clips.push(...(gltf.animations || []));
      } catch (error) {
        console.warn('An animation pack could not be loaded:', error);
      }
    }
    const choose = (patterns) => clips.find((clip) => patterns.some((p) => p.test(clip.name)));
    const definitions = {
      idle: choose([/^idle$/i, /idle/i, /standing/i]),
      walk: choose([/^walk$/i, /walk/i]),
      run: choose([/^run$/i, /run/i, /jog/i]),
      jump: choose([/jump/i])
    };
    for (const [name, clip] of Object.entries(definitions)) {
      if (clip) characterActions[name] = characterMixer.clipAction(clip);
    }
    setCharacterAnimation('idle');
  } catch (error) {
    console.error('Playable desert soldier failed to load:', error);
  }
}

function setCharacterAnimation(name) {
  if (!characterMixer || !characterActions[name] || currentCharacterAction === name) return;
  const next = characterActions[name];
  next.reset();
  next.enabled = true;
  next.setEffectiveTimeScale(1);
  next.setEffectiveWeight(1);
  next.play();
  if (currentCharacterAction && characterActions[currentCharacterAction]) {
    characterActions[currentCharacterAction].crossFadeTo(next, 0.18, false);
  }
  currentCharacterAction = name;
}
const jumpButton = document.querySelector('#jump-button');
if (jumpButton) {
  jumpButton.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    jumpRequested = true;
    jumpButton.setPointerCapture(e.pointerId);
  });
}
const zone = document.querySelector('#stick-zone');
const stick = document.querySelector('#stick');
let stickId = null, moveX = 0, moveY = 0;
function setStick(e) {
  const r = zone.getBoundingClientRect();
  let dx = e.clientX - (r.left + r.width / 2);
  let dy = e.clientY - (r.top + r.height / 2);
  const len = Math.hypot(dx, dy), max = 43;
  if (len > max) { dx = dx / len * max; dy = dy / len * max; }
  moveX = dx / max; moveY = dy / max;
  stick.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
}
zone.addEventListener('pointerdown', (e) => { e.preventDefault(); stickId = e.pointerId; zone.setPointerCapture(e.pointerId); setStick(e); });
zone.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) setStick(e); });
function release(e) {
  if (e.pointerId !== stickId) return;
  stickId = null; moveX = moveY = 0; stick.style.transform = 'translate(0,0)';
}
zone.addEventListener('pointerup', release);
zone.addEventListener('pointercancel', release);

let lookId = null, lastX = 0, lastY = 0;
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (!active || e.clientX < innerWidth * 0.38) return;
  lookId = e.pointerId; lastX = e.clientX; lastY = e.clientY;
  try { renderer.domElement.setPointerCapture(e.pointerId); } catch {}
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (e.pointerId !== lookId) return;
  const dx = e.clientX - lastX, dy = e.clientY - lastY;
  lastX = e.clientX; lastY = e.clientY;
  yaw -= dx * 0.004;
  pitch = THREE.MathUtils.clamp(pitch - dy * 0.003, -1.25, 1.25);
});
function stopLook(e) { if (e.pointerId === lookId) lookId = null; }
renderer.domElement.addEventListener('pointerup', stopLook);
renderer.domElement.addEventListener('pointercancel', stopLook);

function canMove(x, z, dx, dz) {
  if (Math.abs(x) > worldHalf || Math.abs(z) > worldHalf) return false;
  const len = Math.hypot(dx, dz);
  if (len < 0.0001) return true;

  // Reject destinations whose player capsule overlaps nearby wall/box faces.
  // This occupancy test also catches the case where movement starts inside a
  // box: a forward-only sweep can otherwise point away from the nearest face.
  const feetY = player.y;
  const radius = 0.38;
  const heights = [0.22, 0.82, 1.48];
  const offsets = [-radius, 0, radius];
  const radialDirs = [
    new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1),
    new THREE.Vector3(0.707, 0, 0.707), new THREE.Vector3(-0.707, 0, 0.707),
    new THREE.Vector3(0.707, 0, -0.707), new THREE.Vector3(-0.707, 0, -0.707)
  ];
  for (const height of heights) {
    const origin = new THREE.Vector3(x, feetY + height, z);
    for (const dir of radialDirs) {
      raycaster.set(origin, dir);
      raycaster.far = radius;
      const nearby = raycaster.intersectObjects(mapMeshes, false);
      if (nearby.length && nearby[0].distance < radius - 0.025) {
        const hit = nearby[0];
        if (hit.face) {
          normalMatrix.getNormalMatrix(hit.object.matrixWorld);
          const wallNormal = hit.face.normal.clone().applyMatrix3(normalMatrix).normalize();
          // Ignore walkable treads and sloped floor surfaces in this overlap test.
          if (Math.abs(wallNormal.y) < Math.cos(55 * Math.PI / 180)) return false;
        }
      }
    }
  }

  // Sweep a small upright player capsule using several horizontal rays.
  // Multiple heights catch low walls, waist-high cover, and tall walls;
  // side-offset rays stop the player's shoulders from clipping corners.
  forward.set(dx / len, 0, dz / len);
  const side = new THREE.Vector3(-forward.z, 0, forward.x);
  raycaster.far = len + radius + 0.08;

  for (const height of heights) {
    for (const offset of offsets) {
      const origin = new THREE.Vector3(
        player.x + side.x * offset,
        feetY + height,
        player.z + side.z * offset
      );
      raycaster.set(origin, forward);
      const hits = raycaster.intersectObjects(mapMeshes, false);
      if (hits.length && hits[0].distance < raycaster.far) return false;
    }
  }

  // Check overhead clearance along the whole move, not just at the player
  // center. This prevents the camera/player capsule entering low ceilings.
  const steps = Math.max(1, Math.ceil(len / 0.18));
  for (let step = 1; step <= steps; step++) {
    const t = step / steps;
    const px = player.x + dx * t;
    const pz = player.z + dz * t;
    for (const offset of offsets) {
      const origin = new THREE.Vector3(
        px + side.x * offset,
        feetY + 0.12,
        pz + side.z * offset
      );
      ceilingRay.set(origin, up);
      ceilingRay.far = 1.62;
      const overhead = ceilingRay.intersectObjects(mapMeshes, false);
      if (overhead.length && overhead[0].distance < 1.62) return false;
    }
  }
  return true;
}

function findWalkableFloorAt(x, z, feetY, maxRise = STEP_HEIGHT) {
  downRay.set(new THREE.Vector3(x, feetY + maxRise + 0.18, z), down);
  downRay.far = maxRise + 2.2;
  const hits = downRay.intersectObjects(mapMeshes, false);
  for (const hit of hits) {
    if (!hit.face) continue;
    normalMatrix.getNormalMatrix(hit.object.matrixWorld);
    const n = hit.face.normal.clone().applyMatrix3(normalMatrix).normalize();
    const rise = hit.point.y - feetY;
    if (n.y >= Math.cos(55 * Math.PI / 180) && rise <= maxRise && rise >= -1.9) return hit;
  }
  return null;
}

function hasHeadroom(x, z, floorY) {
  for (const offset of [-0.28, 0, 0.28]) {
    ceilingRay.set(new THREE.Vector3(x + offset, floorY + 0.12, z), up);
    ceilingRay.far = 1.72;
    const hits = ceilingRay.intersectObjects(mapMeshes, false);
    if (hits.length && hits[0].distance < 1.72) return false;
  }
  return true;
}

let teamASpawn = null;
let teamBSpawn = null;

function findSafeSpawn(centerX, centerZ) {
  const offsets = [0, -2.5, 2.5, -5, 5, -7.5, 7.5, -10, 10];
  for (const ox of offsets) for (const oz of offsets) {
    const x = centerX + ox, z = centerZ + oz;
    if (Math.abs(x) > worldHalf - 2 || Math.abs(z) > worldHalf - 2) continue;
    downRay.set(new THREE.Vector3(x, mapFloorY + 40, z), down);
    downRay.far = 500;
    const hits = downRay.intersectObjects(mapMeshes, false);
    let floor = null;
    for (const hit of hits) {
      if (!hit.face) continue;
      normalMatrix.getNormalMatrix(hit.object.matrixWorld);
      const n = hit.face.normal.clone().applyMatrix3(normalMatrix).normalize();
      if (n.y >= Math.cos(48 * Math.PI / 180)) { floor = hit; break; }
    }
    if (!floor || !hasHeadroom(x, z, floor.point.y)) continue;
    let blocked = false;
    for (const dir of [[1,0,0],[-1,0,0],[0,0,1],[0,0,-1],[.707,0,.707],[-.707,0,.707],[.707,0,-.707],[-.707,0,-.707]]) {
      raycaster.set(new THREE.Vector3(x, floor.point.y + .35, z), new THREE.Vector3(...dir));
      raycaster.far = .62;
      const near = raycaster.intersectObjects(mapMeshes, false);
      if (near.length && near[0].distance < .42 && near[0].face) {
        normalMatrix.getNormalMatrix(near[0].object.matrixWorld);
        const n = near[0].face.normal.clone().applyMatrix3(normalMatrix).normalize();
        if (Math.abs(n.y) < Math.cos(48 * Math.PI / 180)) { blocked = true; break; }
      }
    }
    if (!blocked) return {x, z, y:floor.point.y};
  }
  return null;
}

function addSpawnZone(spawn, color) {
  const zone = new THREE.Group();
  zone.position.set(spawn.x, spawn.y + .035, spawn.z);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(2.4, 32),
    new THREE.MeshBasicMaterial({color, transparent:true, opacity:.2, depthWrite:false, side:THREE.DoubleSide}));
  disc.rotation.x = -Math.PI/2;
  zone.add(disc);
  const ring = new THREE.Mesh(new THREE.RingGeometry(2.25, 2.38, 40),
    new THREE.MeshBasicMaterial({color, side:THREE.DoubleSide}));
  ring.rotation.x = -Math.PI/2;
  zone.add(ring);
  mapRoot.add(zone);
}

function initializeSpawnZones() {
  const side = Math.min(worldHalf * .62, 48);
  teamASpawn = findSafeSpawn(-side, 0) || findSafeSpawn(-side, -worldHalf*.25);
  teamBSpawn = findSafeSpawn(side, 0) || findSafeSpawn(side, worldHalf*.25);
  if (!teamASpawn || !teamBSpawn) {
    console.error('Unable to find two safe opposing spawn locations.');
    finishLoading('MAP LOADED — SPAWN ERROR');
    return;
  }
  addSpawnZone(teamASpawn, 0x42a5ff);
  addSpawnZone(teamBSpawn, 0xffb347);
  player.x = teamASpawn.x;
  player.z = teamASpawn.z;
  // Face toward the requested Dust2 map position at (-47, -7) on spawn.
  yaw = Math.atan2(-( -47 - player.x), -( -7 - player.z));
  mapFloorY = teamASpawn.y;
  player.y = mapFloorY;
  camera.position.set(player.x, player.y + 1.7, player.z);
  grounded = true;
}

function moveAxis(dx, dz) {
  const distance = Math.hypot(dx, dz);
  if (distance < 0.0001) return;
  const nx = player.x + dx, nz = player.z + dz;
  const feetY = player.y;

  // Probe the destination first. Stair risers can trip horizontal wall rays,
  // even though the tread above them is a valid walkable surface.
  if (grounded) {
    const len = Math.hypot(dx, dz);
    const sx = len > 0 ? dx / len : 0;
    const sz = len > 0 ? dz / len : 0;
    const probes = [[nx, nz], [nx + sx * 0.08, nz + sz * 0.08]];
    let tread = null;
    for (const [px, pz] of probes) {
      const candidate = findWalkableFloorAt(px, pz, feetY, STEP_HEIGHT);
      if (candidate && (!tread || Math.abs(candidate.point.y - feetY) < Math.abs(tread.point.y - feetY))) tread = candidate;
    }
    if (tread) {
      const rise = tread.point.y - feetY;
      const normalMatrixAtTread = new THREE.Matrix3().getNormalMatrix(tread.object.matrixWorld);
      const treadNormal = tread.face.normal.clone().applyMatrix3(normalMatrixAtTread).normalize();
      const isWalkable = treadNormal.y >= Math.cos(55 * Math.PI / 180);
      const isStepOrRamp = rise >= -0.75 && rise <= STEP_HEIGHT;
      if (isWalkable && isStepOrRamp && hasHeadroom(nx, nz, tread.point.y)) {
        // Only bypass the riser collision when a real tread/ramp surface
        // was found directly beneath the destination.
        player.x = nx;
        player.z = nz;
        player.y = tread.point.y;
        verticalVelocity = 0;
        grounded = true;
        return;
      }
    }
  }

  if (canMove(nx, nz, dx, dz)) {
    player.x = nx;
    player.z = nz;
  }
}

function getWallSafeCameraPosition(x, y, z) {
  const position = new THREE.Vector3(x, y, z);
  const radius = 0.22;
  const directions = [
    new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1),
    new THREE.Vector3(0.707, 0, 0.707), new THREE.Vector3(-0.707, 0, 0.707),
    new THREE.Vector3(0.707, 0, -0.707), new THREE.Vector3(-0.707, 0, -0.707),
    new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0)
  ];
  // A small camera collision sphere prevents the eye point entering walls,
  // ceilings, or floors even if a narrow map seam bypasses player collision.
  for (let pass = 0; pass < 3; pass++) {
    let corrected = false;
    for (const direction of directions) {
      raycaster.set(position, direction);
      raycaster.far = radius;
      const hits = raycaster.intersectObjects(mapMeshes, false);
      if (!hits.length || hits[0].distance >= radius) continue;
      const hit = hits[0];
      const away = position.clone().sub(hit.point);
      if (away.lengthSq() < 0.000001) away.copy(direction).negate();
      else away.normalize();
      position.addScaledVector(away, radius - hit.distance + 0.012);
      corrected = true;
    }
    if (!corrected) break;
  }
  return position;
}

function update(dt) {
  if (!active || !mapReady) return;
  let sx = moveX;
  let sy = moveY;
  const len = Math.hypot(sx, sy);
  if (len > 1) { sx /= len; sy /= len; }
  const f = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const r = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const dx = (r.x * sx + f.x * (-sy)) * player.speed * dt;
  const dz = (r.z * sx + f.z * (-sy)) * player.speed * dt;
  moveAxis(dx, 0);
  moveAxis(0, dz);

  // Keep the player's feet on actual upward-facing world surfaces.
  // GLB meshes may be rotated/scaled, so face.normal must be transformed
  // from geometry-local space before deciding whether a triangle is floor.
  const feetY = player.y;
  // Jumping raises the floor probe so elevated box tops can be detected.
  // A higher probe prevents small gaps in the GLB floor triangulation
  // from making the player fall through stairs and uneven floor sections.
  downRay.set(new THREE.Vector3(player.x, feetY + (grounded ? 1.25 : 2.25), player.z), down);
  downRay.far = grounded ? 3.2 : 4.8;
  const floorHits = downRay.intersectObjects(mapMeshes, false);
  let floor = null;
  for (const hit of floorHits) {
    if (!hit.face) continue;
    // Use the inverse-transpose normal matrix so rotated/scaled GLB
    // geometry cannot make vertical wall triangles look like walkable floor.
    normalMatrix.getNormalMatrix(hit.object.matrixWorld);
    const worldNormal = hit.face.normal.clone().applyMatrix3(normalMatrix).normalize();
    const heightDelta = hit.point.y - feetY;
    const maxWalkableSlopeY = Math.cos(55 * Math.PI / 180);
    const maxStepUp = STEP_HEIGHT;
    const canLandFromAbove = !grounded && verticalVelocity <= 0;
    const withinStepHeight = grounded ? heightDelta <= maxStepUp : heightDelta <= 1.65;
    const reachableBelow = heightDelta >= -1.85;
    if (
      worldNormal.y >= maxWalkableSlopeY &&
      withinStepHeight &&
      reachableBelow &&
      (grounded || canLandFromAbove)
    ) {
      floor = hit;
      break;
    }
  }

  if (floor && (grounded || verticalVelocity <= 0 || floor.point.y >= feetY - 0.08)) {
    mapFloorY = floor.point.y;
    player.y = mapFloorY;
    verticalVelocity = 0;
    grounded = true;
  } else {
    grounded = false;
    verticalVelocity = Math.max(-22, verticalVelocity - 24 * dt);
    player.y += verticalVelocity * dt;
  }
  if (jumpRequested) {
    if (grounded) {
      verticalVelocity = JUMP_SPEED;
      grounded = false;
    }
    jumpRequested = false;
  }
  if (characterRoot) {
    characterRoot.position.set(player.x, player.y, player.z);
    characterRoot.rotation.y = yaw + Math.PI;
    // Keep the full soldier model hidden in first person; camera-mounted
    // sleeves and gloves provide the visible first-person arms.
    characterRoot.visible = false;
  }
  if (characterMixer) characterMixer.update(dt);
  const moving = Math.hypot(sx, sy) > 0.12;
  const nextAnimation = verticalVelocity > 0.8 && characterActions.jump ? 'jump' : (moving ? (Math.hypot(sx, sy) > 0.78 ? 'run' : 'walk') : 'idle');
  setCharacterAnimation(characterActions[nextAnimation] ? nextAnimation : (characterActions.idle ? 'idle' : nextAnimation));
  // First-person eye-level camera; yaw and pitch remain driven by touch-look.
  const viewDirection = new THREE.Vector3(
    -Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    -Math.cos(yaw) * Math.cos(pitch)
  );
  const eye = getWallSafeCameraPosition(player.x, player.y + 1.62, player.z);
  camera.position.copy(eye);
  viewArms.visible = active;
  camera.lookAt(
    eye.x + viewDirection.x,
    eye.y + viewDirection.y,
    eye.z + viewDirection.z
  );
  document.querySelector('#coords').textContent = Math.round(player.x) + ', ' + Math.round(player.z);
}

loadPlayableCharacter();

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.04);
  last = now;
  update(dt);
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.35));
});

document.querySelector('#enter').addEventListener('click', () => {
  if (!mapReady) return;
  active = true;
  document.querySelector('#start-screen').classList.add('hidden');
  document.querySelector('#status').textContent = 'DUST2 · LIVE';
});
