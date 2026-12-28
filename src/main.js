import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import akModelUrl from '../rifle__ak-47_ver.2_weapon_model_cs2.glb?url';
import soldierModelUrl from '../heavy__cs2_agent_model_ct.glb?url';
import locomotionUrl from '../a1-locomotion.glb?url';
import idlesUrl from '../a2-idles.glb?url';
import jumpsUrl from '../a4-jumps-climbing.glb?url';
import actionsUrl from '../a6-actions.glb?url';
import combatUrl from '../a8-weapon-combat.glb?url';
import './style.css';

const root = document.querySelector('#game');
const scene = new THREE.Scene();
// A soft woodland sky and atmospheric green haze keep the forest readable on mobile.
scene.background = new THREE.Color(0x91b8c5);
const forestSun = new THREE.Vector3(-0.42, 0.82, 0.28).normalize();
// Blend distant tree lines into the woodland horizon.
scene.fog = new THREE.Fog(0x91ad91, 112, 178);
const camera = new THREE.PerspectiveCamera(80, innerWidth / innerHeight, 0.08, 120);
camera.rotation.order = 'YXZ';
camera.layers.set(0);
scene.add(camera);
// Dedicated FPS viewmodel camera shares the exact eye pose but has its own projection and clipping range.
const viewmodelCamera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.01, 8);
viewmodelCamera.layers.set(1);
camera.add(viewmodelCamera);
const setViewmodelLayer = (object) => object.traverse((node) => node.layers.set(1));
// Three.js r160 requires WebGL 2. Fail visibly instead of leaving a blank
// canvas on older browsers or devices whose graphics driver cannot initialize.
let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    antialias: false,
    alpha: false,
    powerPreference: 'high-performance',
    failIfMajorPerformanceCaveat: false
  });
} catch (error) {
  console.error('forest graphics initialization failed. This browser needs WebGL 2.', error);
  root.innerHTML = '<div role="alert" style="position:fixed;inset:0;display:grid;place-content:center;gap:12px;padding:28px;background:#172b3a;color:#fff;text-align:center;font:600 16px system-ui"><strong>GRAPHICS NOT SUPPORTED</strong><span style="font-size:13px;line-height:1.5;font-weight:400">This game requires a browser with WebGL 2 enabled. Update Chrome and your device software, then reopen the game.</span></div>';
  throw error;
}
const getSafePixelRatio = () => Math.min(window.devicePixelRatio || 1, 1.0);
renderer.setPixelRatio(Math.min(getSafePixelRatio(), 1.0));
renderer.setSize(Math.max(1, window.innerWidth), Math.max(1, window.innerHeight));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
renderer.shadowMap.enabled = false;
renderer.autoClear = false;
root.appendChild(renderer.domElement);

// Keep the game recoverable when Android/iOS suspends the GPU context.
let wasActiveBeforeContextLoss = false;
renderer.domElement.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  wasActiveBeforeContextLoss = active;
  active = false;
  finishLoading('GRAPHICS PAUSED · RESTORING');
});
renderer.domElement.addEventListener('webglcontextrestored', () => {
  renderer.setPixelRatio(getSafePixelRatio());
  renderer.setSize(Math.max(1, window.innerWidth), Math.max(1, window.innerHeight));
  camera.updateProjectionMatrix();
  active = wasActiveBeforeContextLoss && mapReady;
  finishLoading(mapReady ? 'FOREST READY' : 'GROWING FOREST…');
});

const hemisphereLight = new THREE.HemisphereLight(0xf2f5f4, 0x8a6848, 1.85);
// The FPS weapon is rendered on layer 1 by a dedicated viewmodel camera.
// Enable both scene lights on that layer too, otherwise the imported AK is
// rendered with no illumination and appears completely black.
hemisphereLight.layers.enable(1);
scene.add(hemisphereLight);
const sun = new THREE.DirectionalLight(0xffe8ca, 2.35);
sun.position.copy(forestSun).multiplyScalar(120);
sun.layers.enable(1);
scene.add(sun);

const mapRoot = new THREE.Group();
scene.add(mapRoot);
const raycaster = new THREE.Raycaster();
raycaster.far = 2.1;
const downRay = new THREE.Raycaster();
const ceilingRay = new THREE.Raycaster();
const down = new THREE.Vector3(0, -1, 0);
const up = new THREE.Vector3(0, 1, 0);
const normalMatrix = new THREE.Matrix3();
const forward = new THREE.Vector3();
const collisionSide = new THREE.Vector3();
const collisionRadialDirs = Array.from({length: 8}, (_, i) => {
  const angle = i * Math.PI / 4;
  return new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
});
const collisionHeightFractions = [0.12, 0.52, 0.92];
const collisionOffsets = [-1, 0, 1];
// World scale is expressed in metres: forest's longest horizontal span is
// normalized to 78 m, and the soldier is normalized to 1.78 m tall.
const WORLD_MAP_MAX_SPAN = 78;
const PLAYER_HEIGHT_METERS = 1.78;
const PLAYER_RADIUS_METERS = PLAYER_HEIGHT_METERS * 0.236;
const CAMERA_EYE_HEIGHT_METERS = PLAYER_HEIGHT_METERS * 0.905;
const CAMERA_COLLISION_RADIUS_METERS = PLAYER_HEIGHT_METERS * 0.169;
const STEP_HEIGHT_METERS = PLAYER_HEIGHT_METERS * 0.348;
const PLAYER_HEADROOM_METERS = PLAYER_HEIGHT_METERS * 1.023;

let mapReady = false;
let mapFloorY = 0;
let worldHalf = WORLD_MAP_MAX_SPAN * 0.5;
let mapMeshes = [];
let mapBounds = null;
let STEP_HEIGHT = STEP_HEIGHT_METERS;

const loading = document.createElement('div');
loading.id = 'map-loading';
loading.textContent = 'GROWING FOREST…';
document.body.appendChild(loading);

function finishLoading(message) {
  loading.textContent = message;
  if (message === 'FOREST READY') setTimeout(() => loading.classList.add('hidden'), 900);
}

// Build a new 140 m x 140 m woodland arena from lightweight procedural geometry.
// The old Dust II GLB is no longer loaded or used by collision, spawning, or rendering.
const FOREST_HALF_SIZE = 70;
const FOREST_SEGMENTS = 112;
const forestHeight = (x, z) =>
  Math.sin(x * 0.075) * 0.72 +
  Math.cos(z * 0.061) * 0.82 +
  Math.sin((x + z) * 0.038) * 0.68 +
  Math.cos((x - z) * 0.027) * 0.42;

function createForestMap() {
  mapRoot.clear();
  mapMeshes = [];
  const positions = [];
  const colors = [];
  const indices = [];
  const count = FOREST_SEGMENTS + 1;
  for (let iz = 0; iz < count; iz++) {
    const z = -FOREST_HALF_SIZE + (iz / FOREST_SEGMENTS) * FOREST_HALF_SIZE * 2;
    for (let ix = 0; ix < count; ix++) {
      const x = -FOREST_HALF_SIZE + (ix / FOREST_SEGMENTS) * FOREST_HALF_SIZE * 2;
      const y = forestHeight(x, z);
      positions.push(x, y, z);
      const variation = Math.sin(x * 0.31 + z * 0.17) * 0.035 + Math.cos(z * 0.23 - x * 0.11) * 0.025;
      const shade = THREE.MathUtils.clamp(0.82 + variation - Math.max(0, y) * 0.025, 0.68, 0.96);
      colors.push(0.19 * shade, 0.34 * shade, 0.13 * shade);
      if (ix < FOREST_SEGMENTS && iz < FOREST_SEGMENTS) {
        const a = iz * count + ix;
        const b = a + 1;
        const c = a + count;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
  }
  const terrainGeometry = new THREE.BufferGeometry();
  terrainGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  terrainGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  terrainGeometry.setIndex(indices);
  terrainGeometry.computeVertexNormals();
  const terrain = new THREE.Mesh(terrainGeometry, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1, metalness: 0
  }));
  terrain.name = 'ForestTerrain';
  terrain.receiveShadow = true;
  terrain.frustumCulled = false;
  mapRoot.add(terrain);
  mapMeshes.push(terrain);

  // Winding packed-earth trail connects the two clear spawn areas.
  const pathPositions = [];
  const pathIndices = [];
  const pathSteps = 180;
  for (let i = 0; i <= pathSteps; i++) {
    const z = -FOREST_HALF_SIZE + 5 + (i / pathSteps) * (FOREST_HALF_SIZE * 2 - 10);
    const centerX = Math.sin(z * 0.052) * 7.5;
    for (const side of [-1, 1]) {
      const x = centerX + side * 3.1;
      pathPositions.push(x, forestHeight(x, z) + 0.035, z);
    }
    if (i < pathSteps) {
      const a = i * 2;
      pathIndices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const pathGeometry = new THREE.BufferGeometry();
  pathGeometry.setAttribute('position', new THREE.Float32BufferAttribute(pathPositions, 3));
  pathGeometry.setIndex(pathIndices);
  pathGeometry.computeVertexNormals();
  const trail = new THREE.Mesh(pathGeometry, new THREE.MeshStandardMaterial({
    color: 0x806447, roughness: 1, side: THREE.DoubleSide
  }));
  trail.name = 'WindingForestTrail';
  trail.frustumCulled = false;
  mapRoot.add(trail);
  mapMeshes.push(trail);

  let seed = 928374;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x503522, roughness: 1 });
  const canopyMaterials = [
    new THREE.MeshStandardMaterial({ color: 0x244d2c, roughness: 1 }),
    new THREE.MeshStandardMaterial({ color: 0x315d32, roughness: 1 }),
    new THREE.MeshStandardMaterial({ color: 0x3d6838, roughness: 1 })
  ];
  const rockMaterial = new THREE.MeshStandardMaterial({ color: 0x686d60, roughness: 1 });
  const trunkGeometry = new THREE.CylinderGeometry(0.22, 0.38, 1, 7);
  const canopyGeometry = new THREE.ConeGeometry(1, 2.5, 7);
  const rockGeometry = new THREE.DodecahedronGeometry(1, 0);
  const treeCount = 270;
  for (let i = 0; i < treeCount; i++) {
    const x = (random() * 2 - 1) * 65;
    const z = (random() * 2 - 1) * 65;
    const trailX = Math.sin(z * 0.052) * 7.5;
    const nearSpawn = Math.hypot(x + 48, z) < 13 || Math.hypot(x - 48, z) < 13;
    if (Math.abs(x - trailX) < 6.2 || nearSpawn) continue;
    const groundY = forestHeight(x, z);
    const height = 4.8 + random() * 3.8;
    const tree = new THREE.Group();
    tree.position.set(x, groundY, z);
    tree.rotation.y = random() * Math.PI * 2;
    const trunk = new THREE.Mesh(trunkGeometry, trunkMaterial);
    trunk.position.y = height * 0.31;
    trunk.scale.set(0.78 + random() * 0.4, height * 0.58, 0.78 + random() * 0.4);
    trunk.updateMatrix();
    tree.add(trunk);
    mapRoot.add(tree);
    trunk.updateWorldMatrix(true, false);
    mapMeshes.push(trunk);
    const canopy = new THREE.Group();
    canopy.position.set(x, groundY + height * 0.64, z);
    const layers = 2 + Math.floor(random() * 2);
    for (let layer = 0; layer < layers; layer++) {
      const crown = new THREE.Mesh(canopyGeometry, canopyMaterials[Math.floor(random() * canopyMaterials.length)]);
      crown.position.y = layer * 1.05;
      crown.scale.set(1.25 + random() * 0.65, 1.0 + random() * 0.35, 1.25 + random() * 0.65);
      crown.rotation.y = random() * Math.PI;
      canopy.add(crown);
    }
    mapRoot.add(canopy);
  }

  // Scatter low boulders and fallen timber along the forest floor, away from the trail.
  for (let i = 0; i < 72; i++) {
    const x = (random() * 2 - 1) * 63;
    const z = (random() * 2 - 1) * 63;
    const trailX = Math.sin(z * 0.052) * 7.5;
    if (Math.abs(x - trailX) < 5 || Math.hypot(x + 48, z) < 10 || Math.hypot(x - 48, z) < 10) continue;
    const rock = new THREE.Mesh(rockGeometry, rockMaterial);
    const scale = 0.35 + random() * 0.85;
    rock.position.set(x, forestHeight(x, z) + scale * 0.48, z);
    rock.scale.set(scale * (0.8 + random() * 0.8), scale * 0.65, scale * (0.8 + random() * 0.8));
    rock.rotation.set(random() * 0.4, random() * Math.PI, random() * 0.4);
    rock.name = 'ForestRock';
    mapRoot.add(rock);
    mapMeshes.push(rock);
  }

  mapBounds = new THREE.Box3(
    new THREE.Vector3(-FOREST_HALF_SIZE, -5, -FOREST_HALF_SIZE),
    new THREE.Vector3(FOREST_HALF_SIZE, 14, FOREST_HALF_SIZE)
  );
  worldHalf = FOREST_HALF_SIZE;
  camera.far = 190;
  camera.updateProjectionMatrix();
  scene.fog.near = 112;
  scene.fog.far = 178;
  downRay.set(new THREE.Vector3(0, 35, 0), down);
  downRay.far = 100;
  const floorHits = downRay.intersectObjects(mapMeshes, false);
  mapFloorY = floorHits.length ? floorHits[0].point.y : forestHeight(0, 0);
  camera.position.set(-48, mapFloorY + 1.7, 0);
  mapReady = true;
  initializeSpawnZones();
  finishLoading('FOREST READY');
}

