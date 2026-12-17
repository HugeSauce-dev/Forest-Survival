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
// Layered mixed-forest trees: tapered trunks, visible limbs and irregular foliage clusters.
// Instancing keeps the richer silhouettes efficient on mobile GPUs.
const treeTrunk = new THREE.CylinderGeometry(0.20, 0.48, 7.4, 10, 3);
const trunkPos = treeTrunk.attributes.position as THREE.BufferAttribute;
for (let i = 0; i < trunkPos.count; i++) {
  const y = trunkPos.getY(i);
  const bend = Math.sin(y * 0.42) * 0.055;
  trunkPos.setX(i, trunkPos.getX(i) + bend);
}
treeTrunk.computeVertexNormals();
const treeMat = new THREE.MeshStandardMaterial({ color: 0x59412c, roughness: 1 });
const branchGeo = new THREE.CylinderGeometry(0.055, 0.16, 1, 7, 1);
const branchMat = new THREE.MeshStandardMaterial({ color: 0x62462e, roughness: 1 });
const crownGeo = new THREE.SphereGeometry(1, 9, 7);
const crownMats = [0x263f2d, 0x34543a, 0x405f40, 0x4a6745].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 1 }));
const trunkBatch = new THREE.InstancedMesh(treeTrunk, treeMat, 620);
const branchBatch = new THREE.InstancedMesh(branchGeo, branchMat, 620 * 4);
const crownBatches = crownMats.map(m => new THREE.InstancedMesh(crownGeo, m, 620 * 5));
trunkBatch.castShadow = true; trunkBatch.receiveShadow = true;
branchBatch.castShadow = true; branchBatch.receiveShadow = true;
crownBatches.forEach(m => { m.castShadow = true; m.receiveShadow = true; });
const dummy = new THREE.Object3D();
const branchDirection = new THREE.Vector3();
const branchStart = new THREE.Vector3();
const branchEnd = new THREE.Vector3();
const treePositions: Array<{x:number; z:number}> = [];
let treeCount = 0;
let branchCount = 0;
const crownCounts = crownBatches.map(() => 0);
function trailOffset(z: number): number { return Math.sin(z * 0.035) * 8 + Math.sin(z * 0.012) * 5; }
function trailDistance(x: number, z: number): number { return Math.abs(x - trailOffset(z)); }
// Rejection sampling creates loose woodland clusters, irregular gaps and a clear trail.
for (let i = 0; i < 6000 && treeCount < 620; i++) {
  const x = (seeded(i + 10) - .5) * 246, z = (seeded(i + 900) - .5) * 246;
  if (Math.hypot(x, z) < 12 || trailDistance(x, z) < 5.2) continue;
  const patch = (Math.sin(x * .045 + z * .018) + Math.cos(z * .052 - x * .023) + Math.sin((x-z)*.031)) / 3;
  if (seeded(i + 1200) > 0.62 + patch * 0.22) continue;
  if (treePositions.some(p => Math.hypot(p.x - x, p.z - z) < 5.4)) continue;
  const y = terrainHeight(x, z), scale = .78 + seeded(i + 1900) * .72;
  treePositions.push({x,z});

  // A slightly leaning, tapered trunk with a subtle individual silhouette.
  dummy.position.set(x, y + 3.7 * scale, z);
  dummy.scale.set(scale * (.92 + seeded(i+2300)*.16), scale, scale * (.92 + seeded(i+2400)*.16));
  dummy.rotation.set((seeded(i+2500)-.5)*.035, seeded(i + 2900) * 6.28, (seeded(i+2600)-.5)*.035);
  dummy.updateMatrix();
  trunkBatch.setMatrixAt(treeCount, dummy.matrix);

  // Four upward-sweeping limbs emerge at different heights around the trunk.
  for (let j = 0; j < 4; j++) {
    const angle = seeded(i * 7 + j + 3000) * Math.PI * 2;
    const level = 2.6 + j * .82 + seeded(i*5+j+3100)*.35;
    const len = (1.15 + seeded(i*9+j+3200)*.9) * scale;
    branchStart.set(x, y + level * scale, z);
    branchEnd.set(
      x + Math.cos(angle) * len,
      y + (level + .75 + seeded(i*3+j+3300)*.35) * scale,
      z + Math.sin(angle) * len
    );
    branchDirection.subVectors(branchEnd, branchStart);
    dummy.position.copy(branchStart).add(branchEnd).multiplyScalar(.5);
    dummy.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0), branchDirection.clone().normalize());
    dummy.scale.set(1, branchDirection.length(), 1);
    dummy.updateMatrix();
    branchBatch.setMatrixAt(branchCount++, dummy.matrix);
  }

  // Several overlapping, differently sized leaf masses create a natural crown,
  // rather than the single repeated ball silhouette.
  const crownParts = 5;
  for (let j = 0; j < crownParts; j++) {
    const angle = seeded(i * 11 + j + 4100) * Math.PI * 2;
    const ring = j === 0 ? .18 : .72 + seeded(i*13+j+4200)*.62;
    const crownY = j === 0 ? 8.0 : 6.7 + seeded(i*17+j+4300)*2.25;
    const radius = (j === 0 ? 1.55 : 1.05 + seeded(i*19+j+4400)*.7) * scale;
    const batchIndex = Math.floor(seeded(i * 23 + j + 4500) * crownBatches.length);
    dummy.position.set(
      x + Math.cos(angle) * ring * scale,
      y + crownY * scale,
      z + Math.sin(angle) * ring * scale
    );
    dummy.scale.set(radius * (1.0 + seeded(i+j+4600)*.22), radius * (.82 + seeded(i+j+4700)*.35), radius * (1.0 + seeded(i+j+4800)*.22));
    dummy.rotation.set((seeded(i+j+4900)-.5)*.22, angle, (seeded(i+j+5000)-.5)*.22);
    dummy.updateMatrix();
    crownBatches[batchIndex].setMatrixAt(crownCounts[batchIndex]++, dummy.matrix);
  }
  treeCount++;
}
trunkBatch.count = treeCount;
branchBatch.count = branchCount;
scene.add(trunkBatch, branchBatch);
crownBatches.forEach((m, i) => { m.count = crownCounts[i]; scene.add(m); });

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
