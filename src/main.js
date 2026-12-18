import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinnedModel } from 'three/examples/jsm/utils/SkeletonUtils.js';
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
const camera = new THREE.PerspectiveCamera(74, innerWidth / innerHeight, 0.08, 600);
camera.rotation.order = 'YXZ';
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
let STEP_HEIGHT = 0.62;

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
let JUMP_SPEED = 8.2;
let gravityStrength = 24;
let terminalVelocity = 22;
let playerRadius = 0.42;
let cameraCollisionRadius = 0.30;
let cameraEyeHeight = 1.58;
let cameraHeadLocal = new THREE.Vector3(0, 1.58, 0);
let collisionEnabled = true;
let debugPaused = false;
let debugArmsEnabled = true;
const player = { x: 0, y: 0, z: 0, speed: 5.4 };
let characterRoot = null;
let characterModel = null;
let characterMixer = null;
let characterActions = {};
let currentCharacterAction = null;

// First-person viewmodel: reuse the playable soldier's actual rigged arm meshes.
const viewArms = new THREE.Group();
camera.add(viewArms);
viewArms.position.set(0, -0.46, -0.10);
viewArms.visible = false;
let firstPersonArms = null;
let firstPersonArmMixer = null;
let akModelReady = false;
let akAttachedToCharacter = false;
let viewBobTime = 0;

const rifle = new THREE.Group();
// Keep the AK centered in the lower-right sightline, close enough to read clearly.
rifle.position.set(0.20, -0.035, -0.72);
rifle.rotation.set(-0.02, -0.08, -0.02);
viewArms.add(rifle);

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
    else if (axis === 'y') model.rotation.x = -Math.PI / 2;
    // The source AK asset faces backward relative to the camera's -Z view.
    // Turn the aligned model around so its muzzle points forward.
    model.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.frustumCulled = false;
      obj.renderOrder = 30;
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      materials.forEach((mat) => {
        if (!mat) return;
        mat.depthTest = true;
        mat.depthWrite = true;
        mat.needsUpdate = true;
      });
    });
    rifle.clear();
    rifle.add(model);
    model.rotation.y += Math.PI;
    model.position.x += 0.02;
    model.position.y -= 0.02;
    model.position.z -= 0.02;
    akModelReady = true;
    // Keep the AK in the camera-mounted first-person viewmodel; do not move it to the hidden full-body rig.
  } catch (error) {
    console.error('Repository AK-47 model failed to load:', error);
  }
}