// Run after player/camera state declarations are initialized.
queueMicrotask(createForestMap);

let yaw = Math.PI;
let pitch = 0;
let active = false;
let verticalVelocity = 0;
let grounded = false;
let jumpRequested = false;
let JUMP_SPEED = 8.2;
let gravityStrength = 24;
let terminalVelocity = 22;
let lookSensitivity = 0.004;
let pitchSensitivity = 0.003;
let weaponOffsetX = 0.055, weaponOffsetY = -0.045, weaponOffsetZ = -0.13;
let graphicsQuality = 1.35;
let playerRadius = PLAYER_RADIUS_METERS;
let cameraCollisionRadius = CAMERA_COLLISION_RADIUS_METERS;
let cameraEyeHeight = CAMERA_EYE_HEIGHT_METERS;
let collisionEnabled = true;
let debugPaused = false;
const player = { x: 0, y: 0, z: 0, speed: 4.65 };
const playerVelocity = new THREE.Vector3();
const desiredMoveVelocity = new THREE.Vector3();
let moveAcceleration = 18.0;
let airAcceleration = 4.0;
let groundFriction = 15.0;
// Reused math objects keep the mobile frame loop allocation-light.
const moveForward = new THREE.Vector3();
const moveRight = new THREE.Vector3();
const velocityDelta = new THREE.Vector3();
const cameraEyePosition = new THREE.Vector3();
const actionLookupCache = new WeakMap();
let frameDelta = 0.016;
let ceilingProbeTimer = 0;
let cachedCeilingY = Infinity;
let cachedCeilingX = Infinity;
let cachedCeilingZ = Infinity;
let cachedCeilingPlayerY = Infinity;
const weaponViewModel = new THREE.Group();
camera.add(weaponViewModel);
weaponViewModel.visible = true;
let akModelReady = false;
let viewBobTime = 0;
let ammoInMagazine = 30;
const magazineCapacity = 30;
let reserveAmmo = 120;
let lastShotAt = 0;
let reloadRemaining = 0;
let recoilKick = 0;
let muzzleFlashRemaining = 0;
let muzzleFlash = null;
let muzzleLight = null;
let weaponAudioContext = null;
// Grip sockets are calculated from the imported AK's actual transformed bounds,
// rather than guessed screen-space coordinates. Both CT wrists use these sockets.
const rightGripTarget = new THREE.Vector3();
const leftGripTarget = new THREE.Vector3();
let akGripSocketsReady = false;

// Standalone camera-space socket for the AK viewmodel.
const weaponGrip = new THREE.Group();
weaponViewModel.add(weaponGrip);
const rifle = new THREE.Group();
rifle.position.set(0, -0.015, -0.22);
rifle.rotation.set(0, 0, 0);
weaponGrip.add(rifle);

// Camera-space muzzle flash and light are kept separate from the imported GLB
// so the AK asset remains untouched and the effect works with its original materials.
muzzleFlash = new THREE.Group();
const flashCore = new THREE.Mesh(
  new THREE.SphereGeometry(0.075, 8, 6),
  new THREE.MeshBasicMaterial({ color: 0xffe4a1, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false })
);
const flashFlare = new THREE.Mesh(
  new THREE.ConeGeometry(0.085, 0.34, 8),
  new THREE.MeshBasicMaterial({ color: 0xff9b32, transparent: true, opacity: 0.82, depthTest: false, depthWrite: false })
);
flashFlare.rotation.x = -Math.PI / 2;
flashFlare.position.z = -0.14;
muzzleFlash.add(flashCore, flashFlare);
muzzleFlash.position.set(0.015, -0.01, -0.88);
muzzleFlash.visible = false;
muzzleFlash.traverse(node => { if (node.isMesh) node.renderOrder = 40; });
weaponViewModel.add(muzzleFlash);
muzzleLight = new THREE.PointLight(0xffa34d, 0, 2.2, 2);
muzzleLight.position.copy(muzzleFlash.position);
weaponViewModel.add(muzzleLight);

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
    const scale = length > 0 ? 1.00 / length : 1;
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
        // Keep the rifle's real surface depth: disabling depth testing or
        // drawing both sides makes the far wall of the receiver/barrel show
        // through the near wall, so the gun looks hollow.
        mat.depthTest = true;
        mat.depthWrite = true;
        mat.side = THREE.FrontSide;
        mat.transparent = false;
        mat.opacity = 1;
        // Lift the source albedo slightly without replacing its texture maps.
        if (mat.color) mat.color.multiplyScalar(1.12);
        if (mat.emissive) {
          mat.emissive.setRGB(0.025, 0.025, 0.025);
          mat.emissiveIntensity = Math.max(mat.emissiveIntensity || 1, 0.45);
        }
        mat.needsUpdate = true;
      });
    });
    rifle.clear();
    rifle.add(model);
    setViewmodelLayer(model);
    model.rotation.y += Math.PI;
    model.position.x += 0.02;
    model.position.y -= 0.02;
    model.position.z -= 0.02;
    // Derive hand sockets from the AK after all source-axis corrections and
    // the rifle's camera-space offset have been applied. The muzzle points -Z:
    // the trigger hand belongs toward the stock (+Z), support hand toward the
    // foregrip (-Z). This keeps the wrists attached if the GLB origin changes.
    weaponViewModel.updateWorldMatrix(true, true);
    // Box3.setFromObject() reads the undeformed source position buffer for a
    // SkinnedMesh. That is not the visible AK shape after its weapon bones and
    // inverse-bind matrices are applied, so sample the actual skinned vertices
    // once at load time and measure them in weaponViewModel-local coordinates.
    const akLocalBounds = new THREE.Box3().makeEmpty();
    const akSampleVertex = new THREE.Vector3();
    let akSkinnedVertexCount = 0;
    model.traverse((node) => {
      if (!node.isSkinnedMesh || !node.skeleton || !node.getVertexPosition) return;
      node.skeleton.update();
      node.updateWorldMatrix(true, false);
      const position = node.geometry.getAttribute('position');
      for (let vertexIndex = 0; vertexIndex < position.count; vertexIndex++) {
        node.getVertexPosition(vertexIndex, akSampleVertex);
        node.localToWorld(akSampleVertex);
        weaponViewModel.worldToLocal(akSampleVertex);
        akLocalBounds.expandByPoint(akSampleVertex);
        akSkinnedVertexCount++;
      }
    });
    if (!akSkinnedVertexCount || akLocalBounds.isEmpty()) {
      throw new Error('AK skinned geometry did not produce measurable vertices.');
    }
    const akSize = akLocalBounds.getSize(new THREE.Vector3());
    const akCenter = akLocalBounds.getCenter(new THREE.Vector3());
    console.info('AK skinned geometry measured for grip alignment:', {
      vertices: akSkinnedVertexCount,
      size: akSize.toArray(),
      center: akCenter.toArray()
    });
    // The AK GLB's weapon_hand_r_3 is the weapon's root/attachment bone,
    // not a calibrated palm socket: its bind transform sits outside the
    // visible receiver bounds. Do not use it as a hand target. Both palms are
    // placed against the actual transformed weapon mesh bounds instead.
    // The source mesh is longest on Z; after the 180-degree facing correction,
    // +Z is the stock/pistol-grip side and -Z is the forward handguard side.
    rightGripTarget.set(
      akCenter.x + akSize.x * 0.10,
      akLocalBounds.min.y + akSize.y * 0.30,
      akLocalBounds.max.z - akSize.z * 0.25
    );
    leftGripTarget.set(
      akCenter.x - akSize.x * 0.08,
      akLocalBounds.min.y + akSize.y * 0.34,
      akLocalBounds.min.z + akSize.z * 0.38
    );
    const gripSeparation = rightGripTarget.distanceTo(leftGripTarget);
    akGripSocketsReady = akSize.z > 0.2
      && akSize.z > akSize.x * 1.8
      && akSize.z > akSize.y * 1.8
      && gripSeparation >= 0.18
      && gripSeparation <= 0.62;
    if (!akGripSocketsReady) {
      // A malformed axis/origin must not make IK pull both arms across the view.
      rightGripTarget.set(0.015, -0.025, -0.205);
      leftGripTarget.set(-0.105, -0.075, -0.425);
      console.warn('AK grip validation failed; using safe camera-space sockets.', {
        dimensions: akSize.toArray(), gripSeparation
      });
    } else {
      console.info('AK/CT geometry compatibility verified: both palm targets are derived from the visible AK stock/pistol-grip and forward handguard bounds.', {
        dimensions: akSize.toArray(),
        gripSeparation,
        right: rightGripTarget.toArray(),
        left: leftGripTarget.toArray()
      });
    }
    akModelReady = true;
    // Keep the AK child socket at the animated hand anchor; a second fixed offset
    // here would move the rifle away from the wrist after its model finishes loading.
    weaponGrip.position.set(0, 0, 0);
  } catch (error) {
    console.error('Repository AK-47 model failed to load:', error);
  }
}


loadAKViewModel();

function updateAmmoHud() {
  const hud = document.querySelector('#ammo');
  if (hud) hud.textContent = reloadRemaining > 0 ? 'RELOADING…' : String(ammoInMagazine).padStart(2, '0') + ' / ' + String(reserveAmmo).padStart(3, '0');
}

function playWeaponSound(reload = false) {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    weaponAudioContext ||= new AudioContextClass();
    if (weaponAudioContext.state === 'suspended') weaponAudioContext.resume();
    const ctx = weaponAudioContext;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(reload ? 950 : 1800, now);
    osc.type = reload ? 'triangle' : 'sawtooth';
    osc.frequency.setValueAtTime(reload ? 190 : 95, now);
    osc.frequency.exponentialRampToValueAtTime(reload ? 75 : 42, now + (reload ? 0.16 : 0.085));
    gain.gain.setValueAtTime(reload ? 0.055 : 0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (reload ? 0.19 : 0.11));
    osc.connect(filter).connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + (reload ? 0.2 : 0.12));
  } catch (error) {
    console.warn('Weapon audio unavailable:', error);
  }
}

function reloadAK() {
  if (!active || reloadRemaining > 0 || ammoInMagazine === magazineCapacity || reserveAmmo <= 0) return;
  reloadRemaining = 1.45;
  playWeaponSound(true);
  updateAmmoHud();
}

