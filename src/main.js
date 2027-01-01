import * as THREE from 'three';
import './style.css';

const root = document.querySelector('#game');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x77827d);
scene.fog = new THREE.FogExp2(0x77827d, 0.012);

const camera = new THREE.PerspectiveCamera(76, innerWidth / innerHeight, 0.08, 180);
camera.rotation.order = 'YXZ';
scene.add(camera);

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
} catch (error) {
  root.innerHTML = '<div class="fatal">3D graphics could not start. Please update Chrome and enable WebGL.</div>';
  throw error;
}
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
root.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xaab8c1, 0x29251e, 1.25));
const sun = new THREE.DirectionalLight(0xffd7a2, 2.1);
sun.position.set(-35, 55, 22);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -55;
sun.shadow.camera.right = 55;
sun.shadow.camera.top = 55;
sun.shadow.camera.bottom = -55;
scene.add(sun);

const world = new THREE.Group();
scene.add(world);
const colliders = [];
const airlockDoors = [];
const mats = {};
function mat(name, color, roughness=0.92, metalness=0) {
  if (!mats[name]) mats[name] = new THREE.MeshStandardMaterial({ color, roughness, metalness });
  return mats[name];
}
const concrete = mat('concrete', 0x77766e);
const concreteDark = mat('concreteDark', 0x454944);
const floorMat = mat('floor', 0x575a53);
const steel = mat('steel', 0x303b3e, 0.58, 0.78);
const steelEdge = mat('steelEdge', 0x68716c, 0.38, 0.82);
const rust = mat('rust', 0x70412b, 0.86, 0.35);
const black = mat('black', 0x151b1b, 0.72, 0.2);
const dirt = mat('dirt', 0x514638);
const deadGrass = mat('deadGrass', 0x777451);
const rubble = mat('rubble', 0x68655c);
const wood = mat('wood', 0x4a3d2c);
const emissive = new THREE.MeshStandardMaterial({ color: 0xffc46d, emissive: 0xff8a25, emissiveIntensity: 1.4 });
function makeGrungeTexture(base, seed, repeatX=2, repeatY=2) {
  const canvas=document.createElement('canvas'); canvas.width=512; canvas.height=512;
  const ctx=canvas.getContext('2d'); ctx.fillStyle=base; ctx.fillRect(0,0,512,512);
  let state=seed>>>0; const rand=()=>{state=(state*1664525+1013904223)>>>0;return state/4294967296;};
  for(let i=0;i<11500;i++){
    const x=rand()*512,y=rand()*512,r=0.4+rand()*3.8,a=0.025+rand()*0.12;
    ctx.fillStyle=rand()>.5?'rgba(225,218,197,'+a+')':'rgba(18,22,21,'+(a*1.35)+')';
    ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
  }
  for(let i=0;i<42;i++){
    const x=rand()*512,y=rand()*512,w=12+rand()*90,h=2+rand()*13;
    ctx.fillStyle='rgba(35,31,25,'+(0.025+rand()*0.07)+')';ctx.fillRect(x,y,w,h);
  }
  const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;
  tex.wrapS=tex.wrapT=THREE.RepeatWrapping;tex.repeat.set(repeatX,repeatY);tex.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
  return tex;
}
// Poured-concrete surface: layered mineral grain, casting variation, runoff and fine damage.
function makeConcreteSurface(seed, repeatX=2.5, repeatY=1.4) {
  const size=1024;
  const canvas=document.createElement('canvas'); canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#77766e'; ctx.fillRect(0,0,size,size);
  let state=seed>>>0;
  const rand=()=>{state=(state*1664525+1013904223)>>>0;return state/4294967296;};
  // Broad cloudy patches from overlapping translucent mineral washes.
  for(let i=0;i<180;i++){
    const x=rand()*size,y=rand()*size,r=18+rand()*115;
    const g=rand()>.48?205:35;
    const grad=ctx.createRadialGradient(x,y,0,x,y,r);
    grad.addColorStop(0,`rgba(${g},${g},${g-5},${0.025+rand()*0.075})`);
    grad.addColorStop(1,'rgba(30,32,29,0)');
    ctx.fillStyle=grad;ctx.fillRect(x-r,y-r,r*2,r*2);
  }
  // Fine sand and exposed aggregate.
  for(let i=0;i<26000;i++){
    const x=rand()*size,y=rand()*size,r=0.35+rand()*2.1;
    const light=rand()>.52;
    ctx.fillStyle=light?`rgba(211,207,190,${0.035+rand()*0.13})`:`rgba(24,27,25,${0.035+rand()*0.14})`;
    ctx.beginPath();ctx.ellipse(x,y,r,r*(0.45+rand()),rand()*Math.PI,0,Math.PI*2);ctx.fill();
  }
  // Porous pinholes and shallow casting voids.
  for(let i=0;i<420;i++){
    const x=rand()*size,y=rand()*size,r=0.7+rand()*3.4;
    ctx.fillStyle='rgba(24,27,25,'+(0.08+rand()*0.16)+')';
    ctx.beginPath();ctx.ellipse(x,y,r,r*(0.5+rand()),rand()*Math.PI,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='rgba(205,201,185,0.12)';ctx.fillRect(x-r*0.4,y-r*0.55,Math.max(1,r*0.45),1);
  }
  // Subtle vertical damp and dirt runoff marks.
  for(let i=0;i<58;i++){
    const x=rand()*size,y=rand()*size,w=1+rand()*8,h=28+rand()*210;
    const grad=ctx.createLinearGradient(x,y,x+w,y+h);
    grad.addColorStop(0,'rgba(31,32,28,0)');
    grad.addColorStop(0.35,`rgba(35,34,29,${0.035+rand()*0.08})`);
    grad.addColorStop(1,'rgba(31,32,28,0)');
    ctx.fillStyle=grad;ctx.fillRect(x,y,w,h);
  }
  // Hairline shrinkage cracks with tiny branching fractures.
  for(let i=0;i<24;i++){
    let x=rand()*size,y=rand()*size;
    ctx.beginPath();ctx.moveTo(x,y);
    const steps=5+Math.floor(rand()*12);
    for(let j=0;j<steps;j++){
      x+=(rand()-.5)*18;y+=3+rand()*15;ctx.lineTo(x,y);
      if(j>2&&rand()>.72){
        ctx.moveTo(x,y);ctx.lineTo(x+(rand()-.5)*15,y+5+rand()*12);ctx.moveTo(x,y);
      }
    }
    ctx.strokeStyle='rgba(28,29,26,0.22)';ctx.lineWidth=0.7+rand()*0.55;ctx.stroke();
    ctx.strokeStyle='rgba(195,190,174,0.12)';ctx.lineWidth=0.45;ctx.stroke();
  }
  // Larger weathered fractures and chipped-out patches.
  for(let i=0;i<34;i++){
    let x=rand()*size,y=rand()*size;
    const points=[[x,y]];
    for(let j=0;j<8+Math.floor(rand()*15);j++){
      x+=(rand()-.5)*30;y+=(rand()-.28)*22;points.push([x,y]);
    }
    ctx.beginPath();ctx.moveTo(points[0][0],points[0][1]);
    for(const p of points.slice(1))ctx.lineTo(p[0],p[1]);
    ctx.strokeStyle='rgba(22,23,21,0.42)';ctx.lineWidth=1.1+rand()*1.4;ctx.stroke();
    ctx.beginPath();ctx.moveTo(points[0][0]-1,points[0][1]-1);
    for(const p of points.slice(1))ctx.lineTo(p[0]-1,p[1]-1);
    ctx.strokeStyle='rgba(198,193,177,0.22)';ctx.lineWidth=0.7;ctx.stroke();
    // Small branching splits make fractures look irregular rather than painted lines.
    for(let j=3;j<points.length-1;j+=3){
      const p=points[j];ctx.beginPath();ctx.moveTo(p[0],p[1]);
      ctx.lineTo(p[0]+(rand()-.5)*24,p[1]+(rand()-.5)*20);
      ctx.strokeStyle='rgba(25,26,23,0.32)';ctx.lineWidth=0.8;ctx.stroke();
    }
  }
  // Spalled areas: broken, pale exposed aggregate surrounded by darker worn rims.
  for(let i=0;i<75;i++){
    const x=rand()*size,y=rand()*size,rx=3+rand()*12,ry=2+rand()*8;
    ctx.fillStyle='rgba(24,26,23,0.22)';
    ctx.beginPath();ctx.ellipse(x,y,rx*1.3,ry*1.35,rand()*Math.PI,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='rgba(181,177,160,0.24)';
    ctx.beginPath();ctx.ellipse(x-rx*.12,y-ry*.12,rx,ry,rand()*Math.PI,0,Math.PI*2);ctx.fill();
    for(let k=0;k<5;k++){
      const ax=x+(rand()-.5)*rx*2,ay=y+(rand()-.5)*ry*2;
      ctx.fillStyle='rgba(35,37,33,0.28)';ctx.fillRect(ax,ay,1+rand()*2,1+rand()*2);
    }
  }
  // Fine abrasion scratches and pale rubbed edges from years of contact.
  for(let i=0;i<280;i++){
    const x=rand()*size,y=rand()*size,w=5+rand()*42,h=0.5+rand()*1.4;
    ctx.fillStyle='rgba(211,205,187,'+(0.08+rand()*0.18)+')';
    ctx.fillRect(x,y,w,h);
    if(rand()>.65){ctx.fillStyle='rgba(25,27,25,0.12)';ctx.fillRect(x,y+h+1,w*.65,0.8);}
  }
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  map.wrapS=map.wrapT=THREE.RepeatWrapping;map.repeat.set(repeatX,repeatY);
  map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  // A separate greyscale relief layer gives the surface real light-catching depth.
  const relief=document.createElement('canvas');relief.width=relief.height=size;
  const rctx=relief.getContext('2d');
  rctx.fillStyle='#808080';rctx.fillRect(0,0,size,size);
  for(let i=0;i<18000;i++){
    const x=rand()*size,y=rand()*size,r=0.4+rand()*2.6,v=rand()>.5?rand()*75:180+rand()*75;
    rctx.fillStyle=`rgba(${v},${v},${v},${0.12+rand()*0.3})`;
    rctx.beginPath();rctx.arc(x,y,r,0,Math.PI*2);rctx.fill();
  }
  const bump=new THREE.CanvasTexture(relief);
  bump.wrapS=bump.wrapT=THREE.RepeatWrapping;bump.repeat.set(repeatX,repeatY);
  bump.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
  return {map,bump};
}
// Worn bunker-floor finish: darker poured slabs, grime, oil marks, cracks and boot scuffs.
function makeBunkerFloorSurface(seed, repeatX=3.2, repeatY=2.2) {
  const size=1024;
  const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#555850';ctx.fillRect(0,0,size,size);
  let state=seed>>>0;
  const rand=()=>{state=(state*1664525+1013904223)>>>0;return state/4294967296;};
  // Uneven cement tone and embedded aggregate.
  for(let i=0;i<220;i++){
    const x=rand()*size,y=rand()*size,r=20+rand()*125;
    const v=rand()>.5?205:20;
    const g=ctx.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,`rgba(${v},${v},${v},${0.025+rand()*0.075})`);
    g.addColorStop(1,'rgba(20,22,20,0)');
    ctx.fillStyle=g;ctx.fillRect(x-r,y-r,r*2,r*2);
  }
  for(let i=0;i<34000;i++){
    const x=rand()*size,y=rand()*size,r=.35+rand()*2.2,v=rand()>.52?190:18;
    ctx.fillStyle=`rgba(${v},${v},${v},${0.035+rand()*0.13})`;
    ctx.beginPath();ctx.ellipse(x,y,r,r*(.4+rand()),rand()*Math.PI,0,Math.PI*2);ctx.fill();
  }
  // Old oil, water and tracked-in mud stains.
  for(let i=0;i<38;i++){
    const x=rand()*size,y=rand()*size,rx=14+rand()*68,ry=8+rand()*42;
    const g=ctx.createRadialGradient(x,y,2,x,y,Math.max(rx,ry));
    g.addColorStop(0,`rgba(20,22,19,${.12+rand()*.16})`);
    g.addColorStop(.65,'rgba(34,31,24,0.10)');g.addColorStop(1,'rgba(30,29,25,0)');
    ctx.fillStyle=g;ctx.beginPath();ctx.ellipse(x,y,rx,ry,rand()*Math.PI,0,Math.PI*2);ctx.fill();
  }
  // Fine scratches and dragged boot / equipment scuffs.
  for(let i=0;i<520;i++){
    const x=rand()*size,y=rand()*size,len=8+rand()*72;
    ctx.strokeStyle=rand()>.5?'rgba(205,200,182,0.10)':'rgba(17,19,17,0.19)';
    ctx.lineWidth=.5+rand()*1.8;ctx.beginPath();ctx.moveTo(x,y);
    ctx.lineTo(x+len,y+(rand()-.5)*8);ctx.stroke();
  }
  // Hairline fractures, branching chips and small exposed aggregate pits.
  for(let i=0;i<58;i++){
    let x=rand()*size,y=rand()*size;
    ctx.beginPath();ctx.moveTo(x,y);
    for(let j=0;j<5+Math.floor(rand()*12);j++){
      x+=(rand()-.5)*28;y+=(rand()-.5)*24;ctx.lineTo(x,y);
      if(j>2&&rand()>.72){ctx.moveTo(x,y);ctx.lineTo(x+(rand()-.5)*22,y+(rand()-.5)*18);ctx.moveTo(x,y);}
    }
    ctx.strokeStyle='rgba(18,20,18,0.42)';ctx.lineWidth=.8+rand()*1.1;ctx.stroke();
    ctx.strokeStyle='rgba(190,185,168,0.15)';ctx.lineWidth=.45;ctx.stroke();
  }
  for(let i=0;i<420;i++){
    const x=rand()*size,y=rand()*size,r=.6+rand()*3.2;
    ctx.fillStyle='rgba(17,19,17,0.25)';ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='rgba(190,185,168,0.12)';ctx.fillRect(x-r*.4,y-r*.5,Math.max(1,r*.5),1);
  }
  const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;
  map.wrapS=map.wrapT=THREE.RepeatWrapping;map.repeat.set(repeatX,repeatY);
  map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  const relief=document.createElement('canvas');relief.width=relief.height=size;
  const rctx=relief.getContext('2d');rctx.fillStyle='#808080';rctx.fillRect(0,0,size,size);
  for(let i=0;i<22000;i++){
    const x=rand()*size,y=rand()*size,r=.4+rand()*2.5,v=rand()>.5?35+rand()*65:175+rand()*70;
    rctx.fillStyle=`rgba(${v},${v},${v},${.10+rand()*.28})`;
    rctx.beginPath();rctx.arc(x,y,r,0,Math.PI*2);rctx.fill();
  }
  const bump=new THREE.CanvasTexture(relief);bump.wrapS=bump.wrapT=THREE.RepeatWrapping;
  bump.repeat.set(repeatX,repeatY);bump.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
  return {map,bump};
}
const concreteSurface=makeConcreteSurface(173,2.5,1.4);
concrete.map=concreteSurface.map;concrete.bumpMap=concreteSurface.bump;concrete.bumpScale=0.075;
concrete.color.set(0xffffff);concrete.roughness=0.96;concrete.needsUpdate=true;
concreteDark.map=makeGrungeTexture('#454944',291,2,1); concreteDark.color.set(0xffffff); concreteDark.needsUpdate=true;
const bunkerFloorSurface=makeBunkerFloorSurface(811,3.2,2.2);
floorMat.map=bunkerFloorSurface.map; floorMat.bumpMap=bunkerFloorSurface.bump; floorMat.bumpScale=0.055; floorMat.color.set(0xffffff); floorMat.roughness=0.98; floorMat.needsUpdate=true;
steel.map=makeGrungeTexture('#303b3e',451,2,1); steel.color.set(0xffffff); steel.needsUpdate=true;
dirt.map=makeGrungeTexture('#514638',913,8,8); dirt.color.set(0xffffff); dirt.needsUpdate=true;


function box(parent, name, x,y,z, sx,sy,sz, material, collider=false) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx,sy,sz), material);
  mesh.name = name;
  mesh.position.set(x,y,z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  if (collider) colliders.push({ minX:x-sx/2, maxX:x+sx/2, minZ:z-sz/2, maxZ:z+sz/2, minY:y-sy/2, maxY:y+sy/2 });
  return mesh;
}
function cylinder(parent, x,y,z, radiusTop,radiusBottom,height, material, segments=10) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop,radiusBottom,height,segments),material);
  mesh.position.set(x,y,z); mesh.castShadow=true; mesh.receiveShadow=true; parent.add(mesh); return mesh;
}
function addLamp(parent,x,y,z) {
  const cage = new THREE.Group(); cage.position.set(x,y,z); parent.add(cage);
  cylinder(cage,0,0,0,0.11,0.11,0.08,black,8);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09,10,8),emissive); bulb.position.y=-0.13; cage.add(bulb);
  const light = new THREE.PointLight(0xffb45c,2.0,8,2); light.position.y=-0.25; cage.add(light);
  for(let i=0;i<4;i++){ const bar=box(cage,'lamp cage',Math.cos(i*Math.PI/2)*0.12,-0.13,Math.sin(i*Math.PI/2)*0.12,0.025,0.34,0.025,steel); }
}
function addPipe(parent, start, end, radius=0.07, material=steel) {
  const a=new THREE.Vector3(...start), b=new THREE.Vector3(...end), d=new THREE.Vector3().subVectors(b,a);
  const mesh=new THREE.Mesh(new THREE.CylinderGeometry(radius,radius,d.length(),10),material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5); mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize()); mesh.castShadow=true; parent.add(mesh);
}
function createBunker() {
  const b = new THREE.Group(); b.name='Underground Bunker'; world.add(b);
  // Main underground room: 16 m x 11 m, with thick reinforced concrete.
  box(b,'Bunker floor',0,-4.15,0,16,0.35,11,floorMat,false);
  // Continuous reinforced roof lid: deliberately overlaps all four walls so
  // no terrain/sky sightline can pass through a flush edge or corner seam.
  box(b,'Bunker ceiling',0,0.12,0,17.2,0.70,12.2,concreteDark,true);
  // Interior roof perimeter sealing beams close the wall-to-ceiling joints.
  box(b,'Roof perimeter front seal',0,-0.02,5.48,16.8,0.28,0.48,concrete,true);
  box(b,'Roof perimeter rear seal',0,-0.02,-5.48,16.8,0.28,0.48,concrete,true);
  box(b,'Roof perimeter left seal',-8.08,-0.02,0,0.48,0.28,11.2,concrete,true);
  box(b,'Roof perimeter right seal',8.08,-0.02,0,0.48,0.28,11.2,concrete,true);
  box(b,'Left reinforced concrete wall',-7.675,-2,0,0.65,4.3,11.6,concrete,true);
  box(b,'Right reinforced concrete wall',7.675,-2,0,0.65,4.3,11.6,concrete,true);
  box(b,'Rear reinforced concrete wall',0,-2,-5.175,16.4,4.3,0.65,concrete,true);
  // Front wall has an opening into the stairwell.
  // Solid concrete return walls close the side gaps where the room's front wall
  // meets the stairwell shaft. These sit outside the 3.6 m stair walking width.
  box(b,'Left stairwell entrance return wall',-2.31,-2.0,5.175,0.98,4.3,1.12,concrete,true);
  box(b,'Right stairwell entrance return wall',2.31,-2.0,5.175,0.98,4.3,1.12,concrete,true);
  box(b,'Front wall left',-5.4,-2,5.175,5.2,4.3,0.65,concrete,true);
  box(b,'Front wall right',5.4,-2,5.175,5.2,4.3,0.65,concrete,true);
  box(b,'Front wall lintel',0,-0.35,5.175,5.6,0.7,0.65,concrete,true);
  // Inner wall lining: raised impact plinths, inset concrete bays and expansion joints.
  for(const side of [-1,1]){
    const x=side*7.31;
    box(b,'Wall lower impact plinth',x,-3.58,0,0.10,0.42,10.5,concreteDark);
    box(b,'Wall upper service ledge',x,-0.72,0,0.10,0.16,10.5,steelEdge);
    for(let i=0;i<6;i++){
      const z=-4.15+i*1.66;
      box(b,'Recessed wall panel',x-side*0.025,-2.05,z,0.055,2.35,1.38,concreteDark);
      box(b,'Wall panel inset face',x-side*0.06,-2.05,z,0.025,2.08,1.12,concrete);
      box(b,'Wall panel vertical seam',x-side*0.078,-2.05,z-0.55,0.018,2.08,0.025,steelEdge);
    }
  }
  box(b,'Rear wall lower plinth',0,-3.58,-4.79,15.4,0.42,0.10,concreteDark);
  for(let i=0;i<9;i++) box(b,'Rear wall expansion joint',-7.1+i*1.78,-2,-4.79,0.035,3.7,0.035,steelEdge);

  // Reinforced columns and ceiling beams give the room structural depth.
  for (const x of [-6.9,6.9]) for (const z of [-4.4,4.4]) {
    box(b,'Reinforced support column',x,-2,z,0.42,3.75,0.42,concreteDark,true);
    box(b,'Column steel foot',x,-3.85,z,0.55,0.18,0.55,steel);
  }
  for (const z of [-3.7,0,3.7]) box(b,'Ceiling cross beam',0,-0.12,z,15.4,0.22,0.32,concreteDark);
  // Industrial wall panels, cables, vents, and a generator create a believable shelter.
  for (let i=0;i<7;i++) {
    const z=-4.35+i*1.4;
    box(b,'Wall service panel',-7.34,-2.15,z,0.075,1.25,0.82,steel);
    box(b,'Panel inset',-7.285,-2.15,z,0.035,0.9,0.55,black);
    for(let k=0;k<3;k++) box(b,'Panel indicator',-7.26,-1.85+k*0.25,z-0.17,0.025,0.07,0.08,k===0?emissive:rust);
  }
  box(b,'Generator base',4.9,-3.88,-3.6,2.5,0.2,1.4,black);
  box(b,'Generator housing',4.9,-3.0,-3.6,2.25,1.55,1.15,steel,true);
  for(let i=0;i<8;i++) box(b,'Generator cooling fins',3.95+i*0.27,-3.0,-2.99,0.09,1.05,0.035,black);
  cylinder(b,4.1,-2.1,-3.6,0.24,0.24,0.25,rust,12).rotation.z=Math.PI/2;
  addPipe(b,[-7.4,-0.9,-4.6],[6.8,-0.9,-4.6],0.075,steel);
  addPipe(b,[-7.4,-1.15,-4.25],[6.8,-1.15,-4.25],0.045,rust);
  addLamp(b,-5.6,-0.3,-1.2); addLamp(b,0,-0.3,-1.2); addLamp(b,5.5,-0.3,1.3);

  // Floor drainage channels, removable service covers and worn hazard markings.
  for(const x of [-5.8,-2.9,0,2.9,5.8]){
    box(b,'Recessed floor drain',x,-3.965,0.1,0.72,0.025,2.6,black);
    for(let k=0;k<8;k++) box(b,'Drain steel slat',x-0.29+k*0.083,-3.945,0.1,0.025,0.025,2.48,steelEdge);
  }
  // Heavy cable trays and wall-mounted ventilation ducting.
  box(b,'Ventilation duct',6.9,-0.78,-1.0,0.36,0.48,7.0,steel);
  for(let k=0;k<9;k++) box(b,'Vent duct seam',6.69,-0.78,-4.1+k*0.78,0.04,0.55,0.045,steelEdge);
  box(b,'Electrical cable tray',-6.8,-0.62,1.8,0.28,0.22,6.2,black);
  for(let k=0;k<7;k++) addPipe(b,[-6.62,-0.73,-1.0+k*0.85],[-6.62,-1.55,-1.0+k*0.85],0.025,rust);
  // Additional steel braces, bolted wall plates and warning stripes.
  for(const z of [-3.1,-0.2,2.7]){
    box(b,'Wall reinforcement plate',-7.62,-3.55,z,0.06,0.5,1.05,steelEdge);
    for(const yy of [-3.72,-3.38]) for(const zz of [z-0.4,z+0.4]) cylinder(b,-7.56,yy,zz,0.035,0.035,0.035,steel).rotation.z=Math.PI/2;
  }
  // Ceiling-mounted fluorescent housings add layered industrial lighting.
  for(const z of [-3.0,2.2]){
    box(b,'Ceiling fluorescent housing',-2.8,-0.025,z,2.2,0.13,0.42,black);
    box(b,'Fluorescent diffuser',-2.8,-0.105,z,1.92,0.035,0.25,emissive);
    const stripLight=new THREE.PointLight(0xffd49a,1.1,7,2);stripLight.position.set(-2.8,-0.35,z);b.add(stripLight);
  }

  // Storage crates and a workbench.
  box(b,'Workbench top',-4.9,-2.55,-3.7,2.7,0.16,1.05,wood,true);
  for(const x of [-6,-3.8]) for(const z of [-4.05,-3.35]) box(b,'Workbench leg',x,-3.25,z,0.12,1.25,0.12,steel);
  for(let i=0;i<3;i++){ const x=-5.9+i*1.05; box(b,'Storage crate',x,-3.62,2.8,0.88,0.72,0.8,wood,true); box(b,'Crate band',x,-3.62,2.38,0.08,0.72,0.04,rust); }
  // Compact survival-living area: a steel bunk, personal storage and a small medical station.
  const bunk=new THREE.Group();bunk.name='Sleeping bunk';b.add(bunk);
  for(const x of [-0.62,0.62]) for(const z of [-0.98,0.98]){
    box(bunk,'Bunk bed steel upright',x,-2.72,z,0.075,2.25,0.075,steel,true);
    box(bunk,'Bunk bed foot plate',x,-3.78,z,0.18,0.08,0.18,steelEdge);
  }
  for(const y of [-3.55,-1.78]){
    box(bunk,'Bunk bed side rail',0.0,y,0,1.28,0.10,2.05,steel);
    box(bunk,'Bunk bed slatted support',0,y-0.07,0,1.18,0.06,1.92,black);
    box(bunk,'Worn bunk mattress',0,y+0.16,0,1.12,0.22,1.86,mat('bunkCanvas',0x77766a,0.98));
    box(bunk,'Folded survival blanket',0.08,y+0.285,-0.30,0.88,0.045,0.72,mat('bunkBlanket',0x555b50,0.98));
    box(bunk,'Pillow',0,y+0.30,0.70,0.48,0.10,0.30,mat('bunkPillow',0xaaa38e,0.98));
  }
  box(bunk,'Bunk ladder side rail',0.78,-2.65,0.25,0.055,1.9,0.055,steelEdge);
  for(let i=0;i<5;i++) box(bunk,'Bunk ladder rung',0.78,-3.42+i*0.39,0.25,0.055,0.055,0.72,steelEdge);
  // Lockable personal lockers beside the sleeping area.
  for(let i=0;i<2;i++){
    const x=6.25,z=0.15+i*0.92;
    box(b,'Personal storage locker',x,-2.88,z,0.82,2.05,0.72,steel,true);
    box(b,'Locker recessed door',x,-2.88,z-0.37,0.70,1.82,0.035,concreteDark);
    box(b,'Locker handle',x+0.24,-2.88,z-0.405,0.045,0.22,0.045,steelEdge);
    for(const y of [-3.68,-2.08]) cylinder(b,x-0.27,y,z-0.41,0.035,0.035,0.035,steelEdge,8).rotation.x=Math.PI/2;
    box(b,'Locker number plate',x,-2.18,z-0.405,0.24,0.10,0.025,rust);
  }
  // First-aid cabinet and a compact emergency treatment shelf.
  box(b,'First aid wall cabinet',-1.95,-1.62,-4.77,1.28,1.18,0.16,steel,true);
  box(b,'First aid cabinet face',-1.95,-1.62,-4.665,1.12,1.02,0.045,concreteDark);
  box(b,'First aid red cross vertical',-1.95,-1.62,-4.635,0.16,0.60,0.025,rust);
  box(b,'First aid red cross horizontal',-1.95,-1.62,-4.63,0.58,0.16,0.025,rust);
  box(b,'Medical supply shelf',-1.95,-2.55,-4.43,1.55,0.10,0.52,steelEdge,true);
  for(let i=0;i<3;i++) box(b,'Medical supply case',-2.45+i*0.5,-2.30,-4.40,0.40,0.38,0.38,i===1?rust:concreteDark,true);
  // Wall map and radio make the room feel actively used as a survival shelter.
  box(b,'Operations map board frame',1.15,-1.72,-4.77,2.85,1.62,0.14,steel,true);
  box(b,'Operations map board surface',1.15,-1.72,-4.675,2.62,1.38,0.045,mat('mapBoard',0x9a9278,0.98));
  for(let i=0;i<5;i++) box(b,'Map route marking',0.35+i*0.34,-1.62-(i%2)*0.23,-4.642,0.48,0.025,0.018,rust);
  for(const x of [0.25,1.05,1.85,2.55]) cylinder(b,x,-1.18,-4.62,0.045,0.045,0.035,steel,8).rotation.x=Math.PI/2;
  box(b,'Radio communications console',-4.85,-2.30,-3.62,1.12,0.34,0.62,steel,true);
  box(b,'Radio dark display',-4.85,-2.20,-3.29,0.62,0.16,0.035,black);
  box(b,'Radio display glow',-4.85,-2.20,-3.265,0.48,0.09,0.012,emissive);
  for(let i=0;i<4;i++) cylinder(b,-5.20+i*0.23,-2.48,-3.26,0.055,0.055,0.07,steelEdge,10).rotation.x=Math.PI/2;
  addPipe(b,[-4.30,-2.28,-3.65],[-4.30,-0.35,-3.65],0.025,steelEdge);
  // Water reserve: two sealed drums with protective bands and valve fittings.
  for(let i=0;i<2;i++){
    const x=3.55+i*0.92,z=3.45;
    cylinder(b,x,-3.12,z,0.38,0.38,1.55,steel,16);
    for(const y of [-3.72,-2.55]) cylinder(b,x,y,z,0.405,0.405,0.10,steelEdge,16);
    cylinder(b,x,-2.31,z,0.10,0.10,0.08,rust,10);
    box(b,'Water reserve label plate',x,-3.02,z-0.39,0.34,0.22,0.025,concreteDark);
  }
  // A small wall shelf keeps food tins and spare equipment off the floor.
  box(b,'Supply shelf frame',-6.55,-2.78,0.15,0.72,1.82,2.45,steel,true);
  for(const y of [-3.55,-2.92,-2.29]) box(b,'Supply shelf steel deck',-6.55,y,0.15,0.82,0.08,2.48,steelEdge);
  for(let i=0;i<5;i++){
    const z=-0.78+i*0.46;
    cylinder(b,-6.55,-3.28,z,0.14,0.14,0.42,rust,12);
    cylinder(b,-6.55,-2.65,z,0.14,0.14,0.42,concreteDark,12);
  }

  // Stairwell is set 2 m farther back to create room for a real two-door airlock.
  const stair = new THREE.Group(); stair.name='Concrete stairwell'; b.add(stair);
  const stairX=0, stairStartZ=7.75, stepCount=17, rise=0.235, run=0.34;
  // Solid transition landing bridges the open room floor to the first stair.
  // Its top is flush with the bunker floor and it overlaps the first tread run
  // so there is no visible hole or unsupported edge at the room/stair junction.
  box(stair,'Bunker to stairwell transition landing',0,-4.15,6.48,3.72,0.35,2.65,floorMat,true);
  box(stair,'Transition landing front edge',0,-3.96,7.78,3.72,0.06,0.12,concreteDark,true);
  for(let i=0;i<stepCount;i++){
    const y=-4.0+i*rise+0.12, z=stairStartZ+i*run;
    box(stair,'Solid concrete stair tread',stairX,y,z,3.6,0.24,0.42,concreteDark,false);
    box(stair,'Worn stair nosing',stairX,y+0.13,z-0.17,3.62,0.035,0.055,steelEdge);
    for(const side of [-1,1]) box(stair,'Concrete stair side infill',side*1.72,y,z,0.56,0.24,0.44,concrete,true);
  }
  box(stair,'Top stairwell landing',0,-0.12,13.72,3.6,0.24,1.15,concreteDark,false);
  // A continuous buried concrete canopy closes the previously open stair shaft.
  // It slopes upward with the staircase and overlaps both the main bunker roof
  // and the airlock ceiling so no sky/terrain sightline remains above the steps.
  const stairRoof=new THREE.Group();
  stairRoof.position.set(0,1.70,10.0);
  stairRoof.rotation.x=-0.086;
  stair.add(stairRoof);
  box(stairRoof,'Continuous reinforced stairwell roof',0,0,0,4.35,0.50,8.25,concreteDark,true);
  box(stairRoof,'Stairwell roof inner sealing beam left',-1.98,-0.20,0,0.42,0.38,8.15,concrete,true);
  box(stairRoof,'Stairwell roof inner sealing beam right',1.98,-0.20,0,0.42,0.38,8.15,concrete,true);
  // Continuous reinforced shaft walls connect the room opening to the landing.
  box(stair,'Stairwell left retaining wall',-1.95,-1.95,9.95,0.25,4.2,9.1,concrete,true);
  box(stair,'Stairwell right retaining wall',1.95,-1.95,9.95,0.25,4.2,9.1,concrete,true);
  box(stair,'Left stairwell inner concrete cheek',-1.79,-1.85,9.95,0.18,3.8,9.05,concrete,true);
  box(stair,'Right stairwell inner concrete cheek',1.79,-1.85,9.95,0.18,3.8,9.05,concrete,true);
  addPipe(stair,[-1.62,-3.45,8.0],[-1.62,0.1,13.4],0.055,steelEdge);
  addPipe(stair,[1.62,-3.45,8.0],[1.62,0.1,13.4],0.055,steelEdge);
  for(let i=0;i<12;i++){
    const z=8.2+i*0.42;
    box(stair,'Handrail post',-1.62,-3.15+i*0.25,z,0.055,0.65,0.055,steel);
    box(stair,'Handrail post',1.62,-3.15+i*0.25,z,0.055,0.65,0.055,steel);
  }

  // Sealed airlock chamber with two independent single-leaf armored doors.
  box(stair,'Airlock floor slab',0,-0.16,15.35,3.75,0.24,3.65,concreteDark,false);
  box(stair,'Airlock ceiling slab',0,1.78,15.35,3.85,0.28,3.75,concreteDark,false);
  for(const side of [-1,1]){
    box(stair,'Airlock reinforced side wall',side*1.88,0.02,15.35,0.28,3.45,3.75,concrete,true);
    box(stair,'Airlock wall steel protection strip',side*1.72,-1.05,15.35,0.045,0.16,3.45,steelEdge);
  }
  function addAirlockDoor(name,z,chamberDirection){
    // Heavy steel frame with a single full-width leaf on a real hinge pivot.
    for(const x of [-0.88,0.88]){
      box(stair,name+' reinforced steel jamb',x,0.02,z,0.18,3.12,0.34,steelEdge,true);
      for(const y of [-1.15,-0.35,0.45,1.15]){
        cylinder(stair,name+' exposed hinge barrel',x<0?x+0.12:x-0.12,y,z-0.20,0.07,0.07,0.38,steel,12).rotation.x=Math.PI/2;
      }
      box(stair,name+' jamb bolt plate',x<0?x+0.105:x-0.105,0.02,z-0.185,0.035,2.75,0.055,concreteDark);
    }
    box(stair,name+' armored header',0,1.58,z,1.98,0.24,0.38,steelEdge,false);
    box(stair,name+' header warning stripe',0,1.43,z-0.205,1.55,0.055,0.035,rust);
    const pivot=new THREE.Group();
    pivot.position.set(-0.79,0.02,z);
    stair.add(pivot);
    // The leaf is mounted at the left jamb and spans almost the entire opening.
    box(pivot,name+' solid armored steel door',0.79,0,0,1.58,2.82,0.19,steel,false);
    box(pivot,name+' recessed center armor panel',0.79,0,-0.105,1.34,2.48,0.035,concreteDark);
    box(pivot,name+' raised perimeter armor rim',0.79,0,-0.132,1.43,2.62,0.035,steelEdge);
    box(pivot,name+' inset center face',0.79,0,-0.155,1.18,2.26,0.025,steel);
    // Horizontal stiffeners, locking bars and visible mechanical wheel.
    for(const y of [-0.92,0.92]){
      box(pivot,name+' horizontal reinforcement rib',0.79,y,-0.18,1.28,0.075,0.055,steelEdge);
    }
    box(pivot,name+' central locking bar',0.79,0,-0.19,0.095,2.30,0.075,steelEdge);
    for(const y of [-1.03,-0.35,0.35,1.03]){
      cylinder(pivot,name+' locking dog',1.43,y,-0.20,0.07,0.07,0.14,steelEdge,10).rotation.x=Math.PI/2;
    }
    cylinder(pivot,name+' pressure wheel hub',0.79,0.02,-0.23,0.19,0.19,0.075,steelEdge,16).rotation.x=Math.PI/2;
    for(let k=0;k<6;k++){
      const a=k*Math.PI/3;
      box(pivot,name+' pressure wheel spoke',0.79+Math.cos(a)*0.145,0.02+Math.sin(a)*0.145,-0.245,0.035,0.29,0.035,steelEdge).rotation.z=-a;
    }
    box(stair,name+' rubber door seal',0,0.02,z-0.205,1.68,2.91,0.035,black);
    box(stair,name+' raised steel threshold',0,-1.48,z,1.82,0.12,0.48,steelEdge,true);
    for(let i=0;i<8;i++) box(stair,name+' threshold grip',-0.77+i*0.22,-1.405,z,0.025,0.025,0.34,black);
    box(stair,name+' access control housing',1.22,0.12,z+chamberDirection*0.30,0.18,0.48,0.13,black);
    box(stair,name+' access reader',1.22,0.19,z+chamberDirection*0.22,0.095,0.16,0.035,steelEdge);
    const lamp=new THREE.MeshStandardMaterial({color:0x6f241a,emissive:0x4b1008,emissiveIntensity:0.8});
    box(stair,name+' status lamp',1.22,0.40,z+chamberDirection*0.22,0.07,0.07,0.045,lamp);
    const collider={minX:-0.82,maxX:0.82,minZ:z-0.20,maxZ:z+0.20,minY:-1.42,maxY:1.46};
    colliders.push(collider);
    const door={name,pivot,z,chamberDirection,angle:0,target:0,collider,lamp};
    airlockDoors.push(door);
  }
  addAirlockDoor('Inner airlock door',14.18,-1);
  addAirlockDoor('Outer airlock door',16.58,-1);
  box(stair,'AIRLOCK warning placard',-1.70,0.72,15.35,0.045,0.42,1.05,rust);
  box(stair,'Airlock floor drain',0,-0.025,15.35,0.55,0.025,1.65,black);
  for(let i=0;i<7;i++) box(stair,'Airlock drain grate',-0.24+i*0.08,-0.005,15.35,0.025,0.02,steelEdge);
  for(const z of [14.85,15.95]){
    box(stair,'Airlock ceiling light housing',0,1.58,z,0.9,0.10,0.32,black);
    box(stair,'Airlock ceiling diffuser',0,1.515,z,0.72,0.025,0.20,emissive);
    const light=new THREE.PointLight(0xffd49a,0.8,4,2);light.position.set(0,1.25,z);stair.add(light);
  }
  for(const x of [-1.55,1.55]){
    const beaconMat=new THREE.MeshStandardMaterial({color:0x7f2119,emissive:0x6d1008,emissiveIntensity:1.1,roughness:0.35});
    box(stair,'Airlock emergency beacon',x,1.32,15.35,0.13,0.13,0.13,beaconMat);
  }
  for(let i=0;i<stepCount;i++){
    const z=stairStartZ+i*run, y=-4.0+i*rise+0.255;
    box(stair,'Stair anti-slip strip',0,y,z-0.19,3.25,0.025,0.045,black);
  }
  for(const z of [8.7,10.8,12.8]){
    const y=-1.2+(z-8.7)*0.34;
    box(stair,'Stairwell wall light cage',-1.79,y,z,0.12,0.32,0.48,black);
    const wallBulb=new THREE.Mesh(new THREE.BoxGeometry(0.035,0.2,0.29),emissive);
    wallBulb.position.set(-1.71,y,z);stair.add(wallBulb);
    const wallLight=new THREE.PointLight(0xffb96b,0.55,4,2);wallLight.position.set(-1.45,y,z);stair.add(wallLight);
  }
  addLamp(stair,0,1.35,15.35);
  box(stair,'Airlock outer concrete portal header',0,1.98,16.95,4.45,0.42,0.72,concreteDark);
  box(stair,'Airlock outer steel fascia',0,1.72,17.02,2.25,0.12,0.18,steelEdge);
  // Compact weather canopy makes the buried entrance read as a real protected bunker access.
  box(stair,'Entrance weather canopy reinforced slab',0,2.42,18.05,4.85,0.42,4.65,concreteDark,true);
  box(stair,'Entrance canopy front steel fascia',0,2.36,20.34,4.92,0.22,0.16,steelEdge);
  box(stair,'Entrance canopy underside shadow panel',0,2.195,18.05,4.35,0.055,4.12,concrete,true);
  for(const x of [-1.72,-0.86,0,0.86,1.72]){
    box(stair,'Entrance canopy underside steel rib',x,2.145,18.05,0.055,0.10,4.05,steelEdge);
  }
  for(const x of [-2.12,2.12]){
    box(stair,'Entrance canopy side support bracket',x,1.98,18.05,0.18,0.18,3.65,steelEdge,true);
    box(stair,'Entrance canopy drain downpipe',x*0.99,1.05,19.62,0.075,1.65,0.075,steel);
    box(stair,'Entrance canopy drain outlet',x*0.99,0.20,20.35,0.12,0.12,0.42,black);
  }
  for(const z of [17.35,19.25]){
    box(stair,'Entrance canopy sealed LED housing',0,2.10,z,0.82,0.12,0.28,black);
    box(stair,'Entrance canopy warm LED diffuser',0,2.025,z,0.66,0.025,0.16,emissive);
    const canopyLight=new THREE.PointLight(0xffbd72,0.8,5,2);
    canopyLight.position.set(0,1.92,z);stair.add(canopyLight);
  }
  box(stair,'Blast shelter warning sign backing',-1.53,1.22,17.31,0.72,0.42,0.08,black);
  box(stair,'Blast shelter warning sign face',-1.53,1.22,17.255,0.62,0.30,0.025,rust);
  for(const x of [-1.78,1.78]){
    box(stair,'Entrance portal corner armor',x,0.92,17.22,0.16,1.55,0.22,steelEdge);
    for(const y of [0.42,0.92,1.42]) cylinder(stair,x,y,17.095,0.045,0.045,0.035,steel,10).rotation.x=Math.PI/2;
  }
  return b;
}
// Compact bunker entrance structures only. Surrounding landscape is removed.
function createEntrance() {
  const entrance=new THREE.Group();
  entrance.name='Bunker entrance structures';
  world.add(entrance);
  for(const side of [-1,1]){
    box(entrance,'Entrance trench reinforced retaining wall',side*2.98,0.78,12.15,0.42,2.05,7.25,concrete,true);
    box(entrance,'Retaining wall concrete coping',side*2.98,1.86,12.15,0.56,0.16,7.35,steelEdge);
    for(let j=0;j<7;j++) box(entrance,'Retaining wall construction joint',side*2.76,0.78,8.95+j,0.025,1.82,0.035,concreteDark);
    for(let j=0;j<3;j++) box(entrance,'Retaining wall drain outlet',side*2.74,0.12,10+j*1.65,0.035,0.12,0.34,black);
  }
  box(entrance,'Entrance portal left pier',-2.04,0.83,16.88,0.34,2,0.48,concrete,true);
  box(entrance,'Entrance portal right pier',2.04,0.83,16.88,0.34,2,0.48,concrete,true);
  box(entrance,'Entrance portal reinforced lintel',0,1.92,16.88,4.42,0.34,0.52,concreteDark);
  box(entrance,'Entrance portal steel lintel facing',0,1.78,17.16,2.42,0.12,0.08,steelEdge);
  box(entrance,'Bunker entrance concrete apron',0,-0.11,18.65,4.35,0.22,3.35,concreteDark,false);
  box(entrance,'Apron worn concrete surface',0,0.005,18.65,4.08,0.025,3.08,concrete,false);
  for(const side of [-1,1]){
    box(entrance,'Apron steel drainage channel',side*1.72,0.025,18.65,0.12,0.035,2.85,black);
    for(let j=0;j<12;j++) box(entrance,'Apron drain grate',side*1.72,0.047,17.32+j*0.23,0.07,0.018,0.13,steelEdge);
    for(let j=0;j<5;j++) box(entrance,'Apron edge hazard stripe',side*1.48,0.025,17.55+j*0.38,0.08,0.025,0.19,rust);
  }
  box(entrance,'Entrance warning placard',-2.42,1.62,13,0.06,0.58,0.92,rust);
  return entrance;
}
createBunker();
createEntrance();