function createAKGripHands(weaponModel) {
  // Derive hand attachment points from the loaded repository AK geometry.
  // This keeps the gloves aligned if the source model's scale/orientation changes.
  const hands = new THREE.Group();
  hands.name = 'PlayableCharacter_AK_GripHands';
  const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x666348, roughness: 0.94 });
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0x242722, roughness: 0.86 });
  const seamMat = new THREE.MeshStandardMaterial({ color: 0x44483b, roughness: 0.9 });

  const sphere = (parent, position, scale, material, segments = 10) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, segments, Math.max(6, segments - 2)), material);
    mesh.position.set(...position);
    mesh.scale.set(...scale);
    mesh.frustumCulled = false;
    mesh.renderOrder = 32;
    parent.add(mesh);
    return mesh;
  };
  const link = (parent, a, b, radius, material, radial = 8) => {
    const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
    const delta = end.clone().sub(start);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.88, radius, delta.length(), radial), material);
    mesh.position.copy(start).add(end).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
    mesh.frustumCulled = false;
    mesh.renderOrder = 33;
    parent.add(mesh);
    return mesh;
  };
  const makeHand = (side, wrist, palm, grip, fingerSpread = 1) => {
    const group = new THREE.Group();
    group.name = side + '_AK_Glove';
    // Sleeve tapers into a reinforced glove cuff.
    link(group, wrist, palm, 0.075, sleeveMat, 10);
    sphere(group, [wrist[0], wrist[1], wrist[2]], [0.085, 0.09, 0.095], seamMat);
    sphere(group, palm, [0.082, 0.052, 0.105], gloveMat, 12);
    // Four curled fingers reach around the weapon; the thumb crosses the grip.
    const px = palm[0], py = palm[1], pz = palm[2];
    for (let i = 0; i < 4; i++) {
      const x = px + (i - 1.5) * 0.034 * fingerSpread;
      const start = [x, py - 0.012, pz - 0.035];
      const bend = [x + 0.012, py - 0.040, pz - 0.012];
      const end = [x + 0.008, py - 0.046, pz + 0.035];
      link(group, start, bend, 0.014, gloveMat, 7);
      sphere(group, bend, [0.015, 0.015, 0.016], gloveMat, 7);
      link(group, bend, end, 0.012, gloveMat, 7);
    }
    link(group,
      [px + side * 0.065, py + 0.012, pz - 0.015],
      [px + side * 0.035, py - 0.025, pz + 0.055],
      0.018, gloveMat, 7);
    group.userData.gripPoint = grip;
    hands.add(group);
  };

  weaponModel.updateMatrixWorld(true);
  const weaponBounds = new THREE.Box3().setFromObject(weaponModel);
  const weaponSize = weaponBounds.getSize(new THREE.Vector3());
  const weaponCenter = weaponBounds.getCenter(new THREE.Vector3());
  const lowerY = weaponBounds.min.y + weaponSize.y * 0.19;
  const supportZ = weaponBounds.min.z + weaponSize.z * 0.39;
  const firingZ = weaponBounds.max.z - weaponSize.z * 0.23;
  const side = Math.max(weaponSize.x * 0.22, 0.075);
  // Support hand grips the forward handguard; firing hand grips the rear pistol-grip area.
  // Both palms are placed against the measured weapon bounds, not guessed camera coordinates.
  makeHand(-1, [-side * 2.3, lowerY - 0.20, supportZ + 0.31], [-side, lowerY, supportZ], [-side, lowerY, supportZ], -1);
  makeHand(1, [side * 2.3, lowerY - 0.20, firingZ + 0.28], [side, lowerY, firingZ], [side, lowerY, firingZ], 1);
  hands.traverse(obj => {
    if (obj.isMesh && obj.material) {
      obj.material.depthTest = false;
      obj.material.depthWrite = false;
    }
  });
  rifle.add(hands);
}

function attachAKToCharacter() {
  if (!akModelReady || !characterModel || akAttachedToCharacter) return;
  let rightHand = null;
  characterModel.traverse((obj) => {
    if (!rightHand && obj.isBone && /^(hand|wrist)[ _.-]?r(ight)?$/i.test(obj.name)) rightHand = obj;
  });
  if (!rightHand) rightHand = characterModel.getObjectByName('Hand_R');
  if (!rightHand) {
    console.warn('AK attachment skipped: the desert soldier has no right-hand bone.');
    return;
  }
  // Reuse the exact loaded AK asset and transfer it from the hidden first-person
  // viewmodel to the soldier's hand. Local grip offsets can be tuned in debug.
  viewArms.remove(rifle);
  rightHand.add(rifle);
  rifle.position.set(0.015, 0.015, 0.025);
  rifle.rotation.set(0, Math.PI / 2, 0);
  rifle.scale.setScalar(1);
  rifle.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.frustumCulled = false;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    mats.forEach((mat) => {
      if (!mat) return;
      mat.depthTest = true;
      mat.depthWrite = true;
      mat.needsUpdate = true;
    });
  });
  akAttachedToCharacter = true;
}