function fireAK() {
  if (!active || !akModelReady || reloadRemaining > 0) return;
  const now = performance.now();
  if (now - lastShotAt < 105) return;
  if (ammoInMagazine <= 0) { reloadAK(); return; }
  lastShotAt = now;
  ammoInMagazine--;
  recoilKick = Math.min(0.13, recoilKick + 0.075);
  muzzleFlashRemaining = 0.055;
  muzzleFlash.visible = true;
  muzzleLight.intensity = 2.8;
  playWeaponSound(false);
  updateAmmoHud();
}

updateAmmoHud();

// CS2 Counter-Terrorist playable rig. The source CT has a detailed tactical
// uniform, gloves and finger joints. Retarget the shared animation packs onto
// the CT skeleton while preserving its authored materials and proportions.
let firstPersonArms = null;
let firstPersonArmsMixer = null;
let firstPersonArmsActions = {};
let firstPersonArmsActiveAction = null;
let firstPersonRightHandBone = null;
let firstPersonRightUpperArmBone = null;
let firstPersonRightForearmBone = null;
let firstPersonLeftUpperArmBone = null;
let firstPersonLeftForearmBone = null;
let firstPersonLeftHandBone = null;
let firstPersonWeaponAttached = false;
const ikWorldQuaternion = new THREE.Quaternion();
const ikParentQuaternion = new THREE.Quaternion();
const ikDeltaQuaternion = new THREE.Quaternion();
const ikDesiredWorldQuaternion = new THREE.Quaternion();
const ikEndPosition = new THREE.Vector3();
const ikJointPosition = new THREE.Vector3();
const ikForearmPosition = new THREE.Vector3();
const ikHandPosition = new THREE.Vector3();
const ikTargetWorld = new THREE.Vector3();
const ikToEnd = new THREE.Vector3();
const ikToTarget = new THREE.Vector3();
let ikReachWarningLogged = false;
let landingActionRemaining = 0;
let firstPersonArmsReady = false;
let firstPersonArmTriangleCount = { left: 0, right: 0 };
const animationFiles = [locomotionUrl, idlesUrl, jumpsUrl, actionsUrl, combatUrl];

function buildFirstPersonArms(sourceScene) {
  const armsRoot = cloneSkinned(sourceScene);
  armsRoot.name = 'FirstPersonSoldierArms';
  armsRoot.traverse((node) => {
    if (!node.isBone) return;
    const n = normalizedBoneName(node.name);
    if (!firstPersonRightHandBone && (n === 'righthand' || n === 'handr' || n === 'rhand' || /right.*hand/.test(n) || /handr$/.test(n) || /hand_r/.test(n))) firstPersonRightHandBone = node;
    if (!firstPersonLeftHandBone && (n === 'lefthand' || n === 'handl' || n === 'lhand' || /left.*hand/.test(n) || /handl$/.test(n) || /hand_l/.test(n))) firstPersonLeftHandBone = node;
    if (!firstPersonRightForearmBone && /(rightforearm|rightlowerarm|armlowerr|rforearm|forearmr)/.test(n)) firstPersonRightForearmBone = node;
    if (!firstPersonRightUpperArmBone && /(rightarm|rightupperarm|armupperr|rupperarm|upperarmr)/.test(n)) firstPersonRightUpperArmBone = node;
    if (!firstPersonLeftForearmBone && /(leftforearm|leftlowerarm|armlowerl|lforearm|forearml)/.test(n)) firstPersonLeftForearmBone = node;
    if (!firstPersonLeftUpperArmBone && /(leftarm|leftupperarm|armupperl|lupperarm|upperarml)/.test(n)) firstPersonLeftUpperArmBone = node;
  });
  // Cover both descriptive Mixamo names and ValveBiped-style CS2 exports.
  // In particular, ValveBiped.Bip01_L_Forearm does not contain "lowerarm".
  const armName = /(arm|shoulder|clavicle|forearm|upperarm|elbow|wrist|hand|finger|thumb|index|middle|ring|pinky|little)/i;
  let keptMeshes = 0;
  let leftArmTriangleCount = 0;
  let rightArmTriangleCount = 0;
  const discardedMeshes = [];
  armsRoot.traverse((node) => {
    if (!node.isMesh) return;
    node.visible = false;
    if (!node.isSkinnedMesh || !node.skeleton) { discardedMeshes.push(node); return; }
    const geometry = node.geometry.clone();
    const skinIndex = geometry.getAttribute('skinIndex');
    const skinWeight = geometry.getAttribute('skinWeight');
    if (!skinIndex || !skinWeight) { discardedMeshes.push(node); return; }
    // Build the arm set from both semantic names and the actual hand
    // hierarchy. Some CS2 exports use ValveBiped bone names that do not
    // contain the plain words "arm" or "hand"; following each hand's
    // ancestors ensures the forearms, gloves and finger joints are retained.
    const armBoneIndices = new Set();
    const leftArmBoneIndices = new Set();
    const rightArmBoneIndices = new Set();
    const boneIndex = new Map(node.skeleton.bones.map((bone, index) => [bone, index]));
    const handBones = [];
    node.skeleton.bones.forEach((bone, index) => {
      const n = normalizedBoneName(bone.name);
      if (armName.test(n)) armBoneIndices.add(index);
      // This CT asset uses names such as arm_upper_l_28 and hand_r_49.
      // Normalize the numeric export suffix before assigning each side.
      if (/(claviclel|armupperl|armlowerl|handl|finger.*l$)/.test(n)) leftArmBoneIndices.add(index);
      if (/(clavicler|armupperr|armlowerr|handr|finger.*r$)/.test(n)) rightArmBoneIndices.add(index);
      if (/(righthand|lefthand|handr$|handl$|rhand$|lhand$|bip01[rl]hand$)/.test(n)) handBones.push(bone);
    });
    for (const hand of handBones) {
      let current = hand;
      while (current && boneIndex.has(current)) {
        const n = normalizedBoneName(current.name);
        if (/(spine|chest|torso|pelvis|hip|root|neck|head)/.test(n)) break;
        armBoneIndices.add(boneIndex.get(current));
        current = current.parent;
      }
      hand.traverse?.((child) => {
        if (child.isBone && boneIndex.has(child)) armBoneIndices.add(boneIndex.get(child));
      });
    }
    if (!armBoneIndices.size) { discardedMeshes.push(node); return; }
    const sourceIndex = geometry.index;
    const indices = sourceIndex
      ? Array.from(sourceIndex.array)
      : Array.from({ length: geometry.getAttribute('position').count }, (_, i) => i);
    const influenceForBones = (vertex, boneSet) => {
      let total = 0;
      for (let slot = 0; slot < 4; slot++) {
        // Three.js r160 BufferAttribute exposes getX/getY/getZ/getW.
        const joint = slot === 0 ? skinIndex.getX(vertex) : slot === 1 ? skinIndex.getY(vertex) : slot === 2 ? skinIndex.getZ(vertex) : skinIndex.getW(vertex);
        const weight = slot === 0 ? skinWeight.getX(vertex) : slot === 1 ? skinWeight.getY(vertex) : slot === 2 ? skinWeight.getZ(vertex) : skinWeight.getW(vertex);
        if (boneSet.has(joint)) total += weight;
      }
      return total;
    };
    const armInfluence = (vertex) => influenceForBones(vertex, armBoneIndices);
    // Preserve the source material assignment while extracting arm triangles.
    // The soldier uses separate materials for cloth, skin and gloves; assigning
    // only material[0] makes the first-person hands visibly lose their textures.
    const sourceGroups = geometry.groups.length
      ? geometry.groups
      : [{ start: 0, count: indices.length, materialIndex: 0 }];
    const armTrianglesByMaterial = new Map();
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const a = armInfluence(indices[i]);
      const b = armInfluence(indices[i + 1]);
      const d = armInfluence(indices[i + 2]);
      const leftWeight = Math.max(
        influenceForBones(indices[i], leftArmBoneIndices),
        influenceForBones(indices[i + 1], leftArmBoneIndices),
        influenceForBones(indices[i + 2], leftArmBoneIndices)
      );
      const rightWeight = Math.max(
        influenceForBones(indices[i], rightArmBoneIndices),
        influenceForBones(indices[i + 1], rightArmBoneIndices),
        influenceForBones(indices[i + 2], rightArmBoneIndices)
      );
      // Track both sides independently. A partial extraction (one sleeve or
      // a few stray weighted polygons) is not a usable first-person viewmodel.
      if (leftWeight > 0.000001) leftArmTriangleCount++;
      if (rightWeight > 0.000001) rightArmTriangleCount++;
      // Keep the full CT sleeve/glove silhouette. On this model many
      // shoulder and forearm vertices blend heavily into torso weights, so
      // the old 0.30 / two-vertex cutoff discarded most of the visible arms.
      // Retain triangles with a meaningful arm influence at any corner.
      // Keep every triangle with any non-zero arm/hand/finger skin weight.
      // The source CT mesh blends glove and sleeve vertices into the torso,
      // so even a small weight is needed to avoid deleting the visible arms.
      if (Math.max(a, b, d) <= 0.000001 || (a + b + d) <= 0.000003) continue;
      const sourceGroup = sourceGroups.find(group => i >= group.start && i < group.start + group.count);
      const materialIndex = sourceGroup?.materialIndex ?? 0;
      if (!armTrianglesByMaterial.has(materialIndex)) armTrianglesByMaterial.set(materialIndex, []);
      armTrianglesByMaterial.get(materialIndex).push(indices[i], indices[i + 1], indices[i + 2]);
    }
    const armOnlyIndices = [];
    const rebuiltGroups = [];
    for (const [materialIndex, triangleIndices] of armTrianglesByMaterial) {
      const start = armOnlyIndices.length;
      armOnlyIndices.push(...triangleIndices);
      rebuiltGroups.push({ start, count: triangleIndices.length, materialIndex });
    }
    if (!armOnlyIndices.length) { discardedMeshes.push(node); return; }
    // Compact the filtered geometry so it contains ONLY vertices referenced
    // by arm/hand/finger triangles. Keeping the original full-body vertex
    // buffers lets SkinnedMesh bounds and GPU skinning still see torso/legs,
    // even when the index buffer contains only arm triangles.
    const remap = new Map();
    const compactSourceIndices = [];
    const compactIndices = armOnlyIndices.map((sourceVertex) => {
      if (!remap.has(sourceVertex)) {
        remap.set(sourceVertex, compactSourceIndices.length);
        compactSourceIndices.push(sourceVertex);
      }
      return remap.get(sourceVertex);
    });
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
      const itemSize = attribute.itemSize;
      // BufferAttribute in Three.js r160 has getX/getY/getZ/getW, not
      // getComponent(). Copy the underlying typed-array values directly so
      // normalized integer attributes (for example packed colors/joints)
      // retain their original byte representation and normalization flag.
      const sourceArray = attribute.isInterleavedBufferAttribute
        ? attribute.data.array
        : attribute.array;
      const sourceStride = attribute.isInterleavedBufferAttribute
        ? attribute.data.stride
        : itemSize;
      const sourceOffset = attribute.isInterleavedBufferAttribute
        ? attribute.offset
        : 0;
      const compactArray = new sourceArray.constructor(compactSourceIndices.length * itemSize);
      for (let i = 0; i < compactSourceIndices.length; i++) {
        const sourceVertex = compactSourceIndices[i];
        const sourceStart = sourceVertex * sourceStride + sourceOffset;
        for (let component = 0; component < itemSize; component++) {
          compactArray[i * itemSize + component] = sourceArray[sourceStart + component];
        }
      }
      geometry.setAttribute(name, new THREE.BufferAttribute(compactArray, itemSize, attribute.normalized));
    }
    geometry.setIndex(compactIndices);
    geometry.clearGroups();
    rebuiltGroups.forEach(group => geometry.addGroup(group.start, group.count, group.materialIndex));
    // Recompute bounds from the compact arm-only position buffer.
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    node.geometry = geometry;
    node.visible = true;
    node.frustumCulled = false;
    node.renderOrder = 24;
    keptMeshes++;
    console.info('First-person CT arm mesh extracted:', node.name, 'triangles:', armOnlyIndices.length / 3);
  });
  // Invisible rejected meshes still affect Box3 bounds in Three.js; remove
  // them so only the retained sleeves/gloves determine first-person framing.
  for (const mesh of discardedMeshes) mesh.parent?.remove(mesh);
  firstPersonArmTriangleCount = { left: leftArmTriangleCount, right: rightArmTriangleCount };
  if (!keptMeshes || leftArmTriangleCount < 8 || rightArmTriangleCount < 8) {
    console.warn('CT first-person extraction rejected: incomplete left/right arm geometry.', firstPersonArmTriangleCount);
    return null;
  }
  const sourceBounds = new THREE.Box3().setFromObject(sourceScene);
  const sourceSize = sourceBounds.getSize(new THREE.Vector3());
  const sourceCenter = sourceBounds.getCenter(new THREE.Vector3());
  const sourceHeight = sourceSize.y || PLAYER_HEIGHT_METERS;
  const armsScale = PLAYER_HEIGHT_METERS / sourceHeight;
  // A first-person viewmodel must fit comfortably inside a narrow phone
  // viewport. The extracted shoulders are wider than the visible forearms,
  // so reduce the rig slightly before framing its actual geometry.
  const viewmodelScale = armsScale * 0.78;
  armsRoot.scale.setScalar(viewmodelScale);
  armsRoot.position.set(0, 0, 0);
  armsRoot.rotation.y = Math.PI;
  armsRoot.updateMatrixWorld(true);
  // Box3.setFromObject() only sees the undeformed source vertex buffer for a
  // SkinnedMesh. Measure the actual posed CT arm vertices after skinning so
  // the camera-space framing follows the real sleeves and gloves, not the
  // original full-body bind-pose bounds.
  const extractedArmBounds = new THREE.Box3().makeEmpty();
  const skinnedArmVertex = new THREE.Vector3();
  armsRoot.traverse((node) => {
    if (!node.isSkinnedMesh || !node.visible || !node.skeleton) return;
    node.skeleton.update();
    const positions = node.geometry.getAttribute('position');
    for (let vertexIndex = 0; vertexIndex < positions.count; vertexIndex++) {
      node.getVertexPosition(vertexIndex, skinnedArmVertex);
      node.localToWorld(skinnedArmVertex);
      armsRoot.worldToLocal(skinnedArmVertex);
      extractedArmBounds.expandByPoint(skinnedArmVertex);
    }
  });
  if (!extractedArmBounds.isEmpty()) {
    const armCenter = extractedArmBounds.getCenter(new THREE.Vector3());
    // Frame the extracted forearms as a compact, centered lower-screen
    // viewmodel. Centering the filtered arm geometry (rather than the full
    // soldier body bounds) prevents the gloves from drifting to the edges.
    armsRoot.position.set(
      -armCenter.x,
      -0.30 - armCenter.y,
      -0.66 - armCenter.z
    );
  }
  armsRoot.visible = true;
  // Leave the group at render order 0 so each mesh can layer independently:
  // sleeves behind the AK, CT gloves/fingers in front of the AK.
  armsRoot.renderOrder = 0;
  armsRoot.traverse((node) => {
    if (node.isSkinnedMesh && node.visible) {
      node.frustumCulled = false;
      const sourceMaterials = Array.isArray(node.material) ? node.material : [node.material];
      const isGloveMesh = sourceMaterials.some((material) => /glove|hand/i.test(material?.name || ''));
      node.renderOrder = isGloveMesh ? 32 : 24;
      node.material = Array.isArray(node.material)
        ? node.material.map((material) => {
            const viewMaterial = material.clone();
            // First-person arms are a camera-space viewmodel, like CS2:
            // Keep real depth ordering against the AK so the imported sleeves
            // sit behind the rifle while the actual hands can wrap the grips.
            viewMaterial.depthTest = true;
            viewMaterial.depthWrite = false;
            viewMaterial.side = THREE.DoubleSide;
            viewMaterial.needsUpdate = true;
            return viewMaterial;
          })
        : node.material.clone();
      if (!Array.isArray(node.material)) {
        node.material.depthTest = true;
        node.material.depthWrite = false;
        node.material.side = THREE.DoubleSide;
        node.material.needsUpdate = true;
      }
    }
  });
  // The extracted rig was framed in camera space. Convert it once to the
  // AK socket's local coordinates, then both follow identical sway/bob/offsets.
  weaponViewModel.position.set(
    THREE.MathUtils.clamp(0.06 + weaponOffsetX, -0.16, 0.24),
    THREE.MathUtils.clamp(-0.24 + weaponOffsetY, -0.52, -0.04),
    THREE.MathUtils.clamp(-0.58 + weaponOffsetZ, -0.95, -0.30)
  );
  armsRoot.position.sub(weaponViewModel.position);
  weaponViewModel.add(armsRoot);
  setViewmodelLayer(armsRoot);
  return armsRoot;
}