// Continuous invisible collision seals reinforce wall joins and prevent the
// player capsule slipping through thin seams or exposed wall corners.
function addWallSeal(x,y,z,sx,sy,sz){
  colliders.push({
    minX:x-sx/2,maxX:x+sx/2,
    minZ:z-sz/2,maxZ:z+sz/2,
    minY:y-sy/2,maxY:y+sy/2
  });
}
// Bunker perimeter: overlapping seals close the four wall corners.
// The front remains open only through the intended central stair entrance.
addWallSeal(-7.34,-1.95,0,0.72,5.2,11.8);
addWallSeal( 7.34,-1.95,0,0.72,5.2,11.8);
addWallSeal(0,-1.95,-4.84,16.4,5.2,0.72);
addWallSeal(-5.35,-1.95,5.0,5.45,5.2,0.82);
addWallSeal( 5.35,-1.95,5.0,5.45,5.2,0.82);
// Stair shaft side walls are continuous from the bunker opening to the exit.
addWallSeal(-1.78,-1.85,9.95,0.38,5.0,9.25);
addWallSeal( 1.78,-1.85,9.95,0.38,5.0,9.25);
 // Retaining walls physically contain the exposed trench and stop the player
 // from stepping sideways into the solid hillside.
 addWallSeal(-2.98,0.78,12.15,0.42,2.05,7.25);
 addWallSeal( 2.98,0.78,12.15,0.42,2.05,7.25);
