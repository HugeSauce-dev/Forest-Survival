import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import "./style.css";

const app = document.querySelector<HTMLDivElement>("#app")!;
const startScreen = document.querySelector<HTMLDivElement>("#start")!;
const startButton = document.querySelector<HTMLButtonElement>("#start-button")!;
const healthLabel = document.querySelector<HTMLElement>("#health")!;
const staminaLabel = document.querySelector<HTMLElement>("#stamina")!;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa9c3ce);
scene.fog = new THREE.FogExp2(0xa9c3ce, 0.0065);
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 450);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.7));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
app.prepend(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xdce9f2, 0x394333, 1.25));
const sun = new THREE.DirectionalLight(0xffedcf, 2.0);
sun.position.set(-65, 100, 35);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -100; sun.shadow.camera.right = 100;
sun.shadow.camera.top = 100; sun.shadow.camera.bottom = -100;
scene.add(sun);

const terrainSize = 260;
const segments = 150;
const heights: number[][] = [];
function terrainHeight(x: number, z: number): number {
  const broad = Math.sin(x * 0.025) * 2.7 + Math.cos(z * 0.021) * 2.4;
  const ridge = Math.sin((x + z) * 0.012) * 4.5;
  const detail = Math.sin(x * 0.075 + z * 0.04) * 0.65 + Math.cos(z * 0.09 - x * 0.03) * 0.55;
  const mountain = Math.max(0, 1 - Math.hypot(x - 68, z + 78) / 105);
  return broad + ridge + detail + mountain * mountain * 38;
}
const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segments, segments);
terrainGeo.rotateX(-Math.PI / 2);
const pos = terrainGeo.attributes.position as THREE.BufferAttribute;
const physicsVertices = new Float32Array(pos.count * 3);
for (let i = 0; i < pos.count; i++) {
  const x = pos.getX(i), z = pos.getZ(i), y = terrainHeight(x, z);
  pos.setY(i, y);
  physicsVertices[i * 3] = x; physicsVertices[i * 3 + 1] = y; physicsVertices[i * 3 + 2] = z;
}
terrainGeo.computeVertexNormals();

// Procedural terrain color: darker damp hollows, sunlit grass, exposed rocky slopes.
const terrainColors = new Float32Array(pos.count * 3);
const normalAttr = terrainGeo.attributes.normal as THREE.BufferAttribute;
const lowland = new THREE.Color(0x344c32);
const meadow = new THREE.Color(0x64784a);
const highland = new THREE.Color(0x777866);
const cliff = new THREE.Color(0x68675c);
for (let i = 0; i < pos.count; i++) {
  const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i);
  const noise = Math.sin(x * 0.31 + z * 0.17) * 0.5 + Math.cos(z * 0.27 - x * 0.13) * 0.5;
  const slope = 1 - normalAttr.getY(i);
  const color = lowland.clone().lerp(meadow, THREE.MathUtils.clamp(0.52 + noise * 0.22 + y * 0.006, 0, 1));
  if (y > 13) color.lerp(highland, THREE.MathUtils.clamp((y - 13) / 35, 0, 0.65));
  color.lerp(cliff, THREE.MathUtils.clamp((slope - 0.16) * 1.8, 0, 0.78));
  const trail = Math.max(0, 1 - trailDistance(x, z) / 3.2);
  const earth = new THREE.Color(0x66513a);
  color.lerp(earth, trail * 0.92);
  terrainColors[i * 3] = color.r;
  terrainColors[i * 3 + 1] = color.g;
  terrainColors[i * 3 + 2] = color.b;
}
terrainGeo.setAttribute("color", new THREE.BufferAttribute(terrainColors, 3));
const terrain = new THREE.Mesh(terrainGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
terrain.receiveShadow = true;
scene.add(terrain);

const indices = terrainGeo.index!.array;
const physicsIndices = new Uint32Array(indices.length);
for (let i = 0; i < indices.length; i++) physicsIndices[i] = indices[i];
const worldPromise = RAPIER.init().then(() => {
  const world = new RAPIER.World({ x: 0, y: -19.5, z: 0 });
  const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  world.createCollider(RAPIER.ColliderDesc.trimesh(physicsVertices, physicsIndices), groundBody);
  return world;
});

function seeded(i: number): number { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); }