loadAKViewModel();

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

    // Clone the same playable character rig so its skinned arm meshes keep
    // their original bones and weights. Hide every body part except arms/hands.
    firstPersonArms = cloneSkinnedModel(characterModel);
    const armPartPattern = /(arm|forearm|hand|wrist|glove|sleeve|bicep)/i;
    let visibleArmParts = 0;
    firstPersonArms.traverse((obj) => {
      if (!obj.isMesh && !obj.isSkinnedMesh) return;
      const label = [obj.name, obj.parent?.name, ...(Array.isArray(obj.material) ? obj.material : [obj.material]).map(m => m?.name || '')].join(' ');
      let isArmPart = armPartPattern.test(label);

      // The repository's desert-soldier GLB stores the whole body in one
      // skinned mesh. In that case, extract only triangles weighted to the
      // character's actual upper-arm, forearm, and hand bones.
      if (!isArmPart && obj.isSkinnedMesh && obj.geometry?.attributes?.skinIndex && obj.geometry?.attributes?.skinWeight) {
        const bones = obj.skeleton?.bones || [];
        const armBoneIndices = new Set();
        bones.forEach((bone, index) => {
          if (/(upperarm|lowerarm|forearm|hand|wrist)/i.test(bone.name || '')) armBoneIndices.add(index);
        });
        const skinIndex = obj.geometry.attributes.skinIndex;
        const skinWeight = obj.geometry.attributes.skinWeight;
        const sourceIndex = obj.geometry.index;
        const vertexCount = obj.geometry.attributes.position?.count || 0;
        const indexCount = sourceIndex ? sourceIndex.count : vertexCount;
        const kept = [];
        const componentAt = (attribute, vertex, slot) => (
          slot === 0 ? attribute.getX(vertex)
            : slot === 1 ? attribute.getY(vertex)
              : slot === 2 ? attribute.getZ(vertex) : attribute.getW(vertex)
        );
        const armWeightAt = (vertex) => {
          let weight = 0;
          for (let slot = 0; slot < 4; slot++) {
            if (armBoneIndices.has(componentAt(skinIndex, vertex, slot))) {
              weight += componentAt(skinWeight, vertex, slot);
            }
          }
          return weight;
        };
        for (let i = 0; i + 2 < indexCount; i += 3) {
          const ia = sourceIndex ? sourceIndex.getX(i) : i;
          const ib = sourceIndex ? sourceIndex.getX(i + 1) : i + 1;
          const ic = sourceIndex ? sourceIndex.getX(i + 2) : i + 2;
          const averageArmWeight = (armWeightAt(ia) + armWeightAt(ib) + armWeightAt(ic)) / 3;
          if (averageArmWeight >= 0.30) kept.push(ia, ib, ic);
        }
        if (kept.length) {
          const armGeometry = obj.geometry.clone();
          armGeometry.setIndex(new THREE.BufferAttribute(new Uint32Array(kept), 1));
          armGeometry.boundingBox = null;
          armGeometry.boundingSphere = null;
          armGeometry.computeBoundingBox();
          armGeometry.computeBoundingSphere();
          obj.geometry = armGeometry;
          isArmPart = true;
        }
      }

      obj.visible = isArmPart;
      if (isArmPart) {
        visibleArmParts++;
        obj.frustumCulled = false;
        obj.castShadow = false;
        obj.renderOrder = 20;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach(m => { if (m) { m.depthTest = false; m.depthWrite = false; m.needsUpdate = true; } });
      }
    });
    if (visibleArmParts > 0) {
      // Fit the extracted soldier arms into camera-local space so their
      // hands sit around the independently loaded AK instead of at body scale.
      firstPersonArms.rotation.y = Math.PI;
      firstPersonArms.updateMatrixWorld(true);
      const armBounds = new THREE.Box3();
      firstPersonArms.traverse((obj) => {
        if ((obj.isMesh || obj.isSkinnedMesh) && obj.visible) {
          armBounds.expandByObject(obj, true);
        }
      });
      const armSize = armBounds.getSize(new THREE.Vector3());
      const fitScale = armSize.x > 0.001 ? 0.88 / armSize.x : 1;
      firstPersonArms.scale.multiplyScalar(fitScale);
      firstPersonArms.updateMatrixWorld(true);
      const fittedBounds = new THREE.Box3().setFromObject(firstPersonArms);
      const fittedCenter = fittedBounds.getCenter(new THREE.Vector3());
      firstPersonArms.position.set(
        -fittedCenter.x,
        -0.28 - fittedBounds.max.y,
        -0.76 - fittedCenter.z
      );
      firstPersonArms.updateMatrixWorld(true);
      // Render the actual playable-character arm and hand meshes in the first-person view.
      // The clone preserves the source GLB's skinned geometry and bone weights.
      firstPersonArms.visible = true;
      viewArms.add(firstPersonArms);
      firstPersonArmMixer = new THREE.AnimationMixer(firstPersonArms);
    } else {
      // Some soldier GLBs combine the entire body into one unnamed mesh.
      // Use a guaranteed camera-mounted first-person arm model in that case.
      console.warn('Soldier GLB has no separately named arm meshes; using fallback first-person arms.');
      const fallbackArms = new THREE.Group();
      const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x596044, roughness: 0.92 });
      const gloveMat = new THREE.MeshStandardMaterial({ color: 0x252a25, roughness: 0.88 });
      const makeLimb = (start, end, radius, material, radialSegments = 8) => {
        const from = new THREE.Vector3(...start);
        const to = new THREE.Vector3(...end);
        const direction = new THREE.Vector3().subVectors(to, from);
        const mesh = new THREE.Mesh(
          new THREE.CylinderGeometry(radius * 0.82, radius, direction.length(), radialSegments),
          material
        );
        mesh.position.copy(from).add(to).multiplyScalar(0.5);
        mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
        mesh.frustumCulled = false;
        mesh.renderOrder = 25;
        fallbackArms.add(mesh);
      };
      // Camera-local coordinates: two sleeves extend inward toward the rifle grip.
      makeLimb([-0.43, 0.18, -0.48], [-0.20, -0.16, -0.83], 0.105, sleeveMat);
      makeLimb([0.43, 0.18, -0.48], [0.24, -0.13, -0.80], 0.105, sleeveMat);
      makeLimb([-0.20, -0.16, -0.83], [-0.15, -0.22, -0.91], 0.075, gloveMat);
      makeLimb([0.24, -0.13, -0.80], [0.19, -0.20, -0.91], 0.075, gloveMat);
      // If the character asset has no separable arm meshes, keep the fallback
      // hidden rather than substituting arms that do not match the playable model.
      fallbackArms.visible = false;
    }
    // Use the playable character's own sleeves, hands, and gloves in first person.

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
    // Locate the actual head geometry on the playable character and put the
    // camera at its center, rather than using a guessed height above the feet.
    characterRoot.updateMatrixWorld(true);
    const headBounds = new THREE.Box3();
    let hasHeadGeometry = false;
    characterModel.traverse((obj) => {
      if (!obj.isMesh && !obj.isSkinnedMesh) return;
      if (/(head|helmet|face)/i.test([obj.name, obj.parent?.name].join(' '))) {
        headBounds.expandByObject(obj);
        hasHeadGeometry = true;
      }
    });
    if (hasHeadGeometry && !headBounds.isEmpty()) {
      // Center the camera on the detected head volume, with a slight eye-line bias.
      cameraHeadLocal.copy(characterRoot.worldToLocal(headBounds.getCenter(new THREE.Vector3())));
      cameraHeadLocal.y += 0.035;
    } else {
      // Retain a safe eye-level fallback only if the GLB has no named head.
      cameraHeadLocal.set(0, 1.58, 0);
      console.warn('No named head mesh found; using fallback camera position.');
    }
    // Third-person presentation: keep the complete soldier visible and animated.
    // The camera remains a scene child and follows behind the character.
    characterModel.visible = true;
    characterRoot.visible = true;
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
      idle: choose([/rifle idle/i, /weapon idle/i, /^idle$/i, /idle/i, /standing/i]),
      walk: choose([/^walk$/i, /walk/i]),
      run: choose([/^run$/i, /run/i, /jog/i]),
      jump: choose([/jump/i])
    };
    for (const [name, clip] of Object.entries(definitions)) {
      if (clip) characterActions[name] = characterMixer.clipAction(clip);
    }
    if (firstPersonArmMixer) {
      const armPose = clips.find(clip => /(weapon|rifle|aim|combat|hold)/i.test(clip.name))
        || definitions.idle;
      if (armPose) {
        const armAction = firstPersonArmMixer.clipAction(armPose);
        armAction.reset();
        armAction.play();
      }
    }
    // The full soldier rig receives locomotion/action animation while the camera stays first-person.
    // The AK remains parented to viewArms so it is never hidden with the body mesh.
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
  if (!collisionEnabled) return true;
  if (Math.abs(x) > worldHalf || Math.abs(z) > worldHalf) return false;
  const len = Math.hypot(dx, dz);
  if (len < 0.0001) return true;

  // Reject destinations whose player capsule overlaps nearby wall/box faces.
  // This occupancy test also catches the case where movement starts inside a
  // box: a forward-only sweep can otherwise point away from the nearest face.
  const feetY = player.y;
  const radius = playerRadius;
  const heights = [0.20, 0.86, 1.55];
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
    ceilingRay.far = 1.82;
    const hits = ceilingRay.intersectObjects(mapMeshes, false);
    if (hits.length && hits[0].distance < 1.82) return false;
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
  if (!collisionEnabled) return new THREE.Vector3(x, y, z);
  const position = new THREE.Vector3(x, y, z);
  const radius = cameraCollisionRadius;
  const directions = [
    new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1),
    new THREE.Vector3(0.707, 0, 0.707), new THREE.Vector3(-0.707, 0, 0.707),
    new THREE.Vector3(0.707, 0, -0.707), new THREE.Vector3(-0.707, 0, -0.707),
    new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(0.5, 0.707, 0.5), new THREE.Vector3(-0.5, 0.707, 0.5),
    new THREE.Vector3(0.5, 0.707, -0.5), new THREE.Vector3(-0.5, 0.707, -0.5),
    new THREE.Vector3(0.5, -0.707, 0.5), new THREE.Vector3(-0.5, -0.707, 0.5),
    new THREE.Vector3(0.5, -0.707, -0.5), new THREE.Vector3(-0.5, -0.707, -0.5)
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
  if (!active || !mapReady || debugPaused) return;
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
    verticalVelocity = Math.max(-terminalVelocity, verticalVelocity - gravityStrength * dt);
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
    // The character root is the single source of truth for player position
    // and heading. The camera is parented to this root, so it cannot drift
    // away from the playable character during movement, jumping, or turning.
    characterRoot.position.set(player.x, player.y, player.z);
    characterRoot.rotation.y = yaw + Math.PI;
    characterRoot.visible = true;
    characterRoot.updateMatrixWorld(true);
  }
  if (characterMixer) characterMixer.update(dt);
  if (firstPersonArmMixer) firstPersonArmMixer.update(dt);
  const moving = Math.hypot(sx, sy) > 0.12;
  // CS2-style first-person presentation: compact lower-right weapon,
  // restrained movement bob, and subtle counter-sway.
  viewBobTime += dt * (moving ? 8.2 : 2.1);
  const bobAmount = moving ? Math.abs(Math.sin(viewBobTime)) * 0.014 : Math.sin(viewBobTime) * 0.002;
  viewArms.position.x = Math.sin(viewBobTime * 0.5) * (moving ? 0.009 : 0.002);
  viewArms.position.y = -0.46 + bobAmount;
  viewArms.rotation.z = Math.sin(viewBobTime * 0.5) * (moving ? 0.012 : 0.003);
  viewArms.rotation.x = -pitch * 0.018;
  const nextAnimation = verticalVelocity > 0.8 && characterActions.jump ? 'jump' : (moving ? (Math.hypot(sx, sy) > 0.78 ? 'run' : 'walk') : 'idle');
  setCharacterAnimation(characterActions[nextAnimation] ? nextAnimation : (characterActions.idle ? 'idle' : nextAnimation));
  // First-person eye-level camera; yaw and pitch remain driven by touch-look.
  const viewDirection = new THREE.Vector3(
    -Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    -Math.cos(yaw) * Math.cos(pitch)
  );
  const headEye = characterRoot
    ? characterRoot.localToWorld(cameraHeadLocal.clone().add(new THREE.Vector3(0, cameraEyeHeight - 1.58, 0)))
    : new THREE.Vector3(player.x, player.y + cameraEyeHeight, player.z);
  const eye = getWallSafeCameraPosition(headEye.x, headEye.y, headEye.z);
  // Convert the collision-corrected world eye position into character-local
  // space because camera is attached to the playable character root.
  // Third-person chase camera: keep the complete soldier in view.
  // The camera sits behind the character and orbits with the touch-look heading.
  const cameraTarget = headEye.clone().add(viewDirection.clone().multiplyScalar(0.85));
  const horizontalForward = new THREE.Vector3(viewDirection.x, 0, viewDirection.z).normalize();
  const cameraDistance = 4.4;
  const cameraHeight = 2.05 + Math.sin(pitch) * 1.1;
  const desiredCamera = new THREE.Vector3(
    headEye.x - horizontalForward.x * cameraDistance,
    headEye.y + cameraHeight,
    headEye.z - horizontalForward.z * cameraDistance
  );
  const safeCamera = getWallSafeCameraPosition(desiredCamera.x, desiredCamera.y, desiredCamera.z);
  camera.position.copy(safeCamera);
  camera.lookAt(cameraTarget);
  // The AK and first-person arms are replaced by the full animated soldier view.
  viewArms.visible = false;
  document.querySelector('#coords').textContent = Math.round(player.x) + ', ' + Math.round(player.z);
}

