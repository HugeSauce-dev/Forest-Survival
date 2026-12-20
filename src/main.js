import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import dust2Url from '../de_dust2_-_cs_map.glb?url';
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
scene.background = new THREE.Color(0xd7e3e6);
// Keep Dust2's long competitive sightlines clear; use only distant desert haze.
scene.fog = new THREE.Fog(0xd7e3e6, 110, 245);
const camera = new THREE.PerspectiveCamera(80, innerWidth / innerHeight, 0.08, 600);
camera.rotation.order = 'YXZ';
// Camera-mounted weapon viewmodel renders in the first-person camera.
scene.add(camera);
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.35));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
renderer.shadowMap.enabled = false;
root.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xf2f5f4, 0x8a6848, 1.85));
const sun = new THREE.DirectionalLight(0xffe8ca, 2.35);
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
// World scale is expressed in metres: Dust2's longest horizontal span is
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
  const scale = maxXZ > 0 ? WORLD_MAP_MAX_SPAN / maxXZ : 1;
  model.scale.setScalar(scale);
  model.position.set(-center.x * scale, -initial.min.y * scale, -center.z * scale);
  mapRoot.add(model);
  mapRoot.updateMatrixWorld(true);

  model.traverse((obj) => {
    if (!obj.isMesh) return;
    // The imported map's merged GLB bounds are unreliable on some mobile GPUs.
    // Keep its small set of static map meshes visible instead of culling whole areas.
    obj.frustumCulled = false;
    obj.castShadow = false;
    obj.receiveShadow = false;
    if (obj.material) {
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      materials.forEach((m) => {
        if (m.map) {
          m.map.colorSpace = THREE.SRGBColorSpace;
          m.map.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
        }
        if (m.emissiveMap) m.emissiveMap.colorSpace = THREE.SRGBColorSpace;
        m.side = THREE.DoubleSide;
        // Dust2 surfaces are sunlit, weathered masonry and sand rather than metal.
        m.roughness = Math.max(m.roughness ?? 1, 0.9);
        m.metalness = Math.min(m.metalness ?? 0, 0.08);
      });
    }
    mapMeshes.push(obj);
  });

  const bounds = new THREE.Box3().setFromObject(model);
  mapBounds = bounds.clone();
  const scaledSize = bounds.getSize(new THREE.Vector3());
  worldHalf = Math.max(scaledSize.x, scaledSize.z) * 0.52; // small edge margin for spawn searches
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
  // Never leave a black/empty scene when a mobile browser cannot fetch or
  // decode the large GLB. Keep a clearly visible fallback training area so
  // the player can still enter, see the CT, and inspect the AK while the map
  // asset/deployment problem is diagnosed.
  const fallbackFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(78, 78),
    new THREE.MeshStandardMaterial({ color: 0xb99a70, roughness: 1, side: THREE.DoubleSide })
  );
  fallbackFloor.rotation.x = -Math.PI / 2;
  fallbackFloor.position.y = 0;
  fallbackFloor.receiveShadow = true;
  mapRoot.add(fallbackFloor);
  mapMeshes.push(fallbackFloor);
  const fallbackGrid = new THREE.GridHelper(78, 39, 0x66533e, 0x8c7658);
  fallbackGrid.position.y = 0.012;
  mapRoot.add(fallbackGrid);
  const fallbackBlock = (x, z, w, h, d, color) => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({ color, roughness: 0.95 })
    );
    mesh.position.set(x, h / 2, z);
    mapRoot.add(mesh);
    mapMeshes.push(mesh);
  };
  fallbackBlock(0, -9, 10, 3, 2, 0x9c805e);
  fallbackBlock(-12, 4, 3, 2, 7, 0x887153);
  fallbackBlock(12, 4, 3, 2, 7, 0x887153);
  mapBounds = new THREE.Box3(
    new THREE.Vector3(-39, 0, -39),
    new THREE.Vector3(39, 8, 39)
  );
  worldHalf = 39;
  mapFloorY = 0;
  player.x = 0;
  player.y = 0;
  player.z = 18;
  camera.position.set(0, cameraEyeHeight || 1.6, 18);
  yaw = Math.PI;
  mapReady = true;
  grounded = true;
  finishLoading('DUST2 ASSET FAILED — FALLBACK AREA');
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
let playerRadius = PLAYER_RADIUS_METERS;
let cameraCollisionRadius = CAMERA_COLLISION_RADIUS_METERS;
let cameraEyeHeight = CAMERA_EYE_HEIGHT_METERS;
let collisionEnabled = true;
let debugPaused = false;
const player = { x: 0, y: 0, z: 0, speed: 4.65 };
const playerVelocity = new THREE.Vector3();
const desiredMoveVelocity = new THREE.Vector3();
const moveAcceleration = 18.0;
const airAcceleration = 4.0;
const groundFriction = 15.0;
// Reused math objects keep the mobile frame loop allocation-light.
const moveForward = new THREE.Vector3();
const moveRight = new THREE.Vector3();
const velocityDelta = new THREE.Vector3();
const cameraEyePosition = new THREE.Vector3();
const handWorldPosition = new THREE.Vector3();
const handCameraPosition = new THREE.Vector3();
const weaponPositionOffset = new THREE.Vector3(0.02, -0.10, -0.22);
const actionLookupCache = new WeakMap();
let frameDelta = 0.016;
let ceilingProbeTimer = 0;
let cachedCeilingY = Infinity;
let cachedCeilingX = Infinity;
let cachedCeilingZ = Infinity;
let cachedCeilingPlayerY = Infinity;
const weaponViewModel = new THREE.Group();
camera.add(weaponViewModel);
weaponViewModel.position.set(0, -0.46, -0.10);
weaponViewModel.visible = true;
let akModelReady = false;
let viewBobTime = 0;

