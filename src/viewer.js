import { classifySystems, groupFloatingNodes } from './systems.js';
import { managerStatus, requireManager } from './manager.js';

const json = data => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

export async function viewerApi(env, url) {
  if (url.pathname === '/viewer/api/activity') {
    const [captures, writes, manager] = await Promise.all([
      env.DB.prepare('SELECT source,cwd,status,quiet_until,received_at,updated_at,error FROM captures ORDER BY updated_at DESC LIMIT 100').all(),
      env.DB.prepare('SELECT kind,source,status,created_at,done_at,path,error FROM writes ORDER BY seq DESC LIMIT 100').all(),
      managerStatus(env),
    ]);
    return json({ captures: captures.results, writes: writes.results, manager });
  }
  await requireManager(env);
  if (url.pathname === '/viewer/api/note') {
    const note = await env.DB.prepare('SELECT path,title,body,updated_at FROM notes WHERE path = ?1').bind(url.searchParams.get('path')).first();
    return note ? json(note) : new Response('Not found', { status: 404 });
  }
  const { results } = await env.DB.prepare('SELECT path,title,folder,body FROM notes ORDER BY path').all();
  return json({ notes: results.map(({ body, ...n }) => ({ ...n, links: [...body.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)].map(m => m[1].trim()) })) });
}

