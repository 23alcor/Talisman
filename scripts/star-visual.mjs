import { planRoute, segmentClear } from '../src/traffic.js';
import { Group, Mesh, SphereGeometry, ShaderMaterial, Sprite, SpriteMaterial, CanvasTexture, AdditiveBlending, PointLight, ConeGeometry, MeshBasicMaterial, BufferGeometry, Float32BufferAttribute, Line, LineBasicMaterial, Vector3 } from 'three';
window.createTalismanStar = radius => {
  const group = new Group();
  const material = new ShaderMaterial({
    uniforms: { time: { value: 0 } },
    vertexShader: 'varying vec3 p; varying vec3 normalView; void main(){p=position; normalView=normalize(normalMatrix*normal); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: 'uniform float time; varying vec3 p; varying vec3 normalView; void main(){float grain=sin(p.x*.12+time)*sin(p.y*.14-time*.7)*sin(p.z*.13+time*.5); float edge=pow(1.0-abs(normalView.z),2.0); vec3 c=mix(vec3(0.53,0.76,1.0),vec3(0.93,0.98,1.0),0.65+0.12*grain); c+=vec3(0.08,0.12,0.2)*edge; gl_FragColor=vec4(c,1.0);}'
  });
  const core = new Mesh(new SphereGeometry(radius, 48, 32), material);
  const canvas = document.createElement('canvas'); canvas.width=canvas.height=256;
  const context = canvas.getContext('2d'), gradient=context.createRadialGradient(128,128,40,128,128,128);
  gradient.addColorStop(0,'rgba(160,205,255,0.32)'); gradient.addColorStop(.5,'rgba(80,155,255,0.16)'); gradient.addColorStop(1,'rgba(80,155,255,0)');
  context.fillStyle=gradient; context.fillRect(0,0,256,256);
  const halo = new Sprite(new SpriteMaterial({map:new CanvasTexture(canvas),transparent:true,depthWrite:false,blending:AdditiveBlending,opacity:.65}));
  halo.scale.set(radius*3.3,radius*3.3,1); halo.raycast=()=>{};
  const light = new PointLight(0x90bdff, 5000, radius*10, 2); light.raycast=()=>{};
  group.add(core,halo,light); group.userData.starMaterial=material;
  return group;
};


window.createTalismanTraffic = (edges, nodes, sunRadius) => {
  const group=new Group(), up=new Vector3(0,1,0);
  const ships=edges.slice(0,16).map((edge,index)=>{
    const mesh=new Mesh(new ConeGeometry(1.5,5,7),new MeshBasicMaterial({color:0xb8eaff}));
    const trail=new Line(new BufferGeometry(),new LineBasicMaterial({color:0x79cfff,transparent:true,opacity:.55,depthWrite:false}));
    mesh.raycast=trail.raycast=()=>{};group.add(mesh,trail);mesh.visible=trail.visible=false;
    return {edge,index,mesh,trail,route:null,last:null,next:0};
  });
  function sphere(n){return {x:n.x,y:n.y,z:n.z,radius:(n.sun?sunRadius:n.degree>=5?3*Math.sqrt(1+n.degree):3)+2}}
  function update(now){
    for(const ship of ships){
      const {source,target}=ship.edge;
      if(![source.x,source.y,source.z,target.x,target.y,target.z].every(Number.isFinite))continue;
      const obstacles=nodes.filter(n=>n!==source&&n!==target&&[n.x,n.y,n.z].every(Number.isFinite)).map(sphere);
      const cycle=Math.floor(now/22000+ship.index*.137);if((!ship.route||cycle!==ship.cycle)&&now>=ship.next){ship.route=planRoute(sphere(source),sphere(target),obstacles);ship.next=now+1000;ship.cycle=cycle;ship.last=null}
      const route=ship.route;if(!route){ship.mesh.visible=ship.trail.visible=false;continue}
      const progress=((now/22000+ship.index*.137)%1)*(route.length-1), i=Math.min(route.length-2,Math.floor(progress)), fraction=progress-i;
      const a=route[i],b=route[i+1],p={x:a.x+(b.x-a.x)*fraction,y:a.y+(b.y-a.y)*fraction,z:a.z+(b.z-a.z)*fraction};
      const trailStart=Math.max(0,i-14), trailPoints=[...route.slice(trailStart,i+1),p];
      const safe=segmentClear(p,p,obstacles)&&(!ship.last||segmentClear(ship.last,p,obstacles))&&trailPoints.slice(1).every((point,j)=>segmentClear(trailPoints[j],point,obstacles));
      if(!safe){ship.mesh.visible=ship.trail.visible=false;ship.last=null;ship.route=null;ship.next=now+500;continue}
      ship.mesh.visible=ship.trail.visible=true;ship.mesh.position.set(p.x,p.y,p.z);
      ship.mesh.quaternion.setFromUnitVectors(up,new Vector3(b.x-a.x,b.y-a.y,b.z-a.z).normalize());
      ship.trail.geometry.setAttribute('position',new Float32BufferAttribute(trailPoints.flatMap(q=>[q.x,q.y,q.z]),3));ship.trail.geometry.computeBoundingSphere();ship.last=p;
    }
  }
  return {group,update};
};
