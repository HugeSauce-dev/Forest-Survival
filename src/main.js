import * as THREE from 'three';
import './style.css';
const root=document.querySelector('#game'),scene=new THREE.Scene();
scene.background=new THREE.Color(0x9bb8b0);scene.fog=new THREE.Fog(0x9bb8b0,38,145);
const camera=new THREE.PerspectiveCamera(74,innerWidth/innerHeight,.1,220);camera.position.set(0,1.7,12);
const renderer=new THREE.WebGLRenderer({antialias:false,powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.35));renderer.setSize(innerWidth,innerHeight);renderer.outputColorSpace=THREE.SRGBColorSpace;root.appendChild(renderer.domElement);
scene.add(new THREE.HemisphereLight(0xdceeff,0x45553a,2.1));
const sun=new THREE.DirectionalLight(0xffe2b5,2.1);sun.position.set(-35,65,25);scene.add(sun);
const ground=new THREE.Mesh(new THREE.PlaneGeometry(180,180),new THREE.MeshStandardMaterial({color:0x526b3c,roughness:1}));ground.rotation.x=-Math.PI/2;scene.add(ground);
const world=new THREE.Group();scene.add(world);const obstacles=[];
const trunkMat=new THREE.MeshStandardMaterial({color:0x59402b,roughness:1});
const leafMats=[0x294b2d,0x365b32,0x42683a,0x526f3e].map(c=>new THREE.MeshStandardMaterial({color:c,roughness:1}));
const rockMat=new THREE.MeshStandardMaterial({color:0x77796c,roughness:1});
let seed=912731;function rand(){seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;}
function addTree(x,z,scale){const h=3.4+rand()*2.7;const t=new THREE.Mesh(new THREE.CylinderGeometry(.22*scale,.34*scale,h,7),trunkMat);t.position.set(x,h/2,z);world.add(t);const c=new THREE.Mesh(new THREE.ConeGeometry(1.55*scale,3.4*scale,7),leafMats[Math.floor(rand()*leafMats.length)]);c.position.set(x,h+1.25*scale,z);world.add(c);obstacles.push({x,z,r:.55*scale});}
for(let x=-70;x<=70;x+=7)for(let z=-70;z<=70;z+=7){if(Math.hypot(x,z)<13)continue;if(rand()>.37)addTree(x+(rand()-.5)*3,z+(rand()-.5)*3,.72+rand()*.6);}
for(let i=0;i<45;i++){const x=(rand()-.5)*130,z=(rand()-.5)*130;if(Math.hypot(x,z)<15)continue;const r=.45+rand()*.9;const rock=new THREE.Mesh(new THREE.DodecahedronGeometry(r,0),rockMat);rock.position.set(x,r*.55,z);rock.rotation.set(rand(),rand()*3,rand());world.add(rock);obstacles.push({x,z,r:r+.35});}
const marker=new THREE.Group();marker.position.set(0,0,-18);world.add(marker);
const post=new THREE.Mesh(new THREE.CylinderGeometry(.12,.16,2.4,8),trunkMat);post.position.y=1.2;marker.add(post);
const sign=new THREE.Mesh(new THREE.BoxGeometry(2.1,.65,.12),new THREE.MeshStandardMaterial({color:0xb58a4f}));sign.position.set(0,1.85,0);marker.add(sign);
let yaw=0,pitch=0,active=false;const player={x:0,z:12,speed:5.2},keys={};
addEventListener('keydown',e=>{keys[e.code]=true;});addEventListener('keyup',e=>{keys[e.code]=false;});
const zone=document.querySelector('#stick-zone'),stick=document.querySelector('#stick');let stickId=null,moveX=0,moveY=0;
function setStick(e){const r=zone.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;let dx=e.clientX-cx,dy=e.clientY-cy;const len=Math.hypot(dx,dy),max=43;if(len>max){dx=dx/len*max;dy=dy/len*max;}moveX=dx/max;moveY=dy/max;stick.style.transform='translate('+dx+'px,'+dy+'px)';}
zone.addEventListener('pointerdown',e=>{e.preventDefault();stickId=e.pointerId;zone.setPointerCapture(e.pointerId);setStick(e);});
zone.addEventListener('pointermove',e=>{if(e.pointerId===stickId)setStick(e);});
function release(e){if(e.pointerId!==stickId)return;stickId=null;moveX=moveY=0;stick.style.transform='translate(0,0)';}
zone.addEventListener('pointerup',release);zone.addEventListener('pointercancel',release);
let lookId=null,lastX=0,lastY=0;
renderer.domElement.addEventListener('pointerdown',e=>{if(!active||e.clientX<innerWidth*.38)return;lookId=e.pointerId;lastX=e.clientX;lastY=e.clientY;try{renderer.domElement.setPointerCapture(e.pointerId)}catch{}});
renderer.domElement.addEventListener('pointermove',e=>{if(e.pointerId!==lookId)return;const dx=e.clientX-lastX,dy=e.clientY-lastY;lastX=e.clientX;lastY=e.clientY;yaw-=dx*.004;pitch=THREE.MathUtils.clamp(pitch-dy*.003,-1.25,1.25);});
function stopLook(e){if(e.pointerId===lookId)lookId=null;}renderer.domElement.addEventListener('pointerup',stopLook);renderer.domElement.addEventListener('pointercancel',stopLook);
function blocked(x,z){if(Math.abs(x)>84||Math.abs(z)>84)return true;return obstacles.some(o=>(x-o.x)*(x-o.x)+(z-o.z)*(z-o.z)<(o.r+.42)*(o.r+.42));}
function update(dt){if(!active)return;let sx=moveX+(keys.KeyD?1:0)-(keys.KeyA?1:0),sy=moveY+(keys.KeyS?1:0)-(keys.KeyW?1:0);const len=Math.hypot(sx,sy);if(len>1){sx/=len;sy/=len;}const f=new THREE.Vector3(-Math.sin(yaw),0,-Math.cos(yaw)),r=new THREE.Vector3(Math.cos(yaw),0,-Math.sin(yaw));const dx=(r.x*sx+f.x*(-sy))*player.speed*dt,dz=(r.z*sx+f.z*(-sy))*player.speed*dt;if(!blocked(player.x+dx,player.z))player.x+=dx;if(!blocked(player.x,player.z+dz))player.z+=dz;camera.position.set(player.x,1.7,player.z);camera.rotation.order='YXZ';camera.rotation.set(pitch,yaw,0);document.querySelector('#coords').textContent=Math.round(player.x)+', '+Math.round(player.z);}
let last=performance.now();function frame(now){requestAnimationFrame(frame);const dt=Math.min((now-last)/1000,.04);last=now;update(dt);renderer.render(scene,camera);}requestAnimationFrame(frame);
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);renderer.setPixelRatio(Math.min(devicePixelRatio,1.35));});
document.querySelector('#enter').addEventListener('click',()=>{active=true;document.querySelector('#start-screen').classList.add('hidden');document.querySelector('#status').textContent='EXPLORING';});