function rotateArmJointTowardTarget(joint, hand, targetWorld) {
  joint.updateWorldMatrix(true, false);
  hand.getWorldPosition(ikEndPosition);
  joint.getWorldPosition(ikJointPosition);
  ikToEnd.copy(ikEndPosition).sub(ikJointPosition);
  ikToTarget.copy(targetWorld).sub(ikJointPosition);
  if (ikToEnd.lengthSq() < 1e-7 || ikToTarget.lengthSq() < 1e-7) return;
  ikDeltaQuaternion.setFromUnitVectors(ikToEnd.normalize(), ikToTarget.normalize());
  joint.getWorldQuaternion(ikWorldQuaternion);
  ikDesiredWorldQuaternion.copy(ikDeltaQuaternion).multiply(ikWorldQuaternion);
  if (joint.parent) {
    joint.parent.getWorldQuaternion(ikParentQuaternion).invert();
    joint.quaternion.copy(ikParentQuaternion.multiply(ikDesiredWorldQuaternion));
  } else {
    joint.quaternion.copy(ikDesiredWorldQuaternion);
  }
  joint.updateMatrixWorld(true);
}

function applyHandToWeaponIK(upperArm, forearm, hand, targetLocal) {
  if (!upperArm || !forearm || !hand || !akModelReady) return;
  // Never transform the stored local socket in place. Mutating it here would
  // apply the camera transform again every frame and send the hands flying.
  ikTargetWorld.copy(targetLocal);
  weaponViewModel.localToWorld(ikTargetWorld);
  upperArm.getWorldPosition(ikJointPosition);
  forearm.getWorldPosition(ikForearmPosition);
  hand.getWorldPosition(ikHandPosition);
  const upperLength = ikJointPosition.distanceTo(ikForearmPosition);
  const forearmLength = ikForearmPosition.distanceTo(ikHandPosition);
  const maxReach = Math.max(0.02, upperLength + forearmLength - 0.012);
  const minReach = Math.abs(upperLength - forearmLength) + 0.008;
  ikToTarget.copy(ikTargetWorld).sub(ikJointPosition);
  const requestedReach = ikToTarget.length();
  if (requestedReach < 1e-5 || upperLength < 1e-4 || forearmLength < 1e-4) return;
  // The imported CT arm lengths differ from generic Mixamo proportions.
  // Clamp the wrist target to this specific rig's measured reachable range
  // instead of using a broad fixed 0.78m cutoff that permits overextension.
  const solvedReach = THREE.MathUtils.clamp(requestedReach, minReach, maxReach);
  if (Math.abs(solvedReach - requestedReach) > 0.015) {
    if (!ikReachWarningLogged) {
      console.warn('CT/AK grip target adjusted to the imported CT arm reach:', {
        requested: requestedReach, solved: solvedReach,
        upperArm: upperLength, forearm: forearmLength
      });
      ikReachWarningLogged = true;
    }
    ikTargetWorld.copy(ikJointPosition).addScaledVector(ikToTarget.normalize(), solvedReach);
  }
  for (let pass = 0; pass < 4; pass++) {
    rotateArmJointTowardTarget(forearm, hand, ikTargetWorld);
    rotateArmJointTowardTarget(upperArm, hand, ikTargetWorld);
  }
}

function applyLeftHandWeaponIK() {
  if (!akModelReady) return;
  // Solve the dominant hand onto the AK's stock-side pistol grip, then the
  // support hand onto the foregrip. Targets come from the loaded AK geometry.
  applyHandToWeaponIK(firstPersonRightUpperArmBone, firstPersonRightForearmBone, firstPersonRightHandBone, rightGripTarget);
  applyHandToWeaponIK(firstPersonLeftUpperArmBone, firstPersonLeftForearmBone, firstPersonLeftHandBone, leftGripTarget);
}

function normalizedBoneName(name) {
  return name.replace(/^.*:/, '').replace(/_\d+$/, '').replace(/[._\s-]/g, '').toLowerCase()
    .replace(/^mixamorig/, '').replace(/^armature/, '').replace(/^valvebipedbip01/, '');
}

function canonicalBoneKey(key) {
  const valveBiped = {
    lupperarm: 'armupperl', rupperarm: 'armupperr',
    lforearm: 'armlowerl', rforearm: 'armlowerr',
    lhand: 'handl', rhand: 'handr',
    lshoulder: 'claviclel', rshoulder: 'clavicler'
  };
  if (valveBiped[key]) return valveBiped[key];

  // ValveBiped finger bones are named by digit number (0=thumb,
  // 1=index, 2=middle, 3=ring, 4=pinky), while the animation packs use
  // Mixamo names such as RightHandIndex1. Normalize both skeletons to
  // the same per-phalanx keys so finger curl/pose tracks reach the gloves.
  const finger = key.match(/^([lr])finger([0-4])([0-3]?)$/);
  if (finger) {
    const side = finger[1];
    const digit = ['thumb', 'index', 'middle', 'ring', 'pinky'][Number(finger[2])];
    const segment = finger[3] ? Math.max(0, Number(finger[3]) - 1) : 0;
    return 'finger' + digit + segment + side;
  }
  return key;
}

function mixamoToCs2BoneKey(key) {
  const simple = {
    hips: 'pelvis',
    spine: 'spine0',
    spine1: 'spine1',
    spine2: 'spine2',
    neck: 'neck0',
    head: 'head0',
    leftshoulder: 'claviclel',
    rightshoulder: 'clavicler',
    leftarm: 'armupperl',
    rightarm: 'armupperr',
    leftforearm: 'armlowerl',
    rightforearm: 'armlowerr',
    lefthand: 'handl',
    righthand: 'handr',
    leftupleg: 'legupperl',
    rightupleg: 'legupperr',
    leftleg: 'leglowerl',
    rightleg: 'leglowerr',
    leftfoot: 'anklel',
    rightfoot: 'ankler',
    lefttoebase: 'lfootlock',
    righttoebase: 'ballr'
  };
  if (simple[key]) return simple[key];
  const finger = key.match(/^(left|right)hand(thumb|index|middle|ring|pinky)([123])$/);
  if (finger) {
    const side = finger[1] === 'left' ? 'l' : 'r';
    const digit = Number(finger[3]) - 1;
    return 'finger' + finger[2] + digit + side;
  }
  return key;
}