// Full mixed woodland tree system: individual tapered trunks, exposed roots,
// branching limbs, layered broadleaf crowns and tiered conifer silhouettes.
// Every part is instanced so the forest remains practical on Android.
const trunkGeo = new THREE.CylinderGeometry(.13, .54, 8.6, 11, 6);
const trunkPosition = trunkGeo.attributes.position as THREE.BufferAttribute;
for (let i = 0; i < trunkPosition.count; i++) {
  const y = trunkPosition.getY(i);
  const angle = Math.atan2(trunkPosition.getZ(i), trunkPosition.getX(i));
  const bend = Math.sin(y * .31 + angle) * .045 * (y + 4.3) / 8.6;
  trunkPosition.setX(i, trunkPosition.getX(i) + bend);
  trunkPosition.setZ(i, trunkPosition.getZ(i) + Math.cos(y * .27 + angle) * .035 * (y + 4.3) / 8.6);
}
trunkGeo.computeVertexNormals();
const trunkMaterials = [0x493727, 0x59412c, 0x674a31, 0x51402f].map(c =>
  new THREE.MeshStandardMaterial({ color: c, roughness: 1 })
);
const branchGeo = new THREE.CylinderGeometry(.025, .145, 1, 7, 1);
const branchMaterials = [0x493727, 0x5c432e].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 1 }));
// A small rosette of individually shaped leaves replaces the old solid blob.
// Each leaflet is a gently cupped, pointed blade with a raised central rib.
function makeLeafClusterGeometry(): THREE.BufferGeometry {
  const vertices: number[] = [];
  const addLeaf = (direction: THREE.Vector3, length: number, width: number, twist: number) => {
    const axis = direction.clone().normalize();
    const side = new THREE.Vector3().crossVectors(axis, new THREE.Vector3(0, 0, 1));
    if (side.lengthSq() < .001) side.set(1, 0, 0);
    side.normalize().applyAxisAngle(axis, twist);
    const up = new THREE.Vector3().crossVectors(side, axis).normalize();
    const base = new THREE.Vector3(0, 0, 0);
    const shoulder = axis.clone().multiplyScalar(length * .48);
    const tip = axis.clone().multiplyScalar(length);
    const left = shoulder.clone().addScaledVector(side, width);
    const right = shoulder.clone().addScaledVector(side, -width);
    const rib = shoulder.clone().addScaledVector(up, width * .16);
    const leftBase = base.clone().addScaledVector(side, width * .18);
    const rightBase = base.clone().addScaledVector(side, -width * .18);
    const faces = [
      leftBase, left, rib, leftBase, rib, base,
      rib, right, rightBase, rib, rightBase, base,
      left, tip, rib, tip, right, rib
    ];
    for (const p of faces) vertices.push(p.x, p.y, p.z);
  };
  for (let i = 0; i < 9; i++) {
    const angle = i * Math.PI * 2 / 9;
    const elevation = i % 3 === 0 ? .68 : (i % 3 === 1 ? .28 : -.08);
    const direction = new THREE.Vector3(Math.cos(angle), elevation, Math.sin(angle));
    addLeaf(direction, .72 + (i % 4) * .075, .22 + (i % 3) * .025, angle * .37);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  return geometry;
}
const leafGeo = makeLeafClusterGeometry();
const leafMaterials = [0x203b29, 0x2b4930, 0x35583a, 0x426342, 0x4a6843].map(c =>
  new THREE.MeshStandardMaterial({ color: c, roughness: 1 })
);
const pineGeo = new THREE.ConeGeometry(1.75, 3.5, 9, 2);
const pineMaterials = [0x1d382a, 0x254531, 0x2d5035, 0x36583b].map(c =>
  new THREE.MeshStandardMaterial({ color: c, roughness: 1 })
);
const trunkBatches = trunkMaterials.map(m => new THREE.InstancedMesh(trunkGeo, m, 620));
const branchBatches = branchMaterials.map(m => new THREE.InstancedMesh(branchGeo, m, 620 * 36));
const leafBatches = leafMaterials.map(m => new THREE.InstancedMesh(leafGeo, m, 620 * 9));
const pineBatches = pineMaterials.map(m => new THREE.InstancedMesh(pineGeo, m, 620 * 6));
[...trunkBatches, ...branchBatches, ...leafBatches, ...pineBatches].forEach(m => {
  m.castShadow = true; m.receiveShadow = true;
});
const dummy = new THREE.Object3D();
const upAxis = new THREE.Vector3(0, 1, 0);
const branchDirection = new THREE.Vector3();
const startPoint = new THREE.Vector3();
const endPoint = new THREE.Vector3();
const treePositions: Array<{x:number; z:number}> = [];
const trunkCounts = trunkBatches.map(() => 0);
const branchCounts = branchBatches.map(() => 0);
const leafCounts = leafBatches.map(() => 0);
const pineCounts = pineBatches.map(() => 0);
let treeCount = 0;
let branchNumber = 0;
function trailOffset(z: number): number { return Math.sin(z * 0.035) * 8 + Math.sin(z * 0.012) * 5; }
function trailDistance(x: number, z: number): number { return Math.abs(x - trailOffset(z)); }

function addBranch(batchIndex: number, from: THREE.Vector3, to: THREE.Vector3, thickness: number, salt: number) {
  branchDirection.subVectors(to, from);
  dummy.position.copy(from).add(to).multiplyScalar(.5);
  dummy.quaternion.setFromUnitVectors(upAxis, branchDirection.clone().normalize());
  dummy.scale.set(thickness, branchDirection.length(), thickness);
  dummy.updateMatrix();
  branchBatches[batchIndex].setMatrixAt(branchCounts[batchIndex]++, dummy.matrix);
  branchNumber++;
}

// Natural density pockets, clearings and the existing winding footpath.
for (let i = 0; i < 8000 && treeCount < 620; i++) {
  const x = (seeded(i + 10) - .5) * 246;
  const z = (seeded(i + 900) - .5) * 246;
  if (Math.hypot(x, z) < 12 || trailDistance(x, z) < 5.2) continue;
  const patch = (Math.sin(x * .045 + z * .018) + Math.cos(z * .052 - x * .023) + Math.sin((x-z)*.031)) / 3;
  if (seeded(i + 1200) > .62 + patch * .22) continue;
  if (treePositions.some(p => Math.hypot(p.x - x, p.z - z) < 5.4)) continue;

  const y = terrainHeight(x, z);
  const scale = .76 + seeded(i + 1900) * .82;
  const isPine = seeded(i + 2000) < .43;
  const leanX = (seeded(i + 2100) - .5) * .12;
  const leanZ = (seeded(i + 2200) - .5) * .12;
  const rotation = seeded(i + 2300) * Math.PI * 2;
  treePositions.push({x,z});

  // Bark trunk: deep root flare, tapered upper stem and small natural lean.
  const trunkMat = Math.floor(seeded(i + 2400) * trunkBatches.length);
  dummy.position.set(x, y + 4.3 * scale, z);
  dummy.scale.set(scale, scale, scale);
  dummy.rotation.set(leanX, rotation, leanZ);
  dummy.updateMatrix();
  trunkBatches[trunkMat].setMatrixAt(trunkCounts[trunkMat]++, dummy.matrix);

  // Four visible buttress roots flare into the soil around the trunk base.
  for (let r = 0; r < 4; r++) {
    const angle = rotation + r * Math.PI / 2 + (seeded(i*7+r+2500)-.5)*.35;
    startPoint.set(x, y + .12*scale, z);
    endPoint.set(x + Math.cos(angle)*(.85+seeded(i+r+2600)*.35)*scale,
      y + .42*scale, z + Math.sin(angle)*(.85+seeded(i+r+2700)*.35)*scale);
    addBranch(trunkMat % branchBatches.length, startPoint, endPoint, .72*scale, i+r);
  }

  if (isPine) {
    // Conifers have a tall leader, short upper limbs and long lower whorls.
    for (let tier = 0; tier < 6; tier++) {
      const level = 2.1 + tier * .88;
      const width = (1.85 - tier * .22) * scale * .7;
      const coneMat = Math.floor(seeded(i*9+tier+2800) * pineBatches.length);
      dummy.position.set(x + leanX*level, y + (level + .72)*scale, z + leanZ*level);
      dummy.scale.set(width, (1.0 + seeded(i+tier+2900)*.18)*scale * .7, width);
      dummy.rotation.set(leanZ*.2, rotation + seeded(i+tier+3000)*.2, -leanX*.2);
      dummy.updateMatrix();
      pineBatches[coneMat].setMatrixAt(pineCounts[coneMat]++, dummy.matrix);
      for (let limb = 0; limb < 5; limb++) {
        const angle = rotation + limb * Math.PI * 2/5 + tier * .47;
        const length = (1.05 + seeded(i*13+tier*5+limb+3100)*.55) * scale * (1-tier*.075);
        startPoint.set(x + leanX*level, y + level*scale, z + leanZ*level);
        endPoint.set(startPoint.x + Math.cos(angle)*length,
          startPoint.y + (.18 + seeded(i+limb+tier+3200)*.22)*scale,
          startPoint.z + Math.sin(angle)*length);
        addBranch(Math.floor(seeded(i+tier+limb+3300)*branchBatches.length), startPoint, endPoint, (.42-tier*.035)*scale, i+tier+limb);
      }
    }
  } else {
    // Broadleaf trees use a spreading scaffold of limbs and an uneven crown.
    for (let limb = 0; limb < 7; limb++) {
      const angle = rotation + limb * Math.PI * 2/7 + (seeded(i+limb+3400)-.5)*.38;
      const level = (2.7 + seeded(i*3+limb+3500)*2.2) * scale;
      const length = (1.5 + seeded(i*5+limb+3600)*1.5) * scale;
      startPoint.set(x + leanX*level*.5, y + level, z + leanZ*level*.5);
      endPoint.set(startPoint.x + Math.cos(angle)*length,
        startPoint.y + (.65 + seeded(i+limb+3700)*.75)*scale,
        startPoint.z + Math.sin(angle)*length);
      addBranch(Math.floor(seeded(i+limb+3800)*branchBatches.length), startPoint, endPoint, (.65 + seeded(i+limb+3900)*.25)*scale, i+limb);

      // Leaf clusters follow the branch ends, with irregular size and spacing.
      const clusterCount = 2;
      for (let c = 0; c < clusterCount; c++) {
        const leafMat = Math.floor(seeded(i*17+limb*3+c+4000)*leafBatches.length);
        const spread = (c === 0 ? .25 : .85) * scale;
        dummy.position.set(endPoint.x + Math.cos(angle+c*2.4)*spread,
          endPoint.y + (.1 + seeded(i+c+4100)*.7)*scale,
          endPoint.z + Math.sin(angle+c*2.4)*spread);
        const size = (1.0 + seeded(i*11+limb+c+4200)*.65) * scale * .7;
        dummy.scale.set(size*1.12, size*(.78+seeded(i+c+4300)*.42), size);
        dummy.rotation.set((seeded(i+c+4400)-.5)*.5, seeded(i+c+4500)*6.28, (seeded(i+c+4600)-.5)*.5);
        dummy.updateMatrix();
        leafBatches[leafMat].setMatrixAt(leafCounts[leafMat]++, dummy.matrix);
      }
    }
    // Upper crown masses soften the silhouette and fill gaps between limbs.
    for (let c = 0; c < 2; c++) {
      const leafMat = Math.floor(seeded(i+c+4700)*leafBatches.length);
      const size = (1.35 + seeded(i+c+4800)*.55) * scale * .7;
      dummy.position.set(x + (seeded(i+c+4900)-.5)*1.2*scale,
        y + (7.0 + c*.8)*scale,
        z + (seeded(i+c+5000)-.5)*1.2*scale);
      dummy.scale.set(size, size*.9, size);
      dummy.rotation.set(0, rotation + c, 0);
      dummy.updateMatrix();
      leafBatches[leafMat].setMatrixAt(leafCounts[leafMat]++, dummy.matrix);
    }
  }
  treeCount++;
}
trunkBatches.forEach((m,i) => { m.count = trunkCounts[i]; scene.add(m); });
branchBatches.forEach((m,i) => { m.count = branchCounts[i]; scene.add(m); });
leafBatches.forEach((m,i) => { m.count = leafCounts[i]; scene.add(m); });
pineBatches.forEach((m,i) => { m.count = pineCounts[i]; scene.add(m); });

// Dense but short meadow grass; keep trails and the spawn clearing readable.
const grassGeo = new THREE.ConeGeometry(0.105, 0.38, 3);
grassGeo.translate(0, 0.19, 0);
const grass = new THREE.InstancedMesh(grassGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }), 48000);
grass.receiveShadow = true;
for (let i = 0; i < 48000; i++) {
  const x = (seeded(i + 6000) - .5) * 245, z = (seeded(i + 16000) - .5) * 245;
  const y = terrainHeight(x, z);
  const nearTrail = trailDistance(x, z) < 3.4;
  const nearSpawn = Math.hypot(x, z) < 10;
  dummy.position.set(x, y, z);
  dummy.rotation.set((seeded(i + 26000) - .5) * .18, seeded(i + 36000) * 6.28, (seeded(i + 46000) - .5) * .18);
  const s = (nearTrail || nearSpawn ? .015 : .55 + seeded(i + 56000) * .5);
  dummy.scale.set(s, s, s); dummy.updateMatrix(); grass.setMatrixAt(i, dummy.matrix);
  const bladeColor = new THREE.Color().setHSL(0.20 + seeded(i + 66000) * 0.055, 0.34 + seeded(i + 76000) * 0.24, 0.28 + seeded(i + 86000) * 0.22);
  grass.setColorAt(i, bladeColor);
}
if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
scene.add(grass);