loadPlayableCharacter();

function createDebugMenu(){
const trigger=document.createElement('button');trigger.id='debug-toggle';trigger.type='button';trigger.textContent='DEBUG';document.body.appendChild(trigger);
const panel=document.createElement('section');panel.id='debug-panel';panel.className='hidden';panel.innerHTML="<header class='debug-header'><div><b>GAME DEBUG</b><small>LIVE SETTINGS</small></div><button id='debug-close' type='button'>×</button></header><div class='debug-actions'><button id='debug-pause' type='button'>PAUSE GAME</button><button id='debug-resume' type='button'>RESUME</button></div><details open><summary>PLAYER & MOVEMENT</summary><label>Move speed <output data-out='speed'></output><input data-key='speed' type='range' min='1' max='16' step='.1'></label><label>Jump strength <output data-out='jump'></output><input data-key='jump' type='range' min='0' max='18' step='.1'></label><label>Gravity <output data-out='gravity'></output><input data-key='gravity' type='range' min='2' max='45' step='.5'></label><label>Terminal fall speed <output data-out='terminal'></output><input data-key='terminal' type='range' min='5' max='45' step='.5'></label><label>Step height <output data-out='step'></output><input data-key='step' type='range' min='.1' max='1.5' step='.01'></label></details><details open><summary>COLLISION</summary><label class='debug-check'>Player collision <input data-key='collision' type='checkbox' checked></label><label>Player radius <output data-out='playerRadius'></output><input data-key='playerRadius' type='range' min='.15' max='.8' step='.01'></label><label>Camera collision <output data-out='cameraRadius'></output><input data-key='cameraRadius' type='range' min='.05' max='.6' step='.01'></label></details><details open><summary>CAMERA</summary><label>Field of view <output data-out='fov'></output><input data-key='fov' type='range' min='45' max='110' step='1'></label><label>Eye height <output data-out='eye'></output><input data-key='eye' type='range' min='1.1' max='2' step='.01'></label><label class='debug-check'>Show crosshair <input data-key='crosshair' type='checkbox' checked></label></details><details open><summary>AK / VIEWMODEL</summary><label>Gun left / right <output data-out='gunX'></output><input data-key='gunX' type='range' min='-.8' max='.8' step='.01'></label><label>Gun up / down <output data-out='gunY'></output><input data-key='gunY' type='range' min='-.6' max='.6' step='.01'></label><label>Gun near / far <output data-out='gunZ'></output><input data-key='gunZ' type='range' min='-1.5' max='-.2' step='.01'></label><label>Gun pitch <output data-out='gunPitch'></output><input data-key='gunPitch' type='range' min='-1.5' max='1.5' step='.01'></label><label>Gun yaw <output data-out='gunYaw'></output><input data-key='gunYaw' type='range' min='-3.14' max='3.14' step='.01'></label><label>Gun roll <output data-out='gunRoll'></output><input data-key='gunRoll' type='range' min='-1.5' max='1.5' step='.01'></label><label>Arm height <output data-out='armsY'></output><input data-key='armsY' type='range' min='-.9' max='-.1' step='.01'></label></details><details><summary>WORLD & GRAPHICS</summary><label>Fog near <output data-out='fogNear'></output><input data-key='fogNear' type='range' min='10' max='250' step='1'></label><label>Fog far <output data-out='fogFar'></output><input data-key='fogFar' type='range' min='50' max='500' step='1'></label><label>Sun intensity <output data-out='sun'></output><input data-key='sun' type='range' min='0' max='5' step='.1'></label><label class='debug-check'>Show player body <input data-key='body' type='checkbox' checked></label><label class='debug-check'>Show first-person arms <input data-key='arms' type='checkbox' checked></label></details><footer><button id='debug-reset' type='button'>RESET DEFAULTS</button></footer>";document.body.appendChild(panel);
const defaults={speed:5.4,jump:8.2,gravity:24,terminal:22,step:.62,collision:true,playerRadius:.42,cameraRadius:.30,fov:74,eye:1.58,crosshair:true,gunX:.20,gunY:-.035,gunZ:-.72,gunPitch:-.02,gunYaw:-.08,gunRoll:-.02,armsY:-.46,fogNear:95,fogFar:260,sun:2.2,body:false,arms:true};const controls={};
const apply=(k,v)=>{switch(k){case'speed':player.speed=v;break;case'jump':JUMP_SPEED=v;break;case'gravity':gravityStrength=v;break;case'terminal':terminalVelocity=v;break;case'step':STEP_HEIGHT=v;break;case'collision':collisionEnabled=v;break;case'playerRadius':playerRadius=v;break;case'cameraRadius':cameraCollisionRadius=v;break;case'fov':camera.fov=v;camera.updateProjectionMatrix();break;case'eye':cameraEyeHeight=v;break;case'crosshair':document.querySelector('#crosshair').style.display=v?'block':'none';break;case'gunX':rifle.position.x=v;break;case'gunY':rifle.position.y=v;break;case'gunZ':rifle.position.z=v;break;case'gunPitch':rifle.rotation.x=v;break;case'gunYaw':rifle.rotation.y=v;break;case'gunRoll':rifle.rotation.z=v;break;case'armsY':viewArms.position.y=v;break;case'fogNear':scene.fog.near=v;break;case'fogFar':scene.fog.far=Math.max(v,scene.fog.near+1);break;case'sun':sun.intensity=v;break;case'body':if(characterModel)characterModel.visible=v;break;case'arms':debugArmsEnabled=v;viewArms.visible=v&&active;break;}};
const fmt=v=>typeof v==='number'?(Math.abs(v)<1?v.toFixed(2):v.toFixed(1)):'';
Object.entries(defaults).forEach(([k,v])=>{const el=panel.querySelector('[data-key="'+k+'"]');if(!el)return;controls[k]=el;if(el.type==='checkbox')el.checked=v;else el.value=v;const out=panel.querySelector('[data-out="'+k+'"]');if(out)out.textContent=fmt(v);el.addEventListener('input',()=>{const n=el.type==='checkbox'?el.checked:Number(el.value);apply(k,n);if(out)out.textContent=fmt(n);});});
const reset=()=>Object.entries(defaults).forEach(([k,v])=>{const el=controls[k];if(!el)return;if(el.type==='checkbox')el.checked=v;else el.value=v;const out=panel.querySelector('[data-out="'+k+'"]');if(out)out.textContent=fmt(v);apply(k,v);});
trigger.addEventListener('click',()=>panel.classList.toggle('hidden'));panel.querySelector('#debug-close').addEventListener('click',()=>panel.classList.add('hidden'));panel.querySelector('#debug-pause').addEventListener('click',()=>debugPaused=true);panel.querySelector('#debug-resume').addEventListener('click',()=>debugPaused=false);panel.querySelector('#debug-reset').addEventListener('click',reset);}
createDebugMenu();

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