// Standalone camera-space socket for the AK viewmodel.
const weaponGrip = new THREE.Group();
weaponViewModel.add(weaponGrip);
const rifle = new THREE.Group();
rifle.position.set(0, -0.015, -0.22);
rifle.rotation.set(0, 0, 0);
weaponGrip.add(rifle);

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
        // The AK viewmodel must render in front of the world geometry.
        mat.depthTest = false;
        mat.depthWrite = false;
        mat.side = THREE.DoubleSide;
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
    // Keep the AK child socket at the animated hand anchor; a second fixed offset
    // here would move the rifle away from the wrist after its model finishes loading.
    weaponGrip.position.set(0, 0, 0);
  } catch (error) {
    console.error('Repository AK-47 model failed to load:', error);
  }
}


loadAKViewModel();

// CS2 Counter-Terrorist playable rig. The source CT has a detailed tactical
// uniform, gloves and finger joints. Retarget the shared animation packs onto
// the CT skeleton while preserving its authored materials and proportions.
let playerCharacter = null;
let characterMixer = null;
let characterActions = {};
let activeCharacterAction = null;
let firstPersonArms = null;
let firstPersonArmsMixer = null;
let firstPersonArmsActions = {};
let firstPersonArmsActiveAction = null;
let firstPersonRightHandBone = null;
let firstPersonWeaponAttached = false;
let landingActionRemaining = 0;
let rightHandBone = null;
let leftHandBone = null;
let rightFootBone = null;
let leftFootBone = null;
let headBone = null;
let worldAK = null;
let characterReady = false;
let characterLoadFailed = false;
const animationFiles = [locomotionUrl, idlesUrl, jumpsUrl, actionsUrl, combatUrl];