export const viewerPage = `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Talisman · Vault</title><style>
*{box-sizing:border-box}body{margin:0;font:14px/1.5 system-ui,sans-serif;color:#202226;background:#f4f5f6}button,input{font:inherit}button{cursor:pointer} .shell{display:flex;height:100dvh}.side{width:260px;flex:none;border-right:1px solid #ddd;background:#f9f9f9;display:flex;flex-direction:column;padding:22px 16px}.brand{font-size:18px;font-weight:700;margin:0 8px 24px}.brand span{color:#1d5fbf}.nav{display:flex;gap:5px}.nav button{border:0;background:none;padding:9px 12px;border-radius:5px;color:#45484c}.nav button.active{background:#e6e7e8;color:#111}.search{margin:24px 0 10px;width:100%;padding:9px;border:1px solid #d8d8d8;border-radius:5px;background:white}.folders{overflow:auto;flex:1}.folder{font-weight:600;margin:17px 7px 5px;overflow-wrap:anywhere}.note-link{display:block;width:100%;text-align:left;border:0;background:none;padding:5px 8px;color:#555;overflow-wrap:anywhere}.note-link:hover{background:#ebebeb}.foot{color:#777;font-size:12px;padding:10px 8px}.main{flex:1;min-width:0;display:flex;flex-direction:column}.header{height:74px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:0 32px;border-bottom:1px solid #e1e2e3;background:#fff}.header h1{font-size:20px;margin:0}.muted{color:#686d73}.canvas{position:relative;flex:1;min-height:0;overflow:auto;background:#fff}.graph{width:100%;height:100%;display:block;touch-action:none;cursor:grab}.graph:active{cursor:grabbing}.graph line{stroke:#ccd2d9;stroke-width:1}.graph circle{fill:#1d5fbf;cursor:pointer}.graph text{fill:#454b52;font-size:11px;pointer-events:none}.hint{position:absolute;bottom:20px;left:28px;color:#6a7077;background:#fff;padding:4px}.graph-actions{position:absolute;top:18px;right:20px;display:flex;gap:8px;align-items:center;background:#fff;padding:8px;border:1px solid #e1e2e3;border-radius:6px;max-width:calc(100% - 40px)}.graph-actions span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:220px}.graph-actions button{border:0;background:#eee;padding:8px 12px;border-radius:4px;white-space:nowrap}.content{max-width:950px;margin:auto;padding:36px 32px}.content h2{font-size:17px;margin:30px 0 8px}.row{display:grid;grid-template-columns:1.4fr 1fr 1.5fr;gap:16px;padding:14px 0;border-bottom:1px solid #eee}.row strong{display:block}.row small{color:#6b7075}.reader{white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.7 system-ui,sans-serif}.back{border:0;background:#eee;padding:8px 12px;border-radius:4px}.error{color:#a12a2a} @media(max-width:700px){.shell{display:block;height:auto}.side{width:auto;height:auto;padding:14px 16px}.brand{margin:0 0 12px}.search{margin:12px 0 5px}.folders{max-height:160px}.foot{display:none}.main{height:calc(100dvh - 250px);min-height:480px}.header{height:58px;padding:0 18px}.content{padding:20px}.row{grid-template-columns:1fr}.hint{left:16px}}

:root[data-theme="dark"]{color-scheme:dark}
[data-theme="dark"] body{background:#101114;color:#eceef1}
[data-theme="dark"] .side{background:#17181c;border-color:#303238}
[data-theme="dark"] .brand span{color:#8aaef5}
[data-theme="dark"] .nav button{color:#bcbfc6}
[data-theme="dark"] .nav button.active{background:#303238;color:#fff}
[data-theme="dark"] .search{background:#22242a;color:#eceef1;border-color:#43454d}
[data-theme="dark"] .note-link{color:#c5c8cf}
[data-theme="dark"] .note-link:hover{background:#292b31}
[data-theme="dark"] .foot,[data-theme="dark"] .muted{color:#a9adb6}
[data-theme="dark"] .header{background:#17181c;border-color:#303238}
[data-theme="dark"] .canvas{background:#101114}
[data-theme="dark"] .hint,[data-theme="dark"] .graph-actions{background:#202227;color:#d9dbe0;border-color:#383a41}
[data-theme="dark"] .graph-actions button,[data-theme="dark"] .back,[data-theme="dark"] .theme-button{background:#36383f;color:#f3f3f4}
[data-theme="dark"] .row{border-color:#303238}
[data-theme="dark"] .row small{color:#aeb2ba}
[data-theme="dark"] .error{color:#ff9b91}
.theme-button{border:0;border-radius:5px;background:#e7e7e8;color:#242529;padding:8px 10px;margin-left:10px;cursor:pointer}
</style></head><body><div class="shell"><aside class="side"><div class="brand"><span>✦</span> Talisman</div><nav class="nav"><button id="graphButton" class="active">Graph</button><button id="activityButton">Activity</button></nav><input class="search" id="search" placeholder="Find a note" aria-label="Find a note"><div class="folders" id="folders">Loading vault…</div><div class="foot">Read-only vault mirror</div></aside><main class="main"><header class="header"><h1 id="title">Vault graph</h1><div><span class="muted" id="meta"></span><button class="theme-button" id="themeButton" aria-label="Switch color theme">Light mode</button></div></header><div class="canvas" id="view"></div></main></div><script src="/viewer/graph-lib.js"></script><script>
const classifySystems = ${classifySystems.toString()};
const groupFloatingNodes = ${groupFloatingNodes.toString()};
const $=id=>document.getElementById(id), view=$('view'); let notes=[], current='graph', activeGraph=null, graphObserver=null;
let theme=localStorage.getItem('talisman-viewer-theme')==='light'?'light':'dark';
function applyTheme(){document.documentElement.dataset.theme=theme;$('themeButton').textContent=theme==='dark'?'Light mode':'Dark mode';if(activeGraph){activeGraph.backgroundColor(theme==='dark'?'#101114':'#ffffff');activeGraph.linkColor(()=>theme==='dark'?'#7d899c':'#c6ccd2');activeGraph.nodeColor(activeGraph.nodeColor())}}
$('themeButton').onclick=()=>{theme=theme==='dark'?'light':'dark';localStorage.setItem('talisman-viewer-theme',theme);applyTheme()};applyTheme();
const text=(tag,value,cls)=>{const el=document.createElement(tag);el.textContent=value;if(cls)el.className=cls;return el};
async function get(url){const r=await fetch(url);if(!r.ok){let e=await r.json().catch(()=>({}));throw Error(e.error||'Could not load data');}return r.json()}
function nav(page){if(graphObserver){graphObserver.disconnect();graphObserver=null}if(activeGraph){activeGraph._destructor();activeGraph=null}current=page;$('graphButton').classList.toggle('active',page==='graph');$('activityButton').classList.toggle('active',page==='activity');view.replaceChildren();$('meta').textContent='';}
function folders(){const root=$('folders');root.replaceChildren();let last=null;for(const n of notes.filter(n=>n.path.toLowerCase().includes($('search').value.toLowerCase()))){if(n.folder!==last){root.append(text('div',n.folder||'Vault','folder'));last=n.folder}const b=text('button',n.title,'note-link');b.onclick=()=>openNote(n.path);root.append(b)}if(!root.childNodes.length)root.append(text('p','No matching notes.','muted'))}
async function openNote(path){nav('note');$('title').textContent='Note';view.append(text('div','Loading note…','content muted'));try{const n=await get('/viewer/api/note?path='+encodeURIComponent(path));$('title').textContent=n.title;view.replaceChildren();const wrap=text('div','','content');const back=text('button','← Back to graph','back');back.onclick=graph;wrap.append(back,text('p',n.path,'muted'),text('div',n.body,'reader'));view.append(wrap)}catch(e){view.replaceChildren(text('p',e.message,'content error'))}}
function graph(){
  nav('graph'); $('title').textContent='Vault graph'; $('meta').textContent=notes.length+' notes';
  if(!notes.length){view.append(text('p','No notes in the mirror yet.','content muted'));return}
  if(typeof ForceGraph3D==='undefined'){view.append(text('p','Could not load the 3D graph.','content error'));return}
  const container=text('div','','graph'), actions=text('div','','graph-actions'), selected=text('span','All notes'), overview=text('button','Show all'), open=text('button','Open note'), orbit=text('button','Pause orbit');
  open.hidden=true;orbit.hidden=true;actions.append(selected,orbit,open,overview);view.append(container,actions,text('div','Drag to rotate · Scroll to zoom · Select a note to focus','hint'));
  const names=new Map(), nodes=notes.map(n=>({id:n.path,name:n.title,degree:0})), links=[], unique=new Set(), byPath=new Map(nodes.map(n=>[n.id,n]));
  notes.forEach(n=>{const k=n.title.toLowerCase();if(!names.has(k))names.set(k,[]);names.get(k).push(n.path)});
  notes.forEach(n=>n.links.forEach(link=>{const ids=names.get(link.split('/').pop().toLowerCase())||[];if(ids.length===1 && ids[0]!==n.path){const key=JSON.stringify([n.path,ids[0]].sort());if(!unique.has(key)){unique.add(key);links.push({source:n.path,target:ids[0]});byPath.get(n.path).degree++;byPath.get(ids[0]).degree++}}}));
  const planetThreshold=5, satellites=[];
  const groupAssignments=groupFloatingNodes(nodes,links,planetThreshold);
  for(const node of nodes){
    if(node.degree>=planetThreshold)continue;
    const hub=groupAssignments.get(node.id);
    if(hub){const unlinked=node.degree===0,index=satellites.filter(s=>s.hub===hub&&s.unlinked===unlinked).length;satellites.push({node,hub,index,unlinked,phase:index*2.399963});if(!unlinked)node.visualGroup=hub.name}
  }
  // A graph-only root represents the vault; it does not change folders or note links.
  const sunValue=Math.max(300,notes.length*24),sunRadius=3*Math.cbrt(sunValue),spacing=Math.max(0.5,sunRadius/(3*Math.cbrt(12000)));
  const sun={id:'__talisman_vault_root__',name:'All folders',degree:0,sun:true,fx:0,fy:0,fz:0};
  const planets=nodes.filter(n=>n.degree>=planetThreshold).sort((a,b)=>b.degree-a.degree);
  const parents=classifySystems(nodes,links,planetThreshold);
  const systemIndex=new Map();for(const planet of planets){const parent=parents.get(planet.id);if(parent){const index=systemIndex.get(parent)||0;if(index>=2||parents.has(parent)){parents.delete(planet.id);continue}planet.systemParent=byPath.get(parent);planet.systemIndex=index;systemIndex.set(parent,index+1)}}
  const topPlanets=planets.filter(n=>!n.systemParent), topIndex=new Map(topPlanets.map((n,i)=>[n.id,i]));
  const travelLinks=links.filter(l=>byPath.get(l.source).degree>=planetThreshold&&byPath.get(l.target).degree>=planetThreshold).map(l=>({source:byPath.get(l.source),target:byPath.get(l.target)}));
  const unlinkedSlots=new Map(satellites.filter(s=>s.unlinked).map((s,i)=>[s.node.id,i]));
  const orbiting=new Set(satellites.map(s=>s.node));
  nodes.filter(n=>!parents.has(n.id)&&(n.degree>=planetThreshold||!orbiting.has(n))).forEach(n=>links.push({source:sun.id,target:n.id,root:true}));
  nodes.push(sun);byPath.set(sun.id,sun);
  let focus=null;
  const planetColors=['#b87b60','#c1a67e','#749ba5','#a28c80','#b9955f','#8d9cae','#b67868','#91a18d'];
  const moonColors=['#b7b6ae','#929a9c','#c4b8a5','#a7a29b','#a8b0ad'];
  function nodeColor(node){if(node.sun)return '#80baff';if(node===focus)return '#e4a36c';let hash=0;for(const c of node.id)hash=(Math.imul(hash,31)+c.charCodeAt(0))>>>0;const palette=orbiting.has(node)?moonColors:planetColors;return palette[hash%palette.length]}
  const escapeHtml=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  try {
    let fitted=false, ticks=0, followAfter=0, sunReturn=null, traffic=null;const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function showOverview(duration){
      activeGraph.zoomToFit(duration,60);
      const graph=activeGraph;
      setTimeout(()=>{if(activeGraph!==graph||focus)return;const target=graph.controls().target,camera=graph.camera();const distance=Math.hypot(camera.position.x-target.x,camera.position.y-target.y,camera.position.z-target.z)*1.15;camera.position.set(0,distance*.8,distance*.6);target.set(0,0,0)},duration+30);
    }
    function setOrbitTarget(node,x,y,z){node.orbitTarget={x,y,z};if(node.dragging)return;let remaining=0;if(node.returnOffset){const t=Math.min(1,(performance.now()-node.returnOffset.start)/1200);remaining=Math.pow(1-t,3);if(t===1)node.returnOffset=null}node.fx=x+(node.returnOffset?.x||0)*remaining;node.fy=y+(node.returnOffset?.y||0)*remaining;node.fz=z+(node.returnOffset?.z||0)*remaining}
    activeGraph=ForceGraph3D({controlType:'orbit'})(container).backgroundColor(theme==='dark'?'#101114':'#ffffff').nodeColor(nodeColor).nodeThreeObject(n=>n.sun?window.createTalismanStar(sunRadius):null).nodeRelSize(3).nodeResolution(20).nodeVal(n=>n.sun?sunValue:n.degree>=planetThreshold?Math.pow(1+n.degree,1.5):1).nodeLabel(n=>escapeHtml(n.name+(n.visualGroup?' · grouped near '+n.visualGroup:''))).linkColor(()=>theme==='dark'?'#7d899c':'#c6ccd2').linkOpacity(.3).linkVisibility(false).showNavInfo(false).cooldownTicks(Infinity).cooldownTime(Infinity).onEngineTick(()=>{ticks++;if(sunReturn&&!sun.dragging){const t=Math.min(1,(performance.now()-sunReturn.start)/1200),remaining=Math.pow(1-t,3);sun.fx=sunReturn.x*remaining;sun.fy=sunReturn.y*remaining;sun.fz=sunReturn.z*remaining;if(t===1)sunReturn=null}const time=reducedMotion?0:performance.now()*.00015;if(sun.__threeObj?.userData.starMaterial)sun.__threeObj.userData.starMaterial.uniforms.time.value=time*4;planets.forEach((planet,index)=>{const parent=planet.systemParent,slot=parent?planet.systemIndex:topIndex.get(planet.id),angle=parent?slot*Math.PI+time*.12/(1+slot*.02):slot*2*Math.PI/Math.max(1,topPlanets.length)+time*.07/(1+slot*.08),radius=parent?340+Math.sqrt(slot)*125+6*Math.sqrt(parent.degree):sunRadius*9+Math.sqrt(slot)*100*spacing,tilt=(slot%5-2)*.12,px=parent?(parent.fx??parent.x??0):0,py=parent?(parent.fy??parent.y??0):0,pz=parent?(parent.fz??parent.z??0):0;setOrbitTarget(planet,px+Math.cos(angle)*radius,py+Math.sin(angle)*radius*tilt*.2,pz+Math.sin(angle)*radius)});for(const {node,hub,index,phase,unlinked} of satellites){if(unlinked){const slot=unlinkedSlots.get(node.id),angle=slot*2.399963+time*.035,radius=sunRadius*5.5+Math.sqrt(slot)*32;setOrbitTarget(node,Math.cos(angle)*radius,Math.sin(slot*1.7)*radius*.12,Math.sin(angle)*radius);continue}if(!Number.isFinite(hub.x))continue;const angle=phase+time*.65/(1+index*.015),radius=32+Math.sqrt(index)*16;setOrbitTarget(node,hub.x+Math.cos(angle)*radius,hub.y+Math.sin(angle*.7+phase)*radius*(unlinked?.7:.35),hub.z+Math.sin(angle)*radius)}if(traffic)traffic.update(performance.now());if(focus&&activeGraph&&performance.now()>=followAfter){const target=activeGraph.controls().target, camera=activeGraph.camera(), x=focus.fx??focus.x,y=focus.fy??focus.y,z=focus.fz??focus.z;if([x,y,z].every(Number.isFinite)){camera.position.x+=x-target.x;camera.position.y+=y-target.y;camera.position.z+=z-target.z;target.set(x,y,z)}}if(ticks===120&&!fitted&&!focus&&activeGraph){fitted=true;showOverview(700)}}).onNodeDrag((node,delta)=>{node.dragging=true;node.returnOffset=null;if(node.sun)sunReturn=null;const resistance=node.sun?30:1+Math.sqrt(node.degree)*.7;for(const axis of ['x','y','z']){node[axis]-=delta[axis]*(1-1/resistance);node['f'+axis]=node[axis]}}).onNodeDragEnd(node=>{node.dragging=false;if(node.sun){if(reducedMotion){node.x=node.fx=0;node.y=node.fy=0;node.z=node.fz=0}else sunReturn={x:node.x,y:node.y,z:node.z,start:performance.now()}}else if(node.orbitTarget&&!reducedMotion){node.returnOffset={x:node.x-node.orbitTarget.x,y:node.y-node.orbitTarget.y,z:node.z-node.orbitTarget.z,start:performance.now()}}}).onNodeClick(n=>{
      focus=n;followAfter=performance.now()+900;fitted=true;selected.textContent=n.sun?'All folders · vault center':n.name+' · '+n.degree+' connections';open.hidden=!!n.sun;orbit.hidden=false;const controls=activeGraph.controls();controls.autoRotate=!reducedMotion;controls.autoRotateSpeed=.65;orbit.textContent=controls.autoRotate?'Pause orbit':'Start orbit';activeGraph.nodeColor(activeGraph.nodeColor());
      const camera=activeGraph.cameraPosition(), dx=camera.x-n.x,dy=camera.y-n.y,dz=camera.z-n.z, length=Math.hypot(dx,dy,dz)||1, distance=n.sun?Math.max(150,sunRadius*4.4):Math.max(45,Math.cbrt(n.degree>=planetThreshold?Math.pow(1+n.degree,1.5):1)*20);
      activeGraph.cameraPosition({x:n.x+dx/length*distance,y:n.y+dy/length*distance,z:n.z+dz/length*distance},{x:n.x,y:n.y,z:n.z},900);
    }).graphData({nodes,links});
    if(!reducedMotion&&travelLinks.length){traffic=window.createTalismanTraffic(travelLinks,nodes,sunRadius);activeGraph.scene().add(traffic.group)}
    activeGraph.d3Force('charge').strength(n=>n.sun?-1800:n.degree>=planetThreshold?-800:-25);
    activeGraph.d3Force('link').distance(l=>l.root?450:byPath.get(typeof l.source==='object'?l.source.id:l.source).degree>=planetThreshold && byPath.get(typeof l.target==='object'?l.target.id:l.target).degree>=planetThreshold?240:55).strength(l=>l.root?.025:.4);
    activeGraph.d3ReheatSimulation();
    orbit.onclick=()=>{const controls=activeGraph.controls();controls.autoRotate=!controls.autoRotate;orbit.textContent=controls.autoRotate?'Pause orbit':'Start orbit'};
    open.onclick=()=>{if(focus)openNote(focus.id)};
    overview.onclick=()=>{focus=null;fitted=true;activeGraph.controls().autoRotate=false;selected.textContent='All notes';open.hidden=true;orbit.hidden=true;activeGraph.nodeColor(activeGraph.nodeColor());showOverview(900)};
    const resize=()=>{if(activeGraph){activeGraph.width(container.clientWidth).height(container.clientHeight)}};
    graphObserver=new ResizeObserver(resize);graphObserver.observe(container);resize();
  } catch(e){view.replaceChildren(text('p','3D graph unavailable: '+e.message,'content error'))}
}

const date=x=>x?new Date(x).toLocaleString(): '—';
async function activity(){nav('activity');$('title').textContent='Activity';view.append(text('div','Loading activity…','content muted'));try{const data=await get('/viewer/api/activity');view.replaceChildren();const wrap=text('div','','content');wrap.append(text('p',data.manager.online?'Context manager online':'Context manager offline or not ready','muted'),text('p','A capture is eligible after its quiet time; processing runs on a schedule and can take longer. A saved write has reached the vault.','muted'));for(const [heading,rows] of [['Received conversations',data.captures],['Vault writes',data.writes]]){wrap.append(text('h2',heading));if(!rows.length)wrap.append(text('p','Nothing received yet.','muted'));for(const r of rows){const row=text('div','','row'),a=text('div',''),b=text('div',''),c=text('div','');a.append(text('strong',r.source||r.kind||'Unknown source'),text('small',r.cwd||r.path||r.kind||''));b.append(text('strong',r.status),text('small','Received '+date(r.received_at||r.created_at)));let detail=r.quiet_until&&r.status==='waiting'?'Eligible after '+date(r.quiet_until):r.done_at?'Finished '+date(r.done_at):r.status==='queued'?'Waiting for the vault applier':r.status==='summarizing'?'Summary in progress':'Processing time unavailable';c.append(text('div',detail));if(r.error)c.append(text('small',r.error,'error'));row.append(a,b,c);wrap.append(row)}}view.append(wrap)}catch(e){view.replaceChildren(text('p',e.message,'content error'))}}
$('graphButton').onclick=graph;$('activityButton').onclick=activity;$('search').oninput=folders;get('/viewer/api/graph').then(data=>{notes=data.notes;folders();if(current==='graph')graph()}).catch(e=>{$('folders').textContent=e.message;if(current==='graph')view.replaceChildren(text('p',e.message,'content error'))});graph();
</script></body></html>`;
