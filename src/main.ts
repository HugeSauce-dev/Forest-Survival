import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import RAPIER from "@dimforge/rapier3d-compat";
import "./style.css";

const app = document.querySelector<HTMLDivElement>("#app")!;
const startScreen = document.querySelector<HTMLDivElement>("#start")!;
const startButton = document.querySelector<HTMLButtonElement>("#start-button")!;
const healthLabel = document.querySelector<HTMLElement>("#health")!;
const staminaLabel = document.querySelector<HTMLElement>("#stamina")!;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x91b7cc);
scene.fog = new THREE.FogExp2(0x91b7cc, 0.0032);
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 1200);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || innerWidth < 800;
renderer.setPixelRatio(Math.min(devicePixelRatio, isMobile ? 1.25 : 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
app.prepend(renderer.domElement);

// Balanced outdoor lighting: cool sky fill, warm directional sunlight, and soft bounce.
const skyFill = new THREE.HemisphereLight(0xdcecff, 0x48513a, 0.92);
scene.add(skyFill);
const groundBounce = new THREE.AmbientLight(0x9aa58b, 0.22);
scene.add(groundBounce);
const sun = new THREE.DirectionalLight(0xffe2b5, 2.65);
sun.position.set(-58, 92, 42);
sun.castShadow = true;
sun.shadow.mapSize.set(isMobile ? 1536 : 2048, isMobile ? 1536 : 2048);
sun.shadow.camera.left = -72; sun.shadow.camera.right = 72;
sun.shadow.camera.top = 72; sun.shadow.camera.bottom = -72;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 230;
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.bias = -0.00018;
sun.shadow.normalBias = 0.035;
sun.shadow.radius = isMobile ? 3 : 4;
sun.shadow.autoUpdate = true;
scene.add(sun);

// A restrained cool fill light keeps shaded forest surfaces readable without flattening shadows.
const forestFill = new THREE.DirectionalLight(0xa9c9dc, 0.32);
forestFill.position.set(48, 32, -55);
scene.add(forestFill);

// Atmospheric sky dome with physically based Rayleigh/Mie scattering.
const sky = new Sky();
sky.name = "procedural-atmosphere";
sky.scale.setScalar(1000);
sky.material.uniforms["turbidity"].value = 7.2;
sky.material.uniforms["rayleigh"].value = 2.1;
sky.material.uniforms["mieCoefficient"].value = 0.0045;
sky.material.uniforms["mieDirectionalG"].value = 0.82;
const sunDirection = sun.position.clone().normalize();
sky.material.uniforms["sunPosition"].value.copy(sunDirection);
scene.add(sky);

// Soft procedural cloud sprites: a single generated texture is shared by all clouds.
const cloudCanvas = document.createElement("canvas");
cloudCanvas.width = 256;
cloudCanvas.height = 128;
const cloudContext = cloudCanvas.getContext("2d")!;
cloudContext.clearRect(0, 0, 256, 128);
const cloudPuffs = [
  [62, 75, 42], [91, 55, 39], [124, 66, 48], [158, 74, 38],
  [185, 82, 28], [105, 87, 35], [143, 91, 36], [42, 87, 23]
];
for (const [x, y, radius] of cloudPuffs) {
  const gradient = cloudContext.createRadialGradient(x, y, radius * 0.12, x, y, radius);
  gradient.addColorStop(0, "rgba(255,255,255,0.62)");
  gradient.addColorStop(0.55, "rgba(255,255,255,0.34)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  cloudContext.fillStyle = gradient;
  cloudContext.beginPath();
  cloudContext.arc(x, y, radius, 0, Math.PI * 2);
  cloudContext.fill();
}
const cloudTexture = new THREE.CanvasTexture(cloudCanvas);
cloudTexture.colorSpace = THREE.SRGBColorSpace;
const cloudMaterial = new THREE.SpriteMaterial({
  map: cloudTexture, color: 0xffffff, transparent: true,
  opacity: 0.48, depthWrite: false, fog: true
});
const cloudCount = isMobile ? 10 : 18;
for (let i = 0; i < cloudCount; i++) {
  const cloud = new THREE.Sprite(cloudMaterial);
  const angle = i * 2.39996;
  const radius = 115 + (i % 4) * 55;
  cloud.position.set(Math.cos(angle) * radius, 48 + (i % 5) * 13, Math.sin(angle) * radius);
  cloud.scale.set(52 + (i % 3) * 22, 24 + (i % 4) * 7, 1);
  cloud.renderOrder = -1;
  scene.add(cloud);
}

const terrainSize = 100;
const segments = 128;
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
const lowland = new THREE.Color(0x514b37);
const meadow = new THREE.Color(0x68704b);
const highland = new THREE.Color(0x777866);
const cliff = new THREE.Color(0x68675c);
for (let i = 0; i < pos.count; i++) {
  const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i);
  const noise = Math.sin(x * 0.31 + z * 0.17) * 0.5 + Math.cos(z * 0.27 - x * 0.13) * 0.5;
  const slope = 1 - normalAttr.getY(i);
  const color = lowland.clone().lerp(meadow, THREE.MathUtils.clamp(0.52 + noise * 0.22 + y * 0.006, 0, 1));
  if (y > 13) color.lerp(highland, THREE.MathUtils.clamp((y - 13) / 35, 0, 0.65));
  color.lerp(cliff, THREE.MathUtils.clamp((slope - 0.16) * 1.8, 0, 0.78));
  terrainColors[i * 3] = color.r;
  terrainColors[i * 3 + 1] = color.g;
  terrainColors[i * 3 + 2] = color.b;
}
terrainGeo.setAttribute("color", new THREE.BufferAttribute(terrainColors, 3));

// Forest-floor surface: compact earth, damp soil, moss and scattered leaf litter.
function makeForestFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512; canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#75684e";
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2600; i++) {
    const x = seeded(i + 501000) * 512, y = seeded(i + 502000) * 512;
    const r = 3 + seeded(i + 503000) * 24;
    const tone = i % 4 === 0 ? "54,49,38" : i % 3 === 0 ? "75,91,49" : "125,111,78";
    ctx.fillStyle = `rgba(${tone},${.035 + seeded(i + 504000) * .12})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r * (1.1 + seeded(i + 505000)), r * (.4 + seeded(i + 506000)), seeded(i + 507000) * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // Scattered leaf litter and fine organic debris; no grass blades.
  for (let i = 0; i < 950; i++) {
    const x = seeded(i + 508000) * 512, y = seeded(i + 509000) * 512;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(seeded(i + 510000) * Math.PI);
    ctx.fillStyle = i % 3 === 0 ? "rgba(83,65,39,.42)" : "rgba(139,125,77,.34)";
    ctx.beginPath();
    ctx.ellipse(0, 0, 1.5 + seeded(i + 511000) * 4, .6 + seeded(i + 512000) * 1.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  for (let i = 0; i < 17000; i++) {
    const x = seeded(i + 513000) * 512, y = seeded(i + 514000) * 512;
    const size = .4 + seeded(i + 515000) * 1.7;
    ctx.fillStyle = i % 2 ? "rgba(34,32,26,.20)" : "rgba(207,194,155,.19)";
    ctx.fillRect(x, y, size * 1.5, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(16, 16);
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return texture;
}
const groundTexture = makeForestFloorTexture();
const terrain = new THREE.Mesh(terrainGeo, new THREE.MeshStandardMaterial({
  vertexColors: true, map: groundTexture, bumpMap: groundTexture,
  bumpScale: .055, roughness: 1, metalness: 0
}));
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
// Procedural high-frequency bark texture: vertical grain, fissures and subtle color variation.
function makeBarkTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256; canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#60452f"; ctx.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 2400; i++) {
    const x = seeded(i + 31000) * 256, y = seeded(i + 32000) * 512;
    const h = 8 + seeded(i + 33000) * 95;
    ctx.strokeStyle = i % 4 === 0 ? "rgba(28,19,12,.32)" : "rgba(190,145,94,.13)";
    ctx.lineWidth = .4 + seeded(i + 34000) * 2.2;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.bezierCurveTo(x-3, y+h*.3, x+4, y+h*.7, x+(seeded(i+35000)-.5)*5, y+h); ctx.stroke();
  }
  for (let i = 0; i < 18000; i++) {
    const x = seeded(i + 36000) * 256, y = seeded(i + 37000) * 512;
    ctx.fillStyle = i % 2 ? "rgba(20,15,10,.10)" : "rgba(218,174,119,.08)";
    ctx.fillRect(x, y, 1 + seeded(i+38000)*2, 1 + seeded(i+39000)*3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.5, 1.2);
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}
const barkTexture = makeBarkTexture();
const trunkMaterials = [0x493727, 0x59412c, 0x674a31, 0x51402f].map(c =>
  new THREE.MeshStandardMaterial({ color: c, map: barkTexture, roughness: 1, bumpMap: barkTexture, bumpScale: .19 })
);
const branchGeo = new THREE.CylinderGeometry(.025, .145, 1, 7, 1);
const branchMaterials = [0x493727, 0x5c432e].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 1 }));
// A small rosette of individually shaped leaves replaces the old solid blob.
// Each leaflet is a gently cupped, pointed blade with a raised central rib.
// Individual leaf blades with pointed silhouettes and UVs for a detailed vein texture.
function makeLeafClusterGeometry(): THREE.BufferGeometry {
  const vertices: number[] = [];
  const uvs: number[] = [];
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
    const faces = [leftBase, left, rib, leftBase, rib, base, rib, right, rightBase, rib, rightBase, base, left, tip, rib, tip, right, rib];
    const tex = [[.5,0],[0,.48],[.5,.52],[.5,0],[.5,.52],[.5,0],[.5,.52],[1,.48],[.5,0],[.5,.52],[.5,0],[.5,0],[0,.48],[.5,1],[.5,.52],[.5,1],[1,.48],[.5,.52]];
    for (let i = 0; i < faces.length; i++) {
      const p = faces[i]; vertices.push(p.x, p.y, p.z);
      uvs.push(tex[i][0], tex[i][1]);
    }
  };
  for (let i = 0; i < 9; i++) {
    const angle = i * Math.PI * 2 / 9;
    const elevation = i % 3 === 0 ? .68 : (i % 3 === 1 ? .28 : -.08);
    const direction = new THREE.Vector3(Math.cos(angle), elevation, Math.sin(angle));
    addLeaf(direction, .72 + (i % 4) * .075, .22 + (i % 3) * .025, angle * .37);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}
// A hand-built botanical texture: waxy leaf surface, central midrib, fine side veins,
// softly serrated edges and small pigment variation. Shared across instanced foliage.
function makeLeafTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256; canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 256, 256);
  const gradient = ctx.createLinearGradient(0, 18, 0, 238);
  gradient.addColorStop(0, "#527b43");
  gradient.addColorStop(.42, "#3d6939");
  gradient.addColorStop(1, "#244b2e");
  ctx.beginPath();
  ctx.moveTo(128, 8);
  ctx.bezierCurveTo(112, 35, 45, 72, 35, 137);
  ctx.lineTo(48, 132); ctx.lineTo(42, 151); ctx.lineTo(61, 145);
  ctx.lineTo(59, 165); ctx.lineTo(78, 157); ctx.lineTo(82, 180);
  ctx.lineTo(99, 171); ctx.lineTo(112, 202); ctx.lineTo(128, 246);
  ctx.lineTo(144, 202); ctx.lineTo(157, 171); ctx.lineTo(174, 180);
  ctx.lineTo(178, 157); ctx.lineTo(197, 165); ctx.lineTo(195, 145);
  ctx.lineTo(214, 151); ctx.lineTo(208, 132); ctx.lineTo(221, 137);
  ctx.bezierCurveTo(211, 72, 144, 35, 128, 8);
  ctx.closePath();
  ctx.fillStyle = gradient; ctx.fill();
  ctx.save(); ctx.clip();
  // Subtle mottling and tiny highlights give the leaf a non-plastic surface.
  for (let i = 0; i < 1600; i++) {
    const x = 38 + seeded(i+51000)*180, y = 20 + seeded(i+52000)*220;
    ctx.fillStyle = i%2 ? "rgba(12,38,20,.10)" : "rgba(194,211,130,.09)";
    ctx.beginPath(); ctx.arc(x,y,.3+seeded(i+53000)*1.3,0,Math.PI*2); ctx.fill();
  }
  ctx.strokeStyle = "rgba(207,218,151,.72)"; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.moveTo(128,239); ctx.quadraticCurveTo(124,125,128,13); ctx.stroke();
  ctx.strokeStyle = "rgba(190,211,143,.38)"; ctx.lineWidth = 1.05;
  for (let i = 0; i < 8; i++) {
    const y = 54 + i*20;
    const spread = 12 + i*5.5;
    ctx.beginPath(); ctx.moveTo(128,y+15); ctx.quadraticCurveTo(128-spread*.55,y+4,128-spread,y-5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(128,y+15); ctx.quadraticCurveTo(128+spread*.55,y+4,128+spread,y-5); ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = "rgba(19,49,27,.65)"; ctx.lineWidth = 2; ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return texture;
}
const leafGeo = makeLeafClusterGeometry();
const leafTexture = makeLeafTexture();
const leafMaterials = [0x91a66b, 0x78975a, 0x9ba96d, 0x668b50, 0xa1ad76].map(c =>
  new THREE.MeshStandardMaterial({
    color: c, map: leafTexture, bumpMap: leafTexture, bumpScale: .035,
    roughness: .96, metalness: 0, side: THREE.DoubleSide
  })
);
const pineGeo = new THREE.ConeGeometry(1.75, 3.5, 9, 2);
const pineMaterials = [0x1d382a, 0x254531, 0x2d5035, 0x36583b].map(c =>
  new THREE.MeshStandardMaterial({ color: c, roughness: 1 })
);
const trunkBatches = trunkMaterials.map(m => new THREE.InstancedMesh(trunkGeo, m, 620));
const branchBatches = branchMaterials.map(m => new THREE.InstancedMesh(branchGeo, m, 620 * 36));
const leafBatches = leafMaterials.map(m => new THREE.InstancedMesh(leafGeo, m, 620 * 16));
const pineBatches = pineMaterials.map(m => new THREE.InstancedMesh(pineGeo, m, 620 * 6));
const oakTexture = new THREE.TextureLoader().load("/oak-tree.webp");
oakTexture.colorSpace = THREE.SRGBColorSpace;
oakTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
const oakMaterial = new THREE.MeshStandardMaterial({
  map: oakTexture, transparent: true, alphaTest: 0.16,
  side: THREE.DoubleSide, roughness: 1, depthWrite: true
});
const oakPlane = new THREE.PlaneGeometry(1, 1);
oakPlane.translate(0, 0.5, 0);
const oakTreeBatch = new THREE.InstancedMesh(oakPlane, oakMaterial, 1240);
oakTreeBatch.castShadow = true;
oakTreeBatch.receiveShadow = true;
let oakTreeCount = 0;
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
  const x = (seeded(i + 10) - .5) * 96;
  const z = (seeded(i + 900) - .5) * 96;
  if (Math.hypot(x, z) < 12) continue;
  const patch = (Math.sin(x * .045 + z * .018) + Math.cos(z * .052 - x * .023) + Math.sin((x-z)*.031)) / 3;
  if (seeded(i + 1200) > .62 + patch * .22) continue;
  if (treePositions.some(p => Math.hypot(p.x - x, p.z - z) < 5.4)) continue;

  const y = terrainHeight(x, z);
  const scale = .76 + seeded(i + 1900) * .82;
  const rotation = seeded(i + 2300) * Math.PI * 2;
  treePositions.push({x,z});

  // Shorter, broader oak silhouette with a dense, overlapping crown.
  const treeScale = scale * .78;
  const trunkIndex = Math.floor(seeded(i + 41000) * trunkBatches.length);
  dummy.position.set(x, y + 3.35 * treeScale, z);
  dummy.rotation.set(0, rotation, 0);
  dummy.scale.set(treeScale, treeScale, treeScale);
  dummy.updateMatrix();
  trunkBatches[trunkIndex].setMatrixAt(trunkCounts[trunkIndex]++, dummy.matrix);

  for (let b = 0; b < 9; b++) {
    const angle = rotation + b * Math.PI * 2 / 9 + (seeded(i*9+b+42000)-.5)*.3;
    const start = new THREE.Vector3(x, y + (2.35 + b*.25) * treeScale, z);
    const end = new THREE.Vector3(
      x + Math.cos(angle) * (1.7 + b*.11) * treeScale,
      y + (3.25 + b*.24) * treeScale,
      z + Math.sin(angle) * (1.7 + b*.11) * treeScale
    );
    addBranch(Math.floor(seeded(i+b+43000)*branchBatches.length), start, end, .115*treeScale, i+b);
  }
  // Low, spreading surface roots reproduce the broad, anchored base in the reference tree.
  for (let r = 0; r < 5; r++) {
    const angle = rotation + r * Math.PI * 2 / 5 + (seeded(i+r+43500)-.5)*.24;
    const rootStart = new THREE.Vector3(x, y + .22*treeScale, z);
    const rootEnd = new THREE.Vector3(
      x + Math.cos(angle) * (1.35 + seeded(i+r+43600)*.48) * treeScale,
      y + .035*treeScale,
      z + Math.sin(angle) * (1.35 + seeded(i+r+43700)*.48) * treeScale
    );
    addBranch(Math.floor(seeded(i+r+43800)*branchBatches.length), rootStart, rootEnd, .16*treeScale, i+r);
  }
  // Broad, rounded, overlapping foliage layers follow the reference tree's dense crown.
  for (let c = 0; c < 16; c++) {
    const angle = rotation + c * Math.PI * 2 / 16;
    const ring = c % 3;
    const radius = (ring === 0 ? .82 : ring === 1 ? 1.68 : 2.32) * treeScale
      + (seeded(i*11+c+44000)-.5)*.22*treeScale;
    const height = (3.65 + (c % 4)*.42 + seeded(i*13+c+45000)*.48) * treeScale;
    const batch = Math.floor(seeded(i+c+46000)*leafBatches.length);
    dummy.position.set(x + Math.cos(angle)*radius, y + height, z + Math.sin(angle)*radius);
    dummy.rotation.set((seeded(i+c+47000)-.5)*.42, angle, (seeded(i+c+48000)-.5)*.42);
    dummy.scale.set(treeScale * (1.28 + seeded(i+c+49000)*.48),
      treeScale * (1.16 + seeded(i+c+50000)*.38),
      treeScale * (1.28 + seeded(i+c+51000)*.48));
    dummy.updateMatrix();
    leafBatches[batch].setMatrixAt(leafCounts[batch]++, dummy.matrix);
  }
  treeCount++;
}
// Procedural trees are a fallback if the uploaded GLB is missing or invalid.
let proceduralTreesAdded = false;
function activateProceduralTrees() {
  if (proceduralTreesAdded) return;
  proceduralTreesAdded = true;
  const groups = [
    [trunkBatches, trunkCounts],
    [branchBatches, branchCounts],
    [leafBatches, leafCounts],
    [pineBatches, pineCounts]
  ] as const;
  for (const [batches, counts] of groups) {
    batches.forEach((batch, index) => {
      batch.count = counts[index];
      batch.instanceMatrix.needsUpdate = true;
      batch.computeBoundingSphere();
      if (batch.count > 0) scene.add(batch);
    });
  }
  console.warn("Using procedural forest fallback.");
}

// The uploaded oak GLB remains the preferred forest model.
const oakLoader = new GLTFLoader();
oakLoader.load("/models/oak-tree.glb", (gltf) => {
  const model = gltf.scene;
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  if (!Number.isFinite(size.y) || size.y <= 0) {
    console.error("oak-tree.glb has invalid dimensions; using procedural trees.");
    activateProceduralTrees();
    return;
  }
  const baseScale = 7.6 / size.y;
  const sourceMeshes: THREE.Mesh[] = [];
  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry && mesh.material) {
      // Add subtle relief to GLB bark and foliage materials without replacing
      // the model's original color textures or material appearance.
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        const name = (material.name || "").toLowerCase();
        if (/bark|wood|trunk|branch/.test(name)) {
          const physical = material as THREE.MeshStandardMaterial;
          physical.bumpMap = barkTexture;
          physical.bumpScale = .16;
          physical.needsUpdate = true;
        } else if (/leaf|leaves|foliage|canopy/.test(name)) {
          const physical = material as THREE.MeshStandardMaterial;
          physical.bumpMap = leafTexture;
          physical.bumpScale = .025;
          physical.needsUpdate = true;
        }
      }
      sourceMeshes.push(mesh);
    }
  });
  if (!sourceMeshes.length) {
    console.error("oak-tree.glb contains no renderable meshes; using procedural trees.");
    activateProceduralTrees();
    return;
  }
  const batches = sourceMeshes.map((source) => {
    const batch = new THREE.InstancedMesh(source.geometry, source.material, treePositions.length);
    batch.castShadow = !isMobile;
    batch.receiveShadow = false;
    batch.frustumCulled = true;
    scene.add(batch);
    return batch;
  });
  const modelOffset = new THREE.Matrix4().makeTranslation(-center.x, -bounds.min.y, -center.z);
  const local = new THREE.Matrix4();
  const placement = new THREE.Matrix4();
  const rotationMatrix = new THREE.Matrix4();
  const scaleMatrix = new THREE.Matrix4();
  const translation = new THREE.Matrix4();
  const instance = new THREE.Matrix4();
  const treeDummy = new THREE.Object3D();
  for (let i = 0; i < treePositions.length; i++) {
    const point = treePositions[i];
    const variation = 0.78 + seeded(i + 240000) * 0.48;
    const scale = baseScale * variation;
    const angle = seeded(i + 250000) * Math.PI * 2;
    translation.makeTranslation(point.x, terrainHeight(point.x, point.z), point.z);
    rotationMatrix.makeRotationY(angle);
    scaleMatrix.makeScale(scale, scale, scale);
    placement.copy(translation).multiply(rotationMatrix).multiply(scaleMatrix).multiply(modelOffset);
    for (let j = 0; j < sourceMeshes.length; j++) {
      sourceMeshes[j].updateMatrixWorld(true);
      local.copy(sourceMeshes[j].matrixWorld);
      instance.copy(placement).multiply(local);
      batches[j].setMatrixAt(i, instance);
    }
  }
  batches.forEach((batch) => { batch.instanceMatrix.needsUpdate = true; });
  console.info(`Loaded uploaded oak tree model across ${treePositions.length} forest trees.`);
}, undefined, (error) => {
  console.error("Could not load /models/oak-tree.glb; using procedural trees:", error);
  activateProceduralTrees();
});

// Low woodland shrubs replace the meadow grass. Each bush is built from
// several overlapping leaf clusters and instanced for mobile-friendly rendering.
const bushCount = isMobile ? 620 : 900;
const bushClumpsPerPlant = 4;
const bushBatches = leafMaterials.map(material => {
  const batch = new THREE.InstancedMesh(leafGeo, material, bushCount * bushClumpsPerPlant);
  batch.castShadow = true;
  batch.receiveShadow = true;
  scene.add(batch);
  return batch;
});
const bushCounts = bushBatches.map(() => 0);
for (let i = 0; i < bushCount; i++) {
  const x = (seeded(i + 601000) - .5) * 94;
  const z = (seeded(i + 602000) - .5) * 94;
  if (Math.hypot(x, z) < 10.5) continue;
  // Keep shrubs out of tree trunks while allowing natural clusters around the forest.
  if (treePositions.some(p => Math.hypot(p.x - x, p.z - z) < 1.65)) continue;
  const baseY = terrainHeight(x, z);
  const spread = .62 + seeded(i + 603000) * .52;
  for (let j = 0; j < bushClumpsPerPlant; j++) {
    const angle = seeded(i * 11 + j + 604000) * Math.PI * 2;
    const radius = j === 0 ? 0 : .22 + seeded(i * 11 + j + 605000) * .34;
    const materialIndex = Math.floor(seeded(i * 11 + j + 606000) * bushBatches.length);
    dummy.position.set(
      x + Math.cos(angle) * radius,
      baseY + .28 + seeded(i * 11 + j + 607000) * .22,
      z + Math.sin(angle) * radius
    );
    dummy.rotation.set(
      (seeded(i * 11 + j + 608000) - .5) * .24,
      angle,
      (seeded(i * 11 + j + 609000) - .5) * .24
    );
    const sx = spread * (.78 + seeded(i * 11 + j + 610000) * .38);
    const sy = spread * (.58 + seeded(i * 11 + j + 611000) * .28);
    dummy.scale.set(sx, sy, sx);
    dummy.updateMatrix();
    bushBatches[materialIndex].setMatrixAt(bushCounts[materialIndex]++, dummy.matrix);
  }
}
bushBatches.forEach((batch, i) => {
  batch.count = bushCounts[i];
  batch.instanceMatrix.needsUpdate = true;
});

// Boulders use a shared procedural stone texture: mottled mineral color,
 // fine grain, darker fractures and shallow surface relief without extra image downloads.
function makeRockTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512; canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#77766f";
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 5200; i++) {
    const x = seeded(i + 271000) * 512;
    const y = seeded(i + 272000) * 512;
    const r = 1.5 + seeded(i + 273000) * 15;
    const shade = Math.floor(78 + seeded(i + 274000) * 105);
    ctx.fillStyle = i % 3 === 0
      ? `rgba(35,38,37,${.035 + seeded(i + 275000) * .09})`
      : `rgba(${shade},${shade},${shade - 3},${.035 + seeded(i + 276000) * .10})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r * (0.7 + seeded(i + 277000)), r * (0.45 + seeded(i + 278000)), seeded(i + 279000) * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // Angular mineral seams and hairline cracks.
  for (let i = 0; i < 95; i++) {
    let x = seeded(i + 281000) * 512;
    let y = seeded(i + 282000) * 512;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let j = 0; j < 4; j++) {
      x += (seeded(i * 7 + j + 283000) - .5) * 42;
      y += 8 + seeded(i * 7 + j + 284000) * 34;
      ctx.lineTo(x, y);
    }
    ctx.strokeStyle = i % 3 === 0 ? "rgba(32,34,33,.25)" : "rgba(205,202,187,.13)";
    ctx.lineWidth = .5 + seeded(i + 285000) * 1.5;
    ctx.stroke();
  }
  for (let i = 0; i < 22000; i++) {
    const x = seeded(i + 286000) * 512, y = seeded(i + 287000) * 512;
    const a = .025 + seeded(i + 288000) * .075;
    ctx.fillStyle = i % 2 ? `rgba(24,27,27,${a})` : `rgba(225,220,203,${a})`;
    ctx.fillRect(x, y, 1 + seeded(i + 289000) * 2, 1 + seeded(i + 290000) * 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1.4, 1.4);
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return texture;
}
const rockTexture = makeRockTexture();
const rockGeo = new THREE.DodecahedronGeometry(1, 2);
// Break the perfectly uniform surface with broad, deterministic stone facets.
// This gives each boulder real silhouette depth in addition to its texture relief.
const rockVertices = rockGeo.attributes.position as THREE.BufferAttribute;
for (let i = 0; i < rockVertices.count; i++) {
  const x = rockVertices.getX(i), y = rockVertices.getY(i), z = rockVertices.getZ(i);
  const n = Math.sin(x * 17.3 + y * 9.1 + z * 13.7) * .035
    + Math.sin(x * 6.7 - y * 11.9 + z * 8.3) * .025;
  const scale = 1 + n;
  rockVertices.setXYZ(i, x * scale, y * scale, z * scale);
}
rockGeo.computeVertexNormals();
const rockMats = [0xaaa99f, 0x96988f, 0xb2ad9f].map(c => new THREE.MeshStandardMaterial({
  color: c, map: rockTexture, bumpMap: rockTexture, bumpScale: .16,
  roughness: 1, metalness: 0
}));
const rockBatches = rockMats.map(m => new THREE.InstancedMesh(rockGeo, m, 90));
const rockPositions: Array<{x:number;z:number}> = [];
for (let i = 0; i < 90; i++) {
  const group = Math.floor(i / 5);
  const gx = (seeded(group + 71000) - .5) * 92;
  const gz = (seeded(group + 81000) - .5) * 92;
  const x = gx + (seeded(i + 91000) - .5) * 13;
  const z = gz + (seeded(i + 101000) - .5) * 13;
  if (Math.hypot(x,z) < 12) continue;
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

// Fallen trunks sit in natural forest-floor clusters.
const logGeo = new THREE.CylinderGeometry(.22, .30, 4.2, 7);
logGeo.rotateZ(Math.PI / 2);
const logMat = new THREE.MeshStandardMaterial({
  color: 0x59412c, map: barkTexture, bumpMap: barkTexture, bumpScale: .11, roughness: 1
});
const logs = new THREE.InstancedMesh(logGeo, logMat, 34);
for (let i = 0; i < 34; i++) {
  const x = (seeded(i+181000)-.5)*92, z = (seeded(i+191000)-.5)*92;
  if (Math.hypot(x,z) < 12) { dummy.scale.setScalar(.001); dummy.updateMatrix(); logs.setMatrixAt(i,dummy.matrix); continue; }
  const y = terrainHeight(x,z);
  dummy.position.set(x, y + .28, z);
  dummy.scale.setScalar(.65 + seeded(i+201000)*.8);
  dummy.rotation.set(0, seeded(i+211000)*6.28, (seeded(i+221000)-.5)*.12);
  dummy.updateMatrix(); logs.setMatrixAt(i,dummy.matrix);
}
logs.castShadow = true; logs.receiveShadow = true; scene.add(logs);

/* Small woodland debris: pebble-sized stones and fallen twigs scattered
   across the forest floor. Instancing keeps draw calls low on mobile. */
const pebbleGeo = new THREE.DodecahedronGeometry(1, 1);
const pebbleMaterials = [0x85847b, 0xaaa596, 0x696d68].map(color =>
  new THREE.MeshStandardMaterial({ color, map: rockTexture, bumpMap: rockTexture, bumpScale: .07, roughness: 1 })
);
const pebbleCount = isMobile ? 520 : 850;
const pebbleBatches = pebbleMaterials.map(material => new THREE.InstancedMesh(pebbleGeo, material, pebbleCount));
const pebbleCounts = pebbleBatches.map(() => 0);
for (let i = 0; i < pebbleCount; i++) {
  const x = (seeded(i + 301000) - .5) * 98;
  const z = (seeded(i + 302000) - .5) * 98;
  if (Math.hypot(x, z) < 5.5) continue;
  const size = .045 + seeded(i + 303000) * .14;
  dummy.position.set(x, terrainHeight(x, z) + size * .38, z);
  dummy.rotation.set(seeded(i + 304000) * .8, seeded(i + 305000) * Math.PI * 2, seeded(i + 306000) * .8);
  dummy.scale.set(size * (1.0 + seeded(i + 307000) * .65), size * (.55 + seeded(i + 308000) * .35), size * (.8 + seeded(i + 309000) * .55));
  dummy.updateMatrix();
  const batch = Math.floor(seeded(i + 310000) * pebbleBatches.length);
  pebbleBatches[batch].setMatrixAt(pebbleCounts[batch]++, dummy.matrix);
}
pebbleBatches.forEach((batch, i) => {
  batch.count = pebbleCounts[i];
  batch.castShadow = true;
  batch.receiveShadow = true;
  batch.instanceMatrix.needsUpdate = true;
  scene.add(batch);
});

// Thin, naturally varied fallen sticks with bark grain and irregular angles.
const twigGeo = new THREE.CylinderGeometry(.018, .032, 1, 6, 1);
const twigMaterials = [
  new THREE.MeshStandardMaterial({ color: 0x60452f, map: barkTexture, bumpMap: barkTexture, bumpScale: .045, roughness: 1 }),
  new THREE.MeshStandardMaterial({ color: 0x806044, map: barkTexture, bumpMap: barkTexture, bumpScale: .04, roughness: 1 })
];
const twigCount = isMobile ? 300 : 520;
const twigBatches = twigMaterials.map(material => new THREE.InstancedMesh(twigGeo, material, twigCount));
const twigCounts = twigBatches.map(() => 0);
for (let i = 0; i < twigCount; i++) {
  const x = (seeded(i + 311000) - .5) * 98;
  const z = (seeded(i + 312000) - .5) * 98;
  if (Math.hypot(x, z) < 5.5) continue;
  const length = .38 + seeded(i + 313000) * .95;
  const angle = seeded(i + 314000) * Math.PI * 2;
  const tilt = (seeded(i + 315000) - .5) * .16;
  dummy.position.set(x, terrainHeight(x, z) + .035, z);
  dummy.rotation.set(Math.PI / 2 + tilt, angle, (seeded(i + 316000) - .5) * .12);
  dummy.scale.set(1, length, 1);
  dummy.updateMatrix();
  const batch = Math.floor(seeded(i + 317000) * twigBatches.length);
  twigBatches[batch].setMatrixAt(twigCounts[batch]++, dummy.matrix);
}
twigBatches.forEach((batch, i) => {
  batch.count = twigCounts[i];
  batch.castShadow = true;
  batch.receiveShadow = true;
  batch.instanceMatrix.needsUpdate = true;
  scene.add(batch);
});


const keys = new Set<string>();
let yaw = 0, pitch = 0, started = false, stamina = 100, verticalVelocity = 0, grounded = false;
let playerBody: InstanceType<typeof RAPIER.RigidBody> | null = null;
let physicsWorld: InstanceType<typeof RAPIER.World> | null = null;
let joystick = { x: 0, y: 0 };
let jumpQueued = false;
const clock = new THREE.Clock();

// First-person player arms: exposed forearms and hands, visible at the lower
// edges of the view. The meshes are parented to the camera, so they follow
// head look without lag and never need separate world-space physics.
const firstPersonArms = new THREE.Group();
firstPersonArms.name = "first-person-arms";
camera.add(firstPersonArms);
const skinMaterial = new THREE.MeshStandardMaterial({
  color: 0xb98260, roughness: 0.88, metalness: 0
});
const skinLightMaterial = new THREE.MeshStandardMaterial({
  color: 0xc99270, roughness: 0.9, metalness: 0
});
const armJointGeometry = new THREE.SphereGeometry(0.085, 10, 8);
const palmGeometry = new THREE.SphereGeometry(1, 12, 10);
const fingerGeometry = new THREE.CapsuleGeometry(0.018, 0.075, 3, 6);
const armSegmentGeometry = new THREE.CylinderGeometry(0.073, 0.105, 1, 10, 1);
const armUp = new THREE.Vector3(0, 1, 0);
function addArmSegment(from: THREE.Vector3, to: THREE.Vector3, radiusScale = 1) {
  const direction = new THREE.Vector3().subVectors(to, from);
  const mesh = new THREE.Mesh(armSegmentGeometry, skinMaterial);
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(armUp, direction.clone().normalize());
  mesh.scale.set(radiusScale, direction.length(), radiusScale);
  mesh.castShadow = false;
  mesh.frustumCulled = false;
  firstPersonArms.add(mesh);
}
function addFirstPersonHand(side: number) {
  const shoulder = new THREE.Vector3(side * 0.49, -0.31, -0.68);
  const elbow = new THREE.Vector3(side * 0.39, -0.53, -0.77);
  const wrist = new THREE.Vector3(side * 0.29, -0.72, -0.87);
  addArmSegment(shoulder, elbow, 1.08);
  addArmSegment(elbow, wrist, 0.88);

  const elbowJoint = new THREE.Mesh(armJointGeometry, skinMaterial);
  elbowJoint.position.copy(elbow);
  elbowJoint.scale.set(0.92, 1.05, 0.92);
  firstPersonArms.add(elbowJoint);

  const palm = new THREE.Mesh(palmGeometry, skinLightMaterial);
  palm.position.set(side * 0.265, -0.755, -0.925);
  palm.scale.set(0.072, 0.092, 0.038);
  firstPersonArms.add(palm);

  // Slightly curled fingers point down and forward, with a thumb on the inside.
  for (let finger = 0; finger < 4; finger++) {
    const spread = (finger - 1.5) * 0.031;
    const digit = new THREE.Mesh(fingerGeometry, skinLightMaterial);
    digit.position.set(side * 0.265 + spread, -0.842, -0.935);
    digit.rotation.x = -0.22;
    digit.rotation.z = side * (0.04 + finger * 0.025);
    firstPersonArms.add(digit);
  }
  const thumb = new THREE.Mesh(fingerGeometry, skinLightMaterial);
  thumb.position.set(side * 0.205, -0.785, -0.925);
  thumb.rotation.z = -side * 0.85;
  thumb.rotation.x = -0.2;
  firstPersonArms.add(thumb);
}
addFirstPersonHand(-1);
addFirstPersonHand(1);




// Survival inventory and five-slot quick bar. The same slot data powers both UIs.
type InventoryItem = { id: string; name: string; icon: string; count: number; description: string };
const inventorySlots: Array<InventoryItem | null> = [
  { id: "stone", name: "Stone", icon: "🪨", count: 3, description: "A rough stone. Useful for basic tools." },
  { id: "stick", name: "Stick", icon: "🪵", count: 5, description: "A dry branch gathered from the forest floor." },
  { id: "berries", name: "Berries", icon: "🫐", count: 4, description: "Wild berries. Food for the journey." },
  { id: "wood", name: "Wood", icon: "🪓", count: 2, description: "A piece of harvested wood." },
  null,
  { id: "cloth", name: "Cloth", icon: "🧵", count: 2, description: "Rough cloth for simple survival gear." },
  { id: "berries", name: "Wild berries", icon: "🫐", count: 3, description: "A small handful of edible forest berries." },
  { id: "stone", name: "Stone", icon: "🪨", count: 4, description: "Extra stones for crafting." },
  { id: "sticks", name: "Branches", icon: "🪵", count: 3, description: "Extra branches for crafting." },
  null, null, null, null, null, null, null, null, null, null,
  null, null, null
];
let selectedHotbar = 0;
let inventoryOpen = false;
const hotbarElement = document.querySelector<HTMLDivElement>("#hotbar")!;
const inventoryPanel = document.querySelector<HTMLDivElement>("#inventory-panel")!;
const inventoryGrid = document.querySelector<HTMLDivElement>("#inventory-grid")!;
const inventoryToggle = document.querySelector<HTMLButtonElement>("#inventory-toggle")!;
const itemDetails = document.querySelector<HTMLDivElement>("#item-details")!;

function renderHotbar() {
  hotbarElement.innerHTML = "";
  for (let i = 0; i < 5; i++) {
    const item = inventorySlots[i];
    const slot = document.createElement("button");
    slot.className = "hotbar-slot" + (selectedHotbar === i ? " selected" : "");
    slot.type = "button";
    slot.setAttribute("aria-label", `Hotbar slot ${i + 1}${item ? ": " + item.name : ": empty"}`);
    slot.innerHTML = `<span class="slot-number">${i + 1}</span><span class="slot-icon">${item?.icon ?? ""}</span><span class="slot-count">${item ? item.count : ""}</span>`;
    slot.addEventListener("click", () => {
      selectedHotbar = i;
      renderHotbar();
      if (inventoryOpen) renderInventory();
    });
    hotbarElement.append(slot);
  }
}
function renderInventory() {
  inventoryGrid.innerHTML = "";
  for (let i = 5; i < inventorySlots.length; i++) {
    const item = inventorySlots[i];
    const slot = document.createElement("button");
    slot.type = "button";
    slot.className = "inventory-slot" + (item ? " filled" : " empty");
    slot.innerHTML = `<span class="slot-icon">${item?.icon ?? ""}</span><span class="slot-count">${item ? item.count : ""}</span>`;
    slot.setAttribute("aria-label", item ? `${item.name}, ${item.count}` : "Empty inventory slot");
    slot.addEventListener("click", () => {
      if (!item) return;
      const target = selectedHotbar;
      const previous = inventorySlots[target];
      inventorySlots[target] = item;
      inventorySlots[i] = previous;
      renderHotbar();
      renderInventory();
      showItemDetails(inventorySlots[target]);
    });
    inventoryGrid.append(slot);
  }
}
function showItemDetails(item: InventoryItem | null) {
  itemDetails.textContent = item ? `${item.name} × ${item.count} — ${item.description}` : "Empty slot";
}
function setInventoryOpen(open: boolean) {
  inventoryOpen = open;
  inventoryPanel.classList.toggle("visible", open);
  inventoryPanel.setAttribute("aria-hidden", String(!open));
  inventoryToggle.classList.toggle("active", open);
  if (open) {
    renderInventory();
    showItemDetails(inventorySlots[selectedHotbar]);
    if (document.pointerLockElement) document.exitPointerLock();
  }
}
inventoryToggle.addEventListener("click", () => setInventoryOpen(!inventoryOpen));
document.querySelector<HTMLButtonElement>("#inventory-close")!.addEventListener("click", () => setInventoryOpen(false));
renderHotbar();
renderInventory();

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
addEventListener("keydown", e => {
  if (e.code === "KeyI" || e.code === "Tab") {
    e.preventDefault();
    setInventoryOpen(!inventoryOpen);
    return;
  }
  if (e.code === "Escape" && inventoryOpen) { setInventoryOpen(false); return; }
  if (/^Digit[1-5]$/.test(e.code)) {
    selectedHotbar = Number(e.code.slice(5)) - 1;
    renderHotbar();
    if (inventoryOpen) renderInventory();
  }
  if (!inventoryOpen) keys.add(e.code);
  if (e.code === "Space" && !inventoryOpen) jumpQueued = true;
});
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
  renderer.setSize(innerWidth, innerHeight); renderer.setPixelRatio(Math.min(devicePixelRatio, isMobile ? 1.25 : 1.5));
});