function retargetAnimationClip(sourceClip, targetRoot, suffix, armsOnly = false) {
  const targetBones = new Map();
  const targetNames = [];
  const addAliases = (key, boneName) => {
    const aliases = {
      pelvis: ['hips'], spine0: ['spine'], spine1: ['spine1'], spine2: ['spine2'], spine3: ['spine3'],
      neck0: ['neck'], head0: ['head'], claviclel: ['leftshoulder'], clavicler: ['rightshoulder'],
      armupperl: ['leftarm'], armupperr: ['rightarm'], armlowerl: ['leftforearm'], armlowerr: ['rightforearm'],
      handl: ['lefthand'], handr: ['righthand'], legupperl: ['leftupleg'], legupperr: ['rightupleg'],
      leglowerl: ['leftleg'], leglowerr: ['rightleg'], anklel: ['leftfoot'], ankler: ['rightfoot']
    };
    for (const alias of aliases[key] || []) targetBones.set(alias, boneName);
  };
  targetRoot.traverse((node) => {
    if (!node.isBone) return;
    const key = normalizedBoneName(node.name);
    targetNames.push([canonicalBoneKey(key), node.name]);
    targetBones.set(key, node.name);
    targetBones.set(canonicalBoneKey(key), node.name);
    targetBones.set(key.replace(/^mixamorig/, ''), node.name);
    targetBones.set(key.replace(/^armature/, ''), node.name);
    addAliases(canonicalBoneKey(key), node.name);
    // ValveBiped exports use compact side-prefixed names (rhand,
    // rupperarm, rforearm); expose the same Mixamo/CS2 aliases used by
    // the animation packs so first-person arms receive the rifle-ready pose.
  });
  const tracks = [];
  for (const sourceTrack of sourceClip.tracks) {
    const dot = sourceTrack.name.lastIndexOf('.');
    if (dot < 1) continue;
    const rawPath = sourceTrack.name.slice(0, dot);
    // glTF exporters vary between "Bone", "Armature/Bone",
    // "Armature|Bone", and namespaced Mixamo bone paths.
    const sourceBone = rawPath.split(/[|/]/).pop().split('.').pop().replace(/^.*:/, '');
    const key = normalizedBoneName(sourceBone);
    let targetBone = targetBones.get(key)
      || targetBones.get(canonicalBoneKey(key))
      || targetBones.get(mixamoToCs2BoneKey(key));
    if (!targetBone) {
      const suffixMatches = targetNames.filter(([name]) =>
        name.endsWith(key) || key.endsWith(name)
      );
      if (suffixMatches.length === 1) targetBone = suffixMatches[0][1];
    }
    if (!targetBone) continue;
    // The camera-space rig contains only the arms, but shares the full-body
    // skeleton hierarchy. Applying pelvis/leg/root tracks to this clone can
    // rotate the hands down toward the floor during locomotion. Retarget only
    // shoulder-to-finger tracks for the first-person viewmodel.
    // Test the canonicalized target name: ValveBiped bones normalize to
    // compact forms such as "rhand" and "rupperarm", which the old
    // descriptive-name filter rejected. That silently removed every arm
    // track from the first-person mixer and left the hands in bind pose.
    const targetKey = canonicalBoneKey(normalizedBoneName(targetBone));
    if (armsOnly && !/(clavicle|shoulder|armupper|armlower|upperarm|lowerarm|forearm|elbow|wrist|hand|finger|thumb|index|middle|ring|pinky|little)/.test(targetKey)) continue;
    const track = sourceTrack.clone();
    track.name = targetBone + sourceTrack.name.slice(dot);
    tracks.push(track);
  }
  if (!tracks.length) return null;
  const clip = new THREE.AnimationClip(suffix + sourceClip.name, sourceClip.duration, tracks);
  clip.resetDuration();
  return clip;
}

function findActionEntryUncached(actions, requested) {
  const key = requested.toLowerCase().replace(/[^a-z0-9]/g, '');
  const entries = Object.entries(actions);
  // Directional selection can pass the exact authored clip name (for example
  // "Rifle Walk Left"). Resolve that exact clip before the generic walk/run
  // category rules below, otherwise a different walk clip may be selected
  // and the arms/body can drift out of sync.
  const exact = entries.find(([name]) => name.toLowerCase().replace(/[^a-z0-9]/g, '') === key);
  if (exact) return exact[1];
  // Prefer weapon-ready clips even when the animation pack names the
  // action "Idle Rifle" / "Walk Armed" instead of "Rifle Idle" / "Armed Walk".
  // Generic locomotion is only a fallback so the hands stay in a rifle grip.
  const rules = {
    idle: { primary: [/rifle.*idle/, /idle.*rifle/, /weapon.*idle/, /idle.*weapon/, /holding.*idle/, /idle.*holding/, /armed.*idle/, /idle.*armed/, /holding.*rifle/, /aim.*idle/, /idle.*aim/, /ready.*idle/, /idle.*ready/, /combat.*idle/, /idle.*combat/], fallback: [/idle/, /stand/] },
    walk: { primary: [/rifle.*walk/, /walk.*rifle/, /weapon.*walk/, /walk.*weapon/, /holding.*walk/, /walk.*holding/, /armed.*walk/, /walk.*armed/, /combat.*walk/, /walk.*combat/], fallback: [/walk/, /walking/] },
    run: { primary: [/rifle.*run/, /run.*rifle/, /weapon.*run/, /run.*weapon/, /holding.*run/, /run.*holding/, /armed.*run/, /run.*armed/, /combat.*run/, /run.*combat/], fallback: [/run/, /running/, /sprint/] },
    jump: { primary: [/rifle.*jump/, /jump.*rifle/, /weapon.*jump/, /jump.*weapon/, /armed.*jump/], fallback: [/jump/, /takeoff/] },
    fall: { primary: [/rifle.*fall/, /fall.*rifle/, /weapon.*fall/, /fall.*weapon/, /armed.*fall/], fallback: [/fall/, /airborne/] },
    landing: { primary: [/rifle.*land/, /land.*rifle/, /weapon.*land/, /land.*weapon/, /armed.*land/], fallback: [/landing/, /land/, /touchdown/] }
  };
  const category = key.includes('idle') ? 'idle'
    : key.includes('walk') ? 'walk'
    : key.includes('run') ? 'run'
    : key.includes('land') ? 'landing'
    : key.includes('fall') ? 'fall'
    : key.includes('jump') ? 'jump' : null;
  const rule = category && rules[category];
  if (rule) {
    const normalized = entries.map(([name, action]) => [name.toLowerCase().replace(/[^a-z0-9]/g, ''), action]);
    for (const pattern of rule.primary) {
      const match = normalized.find(([name]) => pattern.test(name));
      if (match) return match[1];
    }
    for (const pattern of rule.fallback) {
      const match = normalized.find(([name]) => pattern.test(name));
      if (match) return match[1];
    }
    return null;
  }
  const match = entries.find(([name]) => name.toLowerCase().replace(/[^a-z0-9]/g, '').includes(key));
  return match ? match[1] : null;
}

function findActionEntry(actions, requested) {
  if (!actions) return null;
  let cache = actionLookupCache.get(actions);
  if (!cache) {
    cache = new Map();
    actionLookupCache.set(actions, cache);
  }
  const key = requested.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (cache.has(key)) return cache.get(key);
  const result = findActionEntryUncached(actions, requested);
  cache.set(key, result);
  return result;
}

// Prefer authored armed directional locomotion when the animation pack
// contains it. A generic armed walk/run remains the safe fallback.
function findDirectionalCharacterAction(side, forward, running) {
  const direction = Math.abs(side) > Math.abs(forward) * 1.15
    ? (side < 0 ? 'left' : 'right')
    : (forward < -0.35 ? 'back' : null);
  if (!direction) return null;
  const names = Object.keys(firstPersonArmsActions);
  const normalized = (value) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
  const patterns = direction === 'left'
    ? [/strafeleft/, /leftstrafe/, /walkleft/, /leftwalk/, /runleft/, /left run/]
    : direction === 'right'
      ? [/straferight/, /rightstrafe/, /walkright/, /rightwalk/, /runright/, /right run/]
      : [/walkbackward/, /backwardwalk/, /walkback/, /backwalk/, /runbackward/, /backwardrun/];
  const armedPatterns = [/rifle/, /weapon/, /armed/, /combat/, /holding/];
  const candidates = names.map((name) => ({ name, key: normalized(name) }));
  for (const pattern of patterns) {
    const match = candidates.find(({ key }) => pattern.test(key) && armedPatterns.some((armed) => armed.test(key)));
    if (match) return match.name;
  }
  for (const pattern of patterns) {
    const match = candidates.find(({ key }) => pattern.test(key));
    if (match) return match.name;
  }
  return null;
}

// Add a small weapon-grip curl to the individual finger joints. The
// animation packs do not consistently include finger posing, so this keeps
// the fingers wrapped around the rifle without replacing arm animations.
const weaponFingerGripOffsets = new Map();
const weaponFingerGripBones = new WeakMap();
const weaponFingerGripAxis = new THREE.Vector3(1, 0, 0);
const inverseGripOffset = new THREE.Quaternion();
function applyWeaponFingerGrip(root, remove = false) {
  if (!root) return;
  let fingerBones = weaponFingerGripBones.get(root);
  if (!fingerBones) {
    fingerBones = [];
    root.traverse((bone) => {
      if (!bone.isBone) return;
      const name = normalizedBoneName(bone.name);
      if (!/(thumb|index|middle|ring|pinky|little)/.test(name)) return;
      const amount = name.includes('thumb') ? 0.34 : 0.48;
      const offset = new THREE.Quaternion().setFromAxisAngle(weaponFingerGripAxis, amount);
      fingerBones.push({bone, offset});
    });
    weaponFingerGripBones.set(root, fingerBones);
  }
  // Reuse cached quaternions; allocating/cloning an offset for every finger
  // twice per animation frame caused needless garbage collection on phones.
  for (const {bone, offset} of fingerBones) {
    if (remove) {
      inverseGripOffset.copy(offset).invert();
      bone.quaternion.multiply(inverseGripOffset);
    } else {
      bone.quaternion.multiply(offset);
    }
  }
}

function transitionAction(next, current, isLanding, fade) {
  if (!next || next === current) return current;
  next.enabled = true;
  next.reset();
  next.setEffectiveTimeScale(1);
  next.setEffectiveWeight(1);
  next.setLoop(isLanding ? THREE.LoopOnce : THREE.LoopRepeat, isLanding ? 1 : Infinity);
  next.clampWhenFinished = isLanding;
  next.play();
  if (current) current.crossFadeTo(next, fade, false);
  else next.fadeIn(fade);
  return next;
}

function setCharacterAction(name, fade = 0.24) {
  const isLanding = name.toLowerCase().includes('land');
  const blend = isLanding ? Math.max(fade, 0.18) : Math.max(fade, 0.24);
  let armNext = findActionEntry(firstPersonArmsActions, name);

  // Animation packs are not guaranteed to contain every state (especially
  // rifle-specific jump/fall/landing clips). Never leave a stale walk/run pose
  // playing just because a requested clip is absent: return to a stable
  // weapon-ready pose, then let the hand IK keep both gloves on the AK.
  if (!armNext) {
    armNext = findActionEntry(firstPersonArmsActions, 'Rifle Idle')
      || findActionEntry(firstPersonArmsActions, 'Idle')
      || findActionEntry(firstPersonArmsActions, 'Stand');
  }

  if (armNext && firstPersonArmsActiveAction !== armNext) {
    firstPersonArmsActiveAction = transitionAction(armNext, firstPersonArmsActiveAction, isLanding, blend);
  }
}