// Seal the joins where the stair shaft meets the bunker front wall.
addWallSeal(-2.62,-1.95,5.35,0.48,5.2,0.9);
addWallSeal( 2.62,-1.95,5.35,0.48,5.2,0.9);

// Airlock side walls and vestibule perimeter are solid collision boundaries.
addWallSeal(-1.88,0.02,15.35,0.30,3.5,3.85);
addWallSeal( 1.88,0.02,15.35,0.30,3.5,3.85);
// Extra overlap at the four structural corners closes diagonal escape seams.
addWallSeal(-7.34,-1.95,-4.84,0.9,5.2,0.9);
addWallSeal( 7.34,-1.95,-4.84,0.9,5.2,0.9);
addWallSeal(-7.34,-1.95, 4.84,0.9,5.2,0.9);
addWallSeal( 7.34,-1.95, 4.84,0.9,5.2,0.9);
// Reinforce the stair-to-room transition without narrowing the central passage.
addWallSeal(-2.78,-1.95,5.18,0.42,5.2,0.92);
addWallSeal( 2.78,-1.95,5.18,0.42,5.2,0.92);

// Interior finish pass: matching service bays on the right wall and rear wall,
// with recessed dark panels, metal borders and visible fasteners.
for(let i=0;i<7;i++){
  const z=-4.35+i*1.4;
  box(world,'Right wall service cabinet',7.34,-2.12,z,0.075,1.18,0.78,steel);
  box(world,'Right cabinet recessed face',7.285,-2.12,z,0.035,0.88,0.52,black);
  for(let k=0;k<3;k++){
    box(world,'Right cabinet indicator',7.26,-1.83+k*0.24,z-0.16,0.025,0.065,0.075,k===0?emissive:rust);
  }
}
for(let i=0;i<7;i++){
  const x=-5.4+i*1.8;
  box(world,'Rear wall inset panel',x,-2.05,-4.82,1.42,2.18,0.045,concreteDark);
  box(world,'Rear wall panel face',x,-2.05,-4.785,1.22,1.92,0.025,concrete);
  for(const yy of [-2.88,-1.22]){
    cylinder(world,x-0.48,yy,-4.75,0.035,0.035,0.07,steelEdge,8).rotation.x=Math.PI/2;
    cylinder(world,x+0.48,yy,-4.75,0.035,0.035,0.07,steelEdge,8).rotation.x=Math.PI/2;
  }
}

