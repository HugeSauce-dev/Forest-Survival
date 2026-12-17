import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import "./style.css";

const app = document.querySelector<HTMLDivElement>("#app")!;
const startScreen = document.querySelector<HTMLDivElement>("#start")!;
const startButton = document.querySelector<HTMLButtonElement>("#start-button")!;
const healthLabel = document.querySelector<HTMLElement>("#health")!;
const staminaLabel = document.querySelector<HTMLElement>("#stamina")!;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9eb6b1);
scene.fog = new THREE.FogExp2(0x9eb6b1, 0.009);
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

scene.add(new THREE.HemisphereLight(0xdce9e4, 0x34412b, 1.7));
const sun = new THREE.DirectionalLight(0xffe4bd, 2.3);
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
const terrain = new THREE.Mesh(terrainGeo, new THREE.MeshStandardMaterial({ color: 0x526b43, roughness: 1 }));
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
const treeTrunk = new THREE.CylinderGeometry(0.22, 0.38, 5.2, 7);
const treeMat = new THREE.MeshStandardMaterial({ color: 0x59412c, roughness: 1 });
const crownGeo = new THREE.ConeGeometry(2.4, 6.5, 8);
const crownMats = [0x304b35, 0x3c5a3d, 0x476344].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 1 }));
const trunkBatch = new THREE.InstancedMesh(treeTrunk, treeMat, 620);
const crownBatches = crownMats.map(m => new THREE.InstancedMesh(crownGeo, m, 620));
trunkBatch.castShadow = true; trunkBatch.receiveShadow = true;
crownBatches.forEach(m => { m.castShadow = true; });
const dummy = new THREE.Object3D();
let treeCount = 0;
for (let i = 0; i < 620; i++) {
  const x = (seeded(i + 10) - .5) * 245, z = (seeded(i + 900) - .5) * 245;
  if (Math.hypot(x, z) < 9) continue;
  const y = terrainHeight(x, z), scale = .7 + seeded(i + 1900) * .8;
  dummy.position.set(x, y + 2.5 * scale, z); dummy.scale.setScalar(scale); dummy.rotation.y = seeded(i + 2900) * 6.28; dummy.updateMatrix();
  trunkBatch.setMatrixAt(treeCount, dummy.matrix);
  dummy.position.set(x, y + 6.2 * scale, z); dummy.scale.set(scale, scale, scale); dummy.rotation.y = seeded(i + 3900) * 6.28; dummy.updateMatrix();
  crownBatches[Math.floor(seeded(i + 4900) * 3)].setMatrixAt(treeCount, dummy.matrix);
  treeCount++;
}
trunkBatch.count = treeCount; scene.add(trunkBatch);
crownBatches.forEach(m => { m.count = treeCount; scene.add(m); });

// Thousands of low-poly grass blades, batched into one draw call.
const grassGeo = new THREE.ConeGeometry(0.12, 0.48, 3);
grassGeo.translate(0, 0.24, 0);
const grass = new THREE.InstancedMesh(grassGeo, new THREE.MeshStandardMaterial({ color: 0x9bbd65, roughness: 1 }), 48000);
grass.receiveShadow = true;
for (let i = 0; i < 48000; i++) {
  const x = (seeded(i + 6000) - .5) * 245, z = (seeded(i + 16000) - .5) * 245;
  const y = terrainHeight(x, z);
  dummy.position.set(x, y, z);
  dummy.rotation.set((seeded(i + 26000) - .5) * .2, seeded(i + 36000) * 6.28, (seeded(i + 46000) - .5) * .2);
  const s = .55 + seeded(i + 56000) * .55;
  dummy.scale.set(s, s, s); dummy.updateMatrix(); grass.setMatrixAt(i, dummy.matrix);
}
scene.add(grass);

// A few scattered boulders add scale and landmarks.
const rockGeo = new THREE.DodecahedronGeometry(1, 1);
const rockMat = new THREE.MeshStandardMaterial({ color: 0x77796e, roughness: 1 });
const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 90);
for (let i = 0; i < 90; i++) {
  const x = (seeded(i + 71000) - .5) * 220, z = (seeded(i + 81000) - .5) * 220;
  const s = .5 + seeded(i + 91000) * 1.8;
  dummy.position.set(x, terrainHeight(x, z) + s * .35, z);
  dummy.scale.set(s * 1.3, s * .7, s); dummy.rotation.set(seeded(i + 101000), seeded(i + 111000), 0); dummy.updateMatrix();
  rocks.setMatrixAt(i, dummy.matrix);
}
rocks.castShadow = true; scene.add(rocks);