// Boulders gather in believable outcrops, with occasional fallen timber.
const rockGeo = new THREE.DodecahedronGeometry(1, 1);
const rockMats = [0x686d68, 0x77796e, 0x858477].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 1 }));
const rockBatches = rockMats.map(m => new THREE.InstancedMesh(rockGeo, m, 90));
const rockPositions: Array<{x:number;z:number}> = [];
for (let i = 0; i < 90; i++) {
  const group = Math.floor(i / 5);
  const gx = (seeded(group + 71000) - .5) * 205;
  const gz = (seeded(group + 81000) - .5) * 205;
  const x = gx + (seeded(i + 91000) - .5) * 13;
  const z = gz + (seeded(i + 101000) - .5) * 13;
  if (trailDistance(x,z) < 5 || Math.hypot(x,z) < 12) continue;
  const slope = 1 - new THREE.Vector3(0,1,0).dot(new THREE.Vector3(
    Math.sin((x + z) * .012) * .054 + Math.cos(x * .025) * .068,
    1,
    Math.sin(z * .021) * .05
  ).normalize());
  const scale = .45 + seeded(i + 111000) * 1.65;
  dummy.position.set(x, terrainHeight(x, z) + scale * .28, z);
  dummy.scale.set(scale * (1.1 + seeded(i+121000)*.5), scale * .62, scale * (0.9 + seeded(i+131000)*.4));
  dummy.rotation.set(seeded(i + 141000)*.35, seeded(i + 151000)*6.28, seeded(i+161000)*.25);
  dummy.updateMatrix();
  rockBatches[Math.floor(seeded(i+171000)*rockBatches.length)].setMatrixAt(i, dummy.matrix);
}
rockBatches.forEach(m => { m.castShadow = true; m.receiveShadow = true; scene.add(m); });