function buildFirstPersonArms(sourceScene) {
  const armsRoot = cloneSkinned(sourceScene);
  armsRoot.name = 'FirstPersonSoldierArms';
  armsRoot.traverse((node) => {
    if (!node.isBone || firstPersonRightHandBone) return;
    const n = normalizedBoneName(node.name);
    if (n === 'righthand' || n === 'handr' || n === 'rhand' || /right.*hand/.test(n) || /handr$/.test(n) || /hand_r/.test(n)) firstPersonRightHandBone = node;
  });
  // Cover both descriptive Mixamo names and ValveBiped-style CS2 exports.
  // In particular, ValveBiped.Bip01_L_Forearm does not contain "lowerarm".
  const armName = /(arm|shoulder|clavicle|forearm|upperarm|elbow|wrist|hand|finger|thumb|index|middle|ring|pinky|little)/i;
  let keptMeshes = 0;
  armsRoot.traverse((node) => {
    if (!node.isMesh) return;
    node.visible = false;
    if (!node.isSkinnedMesh || !node.skeleton) return;
    const geometry = node.geometry.clone();
    const skinIndex = geometry.getAttribute('skinIndex');
    const skinWeight = geometry.getAttribute('skinWeight');
    if (!skinIndex || !skinWeight) return;
    // Build the arm set from both semantic names and the actual hand
    // hierarchy. Some CS2 exports use ValveBiped bone names that do not
    // contain the plain words "arm" or "hand"; following each hand's
    // ancestors ensures the forearms, gloves and finger joints are retained.
    const armBoneIndices = new Set();
    const boneIndex = new Map(node.skeleton.bones.map((bone, index) => [bone, index]));
    const handBones = [];
    node.skeleton.bones.forEach((bone, index) => {
      const n = normalizedBoneName(bone.name);
      if (armName.test(n)) armBoneIndices.add(index);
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
    if (!armBoneIndices.size) return;
    const sourceIndex = geometry.index;
    const indices = sourceIndex
      ? Array.from(sourceIndex.array)
      : Array.from({ length: geometry.getAttribute('position').count }, (_, i) => i);
    const armInfluence = (vertex) => {
      let total = 0;
      for (let slot = 0; slot < 4; slot++) {
        if (armBoneIndices.has(skinIndex.getComponent(vertex, slot))) {
          total += skinWeight.getComponent(vertex, slot);
        }
      }
      return total;
    };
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
    if (!armOnlyIndices.length) return;
    geometry.setIndex(armOnlyIndices);
    geometry.clearGroups();
    rebuiltGroups.forEach(group => geometry.addGroup(group.start, group.count, group.materialIndex));
    node.geometry = geometry;
    node.visible = true;
    node.frustumCulled = false;
    node.renderOrder = 20;
    keptMeshes++;
    console.info('First-person CT arm mesh extracted:', node.name, 'triangles:', armOnlyIndices.length / 3);
  });
  if (!keptMeshes) {
    console.warn('No arm-weighted soldier triangles found for first-person view.');
    return null;
  }
  const sourceBounds = new THREE.Box3().setFromObject(sourceScene);
  const sourceSize = sourceBounds.getSize(new THREE.Vector3());
  const sourceCenter = sourceBounds.getCenter(new THREE.Vector3());
  const sourceHeight = sourceSize.y || PLAYER_HEIGHT_METERS;
  const armsScale = PLAYER_HEIGHT_METERS / sourceHeight;
  armsRoot.scale.setScalar(armsScale);
  // Frame the extracted arm geometry itself, not the full-body bounds.
  // Using the full CT model's floor/height to place this partial mesh can put
  // the forearms below the mobile camera frustum even while the AK remains
  // visible. Normalize the actual retained sleeves/gloves/fingers into a
  // predictable lower-screen first-person socket.
  armsRoot.scale.setScalar(armsScale);
  armsRoot.position.set(0, 0, 0);
  armsRoot.rotation.y = Math.PI;
  armsRoot.updateMatrixWorld(true);
  const extractedArmBounds = new THREE.Box3().setFromObject(armsRoot);
  if (!extractedArmBounds.isEmpty()) {
    const armCenter = extractedArmBounds.getCenter(new THREE.Vector3());
    armsRoot.position.set(
      -armCenter.x,
      -0.48 - extractedArmBounds.max.y,
      -0.78 - armCenter.z
    );
  }
  armsRoot.visible = true;
  armsRoot.renderOrder = 20;
  armsRoot.traverse((node) => {
    if (node.isSkinnedMesh && node.visible) {
      node.frustumCulled = false;
      node.renderOrder = 20;
      node.material = Array.isArray(node.material)
        ? node.material.map((material) => {
            const viewMaterial = material.clone();
            // First-person arms are a camera-space viewmodel, like CS2:
            // draw them over the world so nearby map geometry cannot hide them.
            viewMaterial.depthTest = false;
            viewMaterial.depthWrite = false;
            viewMaterial.side = THREE.DoubleSide;
            viewMaterial.needsUpdate = true;
            return viewMaterial;
          })
        : node.material.clone();
      if (!Array.isArray(node.material)) {
        node.material.depthTest = false;
        node.material.depthWrite = false;
        node.material.side = THREE.DoubleSide;
        node.material.needsUpdate = true;
      }
    }
  });
  camera.add(armsRoot);
  return armsRoot;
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

function findCharacterAction(requested) {
  return findActionEntry(characterActions, requested);
}

// Prefer authored armed directional locomotion when the animation pack
// contains it. A generic armed walk/run remains the safe fallback.
function findDirectionalCharacterAction(side, forward, running) {
  const direction = Math.abs(side) > Math.abs(forward) * 1.15
    ? (side < 0 ? 'left' : 'right')
    : (forward < -0.35 ? 'back' : null);
  if (!direction) return null;
  const names = Object.keys(characterActions);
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

// Keep animated feet in contact with the actual Dust2 collision surface.
// The previous frame's correction is removed before the mixer advances so
// the IK offset never accumulates or fights the authored walk/run cycle.
function applyFootGrounding(dt) {
  if (!playerCharacter || !grounded) return;
  const maxCorrection = 0.20;
  for (const foot of [leftFootBone, rightFootBone]) {
    if (!foot) continue;
    const previous = foot.userData.groundingOffsetLocal;
    if (previous) {
      foot.position.sub(previous);
      previous.set(0, 0, 0);
    } else {
      foot.userData.groundingOffsetLocal = new THREE.Vector3();
    }
    playerCharacter.updateMatrixWorld(true);
    const footWorld = foot.getWorldPosition(new THREE.Vector3());
    downRay.set(new THREE.Vector3(footWorld.x, footWorld.y + 0.22, footWorld.z), down);
    downRay.far = 0.62;
    const hits = downRay.intersectObjects(mapMeshes, false);
    const floor = hits.find((hit) => {
      if (!hit.face) return false;
      normalMatrix.getNormalMatrix(hit.object.matrixWorld);
      const normal = hit.face.normal.clone().applyMatrix3(normalMatrix).normalize();
      return normal.y >= Math.cos(55 * Math.PI / 180) &&
        hit.point.y <= footWorld.y + 0.22 &&
        hit.point.y >= footWorld.y - 0.40;
    });
    if (!floor) continue;
    const correctionY = THREE.MathUtils.clamp(floor.point.y + 0.035 - footWorld.y, -maxCorrection, maxCorrection);
    const parentQuaternion = foot.parent.getWorldQuaternion(new THREE.Quaternion());
    const localCorrection = new THREE.Vector3(0, correctionY, 0)
      .applyQuaternion(parentQuaternion.invert());
    foot.position.add(localCorrection);
    foot.userData.groundingOffsetLocal.copy(localCorrection);
  }
}

// Add a small weapon-grip curl to the individual finger joints. The
// animation packs do not consistently include finger posing, so this keeps
// the fingers wrapped around the rifle without replacing arm animations.
const weaponFingerGripOffsets = new Map();
const weaponFingerGripBones = new WeakMap();
const weaponFingerGripAxis = new THREE.Vector3(1, 0, 0);
function applyWeaponFingerGrip(root, remove = false) {
  if (!root) return;
  let fingerBones = weaponFingerGripBones.get(root);
  if (!fingerBones) {
    fingerBones = [];
    root.traverse((bone) => {
      if (!bone.isBone) return;
      const name = normalizedBoneName(bone.name);
      if (/(thumb|index|middle|ring|pinky|little)/.test(name)) fingerBones.push({bone, name});
    });
    weaponFingerGripBones.set(root, fingerBones);
  }
  for (const {bone, name} of fingerBones) {
    if (remove) {
      const previous = weaponFingerGripOffsets.get(bone);
      if (previous) bone.quaternion.multiply(previous.clone().invert());
      continue;
    }
    // Curl each phalanx slightly; use a gentler bend for the thumb so it
    // opposes the fingers instead of folding into the palm.
    const amount = name.includes('thumb') ? 0.34 : 0.48;
    const offset = new THREE.Quaternion().setFromAxisAngle(weaponFingerGripAxis, amount);
    bone.quaternion.multiply(offset);
    weaponFingerGripOffsets.set(bone, offset);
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
  const next = findCharacterAction(name);
  if (next && activeCharacterAction !== next) {
    activeCharacterAction = transitionAction(next, activeCharacterAction, isLanding, blend);
  }
  const armNext = findActionEntry(firstPersonArmsActions, name);
  if (armNext && firstPersonArmsActiveAction !== armNext) {
    firstPersonArmsActiveAction = transitionAction(armNext, firstPersonArmsActiveAction, isLanding, blend);
  }
}

async function loadPlayableCharacter() {
  try {
    const loader = new GLTFLoader();
    const soldierGltf = await loader.loadAsync(soldierModelUrl);
    playerCharacter = cloneSkinned(soldierGltf.scene);
    playerCharacter.updateMatrixWorld(true);
    // Rebase the imported GLB around the feet and horizontal body center so
    // the controller's x/z position is the character's actual center.
    const bounds = new THREE.Box3().setFromObject(playerCharacter);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const scale = size.y > 0 ? PLAYER_HEIGHT_METERS / size.y : 1;
    playerCharacter.scale.setScalar(scale);
    playerCharacter.userData.footOffset = bounds.min.y * scale;
    playerCharacter.userData.centerOffsetX = center.x * scale;
    playerCharacter.userData.centerOffsetZ = center.z * scale;
    playerCharacter.position.set(
      player.x - playerCharacter.userData.centerOffsetX,
      player.y - playerCharacter.userData.footOffset,
      player.z - playerCharacter.userData.centerOffsetZ
    );
    // The soldier asset faces local +Z; camera yaw faces local -Z.
    playerCharacter.rotation.y = yaw + Math.PI;
    playerCharacter.traverse((node) => {
      if (node.isMesh) {
        node.frustumCulled = false;
        node.castShadow = false;
        node.receiveShadow = true;
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        mats.forEach((mat) => {
          if (!mat) return;
          if (mat.map) mat.map.colorSpace = THREE.SRGBColorSpace;
          if (mat.emissiveMap) mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
          // Keep authored PBR roughness/metalness values intact; only make
          // thin uniform/gear surfaces render from either side.
          mat.side = THREE.DoubleSide;
          mat.needsUpdate = true;
        });
      }
      if (node.isBone) {
        const n = normalizedBoneName(node.name);
        if (!rightHandBone && (n === 'righthand' || n === 'handr' || n === 'rhand' || /right.*hand/.test(n))) rightHandBone = node;
        if (!leftHandBone && (n === 'lefthand' || n === 'handl' || n === 'lhand' || /left.*hand/.test(n) || /handl$/.test(n) || /hand_l/.test(n))) leftHandBone = node;
        if (!rightFootBone && (/right.*foot/.test(n) || /footr$/.test(n) || n === 'rfoot' || n === 'ankler')) rightFootBone = node;
        if (!leftFootBone && (/left.*foot/.test(n) || /footl$/.test(n) || n === 'lfoot' || n === 'anklel')) leftFootBone = node;
        if (!headBone && (n === 'head' || n.startsWith('head'))) headBone = node;
      }
    });
    scene.add(playerCharacter);

    // Extract the actual soldier's arm/hand/finger triangles into a
    // camera-space skinned viewmodel. Its original skeleton is kept intact.
    firstPersonArms = buildFirstPersonArms(soldierGltf.scene);
    // Drive the first-person AK from the extracted, animated CT right-hand
    // bone. The old fixed camera socket left the weapon disconnected from the
    // gloves, which made the hands visibly miss the rifle during idle/movement.
    camera.add(weaponViewModel);
    weaponGrip.position.set(-0.015, 0.005, -0.075);
    firstPersonWeaponAttached = Boolean(firstPersonArms && firstPersonRightHandBone);
    if (!firstPersonWeaponAttached) {
      console.warn('CT right-hand bone was not found; using fallback AK socket.');
    }
    // This is a first-person controller. Hide the world-space body from the
    // player's camera at every pitch angle so looking down cannot reveal the
    // CT torso, legs, or feet intersecting the camera. The separately cloned
    // camera-space arms and AK remain visible as the CS2-style viewmodel.
    // Keep the full animated rig updating for its hand/weapon and movement data.
    playerCharacter.visible = false;

    // Attach a world-space copy of the repository AK to the soldier's right
    // hand. The first-person AK remains a separate camera-space viewmodel.
    const akGltf = await loader.loadAsync(akModelUrl);
    worldAK = cloneSkinned(akGltf.scene);
    worldAK.updateMatrixWorld(true);
    const weaponBounds = new THREE.Box3().setFromObject(worldAK);
    const weaponSize = weaponBounds.getSize(new THREE.Vector3());
    const weaponLength = Math.max(weaponSize.x, weaponSize.y, weaponSize.z);
    // Normalize the world rifle to a believable shoulder-to-muzzle length.
    worldAK.scale.setScalar(weaponLength > 0 ? 0.78 / weaponLength : 0.24);
    worldAK.position.set(0.055, 0.025, 0.04);
    worldAK.rotation.set(0, Math.PI, 0);
    if (rightHandBone) rightHandBone.add(worldAK);
    else playerCharacter.add(worldAK);

    characterMixer = new THREE.AnimationMixer(playerCharacter);
    if (firstPersonArms) firstPersonArmsMixer = new THREE.AnimationMixer(firstPersonArms);
    for (const url of animationFiles) {
      const pack = await loader.loadAsync(url);
      for (const clip of pack.animations || []) {
        const retargeted = retargetAnimationClip(clip, playerCharacter, url);
        if (!retargeted) continue;
        characterActions[clip.name] = characterMixer.clipAction(retargeted);
        if (firstPersonArmsMixer) {
          const armClip = retargetAnimationClip(clip, firstPersonArms, url, true);
          if (armClip) firstPersonArmsActions[clip.name] = firstPersonArmsMixer.clipAction(armClip);
        }
      }
    }
    const availableActions = Object.keys(characterActions);
    console.info('Playable CS2 CT animation clips loaded:', availableActions);
    console.info('Retargeted CS2 CT action count:', availableActions.length,
      'first-person arm action count:', Object.keys(firstPersonArmsActions).length);
    if (!availableActions.length) {
      console.error('No animation tracks could be retargeted to the CS2 CT rig. Check that the animation packs use the soldier skeleton.');
    }
    characterReady = true;
    // Start the body and camera-space arms in the same authored rifle-ready
    // idle pose. Starting only the world rig leaves the first-person hands in
    // their bind pose until the first movement-state transition.
    const idleAction = findCharacterAction('Rifle Idle') || findCharacterAction('Idle')
      || findCharacterAction('Stand') || (availableActions.length ? characterActions[availableActions[0]] : null);
    const armIdleAction = findActionEntry(firstPersonArmsActions, 'Rifle Idle')
      || findActionEntry(firstPersonArmsActions, 'Idle')
      || findActionEntry(firstPersonArmsActions, 'Stand');
    if (idleAction) {
      idleAction.reset().setLoop(THREE.LoopRepeat, Infinity).play();
      activeCharacterAction = idleAction;
    } else {
      console.error('CS2 CT character loaded without a usable animation action.');
    }
    if (armIdleAction) {
      armIdleAction.reset().setLoop(THREE.LoopRepeat, Infinity).play();
      firstPersonArmsActiveAction = armIdleAction;
    } else {
      console.warn('No matching first-person arm idle clip; the extracted CT arms will use their bind pose.');
    }
    if (firstPersonArms) {
      firstPersonArms.updateMatrixWorld(true);
      applyWeaponFingerGrip(firstPersonArms);
    }
  } catch (error) {
    characterLoadFailed = true;
    console.error('CS2 CT soldier / animation integration failed:', error);
  }
}
loadPlayableCharacter();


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
  if (!active || e.clientX < innerWidth * 0.38) return;
  lookId = e.pointerId; lastX = e.clientX; lastY = e.clientY;
  try { renderer.domElement.setPointerCapture(e.pointerId); } catch {}
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (e.pointerId !== lookId) return;
  const dx = e.clientX - lastX, dy = e.clientY - lastY;
  lastX = e.clientX; lastY = e.clientY;
  yaw -= dx * 0.004;
  pitch = THREE.MathUtils.clamp(pitch - dy * 0.003, -1.08, 1.08);
});
function stopLook(e) { if (e.pointerId === lookId) lookId = null; }
renderer.domElement.addEventListener('pointerup', stopLook);
renderer.domElement.addEventListener('pointercancel', stopLook);

function canMove(x, z, dx, dz) {
  if (!collisionEnabled) return true;
  const edgeMargin = playerRadius * 0.75;
  if (mapBounds && (x < mapBounds.min.x + edgeMargin || x > mapBounds.max.x - edgeMargin ||
      z < mapBounds.min.z + edgeMargin || z > mapBounds.max.z - edgeMargin)) return false;
  if (!mapBounds && (Math.abs(x) > worldHalf || Math.abs(z) > worldHalf)) return false;
  const len = Math.hypot(dx, dz);
  if (len < 0.0001) return true;

  // Reject destinations whose player capsule overlaps nearby wall/box faces.
  // This occupancy test also catches the case where movement starts inside a
  // box: a forward-only sweep can otherwise point away from the nearest face.
  const feetY = player.y;
  const radius = playerRadius;
  // Four capsule sample heights cover feet, torso, shoulders, and head.
  const heights = [0.10, 0.38, 0.68, 0.94].map(fraction => PLAYER_HEIGHT_METERS * fraction);
  const offsets = [-radius, 0, radius];
  // Sixteen radial samples prevent the capsule slipping through diagonal corners.
  const radialDirs = Array.from({length:16}, (_,i) => {
    const angle = i * Math.PI / 8;
    return new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
  });
  const isBlockingWall = (hit) => {
    if (!hit.face) return true;
    normalMatrix.getNormalMatrix(hit.object.matrixWorld);
    const n = hit.face.normal.clone().applyMatrix3(normalMatrix).normalize();
    // Walkable floors, stair treads, and ramps must not stop horizontal movement.
    return Math.abs(n.y) < Math.cos(55 * Math.PI / 180);
  };
  for (const height of heights) {
    const origin = new THREE.Vector3(x, feetY + height, z);
    for (const dir of radialDirs) {
      raycaster.set(origin, dir);
      raycaster.far = radius;
      const nearby = raycaster.intersectObjects(mapMeshes, false);
      if (nearby.some(hit => hit.distance < radius - 0.025 && isBlockingWall(hit))) return false;
    }
  }

  // Sweep the full capsule forward at each height and side offset.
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
      if (hits.some(hit => hit.distance < raycaster.far && isBlockingWall(hit))) return false;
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
      ceilingRay.far = PLAYER_HEADROOM_METERS;
      const overhead = ceilingRay.intersectObjects(mapMeshes, false);
      if (overhead.length && overhead[0].distance < PLAYER_HEADROOM_METERS) return false;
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
  // CS2 Dust II overview positions (normalized radar coordinates): CT spawn
  // at 0.62/0.21 and T spawn at 0.39/0.91. Radar Y runs top-to-bottom,
  // opposite the imported GLB's positive Z direction.
  const mapWidth = mapBounds.max.x - mapBounds.min.x;
  const mapDepth = mapBounds.max.z - mapBounds.min.z;
  const radarToWorld = (u, v) => ({
    x: mapBounds.min.x + u * mapWidth,
    z: mapBounds.max.z - v * mapDepth
  });
  const ct = radarToWorld(0.62, 0.21);
  const terrorist = radarToWorld(0.39, 0.91);
  teamASpawn = findSafeSpawn(ct.x, ct.z) || findSafeSpawn(-worldHalf * .62, 0);
  teamBSpawn = findSafeSpawn(terrorist.x, terrorist.z) || findSafeSpawn(worldHalf * .62, 0);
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
  if (!active || !mapReady || debugPaused) return;
  const wasGrounded = grounded;
  // CS2-style ground movement: analog input controls requested speed,
  // acceleration is quick but not instantaneous, and releasing the stick
  // applies strong ground friction. Air steering is deliberately weaker.
  let sx = moveX;
  let sy = moveY;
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
      const reachableBelow = heightDelta >= -1.85;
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

  // Synchronize the complete soldier rig only after movement and floor
  // resolution. This removes the one-frame body/camera offset on every move.
  if (characterReady && playerCharacter) {
    playerCharacter.position.set(
      player.x - (playerCharacter.userData.centerOffsetX || 0),
      player.y - (playerCharacter.userData.footOffset || 0),
      player.z - (playerCharacter.userData.centerOffsetZ || 0)
    );
    playerCharacter.rotation.y = yaw + Math.PI;
    const movingNow = Math.hypot(sx, sy) > 0.12;
    // A real landing transition gets its own one-shot clip before returning
    // to the armed idle/walk state. Jump and fall remain separate phases.
    if (!wasGrounded && grounded) {
      const landing = findCharacterAction('Landing');
      landingActionRemaining = landing ? landing.getClip().duration : 0;
      if (landing) setCharacterAction('Landing');
      else setCharacterAction('Rifle Idle');
    } else if (landingActionRemaining > 0) {
      landingActionRemaining = Math.max(0, landingActionRemaining - dt);
      if (landingActionRemaining === 0) setCharacterAction('Rifle Idle');
    } else if (!grounded) {
      setCharacterAction(verticalVelocity > 0 ? 'Jump' : 'Fall');
    } else if (movingNow) {
      const forwardInput = -sy;
      const sideInput = sx;
      // CS2 has no sprint button: full stick travel is the normal armed
      // movement pace; partial analog input selects the slower walk cycle.
      const running = inputMagnitude > 0.72;
      const directionalAction = findDirectionalCharacterAction(sideInput, forwardInput, running);
      // Preserve rifle-ready poses during side/back movement whenever the
      // pack supplies them; otherwise use the existing armed walk/run clips.
      if (directionalAction) setCharacterAction(directionalAction, 0.30);
      else setCharacterAction(running ? 'Run' : 'Walk', 0.30);
    } else {
      setCharacterAction('Rifle Idle', 0.32);
    }
    // Remove last frame's procedural curl before the animation mixer runs,
    // then reapply it afterward so animated finger tracks remain additive.
    applyWeaponFingerGrip(firstPersonArms, true);
    // The full-body CT mesh and its world AK are intentionally hidden in
    // first person. Only advance the visible camera-space arm rig.
    if (firstPersonArmsMixer) firstPersonArmsMixer.update(dt);
    applyWeaponFingerGrip(firstPersonArms);
    // Update only the visible camera-space rig; hidden full-body bones do not
    // need per-frame matrix/foot-IK work in first-person mode.
    if (firstPersonArms) firstPersonArms.updateMatrixWorld(true);
  }

  const moving = playerVelocity.length() > 0.12;
  // CS2-style first-person presentation: compact lower-right weapon,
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
  // The AK remains at a stable camera-space position. This avoids the
  // large model-space offsets and animated bone rotations that could move it
  // outside the view. The first-person hands continue to animate separately.
  if (firstPersonWeaponAttached && firstPersonArms && firstPersonRightHandBone) {
    // The arm rig is parented to the camera, so convert the animated hand's
    // world position back into camera-local space before positioning the AK.
    // Keep the rifle camera-facing; the hand position supplies the follow
    // motion while the authored rifle-ready arm clips pose both hands around it.
    firstPersonArms.updateMatrixWorld(true);
    firstPersonRightHandBone.getWorldPosition(handWorldPosition);
    handCameraPosition.copy(handWorldPosition);
    camera.worldToLocal(handCameraPosition);
    weaponViewModel.position.copy(handCameraPosition);
    // The weapon origin is the right wrist. Keep the trigger/grip just ahead
    // of the palm while the muzzle extends forward; avoid the previous large
    // offset that separated the glove from the rifle.
    weaponPositionOffset.set(0.015 + weaponSwayX, -0.025 + weaponSwayY, -0.035);
    weaponViewModel.position.add(weaponPositionOffset);
    weaponViewModel.rotation.set(-pitch * 0.012, 0, weaponSwayRoll);
  } else {
    weaponViewModel.position.set(0.16 + weaponSwayX, -0.34 + weaponSwayY, -0.66);
    weaponViewModel.rotation.set(-pitch * 0.012, 0, weaponSwayRoll);
  }
  // Viewmodel visibility/material flags are configured once when assets load.
  document.querySelector('#coords').textContent = Math.round(player.x) + ', ' + Math.round(player.z);
}

function createDebugMenu(){
const trigger=document.createElement('button');trigger.id='debug-toggle';trigger.type='button';trigger.textContent='DEBUG';document.body.appendChild(trigger);
const panel=document.createElement('section');panel.id='debug-panel';panel.className='hidden';panel.innerHTML="<header class='debug-header'><div><b>GAME DEBUG</b><small>LIVE SETTINGS</small></div><button id='debug-close' type='button'>×</button></header><div class='debug-actions'><button id='debug-pause' type='button'>PAUSE GAME</button><button id='debug-resume' type='button'>RESUME</button></div><details open><summary>AK / VIEWMODEL</summary><label>Gun left / right <output data-out='gunX'></output><input data-key='gunX' type='range' min='-.8' max='.8' step='.01'></label><label>Gun up / down <output data-out='gunY'></output><input data-key='gunY' type='range' min='-.6' max='.6' step='.01'></label><label>Gun near / far <output data-out='gunZ'></output><input data-key='gunZ' type='range' min='-1.5' max='-.2' step='.01'></label><label>Gun pitch <output data-out='gunPitch'></output><input data-key='gunPitch' type='range' min='-1.5' max='1.5' step='.01'></label><label>Gun yaw <output data-out='gunYaw'></output><input data-key='gunYaw' type='range' min='-3.14' max='3.14' step='.01'></label><label>Gun roll <output data-out='gunRoll'></output><input data-key='gunRoll' type='range' min='-1.5' max='1.5' step='.01'></label><label>Weapon height <output data-out='weaponY'></output><input data-key='weaponY' type='range' min='-.9' max='-.1' step='.01'></label></details><details><summary>WORLD & GRAPHICS</summary><label>Fog near <output data-out='fogNear'></output><input data-key='fogNear' type='range' min='10' max='250' step='1'></label><label>Fog far <output data-out='fogFar'></output><input data-key='fogFar' type='range' min='50' max='500' step='1'></label><label>Sun intensity <output data-out='sun'></output><input data-key='sun' type='range' min='0' max='5' step='.1'></label></details><footer><button id='debug-reset' type='button'>RESET DEFAULTS</button></footer>";document.body.appendChild(panel);
const defaults={crosshair:true,gunX:0,gunY:-.015,gunZ:-.22,gunPitch:0,gunYaw:0,gunRoll:0,weaponY:-.46,fogNear:110,fogFar:245,sun:2.35};const controls={};
const apply=(k,v)=>{switch(k){case'crosshair':document.querySelector('#crosshair').style.display=v?'block':'none';break;case'gunX':rifle.position.x=v;break;case'gunY':rifle.position.y=v;break;case'gunZ':rifle.position.z=v;break;case'gunPitch':rifle.rotation.x=v;break;case'gunYaw':rifle.rotation.y=v;break;case'gunRoll':rifle.rotation.z=v;break;case'weaponY':weaponViewModel.position.y=v;break;case'fogNear':scene.fog.near=v;break;case'fogFar':scene.fog.far=Math.max(v,scene.fog.near+1);break;case'sun':sun.intensity=v;break;}};
const fmt=v=>typeof v==='number'?(Math.abs(v)<1?v.toFixed(2):v.toFixed(1)):'';
Object.entries(defaults).forEach(([k,v])=>{const el=panel.querySelector('[data-key="'+k+'"]');if(!el)return;controls[k]=el;if(el.type==='checkbox')el.checked=v;else el.value=v;const out=panel.querySelector('[data-out="'+k+'"]');if(out)out.textContent=fmt(v);el.addEventListener('input',()=>{const n=el.type==='checkbox'?el.checked:Number(el.value);apply(k,n);if(out)out.textContent=fmt(n);});});
const reset=()=>Object.entries(defaults).forEach(([k,v])=>{const el=controls[k];if(!el)return;if(el.type==='checkbox')el.checked=v;else el.value=v;const out=panel.querySelector('[data-out="'+k+'"]');if(out)out.textContent=fmt(v);apply(k,v);});
trigger.addEventListener('click',()=>panel.classList.toggle('hidden'));panel.querySelector('#debug-close').addEventListener('click',()=>panel.classList.add('hidden'));panel.querySelector('#debug-pause').addEventListener('click',()=>debugPaused=true);panel.querySelector('#debug-resume').addEventListener('click',()=>debugPaused=false);panel.querySelector('#debug-reset').addEventListener('click',reset);}
createDebugMenu();

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.033);
  last = now;
  frameDelta = dt;
  update(dt);
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.fov = 80;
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