async function loadPlayableCharacter() {
  try {
    const loader = new GLTFLoader();
    const soldierGltf = await loader.loadAsync(soldierModelUrl);

    // Build only the camera-space CT arms from the repository model. The
    // hidden full-body clone and its duplicate world-space AK are unnecessary
    // in this first-person-only game.
    const importedArms = buildFirstPersonArms(soldierGltf.scene);
    const importedRigReady = Boolean(
      importedArms
      && firstPersonRightUpperArmBone && firstPersonRightForearmBone && firstPersonRightHandBone
      && firstPersonLeftUpperArmBone && firstPersonLeftForearmBone && firstPersonLeftHandBone
      && firstPersonArmTriangleCount.left >= 8
      && firstPersonArmTriangleCount.right >= 8
    );
    if (importedRigReady) {
      firstPersonArms = importedArms;
      console.info('Using extracted CS2 CT arms with both complete arm chains:', firstPersonArmTriangleCount);
    } else {
      importedArms?.parent?.remove(importedArms);
      throw new Error('The repository CT model did not provide complete extractable left and right first-person arm chains.');
    }
    if (firstPersonArms) {
      // The CT arms are essential first-person viewmodel geometry. Ignore any
      // stale saved debug preference that could hide them while leaving the AK visible.
      firstPersonArms.visible = true;
      firstPersonArms.traverse((node) => {
        if (node.isSkinnedMesh && node.geometry?.index?.count) node.visible = true;
      });
    }
    if (!firstPersonArms) {
      throw new Error('The CT model did not contain extractable first-person arms.');
    }
    camera.add(weaponViewModel);
    firstPersonWeaponAttached = Boolean(firstPersonRightHandBone);
    if (!firstPersonWeaponAttached) {
      console.warn('CT right-hand bone was not found; using fallback AK socket.');
    }

    firstPersonArmsMixer = new THREE.AnimationMixer(firstPersonArms);
    // The character must remain visible even if one optional animation pack
    // is missing or fails to decode. Load each pack independently so one bad
    // asset cannot disable every first-person animation.
    firstPersonArmsReady = true;
    const packResults = await Promise.allSettled(animationFiles.map(url => loader.loadAsync(url)));
    for (let i = 0; i < packResults.length; i++) {
      const result = packResults[i];
      if (result.status !== 'fulfilled') {
        console.warn('Optional CT animation pack failed:', animationFiles[i], result.reason);
        continue;
      }
      for (const clip of result.value.animations || []) {
        const armClip = retargetAnimationClip(clip, firstPersonArms, animationFiles[i], true);
        if (armClip && !firstPersonArmsActions[clip.name]) {
          firstPersonArmsActions[clip.name] = firstPersonArmsMixer.clipAction(armClip);
        }
      }
    }

    const availableActions = Object.keys(firstPersonArmsActions);
    console.info('First-person CS2 CT animation clips loaded:', availableActions);
    console.info('First-person CT arm action count:', availableActions.length);
    if (!availableActions.length) {
      console.error('No animation tracks could be retargeted to the first-person CT arms.');
    }

    firstPersonArmsReady = true;
    const armIdleAction = findActionEntry(firstPersonArmsActions, 'Rifle Idle')
      || findActionEntry(firstPersonArmsActions, 'Idle')
      || findActionEntry(firstPersonArmsActions, 'Stand')
      || (availableActions.length ? firstPersonArmsActions[availableActions[0]] : null);
    if (armIdleAction) {
      armIdleAction.reset().setLoop(THREE.LoopRepeat, Infinity).play();
      firstPersonArmsActiveAction = armIdleAction;
    } else {
      console.warn('No matching first-person arm idle clip; the extracted CT arms will use their bind pose.');
    }
    firstPersonArms.updateMatrixWorld(true);
    applyWeaponFingerGrip(firstPersonArms);
    if (!firstPersonLeftUpperArmBone || !firstPersonLeftForearmBone || !firstPersonLeftHandBone) {
      console.warn('CT left-arm IK bones are incomplete; using authored left-arm animation.');
    }
  } catch (error) {
    console.error('CS2 CT first-person arms / animation integration failed:', error);
    // No procedural replacement is created: only the repository CT model
    // may supply first-person arms. Keep the rifle independent if loading fails.
    firstPersonArmsReady = false;
  }
}
loadPlayableCharacter();


const fireButton = document.querySelector('#fire-button');
const reloadButton = document.querySelector('#reload-button');
const desktopKeys = new Set();
const isDesktopInput = () => !('ontouchstart' in window) || window.matchMedia('(pointer:fine)').matches;
if (fireButton) fireButton.addEventListener('pointerdown', (event) => {
  event.preventDefault();
  fireButton.setPointerCapture?.(event.pointerId);
  fireAK();
});
if (reloadButton) reloadButton.addEventListener('pointerdown', (event) => {
  event.preventDefault();
  reloadButton.setPointerCapture?.(event.pointerId);
  reloadAK();
});
window.addEventListener('keydown', (event) => {
  if (['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)) return;
  if (['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(event.code) && active) event.preventDefault();
  desktopKeys.add(event.code);
  if (event.code === 'KeyR' && !event.repeat) reloadAK();
  if (event.code === 'Space' && active && !event.repeat) jumpRequested = true;
});
window.addEventListener('keyup', (event) => desktopKeys.delete(event.code));
window.addEventListener('blur', () => desktopKeys.clear());
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== renderer.domElement) desktopKeys.delete('MouseLook');
});
document.addEventListener('mousemove', (event) => {
  if (!active || document.pointerLockElement !== renderer.domElement) return;
  yaw -= event.movementX * lookSensitivity;
  pitch = THREE.MathUtils.clamp(pitch - event.movementY * pitchSensitivity, -1.08, 1.08);
});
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
// Mobile-only controls: movement and jump are handled by the on-screen
// controls; the right side of the screen controls view direction.
window.addEventListener('blur', () => {
  moveX = moveY = 0;
  playerVelocity.set(0, 0, 0);
  stick.style.transform = 'translate(0,0)';
});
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
  if (!active) return;
  if (isDesktopInput()) {
    // First canvas click captures the mouse; subsequent left clicks fire.
    if (document.pointerLockElement !== renderer.domElement) {
      renderer.domElement.requestPointerLock?.();
      return;
    }
    if (e.button === 0) fireAK();
    return;
  }
  if (e.clientX < innerWidth * 0.38) return;
  lookId = e.pointerId; lastX = e.clientX; lastY = e.clientY;
  try { renderer.domElement.setPointerCapture(e.pointerId); } catch {}
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (e.pointerId !== lookId) return;
  const dx = e.clientX - lastX, dy = e.clientY - lastY;
  lastX = e.clientX; lastY = e.clientY;
  yaw -= dx * lookSensitivity;
  pitch = THREE.MathUtils.clamp(pitch - dy * pitchSensitivity, -1.08, 1.08);
});
function stopLook(e) { if (e.pointerId === lookId) lookId = null; }
renderer.domElement.addEventListener('pointerup', stopLook);
renderer.domElement.addEventListener('pointercancel', stopLook);

// Mobile collision uses three forward capsule samples and one overhead
// sample. The former implementation raycasted dozens of times per axis move,
// often against every GLB mesh, which stalled movement and jumping on phones.
const collisionOrigin = new THREE.Vector3();
const collisionNormal = new THREE.Vector3();
const floorProbeOrigin = new THREE.Vector3();
const floorProbeNormal = new THREE.Vector3();
function isBlockingWall(hit) {
  if (!hit.face) return true;
  normalMatrix.getNormalMatrix(hit.object.matrixWorld);
  collisionNormal.copy(hit.face.normal).applyMatrix3(normalMatrix).normalize();
  return Math.abs(collisionNormal.y) < Math.cos(55 * Math.PI / 180);
}
function canMove(x, z, dx, dz) {
  if (!mapBounds) return false;
  const edgeMargin = playerRadius * 0.75;
  if (x < mapBounds.min.x + edgeMargin || x > mapBounds.max.x - edgeMargin ||
      z < mapBounds.min.z + edgeMargin || z > mapBounds.max.z - edgeMargin) return false;
  if (!collisionEnabled) return true;
  const len = Math.hypot(dx, dz);
  if (len < 0.0001) return true;

  forward.set(dx / len, 0, dz / len);
  const feetY = player.y;
  const rayLength = Math.min(len + playerRadius + 0.06, playerRadius + 0.28);
  raycaster.far = rayLength;
  for (const fraction of collisionHeightFractions) {
    collisionOrigin.set(
      player.x,
      feetY + PLAYER_HEIGHT_METERS * fraction,
      player.z
    );
    raycaster.set(collisionOrigin, forward);
    const hits = raycaster.intersectObjects(mapMeshes, false);
    if (hits.length && hits[0].distance < rayLength && isBlockingWall(hits[0])) return false;
  }

  // One centerline overhead probe prevents clipping into low ceilings.
  collisionOrigin.set(x, feetY + 0.12, z);
  ceilingRay.set(collisionOrigin, up);
  ceilingRay.far = PLAYER_HEADROOM_METERS;
  const overhead = ceilingRay.intersectObjects(mapMeshes, false);
  if (overhead.length && overhead[0].distance < PLAYER_HEADROOM_METERS) return false;
  return true;
}

function findWalkableFloorAt(x, z, feetY, maxRise = STEP_HEIGHT) {
  floorProbeOrigin.set(x, feetY + maxRise + 0.18, z);
  downRay.set(floorProbeOrigin, down);
  downRay.far = maxRise + 2.2;
  const hits = downRay.intersectObjects(mapMeshes, false);
  for (const hit of hits) {
    if (!hit.face) continue;
    normalMatrix.getNormalMatrix(hit.object.matrixWorld);
    floorProbeNormal.copy(hit.face.normal).applyMatrix3(normalMatrix).normalize();
    const rise = hit.point.y - feetY;
    if (floorProbeNormal.y >= Math.cos(55 * Math.PI / 180) && rise <= maxRise && rise >= -1.9) return hit;
  }
  return null;
}