// Fallen trunks sit beside the trail and in small forest-floor clusters.
const logGeo = new THREE.CylinderGeometry(.22, .30, 4.2, 7);
logGeo.rotateZ(Math.PI / 2);
const logMat = new THREE.MeshStandardMaterial({ color: 0x493a2b, roughness: 1 });
const logs = new THREE.InstancedMesh(logGeo, logMat, 34);
for (let i = 0; i < 34; i++) {
  const x = (seeded(i+181000)-.5)*220, z = (seeded(i+191000)-.5)*220;
  if (trailDistance(x,z) < 4.5 || Math.hypot(x,z) < 12) { dummy.scale.setScalar(.001); dummy.updateMatrix(); logs.setMatrixAt(i,dummy.matrix); continue; }
  const y = terrainHeight(x,z);
  dummy.position.set(x, y + .28, z);
  dummy.scale.setScalar(.65 + seeded(i+201000)*.8);
  dummy.rotation.set(0, seeded(i+211000)*6.28, (seeded(i+221000)-.5)*.12);
  dummy.updateMatrix(); logs.setMatrixAt(i,dummy.matrix);
}
logs.castShadow = true; logs.receiveShadow = true; scene.add(logs);

const keys = new Set<string>();
let yaw = 0, pitch = 0, started = false, stamina = 100, verticalVelocity = 0, grounded = false;
let playerBody: InstanceType<typeof RAPIER.RigidBody> | null = null;
let physicsWorld: InstanceType<typeof RAPIER.World> | null = null;
let joystick = { x: 0, y: 0 };
let jumpQueued = false;
const clock = new THREE.Clock();