// Player starts inside the bunker at the bottom of the stairwell.
const player={x:0,y:-4.0,z:1.25,vy:0,yaw:Math.PI,pitch:0,grounded:true};
const eyeHeight=1.62, radius=0.34;
let active=false, pointerLocked=false;
const keys={};
let moveX=0,moveZ=0,lookPointer=null,lastTouch=null;
const status=document.querySelector('#status');
const coords=document.querySelector('#coords');
const startScreen=document.querySelector('#start-screen');
const enterButton=document.querySelector('#enter');
const mobileControls=document.querySelector('#controls');
function syncCamera(){
  camera.position.set(player.x,player.y+eyeHeight,player.z);
  camera.rotation.set(player.pitch,player.yaw,0,'YXZ');
}
function collides(x,z,y=player.y){
  const feet=y, head=y+1.72;
  for(const c of colliders){
    if(head<c.minY || feet>c.maxY) continue;
    const cx=THREE.MathUtils.clamp(x,c.minX,c.maxX), cz=THREE.MathUtils.clamp(z,c.minZ,c.maxZ);
    if((x-cx)**2+(z-cz)**2<radius*radius) return true;
  }
  return false;
}
function floorAt(x,z){
  // Match the actual tread tops: each riser is 0.235 m and each run is 0.34 m.
  if(z<7.54) return -4.0;
  if(z<13.50){
    const step=THREE.MathUtils.clamp(Math.floor((z-7.54)/0.34),0,16);
    return -3.76+step*0.235;
  }
  // The open excavation and concrete apron stay level with the stair landing.
  if(z<18.0 && Math.abs(x)<3.72) return 0.0;
  // The small concrete approach remains level while the landscape is removed.
  return 0.0;
}
function startGame(){
  active=true; startScreen.classList.add('hidden');
  status.textContent='BUNKER · POWER ONLINE';
  syncCamera();
  if(!isTouchDevice()) renderer.domElement.requestPointerLock?.();
}
enterButton.addEventListener('click',startGame);
function nearbyDoor(){
  if(!active)return null;
  return airlockDoors.find(d=>Math.hypot(player.x,d.z-player.z)<2.15 && Math.abs(player.x)<2.0) || null;
}
function interactWithDoor(){
  if(!active)return;
  const door=nearbyDoor();
  if(!door)return;
  if(door.target<0.5){
    const otherOpen=airlockDoors.some(d=>d!==door && d.target>0.5);
    if(otherOpen){status.textContent='AIRLOCK INTERLOCK · CLOSE OTHER DOOR FIRST';return;}
    door.target=1.42;
  }else{
    // Do not close a heavy leaf through the player.
    if(Math.abs(player.z-door.z)<0.65 && Math.abs(player.x)<1.0){
      status.textContent='STEP CLEAR OF THE DOOR';
      return;
    }
    door.target=0;
  }
}
document.querySelector('#door-button').addEventListener('click',interactWithDoor);
function isTouchDevice(){return matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints>0;}
document.addEventListener('pointerlockchange',()=>{pointerLocked=document.pointerLockElement===renderer.domElement;});
document.addEventListener('mousemove',e=>{
  if(!active||!pointerLocked)return;
  player.yaw-=e.movementX*0.0022;
  player.pitch=THREE.MathUtils.clamp(player.pitch-e.movementY*0.0022,-1.48,1.48);
});
document.addEventListener('keydown',e=>{keys[e.code]=true;if(e.code==='Escape')pointerLocked=false;if(e.code==='KeyE'&&!e.repeat)interactWithDoor();});
document.addEventListener('keyup',e=>{keys[e.code]=false;});
renderer.domElement.addEventListener('click',()=>{if(active&&!isTouchDevice()&&!pointerLocked)renderer.domElement.requestPointerLock?.();});
const stickZone=document.querySelector('#stick-zone'), stick=document.querySelector('#stick');
let stickId=null;
stickZone.addEventListener('pointerdown',e=>{stickId=e.pointerId;stickZone.setPointerCapture(stickId);updateStick(e);});
stickZone.addEventListener('pointermove',e=>{if(e.pointerId===stickId)updateStick(e);});
function updateStick(e){
 const r=stickZone.getBoundingClientRect(),dx=e.clientX-(r.left+r.width/2),dy=e.clientY-(r.top+r.height/2),len=Math.hypot(dx,dy),m=Math.min(1,len/42);
 moveX=dx/(len||1)*m;moveZ=dy/(len||1)*m;
 stick.style.transform='translate('+moveX*34+'px,'+moveZ*34+'px)';
}
function releaseStick(e){if(e.pointerId===stickId){stickId=null;moveX=moveZ=0;stick.style.transform='';}}
stickZone.addEventListener('pointerup',releaseStick);stickZone.addEventListener('pointercancel',releaseStick);
renderer.domElement.addEventListener('pointerdown',e=>{
 if(!active||!isTouchDevice()||e.clientX<innerWidth*0.34)return;
 lookPointer=e.pointerId;lastTouch={x:e.clientX,y:e.clientY};renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener('pointermove',e=>{
 if(e.pointerId!==lookPointer||!lastTouch)return;
 const dx=e.clientX-lastTouch.x,dy=e.clientY-lastTouch.y;lastTouch={x:e.clientX,y:e.clientY};
 player.yaw-=dx*0.004;player.pitch=THREE.MathUtils.clamp(player.pitch-dy*0.004,-1.48,1.48);
});
function endLook(e){if(e.pointerId===lookPointer){lookPointer=null;lastTouch=null;}}
renderer.domElement.addEventListener('pointerup',endLook);renderer.domElement.addEventListener('pointercancel',endLook);
document.querySelector('#jump-button').addEventListener('pointerdown',e=>{e.preventDefault();if(active&&player.grounded){player.vy=4.7;player.grounded=false;}});
document.querySelector('#look-hint').textContent=isTouchDevice()?'DRAG RIGHT SIDE TO LOOK':'WASD · MOUSE LOOK';
function update(dt){
 if(!active)return;
 const forwardInput=(keys.KeyW||keys.ArrowUp?1:0)-(keys.KeyS||keys.ArrowDown?1:0)-moveZ;
 const sideInput=(keys.KeyD||keys.ArrowRight?1:0)-(keys.KeyA||keys.ArrowLeft?1:0)+moveX;
 const inputLength=Math.hypot(forwardInput,sideInput);
 if(inputLength>0.001){
   const f=forwardInput/inputLength, s=sideInput/inputLength;
   const speed=(keys.ShiftLeft||keys.ShiftRight)?4.0:2.8;
   const dx=(-Math.sin(player.yaw)*f+Math.cos(player.yaw)*s)*speed*dt;
   const dz=(-Math.cos(player.yaw)*f-Math.sin(player.yaw)*s)*speed*dt;
   const travel=Math.hypot(dx,dz), steps=Math.max(1,Math.ceil(travel/0.045));
   for(let i=0;i<steps;i++){
     const sx=dx/steps, sz=dz/steps;
     // Resolve axes independently so a wall cannot cancel movement along the other axis.
     const nextZ=player.z+sz;
     const nextZFloor=floorAt(player.x,nextZ);
     const canClimb=!player.grounded || nextZFloor-player.y<=0.245;
     if(canClimb&&!collides(player.x,nextZ,Math.max(player.y,nextZFloor))) player.z=nextZ;
     const nextX=player.x+sx;
     const currentFloor=floorAt(nextX,player.z);
     if(!collides(nextX,player.z,Math.max(player.y,currentFloor))) player.x=nextX;
   }
 }
 // Keep feet locked to the stair profile; gravity is used only while jumping.
 const floorY=floorAt(player.x,player.z);
 if(!player.grounded){
   player.y+=player.vy*dt;
   player.vy-=12.5*dt;
   if(player.y<=floorY){player.y=floorY;player.vy=0;player.grounded=true;}
 }else{
   player.y=floorY;
   player.vy=0;
 }
 player.x=THREE.MathUtils.clamp(player.x,-7.05,7.05);
 player.z=THREE.MathUtils.clamp(player.z,-5.0,20.25);
 syncCamera();
 coords.textContent=player.x.toFixed(1)+' / '+player.z.toFixed(1);
 status.textContent=player.z>16.8?'WASTELAND · SURFACE':(player.z>13.9?'AIRLOCK · SEALED VESTIBULE':'BUNKER · UNDERGROUND');
 const doorButton=document.querySelector('#door-button');
 const door=nearbyDoor();
 if(door){
   doorButton.classList.remove('hidden');
   const doorName=door.name.includes('Outer')?'OUTER BLAST DOOR':'INNER AIRLOCK DOOR';
   doorButton.textContent=door.target>0.5?'CLOSE '+doorName:'OPEN '+doorName;
 }else{
   doorButton.classList.add('hidden');
 }
}
let previous=performance.now();
function animate(now){
 requestAnimationFrame(animate);
 const dt=Math.min((now-previous)/1000,0.04);previous=now;
 update(dt);renderer.render(scene,camera);
}
requestAnimationFrame(animate);
window.addEventListener('resize',()=>{
 camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();
 renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5));renderer.setSize(innerWidth,innerHeight);
});