const keys = new Set<string>();
let yaw = 0, pitch = 0, started = false, stamina = 100, verticalVelocity = 0, grounded = false;
let playerBody: InstanceType<typeof RAPIER.RigidBody> | null = null;
let physicsWorld: InstanceType<typeof RAPIER.World> | null = null;
let joystick = { x: 0, y: 0 };
let jumpQueued = false;
const clock = new THREE.Clock();

// A visible third-person survivor. The camera tracks behind this character.
const playerVisual = new THREE.Group();
const survivorMat = new THREE.MeshStandardMaterial({ color: 0x536b50, roughness: 0.92 });
const darkMat = new THREE.MeshStandardMaterial({ color: 0x303a32, roughness: 1 });
const skinMat = new THREE.MeshStandardMaterial({ color: 0xb98765, roughness: 1 });
const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.72, 4, 8), survivorMat);
torso.position.y = 0.05; torso.castShadow = true; playerVisual.add(torso);
const head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 12, 10), skinMat);
head.position.y = 0.78; head.castShadow = true; playerVisual.add(head);
const legs = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.72, 0.3), darkMat);
legs.position.set(0, -0.62, 0); legs.castShadow = true; playerVisual.add(legs);
const pack = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.58, 0.22), darkMat);
pack.position.set(0, 0.12, 0.32); pack.castShadow = true; playerVisual.add(pack);
playerVisual.visible = false;
scene.add(playerVisual);

function lockPointer() { if (innerWidth > 700) renderer.domElement.requestPointerLock?.(); }
startButton.addEventListener("click", async () => {
  if (!physicsWorld) physicsWorld = await worldPromise;
  if (!playerBody) {
    const x = 0, z = 0, y = terrainHeight(x, z) + 2;
    playerBody = physicsWorld.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).lockRotations());
    physicsWorld.createCollider(RAPIER.ColliderDesc.capsule(0.72, 0.38).setFriction(0), playerBody);
  }
  started = true; playerVisual.visible = true; startScreen.style.display = "none"; lockPointer();
});
document.addEventListener("pointerlockchange", () => { if (document.pointerLockElement === renderer.domElement) document.addEventListener("mousemove", mouseLook); else document.removeEventListener("mousemove", mouseLook); });
function mouseLook(e: MouseEvent) { yaw -= e.movementX * .0022; pitch = THREE.MathUtils.clamp(pitch - e.movementY * .002, -1.35, 1.35); }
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
    const vx = (Math.sin(yaw) * forward + Math.cos(yaw) * side) * speed;
    const vz = (-Math.cos(yaw) * forward + Math.sin(yaw) * side) * speed;
    const current = playerBody.linvel();
    playerBody.setLinvel({ x: vx, y: current.y, z: vz }, true);
    if (jumpQueued && grounded) { playerBody.applyImpulse({ x: 0, y: 7.2, z: 0 }, true); grounded = false; }
    jumpQueued = false;
    physicsWorld.timestep = dt;
    physicsWorld.step();
    const p = playerBody.translation();
    grounded = p.y <= terrainHeight(p.x, p.z) + 1.25 && playerBody.linvel().y <= .5;
    if (p.y < -20) playerBody.setTranslation({ x: 0, y: terrainHeight(0, 0) + 3, z: 0 }, true);
    playerVisual.position.set(p.x, p.y - 0.95, p.z);
    playerVisual.rotation.y = yaw;
    const target = new THREE.Vector3(p.x, p.y + 0.45, p.z);
    const distance = 5.4;
    const horizontal = Math.cos(pitch) * distance;
    camera.position.set(
      p.x - Math.sin(yaw) * horizontal,
      p.y + 1.6 + Math.sin(pitch) * distance,
      p.z + Math.cos(yaw) * horizontal
    );
    camera.lookAt(target);
    healthLabel.textContent = "100";
  }
  renderer.render(scene, camera);
}
animate();

addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); renderer.setPixelRatio(Math.min(devicePixelRatio, 1.7));
});