function lockPointer() { if (innerWidth > 700) renderer.domElement.requestPointerLock?.(); }
startButton.addEventListener("click", async () => {
  if (!physicsWorld) physicsWorld = await worldPromise;
  if (!playerBody) {
    const x = 0, z = 0, y = terrainHeight(x, z) + 2;
    playerBody = physicsWorld.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).lockRotations());
    physicsWorld.createCollider(RAPIER.ColliderDesc.capsule(0.72, 0.38).setFriction(0), playerBody);
  }
  started = true; startScreen.style.display = "none"; lockPointer();
});
document.addEventListener("pointerlockchange", () => { if (document.pointerLockElement === renderer.domElement) document.addEventListener("mousemove", mouseLook); else document.removeEventListener("mousemove", mouseLook); });
function mouseLook(e: MouseEvent) { yaw -= e.movementX * .0022; pitch = THREE.MathUtils.clamp(pitch - e.movementY * .002, -1.35, 1.35); }

// Touch-drag camera look for phones/tablets (movement joystick remains separate).
let lookPointer: number | null = null;
let lastLookX = 0, lastLookY = 0;
renderer.domElement.addEventListener("pointerdown", e => {
  if (e.pointerType !== "touch" || !started) return;
  lookPointer = e.pointerId;
  lastLookX = e.clientX; lastLookY = e.clientY;
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener("pointermove", e => {
  if (e.pointerId !== lookPointer) return;
  const dx = e.clientX - lastLookX, dy = e.clientY - lastLookY;
  lastLookX = e.clientX; lastLookY = e.clientY;
  yaw -= dx * .004;
  pitch = THREE.MathUtils.clamp(pitch - dy * .003, -1.25, 1.25);
});
function endTouchLook(e: PointerEvent) { if (e.pointerId === lookPointer) lookPointer = null; }
renderer.domElement.addEventListener("pointerup", endTouchLook);
renderer.domElement.addEventListener("pointercancel", endTouchLook);
renderer.domElement.addEventListener("click", () => { if (started) lockPointer(); });
addEventListener("keydown", e => { keys.add(e.code); if (e.code === "Space") jumpQueued = true; });
addEventListener("keyup", e => keys.delete(e.code));
addEventListener("blur", () => keys.clear());

const stick = document.querySelector<HTMLDivElement>("#stick")!;
const knob = document.querySelector<HTMLDivElement>("#stick-knob")!;
let stickPointer: number | null = null;
stick.addEventListener("pointerdown", e => { stickPointer = e.pointerId; stick.setPointerCapture(e.pointerId); moveStick(e); });
stick.addEventListener("pointermove", e => { if (stickPointer === e.pointerId) moveStick(e); });
function moveStick(e: PointerEvent) {
  const r = stick.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
  const len = Math.max(1, Math.hypot(dx, dy)), scale = Math.min(1, 40 / len);
  joystick = { x: dx * scale / 40, y: dy * scale / 40 };
  knob.style.transform = `translate(${joystick.x * 40}px,${joystick.y * 40}px)`;
}
function resetStick() { stickPointer = null; joystick = { x: 0, y: 0 }; knob.style.transform = ""; }
stick.addEventListener("pointerup", resetStick); stick.addEventListener("pointercancel", resetStick);
document.querySelector("#jump")!.addEventListener("pointerdown", () => { jumpQueued = true; });

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .04);
  if (started && playerBody && physicsWorld) {
    const forward = Number(keys.has("KeyW") || keys.has("ArrowUp")) - Number(keys.has("KeyS") || keys.has("ArrowDown")) - joystick.y;
    const side = Number(keys.has("KeyD") || keys.has("ArrowRight")) - Number(keys.has("KeyA") || keys.has("ArrowLeft")) + joystick.x;
    const sprint = keys.has("ShiftLeft") && stamina > 1;
    const speed = sprint ? 8.2 : 5.2;
    stamina = THREE.MathUtils.clamp(stamina + (sprint && (forward || side) ? -24 : 15) * dt, 0, 100);
    staminaLabel.textContent = Math.round(stamina).toString();
    // Move along the camera's horizontal forward/right axes.
    // Looking left/right therefore changes the direction of forward movement.
    const vx = (-Math.sin(yaw) * forward + Math.cos(yaw) * side) * speed;
    const vz = (-Math.cos(yaw) * forward - Math.sin(yaw) * side) * speed;
    const current = playerBody.linvel();
    playerBody.setLinvel({ x: vx, y: current.y, z: vz }, true);
    if (jumpQueued && grounded) { playerBody.applyImpulse({ x: 0, y: 7.2, z: 0 }, true); grounded = false; }
    jumpQueued = false;
    physicsWorld.timestep = dt;
    physicsWorld.step();
    const p = playerBody.translation();
    grounded = p.y <= terrainHeight(p.x, p.z) + 1.25 && playerBody.linvel().y <= .5;
    if (p.y < -20) playerBody.setTranslation({ x: 0, y: terrainHeight(0, 0) + 3, z: 0 }, true);
    // First-person eye position: camera is the player's viewpoint.
    camera.position.set(p.x, p.y + 0.42, p.z);
    camera.rotation.order = "YXZ";
    camera.rotation.set(pitch, yaw, 0);
    healthLabel.textContent = "100";
  }
  renderer.render(scene, camera);
}
animate();

addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); renderer.setPixelRatio(Math.min(devicePixelRatio, 1.7));
});