function hasHeadroom(x, z, floorY) {
  for (const offset of [-playerRadius * 0.72, 0, playerRadius * 0.72]) {
    ceilingRay.set(new THREE.Vector3(x + offset, floorY + 0.12, z), up);
    ceilingRay.far = PLAYER_HEADROOM_METERS;
    const hits = ceilingRay.intersectObjects(mapMeshes, false);
    if (hits.length && hits[0].distance < PLAYER_HEADROOM_METERS) return false;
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
      raycaster.far = playerRadius * 1.5;
      const near = raycaster.intersectObjects(mapMeshes, false);
      if (near.length && near[0].distance < playerRadius && near[0].face) {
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
  if (!mapBounds) return;
  // Keep decorative spawn markers safely inside the forest boundary.
  const edgeClearance = Math.min(
    spawn.x - mapBounds.min.x, mapBounds.max.x - spawn.x,
    spawn.z - mapBounds.min.z, mapBounds.max.z - spawn.z
  );
  const radius = Math.min(2.4, edgeClearance - 0.05);
  if (radius < 0.15) return;
  const zone = new THREE.Group();
  zone.position.set(spawn.x, spawn.y + .035, spawn.z);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(radius, 32),
    new THREE.MeshBasicMaterial({color, transparent:true, opacity:.2, depthWrite:false, side:THREE.DoubleSide}));
  disc.rotation.x = -Math.PI/2;
  zone.add(disc);
  const ring = new THREE.Mesh(new THREE.RingGeometry(radius * 0.94, radius * 0.99, 40),
    new THREE.MeshBasicMaterial({color, side:THREE.DoubleSide}));
  ring.rotation.x = -Math.PI/2;
  zone.add(ring);
  mapRoot.add(zone);
}

function initializeSpawnZones() {
  // Opposing forest-edge camps with a clear trail and woodland between them.
  teamASpawn = findSafeSpawn(-48, 0) || findSafeSpawn(-42, -8);
  teamBSpawn = findSafeSpawn(48, 0) || findSafeSpawn(42, 8);
  if (!teamASpawn || !teamBSpawn) {
    console.error('Unable to find two safe opposing spawn locations.');
    finishLoading('MAP LOADED — SPAWN ERROR');
    return;
  }
  addSpawnZone(teamASpawn, 0x42a5ff);
  addSpawnZone(teamBSpawn, 0xffb347);
  player.x = teamASpawn.x;
  player.z = teamASpawn.z;
  // Face from either team spawn toward the central mid-lane instead of
  // aiming beyond the map boundary at a hard-coded world coordinate.
  yaw = Math.atan2(-player.x, -player.z);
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

  // While grounded, require a real walkable surface beneath the destination.
  // This prevents walking off balconies, rooftops, and broken map edges while
  // still allowing ordinary stair drops and ramps.
  if (grounded) {
    downRay.set(new THREE.Vector3(nx, feetY + STEP_HEIGHT + 0.16, nz), down);
    downRay.far = STEP_HEIGHT + 1.02;
    const supportHits = downRay.intersectObjects(mapMeshes, false);
    const support = supportHits.find((hit) => {
      if (!hit.face) return false;
      normalMatrix.getNormalMatrix(hit.object.matrixWorld);
      const normal = hit.face.normal.clone().applyMatrix3(normalMatrix).normalize();
      const delta = hit.point.y - feetY;
      return normal.y >= Math.cos(55 * Math.PI / 180) && delta <= STEP_HEIGHT && delta >= -0.82;
    });
    if (!support) return;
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
  // Reuse the camera vector and throttle ceiling probes. The controller
  // already resolves horizontal capsule collision; a full map raycast every
  // rendered frame is wasteful on mobile and can cause visible frame spikes.
  const position = cameraEyePosition.set(x, y, z);
  if (!collisionEnabled || !mapMeshes.length) return position;
  const minimumEyeY = player.y + 0.68;
  const desiredEyeY = Math.max(minimumEyeY, player.y + cameraEyeHeight);
  const movedSinceProbe = Math.hypot(x - cachedCeilingX, z - cachedCeilingZ) > 0.22
    || Math.abs(player.y - cachedCeilingPlayerY) > 0.16;
  ceilingProbeTimer -= Math.min(frameDelta, 0.05);
  if (ceilingProbeTimer <= 0 || movedSinceProbe) {
    cachedCeilingX = x;
    cachedCeilingZ = z;
    cachedCeilingPlayerY = player.y;
    cachedCeilingY = Infinity;
    position.y = desiredEyeY;
    ceilingRay.set(position, up);
    ceilingRay.far = Math.max(0.16, cameraCollisionRadius + 0.08);
    const ceilingHits = ceilingRay.intersectObjects(mapMeshes, false);
    if (ceilingHits.length) cachedCeilingY = ceilingHits[0].point.y - 0.12;
    ceilingProbeTimer = 0.12;
  }
  position.y = Math.max(minimumEyeY, Math.min(desiredEyeY, cachedCeilingY));
  return position;
}

function update(dt) {
  if (reloadRemaining > 0) {
    reloadRemaining = Math.max(0, reloadRemaining - dt);
    if (reloadRemaining === 0) {
      const loaded = Math.min(magazineCapacity - ammoInMagazine, reserveAmmo);
      ammoInMagazine += loaded;
      reserveAmmo -= loaded;
      updateAmmoHud();
    }
  }
  recoilKick = Math.max(0, recoilKick - dt * 0.72);
  muzzleFlashRemaining = Math.max(0, muzzleFlashRemaining - dt);
  if (muzzleFlash) muzzleFlash.visible = muzzleFlashRemaining > 0;
  if (muzzleLight) muzzleLight.intensity = muzzleFlashRemaining > 0 ? 2.8 * (muzzleFlashRemaining / 0.055) : 0;
  if (!active || !mapReady || debugPaused) return;
  const wasGrounded = grounded;
  // CS2-style ground movement: analog input controls requested speed,
  // acceleration is quick but not instantaneous, and releasing the stick
  // applies strong ground friction. Air steering is deliberately weaker.
  let sx = moveX;
  let sy = moveY;
  // Desktop keyboard movement feeds the same acceleration/collision system as
  // the mobile virtual stick, so both platforms share identical physics.
  if (isDesktopInput()) {
    sx += (desktopKeys.has('KeyD') || desktopKeys.has('ArrowRight') ? 1 : 0) - (desktopKeys.has('KeyA') || desktopKeys.has('ArrowLeft') ? 1 : 0);
    sy += (desktopKeys.has('KeyS') || desktopKeys.has('ArrowDown') ? 1 : 0) - (desktopKeys.has('KeyW') || desktopKeys.has('ArrowUp') ? 1 : 0);
  }
  const inputLength = Math.hypot(sx, sy);
  const inputMagnitude = Math.min(1, inputLength);
  if (inputLength > 1) { sx /= inputLength; sy /= inputLength; }
  moveForward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  moveRight.set(Math.cos(yaw), 0, -Math.sin(yaw));
  desiredMoveVelocity.set(
    (moveRight.x * sx + moveForward.x * (-sy)) * player.speed * inputMagnitude,
    0,
    (moveRight.z * sx + moveForward.z * (-sy)) * player.speed * inputMagnitude
  );
  if (inputMagnitude > 0.015) {
    const acceleration = grounded ? moveAcceleration : airAcceleration;
    velocityDelta.copy(desiredMoveVelocity).sub(playerVelocity);
    const maxChange = acceleration * dt;
    if (velocityDelta.length() > maxChange) velocityDelta.setLength(maxChange);
    playerVelocity.add(velocityDelta);
  } else if (grounded) {
    const speed = playerVelocity.length();
    const drop = groundFriction * dt;
    if (speed <= drop) playerVelocity.set(0, 0, 0);
    else playerVelocity.multiplyScalar((speed - drop) / speed);
  } else {
    playerVelocity.multiplyScalar(Math.max(0, 1 - 0.18 * dt));
  }
  moveAxis(playerVelocity.x * dt, 0);
  moveAxis(0, playerVelocity.z * dt);

  // Keep the player's feet on actual upward-facing world surfaces.
  // GLB meshes may be rotated/scaled, so face.normal must be transformed
  // from geometry-local space before deciding whether a triangle is floor.
  const feetY = player.y;
  // Jumping raises the floor probe so elevated box tops can be detected.
  // A higher probe prevents small gaps in the GLB floor triangulation
  // from making the player fall through stairs and uneven floor sections.
  // While rising, the player cannot land yet. Skip the expensive full-map
  // raycast until grounded or descending; this avoids a large per-frame cost
  // during jumps on mobile GPUs/CPUs.
  let floor = null;
  if (grounded || verticalVelocity <= 0) {
    downRay.set(new THREE.Vector3(player.x, feetY + (grounded ? 1.25 : 2.25), player.z), down);
    downRay.far = grounded ? 3.2 : 4.8;
    const floorHits = downRay.intersectObjects(mapMeshes, false);
    for (const hit of floorHits) {
      if (!hit.face) continue;
      // Use the inverse-transpose normal matrix so rotated/scaled GLB
      // geometry cannot make vertical wall triangles look like walkable floor.
      normalMatrix.getNormalMatrix(hit.object.matrixWorld);
      const worldNormal = hit.face.normal.clone().applyMatrix3(normalMatrix).normalize();
      const heightDelta = hit.point.y - feetY;
      const maxWalkableSlopeY = Math.cos(55 * Math.PI / 180);
      const withinStepHeight = grounded ? heightDelta <= STEP_HEIGHT : heightDelta <= 1.65;
      // During a fall, only accept a floor that the feet reach during this
      // frame. The previous -1.85m allowance snapped the player down from
      // noticeably above the surface as soon as it entered the ray range.
      const landingWindow = Math.max(0.12, Math.abs(verticalVelocity) * dt + 0.06);
      const reachableBelow = grounded
        ? heightDelta >= -0.18
        : heightDelta >= -landingWindow && heightDelta <= 0.08;
      if (worldNormal.y >= maxWalkableSlopeY && withinStepHeight && reachableBelow) {
        floor = hit;
        break;
      }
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

  // Advance only the visible first-person CT arms. Movement, floor collision,
  // and camera positioning are owned by the player controller, not a hidden
  // full-body character rig.
  if (firstPersonArmsReady && firstPersonArms) {
    const movingNow = Math.hypot(sx, sy) > 0.12;
    if (!wasGrounded && grounded) {
      // A landing is an impact event, not a locomotion state. Resolve the
      // authored one-shot explicitly and give it a short, decisive blend so
      // the jump/fall pose cannot visually swallow the landing recoil.
      const landing = findActionEntry(firstPersonArmsActions, 'Landing')
        || findActionEntry(firstPersonArmsActions, 'Land');
      landingActionRemaining = landing ? Math.max(landing.getClip().duration, 0.25) : 0;
      if (landing) setCharacterAction('Landing', 0.08);
      else setCharacterAction('Rifle Idle', 0.08);
    } else if (landingActionRemaining > 0) {
      landingActionRemaining = Math.max(0, landingActionRemaining - dt);
      if (landingActionRemaining === 0) setCharacterAction('Rifle Idle', 0.12);
    } else if (!grounded) {
      setCharacterAction(verticalVelocity > 0 ? 'Jump' : 'Fall');
    } else if (movingNow) {
      const forwardInput = -sy;
      const sideInput = sx;
      const running = inputMagnitude > 0.72;
      const directionalAction = findDirectionalCharacterAction(sideInput, forwardInput, running);
      if (directionalAction) setCharacterAction(directionalAction, 0.30);
      else setCharacterAction(running ? 'Run' : 'Walk', 0.30);
    } else {
      setCharacterAction('Rifle Idle', 0.32);
    }
    applyWeaponFingerGrip(firstPersonArms, true);
    firstPersonArmsMixer.update(dt);
    applyWeaponFingerGrip(firstPersonArms);
    firstPersonArms.updateMatrixWorld(true);
  }

  const moving = playerVelocity.length() > 0.12;
  // CS2-style first-person presentation: centered lower-screen rifle,
  // restrained movement bob, and subtle counter-sway.
  viewBobTime += dt * (moving ? 8.2 : 2.1);
  const bobAmount = moving ? Math.abs(Math.sin(viewBobTime)) * 0.014 : Math.sin(viewBobTime) * 0.002;
  const weaponSwayX = Math.sin(viewBobTime * 0.5) * (moving ? 0.009 : 0.002);
  const weaponSwayY = bobAmount;
  const weaponSwayRoll = Math.sin(viewBobTime * 0.5) * (moving ? 0.012 : 0.003);
  // First-person eye-level camera; yaw and pitch remain driven by touch-look.
  // Keep the camera on the controller's stable eye point, not the animated
  // head bone. Head clips can rotate/translate that bone and cause camera
  // bobbing, sideways drift, clipping, and view changes unrelated to look input.
  // The controller owns position; touch-look alone owns yaw and pitch.
  const eyeHeight = cameraEyeHeight;
  const eye = getWallSafeCameraPosition(
    player.x,
    player.y + eyeHeight,
    player.z
  );
  camera.position.copy(eye);
  camera.rotation.order = 'YXZ';
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
  camera.updateMatrixWorld(true);
  // Place the rifle in the lower-right like a conventional FPS viewmodel,
  // leaving the center of the screen clear for aiming. The arm rig follows
  // this same socket, so hands remain attached as the weapon is repositioned.
  weaponViewModel.position.set(
    THREE.MathUtils.clamp(0.22 + weaponOffsetX + weaponSwayX, -0.05, 0.42),
    THREE.MathUtils.clamp(-0.32 + weaponOffsetY + weaponSwayY, -0.62, -0.08),
    THREE.MathUtils.clamp(-0.55 + weaponOffsetZ, -0.95, -0.30)
  );
  weaponViewModel.rotation.set(-pitch * 0.012 - recoilKick, 0, weaponSwayRoll);
  // Solve the left wrist onto the AK foregrip after the weapon socket has
  // reached its animated right-hand position.
  camera.updateMatrixWorld(true);
  weaponViewModel.updateMatrixWorld(true);
  applyLeftHandWeaponIK();
  // Viewmodel visibility/material flags are configured once when assets load.
  document.querySelector('#coords').textContent = Math.round(player.x) + ', ' + Math.round(player.z);
}

const debugSettings = {cameraFov:80,speed:4.65,jump:8.2,gravity:24,terminal:22,acceleration:18,airAcceleration:4,friction:15,eyeHeight:CAMERA_EYE_HEIGHT_METERS,playerRadius:PLAYER_RADIUS_METERS,cameraRadius:CAMERA_COLLISION_RADIUS_METERS,lookSensitivity:0.004,pitchSensitivity:0.003,weaponX:0.055,weaponY:-0.045,weaponZ:-0.13,fogNear:110,fogFar:245,sun:2.35,quality:1.35,collision:true,crosshair:true,mapVisible:true,armsVisible:true,akVisible:true};
const debugDefaults={...debugSettings};
function applyDebugSetting(key,value){
 const numeric=Number(value), nums=new Set(['cameraFov','speed','jump','gravity','terminal','acceleration','airAcceleration','friction','eyeHeight','playerRadius','cameraRadius','lookSensitivity','pitchSensitivity','weaponX','weaponY','weaponZ','fogNear','fogFar','sun','quality']);
 if(!(key in debugSettings)||(nums.has(key)&&!Number.isFinite(numeric)))return false;
 if(nums.has(key))value=numeric;
 switch(key){
 case'cameraFov':camera.fov=THREE.MathUtils.clamp(value,55,110);camera.updateProjectionMatrix();break;
 case'speed':player.speed=THREE.MathUtils.clamp(value,.5,15);break;
 case'jump':JUMP_SPEED=THREE.MathUtils.clamp(value,1,16);break;
 case'gravity':gravityStrength=THREE.MathUtils.clamp(value,2,50);break;
 case'terminal':terminalVelocity=THREE.MathUtils.clamp(value,3,45);break;
 case'acceleration':moveAcceleration=THREE.MathUtils.clamp(value,1,40);break;
 case'airAcceleration':airAcceleration=THREE.MathUtils.clamp(value,0,20);break;
 case'friction':groundFriction=THREE.MathUtils.clamp(value,0,35);break;
 case'eyeHeight':cameraEyeHeight=THREE.MathUtils.clamp(value,.8,2.2);break;
 case'playerRadius':playerRadius=THREE.MathUtils.clamp(value,.12,.8);break;
 case'cameraRadius':cameraCollisionRadius=THREE.MathUtils.clamp(value,.05,.6);break;
 case'lookSensitivity':lookSensitivity=THREE.MathUtils.clamp(value,.001,.02);break;
 case'pitchSensitivity':pitchSensitivity=THREE.MathUtils.clamp(value,.001,.02);break;
 case'weaponX':weaponOffsetX=THREE.MathUtils.clamp(value,-.6,.6);break;
 case'weaponY':weaponOffsetY=THREE.MathUtils.clamp(value,-.8,.5);break;
 case'weaponZ':weaponOffsetZ=THREE.MathUtils.clamp(value,-1.5,.2);break;
 case'fogNear':scene.fog.near=THREE.MathUtils.clamp(value,1,400);break;
 case'fogFar':scene.fog.far=Math.max(THREE.MathUtils.clamp(value,10,600),scene.fog.near+1);break;
 case'sun':sun.intensity=THREE.MathUtils.clamp(value,0,5);break;
 case'quality':graphicsQuality=THREE.MathUtils.clamp(value,.5,2);renderer.setPixelRatio(Math.min(devicePixelRatio,graphicsQuality));renderer.setSize(innerWidth,innerHeight);break;
 case'collision':collisionEnabled=Boolean(value);break;
 case'crosshair':document.querySelector('#crosshair').style.display=value?'block':'none';break;
 case'mapVisible':mapRoot.visible=Boolean(value);break;
 case'armsVisible':debugSettings.armsVisible=true;if(firstPersonArms)firstPersonArms.visible=true;break;
 case'akVisible':weaponViewModel.visible=Boolean(value);break;
 }
 debugSettings[key]=value;return true;
}
function createDebugMenu(){
 const trigger=document.createElement('button');trigger.id='debug-toggle';trigger.type='button';trigger.textContent='CONTROL';document.body.appendChild(trigger);
 const panel=document.createElement('section');panel.id='debug-panel';panel.className='hidden';
  panel.innerHTML='<header class="debug-header"><div><b>GAME CONTROL CENTER</b><small>LIVE GAME SETTINGS</small></div><button id="debug-close" type="button">×</button></header><div class="debug-actions"><button id="debug-pause" type="button">PAUSE</button><button id="debug-resume" type="button">RESUME</button><button id="debug-reset" type="button">RESET</button></div>'+
 '<div id="debug-controls" class="debug-page">'+
 '<details open><summary>PLAYER & MOVEMENT</summary>'+
 '<label>Move speed <output data-out="speed"></output><input data-key="speed" type="range" min=".5" max="15" step=".1"></label>'+
 '<label>Jump strength <output data-out="jump"></output><input data-key="jump" type="range" min="1" max="16" step=".1"></label>'+
 '<label>Gravity <output data-out="gravity"></output><input data-key="gravity" type="range" min="2" max="50" step=".5"></label>'+
 '<label>Terminal velocity <output data-out="terminal"></output><input data-key="terminal" type="range" min="3" max="45" step=".5"></label>'+
 '<label>Ground acceleration <output data-out="acceleration"></output><input data-key="acceleration" type="range" min="1" max="40" step=".5"></label>'+
 '<label>Air acceleration <output data-out="airAcceleration"></output><input data-key="airAcceleration" type="range" min="0" max="20" step=".5"></label>'+
 '<label>Ground friction <output data-out="friction"></output><input data-key="friction" type="range" min="0" max="35" step=".5"></label>'+
 '<label>Player radius <output data-out="playerRadius"></output><input data-key="playerRadius" type="range" min=".12" max=".8" step=".01"></label>'+
 '<label class="debug-check">World collision <input data-key="collision" type="checkbox"></label></details>'+
 '<details><summary>CAMERA & LOOK</summary>'+
 '<label>Field of view <output data-out="cameraFov"></output><input data-key="cameraFov" type="range" min="55" max="110" step="1"></label>'+
 '<label>Camera height <output data-out="eyeHeight"></output><input data-key="eyeHeight" type="range" min=".8" max="2.2" step=".01"></label>'+
 '<label>Camera collision radius <output data-out="cameraRadius"></output><input data-key="cameraRadius" type="range" min=".05" max=".6" step=".01"></label>'+
 '<label>Look sensitivity <output data-out="lookSensitivity"></output><input data-key="lookSensitivity" type="range" min=".001" max=".02" step=".0005"></label>'+
 '<label>Vertical sensitivity <output data-out="pitchSensitivity"></output><input data-key="pitchSensitivity" type="range" min=".001" max=".02" step=".0005"></label></details>'+
 '<details><summary>FIRST-PERSON ARMS & AK</summary>'+
 '<label>AK horizontal <output data-out="weaponX"></output><input data-key="weaponX" type="range" min="-.6" max=".6" step=".005"></label>'+
 '<label>AK vertical <output data-out="weaponY"></output><input data-key="weaponY" type="range" min="-.8" max=".5" step=".005"></label>'+
 '<label>AK depth <output data-out="weaponZ"></output><input data-key="weaponZ" type="range" min="-1.5" max=".2" step=".005"></label>'+
 '<label class="debug-check">Show CT arms <input data-key="armsVisible" type="checkbox"></label>'+
 '<label class="debug-check">Show AK <input data-key="akVisible" type="checkbox"></label></details>'+
 '<details><summary>WORLD & GRAPHICS</summary>'+
 '<label>Fog near <output data-out="fogNear"></output><input data-key="fogNear" type="range" min="1" max="400" step="1"></label>'+
 '<label>Fog far <output data-out="fogFar"></output><input data-key="fogFar" type="range" min="10" max="600" step="1"></label>'+
 '<label>Sun intensity <output data-out="sun"></output><input data-key="sun" type="range" min="0" max="5" step=".1"></label>'+
 '<label>Render quality <output data-out="quality"></output><input data-key="quality" type="range" min=".5" max="2" step=".05"></label>'+
 '<label class="debug-check">Show map <input data-key="mapVisible" type="checkbox"></label>'+
 '<label class="debug-check">Show crosshair <input data-key="crosshair" type="checkbox"></label></details>'+
 '<div class="debug-actions"><button id="debug-spawn" type="button">RESET PLAYER POSITION</button><button id="debug-center" type="button">CENTER VIEW</button></div></div>';
 document.body.appendChild(panel);
 const fmt=v=>typeof v==='number'?(Math.abs(v)<.01?v.toFixed(3):v.toFixed(2)):(v?'ON':'OFF');
 const sync=k=>{const el=panel.querySelector('[data-key="'+k+'"]');if(!el)return;const v=debugSettings[k];if(el.type==='checkbox')el.checked=!!v;else el.value=v;const out=panel.querySelector('[data-out="'+k+'"]');if(out)out.textContent=fmt(v);};
 const set=(k,v)=>{if(!applyDebugSetting(k,v))return;sync(k);try{localStorage.setItem('dust2-debug-settings',JSON.stringify(debugSettings));}catch{}};
 try{const saved=JSON.parse(localStorage.getItem('dust2-debug-settings')||'{}');Object.keys(debugSettings).forEach(k=>{if(k==='armsVisible')return;if(Object.prototype.hasOwnProperty.call(saved,k))applyDebugSetting(k,saved[k]);});debugSettings.armsVisible=true;}catch{}
 Object.keys(debugSettings).forEach(sync);
 panel.querySelectorAll('[data-key]').forEach(el=>el.addEventListener('input',()=>set(el.dataset.key,el.type==='checkbox'?el.checked:Number(el.value))));
 trigger.addEventListener('click',()=>panel.classList.toggle('hidden'));panel.querySelector('#debug-close').addEventListener('click',()=>panel.classList.add('hidden'));
 panel.querySelector('#debug-pause').addEventListener('click',()=>debugPaused=true);panel.querySelector('#debug-resume').addEventListener('click',()=>debugPaused=false);
 panel.querySelector('#debug-reset').addEventListener('click',()=>Object.entries(debugDefaults).forEach(([k,v])=>set(k,v)));
 panel.querySelector('#debug-spawn').addEventListener('click',()=>{initializeSpawnZones();playerVelocity.set(0,0,0);verticalVelocity=0;grounded=true;});
 panel.querySelector('#debug-center').addEventListener('click',()=>{yaw=Math.PI;pitch=0;});
}
createDebugMenu();

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.033);
  last = now;
  frameDelta = dt;
  update(dt);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.clearDepth();
  // Do not redraw scene.background during the viewmodel pass: Three.js would
  // paint the sky over the already-rendered Dust2 map. The world background
  // is rendered only by the world camera.
  const worldBackground = scene.background;
  scene.background = null;
  renderer.render(scene, viewmodelCamera);
  scene.background = worldBackground;
}
requestAnimationFrame(frame);

function resizeGame() {
  const width = Math.max(1, Math.round(window.innerWidth));
  const height = Math.max(1, Math.round(window.innerHeight));
  camera.aspect = width / height;
  camera.fov = debugSettings.cameraFov ?? 80;
  camera.updateProjectionMatrix();
  viewmodelCamera.aspect = width / height;
  viewmodelCamera.fov = 70;
  viewmodelCamera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, graphicsQuality, 1.0));
  renderer.setSize(width, height, false);
}
window.addEventListener('resize', resizeGame, { passive: true });
window.addEventListener('orientationchange', () => requestAnimationFrame(resizeGame), { passive: true });
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', resizeGame, { passive: true });
  window.visualViewport.addEventListener('scroll', resizeGame, { passive: true });
}
resizeGame();

document.querySelector('#enter').addEventListener('click', () => {
  if (!mapReady) return;
  active = true;
  document.querySelector('#start-screen').classList.add('hidden');
  document.querySelector('#status').textContent = 'FOREST · LIVE';
  if (isDesktopInput()) renderer.domElement.requestPointerLock?.();
  requestAnimationFrame(resizeGame);
});
