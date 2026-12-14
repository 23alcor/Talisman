import { managerStatus, requireManager } from './manager.js';
import { writerStatus } from './writes.js';
import { captureTargets } from './capture.js';

const json = data => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

export async function viewerApi(env, url) {
  if (url.pathname === '/viewer/api/activity') {
    const [captures, manager, writer, projects] = await Promise.all([
      env.DB.prepare(`SELECT c.id,c.source,c.cwd,c.status,c.quiet_until,c.received_at,c.updated_at,c.error,c.revision,c.summarized_rev,c.attempts,c.final,
        w.status AS write_status,w.path AS write_path,w.error AS write_error,w.done_at AS write_done_at,
        COALESCE(NULLIF(CASE WHEN json_valid(w.payload) THEN json_extract(w.payload, '$.project') END, ''), NULLIF(CASE WHEN json_valid(c.review_payload) THEN json_extract(c.review_payload, '$.project') END,''), c.hint_target) AS project,
        COALESCE(CASE WHEN json_valid(w.payload) THEN json_extract(w.payload, '$.summary') END, CASE WHEN json_valid(c.review_payload) THEN json_extract(c.review_payload, '$.summary') END) AS summary,c.review_reason
        FROM captures c LEFT JOIN writes w ON w.seq=(SELECT seq FROM writes WHERE key='session:cap_' || c.id ORDER BY revision DESC LIMIT 1)
        ORDER BY CASE WHEN c.status='needs_review' THEN 0
          WHEN COALESCE(NULLIF(CASE WHEN json_valid(w.payload) THEN json_extract(w.payload, '$.project') END, ''), NULLIF(CASE WHEN json_valid(c.review_payload) THEN json_extract(c.review_payload, '$.project') END,''), NULLIF(c.hint_target,'')) IS NULL THEN 1
          ELSE 2 END, c.updated_at DESC`).all(),
      managerStatus(env), writerStatus(env), captureTargets(env),
    ]);
    const provider=env.SUMMARY_PROVIDER==='local'?'local':'remote';
    return json({ captures: captures.results, manager, writer, projects: projects.map(p=>p.name), processing: { provider, configured: provider==='local'||Boolean(env.OPENAI_API_KEY) } });
  }
  await requireManager(env);
  if (url.pathname === '/viewer/api/note') {
    const note = await env.DB.prepare('SELECT path,title,body,updated_at FROM notes WHERE path = ?1').bind(url.searchParams.get('path')).first();
    return note ? json(note) : new Response('Not found', { status: 404 });
  }
  const { results } = await env.DB.prepare('SELECT path,title,folder,body,created_at,updated_at FROM notes ORDER BY path').all();
  return json({ notes: results.map(({ body, ...n }) => {
    const frontmatter = (body.match(/^---\r?\n([\s\S]*?)\r?\n---/) || [])[1] || '';
    return { ...n, project: (frontmatter.match(/^project:\s*["']?\[\[([^\]|#]+)(?:\|[^\]]*)?\]\]/m) || [])[1] || '', links: [...body.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)].map(m => m[1].trim()) };
  }) });
}

export const viewerPage = `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Talisman · Vault</title><link rel="icon" type="image/png" href="/favicon.png?v=orbit-star"><link rel="apple-touch-icon" href="/favicon.png?v=orbit-star"><style>
*{box-sizing:border-box}body{margin:0;font:14px/1.5 system-ui,sans-serif;color:#202226;background:#f4f5f6}button,input{font:inherit}button{cursor:pointer} .shell{display:flex;height:100dvh}.side{width:260px;flex:none;border-right:1px solid #ddd;background:#f9f9f9;display:flex;flex-direction:column;padding:22px 16px}.brand{font-size:18px;font-weight:700;margin:0 8px 24px}.brand span{color:#1d5fbf}.nav{display:flex;gap:5px}.nav button{border:0;background:none;padding:9px 12px;border-radius:5px;color:#45484c}.nav button.active{background:#e6e7e8;color:#111}.search{margin:24px 0 10px;width:100%;padding:9px;border:1px solid #d8d8d8;border-radius:5px;background:white}.folders{overflow:auto;flex:1}.folder{font-weight:600;margin:17px 7px 5px;overflow-wrap:anywhere}.month-folder{margin:3px 0 3px 12px}.month-folder summary{cursor:pointer;padding:5px 6px;color:inherit}.month-folder .note-link{padding-left:22px}.note-link{display:block;width:100%;text-align:left;border:0;background:none;padding:5px 8px;color:#555;overflow-wrap:anywhere}.note-link:hover{background:#ebebeb}.foot{color:#777;font-size:12px;padding:10px 8px}.main{flex:1;min-width:0;display:flex;flex-direction:column}.header{height:74px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:0 32px;border-bottom:1px solid #e1e2e3;background:#fff}.header h1{font-size:20px;margin:0}.muted{color:#686d73}.canvas{position:relative;flex:1;min-height:0;overflow:auto;background:#fff}.graph{width:100%;height:100%;display:block;touch-action:none;cursor:grab}.graph:active{cursor:grabbing}.graph line{stroke:#ccd2d9;stroke-width:1}.graph circle{fill:#1d5fbf;cursor:pointer}.graph text{fill:#454b52;font-size:11px;pointer-events:none}.hint{position:absolute;bottom:20px;left:28px;color:#6a7077;background:#fff;padding:4px}.graph-actions{position:absolute;top:18px;right:20px;display:flex;gap:8px;align-items:center;background:#fff;padding:8px;border:1px solid #e1e2e3;border-radius:6px;max-width:calc(100% - 40px)}.graph-actions span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:220px}.graph-actions button{border:0;background:#eee;padding:8px 12px;border-radius:4px;white-space:nowrap}.content{max-width:950px;margin:auto;padding:36px 32px}.content h2{font-size:17px;margin:30px 0 8px}.row{display:grid;grid-template-columns:1.4fr 1fr 1.5fr;gap:16px;padding:14px 0;border-bottom:1px solid #eee}.row strong{display:block}.row small{display:block;color:#6b7075;overflow-wrap:anywhere}.row>div{min-width:0;overflow-wrap:anywhere}.reader{white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.7 system-ui,sans-serif}.back{border:0;background:#eee;padding:8px 12px;border-radius:4px}.error{color:#a12a2a} @media(max-width:700px){.shell{display:block;height:auto}.side{width:auto;height:auto;padding:14px 16px}.brand{margin:0 0 12px}.search{margin:12px 0 5px}.folders{max-height:160px}.foot{display:none}.main{height:calc(100dvh - 250px);min-height:480px}.header{height:58px;padding:0 18px}.content{padding:20px}.row{grid-template-columns:1fr}.hint{left:16px}}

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
.activity-title{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}.activity-title time{font-size:14px;color:#a9adb6;white-space:nowrap}[data-theme="light"] .activity-title time{color:#555}.activity-filters{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:18px 0}.activity-filters input,.activity-filters select{font:inherit;padding:8px;border:1px solid #777;border-radius:4px}.activity-filters button{border:0;border-radius:4px;padding:8px 12px}.date-filter{position:absolute;top:18px;left:20px;display:flex;align-items:center;gap:8px;padding:8px;background:#fff;border:1px solid #e1e2e3;border-radius:6px;flex-wrap:wrap}.date-filter select,.date-filter input{font:inherit;padding:5px;border:1px solid #777;border-radius:4px}[data-theme="dark"] .date-filter{background:#202227;color:#eee;border-color:#383a41}@media(max-width:700px){.date-filter{top:75px;left:10px;right:10px}}
.theme-button{border:0;border-radius:5px;background:#e7e7e8;color:#242529;padding:8px 10px;margin-left:10px;cursor:pointer}.brand img{width:22px;height:22px;vertical-align:-5px;object-fit:contain}
.side-panel{display:flex;flex:1;min-height:0;flex-direction:column}.side-panel[hidden]{display:none}.activity-panel{overflow:auto}.activity-panel .content{width:100%;padding:18px 0;margin:0}.activity-panel .content h2{margin:20px 0 8px}.activity-panel .row{display:flex;flex-direction:column;gap:7px}.activity-panel .activity-filters{display:flex;flex-direction:column;align-items:stretch}.activity-panel input,.activity-panel select{width:100%;min-width:0}.activity-panel .row select{margin:8px 0}.note-link.selected{background:#dce8fa;color:#173d76;border-radius:4px}[data-theme="dark"] .note-link.selected{background:#30435f;color:#fff}@media(max-width:700px){.activity-panel{max-height:250px}.side-panel{flex:none}}
.folder-button{display:block;width:100%;border:0;background:transparent;color:inherit;text-align:left;padding:5px 7px;margin:12px 0 2px;font-weight:600;overflow-wrap:anywhere;border-radius:4px}.folder-button:hover{background:#ebebeb}.folder-button.selected{background:#dce8fa;color:#173d76}[data-theme="dark"] .folder-button:hover{background:#292b31}[data-theme="dark"] .folder-button.selected{background:#30435f;color:#fff}.planet-action{position:absolute;z-index:2;transform:translate(-50%,0);white-space:nowrap;border:1px solid #8da2c1;border-radius:6px;background:#26354c;color:#fff;padding:7px 11px}.folder-contents button{display:block;width:100%;text-align:left;margin:5px 0;padding:10px;border:0;border-radius:4px;background:transparent;color:inherit}.folder-contents button:hover{background:#8883}
.activity-panel .row{display:block;margin:10px 0;padding:12px;border:1px solid #d8dadd;border-radius:7px;background:#fff}.activity-panel .row p{margin:10px 0;color:inherit}.activity-panel .row details{margin-top:10px;color:#686d73;font-size:12px}.activity-panel .row summary{cursor:pointer}.activity-panel .row details>div{margin-top:6px}.activity-panel .activity-title{gap:4px 8px}.activity-panel .activity-title time{font-size:12px}.activity-panel .row small{font-size:12px}[data-theme="dark"] .activity-panel .row{background:#202227;border-color:#3b3d45}[data-theme="dark"] .activity-panel .row details{color:#a9adb6}
.activity-panel,.folders{margin-right:-12px;padding-right:12px;scrollbar-width:thin;scrollbar-color:#b7bbc2 transparent}[data-theme="dark"] .activity-panel,[data-theme="dark"] .folders{scrollbar-color:#555962 transparent}.activity-panel::-webkit-scrollbar,.folders::-webkit-scrollbar{width:6px}.activity-panel::-webkit-scrollbar-thumb,.folders::-webkit-scrollbar-thumb{background:#b7bbc2;border-radius:6px}[data-theme="dark"] .activity-panel::-webkit-scrollbar-thumb,[data-theme="dark"] .folders::-webkit-scrollbar-thumb{background:#555962}
</style></head><body><div class="shell"><aside class="side"><div class="brand"><img src="/favicon.png?v=orbit-star" alt=""> Talisman</div><nav class="nav"><button id="graphButton" class="active">Notes</button><button id="activityButton">Activity</button></nav><div class="side-panel" id="notesPanel"><input class="search" id="search" placeholder="Find a note" aria-label="Find a note"><div class="folders" id="folders">Loading vault…</div></div><div class="side-panel activity-panel" id="activityPanel" hidden></div><div class="foot">Read-only vault mirror</div></aside><main class="main"><header class="header"><h1 id="title">Vault graph</h1><div><span class="muted" id="meta"></span><button class="theme-button" id="themeButton" aria-label="Switch color theme">Light mode</button></div></header><div class="canvas" id="view"></div></main></div><script src="/viewer/graph-lib.js"></script><script>
const { assignPlanetOrbits, classifySystems, collectFolders, groupFloatingNodes } = window.talismanSystems;
const $=id=>document.getElementById(id), view=$('view'); let notes=[], current='graph', sidePage='notes', selectedPath=null, selectedFolder=null, activeGraph=null, graphObserver=null, activityTimer=null, activityLoad=null, requestGraphFocus=null;const noteButtons=new Map(),folderButtons=new Map();
let theme=localStorage.getItem('talisman-viewer-theme')==='light'?'light':'dark';
function applyTheme(){document.documentElement.dataset.theme=theme;$('themeButton').textContent=theme==='dark'?'Light mode':'Dark mode';if(activeGraph){activeGraph.backgroundColor(theme==='dark'?'#101114':'#ffffff');activeGraph.linkColor(()=>theme==='dark'?'#7d899c':'#c6ccd2');activeGraph.nodeColor(activeGraph.nodeColor())}}
$('themeButton').onclick=()=>{theme=theme==='dark'?'light':'dark';localStorage.setItem('talisman-viewer-theme',theme);applyTheme()};applyTheme();
const text=(tag,value,cls)=>{const el=document.createElement(tag);el.textContent=value;if(cls)el.className=cls;return el};
async function get(url){const r=await fetch(url);if(!r.ok){let e=await r.json().catch(()=>({}));throw Error(e.error||'Could not load data');}return r.json()}
function nav(page){requestGraphFocus=null;if(graphObserver){graphObserver.disconnect();graphObserver=null}if(activeGraph){activeGraph._destructor();activeGraph=null}current=page;view.replaceChildren();$('meta').textContent='';}
function switchSidebar(page){sidePage=page;$('notesPanel').hidden=page!=='notes';$('activityPanel').hidden=page!=='activity';$('graphButton').classList.toggle('active',page==='notes');$('activityButton').classList.toggle('active',page==='activity');if(activityTimer){clearInterval(activityTimer);activityTimer=null}if(page==='activity'){if(!activityLoad)activity();else activityLoad();activityTimer=setInterval(()=>activityLoad(),10000)}}
function highlightNote(path){selectedPath=path;selectedFolder=null;for(const [id,button] of noteButtons){const selected=id===path;button.classList.toggle('selected',selected);if(selected)button.setAttribute('aria-current','true');else button.removeAttribute('aria-current')}for(const button of folderButtons.values()){button.classList.remove('selected');button.removeAttribute('aria-current')}}
function revealNote(path){switchSidebar('notes');if(!noteButtons.has(path)){$('search').value='';folders()}highlightNote(path);const button=noteButtons.get(path);if(button){const group=button.closest('details');if(group)group.open=true;button.scrollIntoView({block:'nearest',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})}}
const folderId=path=>'__talisman_folder__:'+encodeURIComponent(path);
function revealFolder(path){switchSidebar('notes');if(!folderButtons.has(path)){$('search').value='';folders()}highlightNote(null);selectedFolder=path;const button=folderButtons.get(path);if(button){button.classList.add('selected');button.setAttribute('aria-current','true');button.scrollIntoView({block:'nearest',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})}}
function focusFolder(path){if(current!=='graph')graph();if(requestGraphFocus)requestGraphFocus(folderId(path))}
function folders(){
  const root=$('folders'), query=$('search').value.toLowerCase(), matching=notes.filter(n=>n.path.toLowerCase().includes(query));root.replaceChildren();noteButtons.clear();folderButtons.clear();
  for(const path of [...collectFolders(matching).keys()].sort()){
    const folder=text('button',path||'Vault','folder-button');folderButtons.set(path,folder);if(path===selectedFolder){folder.classList.add('selected');folder.setAttribute('aria-current','true')}folder.onclick=()=>focusFolder(path);root.append(folder);const months=new Map();
    for(const n of matching.filter(n=>(n.folder||'')===path)){
    const b=text('button',n.title,'note-link');noteButtons.set(n.path,b);if(n.path===selectedPath){b.classList.add('selected');b.setAttribute('aria-current','true')}b.onclick=()=>{highlightNote(n.path);openNote(n.path)};
    const match=n.folder==='00 Home/09 Journal/Daily Notes'&&n.title.match(/^(\\d{4})-(0[1-9]|1[0-2])-\\d{2}(?:\\..*)?$/);
    if(!match){root.append(b);continue}
    const key=match[1]+'-'+match[2];let group=months.get(key);
    if(!group){group=document.createElement('details');group.className='month-folder';group.open=Boolean(query);group.append(text('summary',new Date(Date.UTC(+match[1],+match[2]-1,1)).toLocaleString('en-US',{month:'long',year:'numeric',timeZone:'UTC'})));root.append(group);months.set(key,group)}
    group.append(b);
    }
  }
  if(!root.childNodes.length)root.append(text('p','No matching notes.','muted'));
}
async function openNote(path){nav('note');$('title').textContent='Note';view.append(text('div','Loading note…','content muted'));try{const n=await get('/viewer/api/note?path='+encodeURIComponent(path));$('title').textContent=n.title;view.replaceChildren();const wrap=text('div','','content');const back=text('button','← Back to graph','back');back.onclick=graph;wrap.append(back,text('p',n.path,'muted'),text('div',n.body,'reader'));view.append(wrap)}catch(e){view.replaceChildren(text('p',e.message,'content error'))}}
function openFolder(path){nav('folder');$('title').textContent=path||'Vault';const wrap=text('div','','content'),back=text('button','← Back to graph','back'),list=text('div','','folder-contents');back.onclick=()=>{graph();if(requestGraphFocus)requestGraphFocus(folderId(path))};wrap.append(back,text('p',path||'Vault root','muted'),list);const folders=collectFolders(notes);for(const child of folders.keys()){if(!child)continue;const parent=child.split('/').slice(0,-1).join('/');if(parent!==path)continue;const button=text('button','▸ '+child.split('/').pop());button.onclick=()=>openFolder(child);list.append(button)}for(const note of notes.filter(n=>(n.folder||'')===path)){const button=text('button',note.title);button.onclick=()=>{highlightNote(note.path);openNote(note.path)};list.append(button)}if(!list.childNodes.length)list.append(text('p','No notes in this folder.','muted'));view.append(wrap)}
function graph(){
  nav('graph'); $('title').textContent='Vault graph'; $('meta').textContent=notes.length+' notes';
  if(!notes.length){view.append(text('p','No notes in the mirror yet.','content muted'));return}
  if(typeof ForceGraph3D==='undefined'){view.append(text('p','Could not load the 3D graph.','content error'));return}
  const container=text('div','','graph'), actions=text('div','','graph-actions'), selected=text('span','All notes'), overview=text('button','Show all'), orbit=text('button','Pause orbit'), folderAction=text('button','Open folder','planet-action');
  const filter=text('div','','date-filter'), label=text('label','Highlight notes by '), mode=document.createElement('select'), day=document.createElement('input'), count=text('span','');
  for(const [value,title] of [['created_at','Created'],['updated_at','Last edited']]){const option=document.createElement('option');option.value=value;option.textContent=title;mode.append(option)}
  mode.setAttribute('aria-label','Highlight date type');day.type='date';day.setAttribute('aria-label','Highlight date');const today=new Date();day.value=[today.getFullYear(),String(today.getMonth()+1).padStart(2,'0'),String(today.getDate()).padStart(2,'0')].join('-');filter.append(label,mode,day,count);
  orbit.hidden=true;folderAction.hidden=true;actions.append(selected,orbit,overview);view.append(container,actions,filter,folderAction,text('div','Drag to rotate · Scroll to zoom · Select a note to focus','hint'));
  const names=new Map(), nodes=notes.map(n=>({id:n.path,name:n.title,project:n.project,degree:0,created_at:n.created_at,updated_at:n.updated_at})), links=[], unique=new Set(), byPath=new Map(nodes.map(n=>[n.id,n]));
  notes.forEach(n=>{const k=n.title.toLowerCase();if(!names.has(k))names.set(k,[]);names.get(k).push(n.path)});
  for(const node of nodes){const ids=names.get((node.project||'').split('/').pop().toLowerCase())||[];node.projectId=ids.length===1?ids[0]:null}
  notes.forEach(n=>n.links.forEach(link=>{const ids=names.get(link.split('/').pop().toLowerCase())||[];if(ids.length===1 && ids[0]!==n.path){const key=JSON.stringify([n.path,ids[0]].sort());if(!unique.has(key)){unique.add(key);links.push({source:n.path,target:ids[0]});byPath.get(n.path).degree++;byPath.get(ids[0]).degree++}}}));
  const planetThreshold=5, satellites=[];
  const groupAssignments=groupFloatingNodes(nodes,links,planetThreshold);
  for(const node of nodes){
    if(node.degree>=planetThreshold)continue;
    const hub=groupAssignments.get(node.id);
    if(hub){const unlinked=node.degree===0,index=satellites.filter(s=>s.hub===hub&&s.unlinked===unlinked).length;satellites.push({node,hub,index,unlinked,phase:index*2.399963});if(!unlinked)node.visualGroup=hub.name}
  }
  // A graph-only root represents the vault; it does not change folders or note links.
  const sunValue=Math.max(300,notes.length*24),sunRadius=3*Math.cbrt(sunValue);
  const sun={id:'__talisman_vault_root__',name:'All folders',degree:0,sun:true,fx:0,fy:0,fz:0};
  const planets=nodes.filter(n=>n.degree>=planetThreshold).sort((a,b)=>b.degree-a.degree);
  for(const planet of planets)planet.orbitPhase=Math.random()*Math.PI*2;
  const parents=classifySystems(nodes,links,planetThreshold);
  const systemIndex=new Map();for(const planet of planets){const parent=parents.get(planet.id);if(parent){const index=systemIndex.get(parent)||0;if(index>=2||parents.has(parent)){parents.delete(planet.id);continue}planet.systemParent=byPath.get(parent);planet.systemIndex=index;systemIndex.set(parent,index+1)}}
  for(const [path,count] of collectFolders(notes)){const folder={id:folderId(path),name:path.split('/').pop()||'Vault',folderPath:path,isFolder:true,noteCount:count,degree:Math.max(5,Math.min(count,100)),orbitPhase:Math.random()*Math.PI*2};nodes.push(folder);planets.push(folder);byPath.set(folder.id,folder)}
  assignPlanetOrbits(planets,sunRadius);
  const topPlanets=planets.filter(n=>!n.systemParent), topIndex=new Map(topPlanets.map((n,i)=>[n.id,i]));
  const travelLinks=links.filter(l=>byPath.get(l.source).degree>=planetThreshold&&byPath.get(l.target).degree>=planetThreshold).map(l=>({source:byPath.get(l.source),target:byPath.get(l.target)}));
  const unlinkedSlots=new Map(satellites.filter(s=>s.unlinked).map((s,i)=>[s.node.id,i]));
  const orbiting=new Set(satellites.map(s=>s.node));
  nodes.filter(n=>!parents.has(n.id)&&(n.degree>=planetThreshold||!orbiting.has(n))).forEach(n=>links.push({source:sun.id,target:n.id,root:true}));
  nodes.push(sun);byPath.set(sun.id,sun);
  let focus=null;
  const planetColors=['#b87b60','#c1a67e','#749ba5','#a28c80','#b9955f','#8d9cae','#b67868','#91a18d'];
  const moonColors=['#b7b6ae','#929a9c','#c4b8a5','#a7a29b','#a8b0ad'];
  function matchesDate(node){return !node.sun&&!node.isFolder&&day.value&&String(node[mode.value]||'').slice(0,10)===day.value}
  function nodeColor(node){if(node.sun)return '#80baff';if(node===focus)return '#e4a36c';if(matchesDate(node))return '#ffe158';let hash=0;for(const c of node.id)hash=(Math.imul(hash,31)+c.charCodeAt(0))>>>0;const palette=orbiting.has(node)?moonColors:planetColors;return palette[hash%palette.length]}
  const escapeHtml=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  try {
    let fitted=false, ticks=0, followAfter=0, sunReturn=null, traffic=null, pendingFocus=null, orbitEnabled=false, interacting=false, resumeOrbitAt=0, lastOrbitTime=performance.now();const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function showOverview(duration){
      activeGraph.zoomToFit(duration,60);
      const graph=activeGraph;
      setTimeout(()=>{if(activeGraph!==graph||focus)return;const target=graph.controls().target,camera=graph.camera();const distance=Math.hypot(camera.position.x-target.x,camera.position.y-target.y,camera.position.z-target.z)*1.15;camera.position.set(0,distance*.8,distance*.6);camera.up.set(0,1,0);target.set(0,0,0);camera.lookAt(target)},duration+30);
    }
    function setOrbitTarget(node,x,y,z){node.orbitTarget={x,y,z};if(node.dragging)return;let remaining=0;if(node.returnOffset){const t=Math.min(1,(performance.now()-node.returnOffset.start)/1200);remaining=Math.pow(1-t,3);if(t===1)node.returnOffset=null}node.fx=x+(node.returnOffset?.x||0)*remaining;node.fy=y+(node.returnOffset?.y||0)*remaining;node.fz=z+(node.returnOffset?.z||0)*remaining}
    function placeFolderAction(){if(!focus?.isFolder||!activeGraph)return;const p=activeGraph.graph2ScreenCoords(focus.x,focus.y,focus.z);folderAction.hidden=!(Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=container.clientWidth&&p.y>=0&&p.y<=container.clientHeight);if(!folderAction.hidden){folderAction.style.left=p.x+'px';folderAction.style.top=(p.y+22)+'px'}}
    function updateCameraOrbit(now){const elapsed=Math.min(100,now-lastOrbitTime);lastOrbitTime=now;if(!focus||!activeGraph||!orbitEnabled||interacting||now<followAfter||now<resumeOrbitAt)return;const camera=activeGraph.camera(),target=activeGraph.controls().target,angle=elapsed*0.00008,c=Math.cos(angle),s=Math.sin(angle),x=camera.position.x-target.x,z=camera.position.z-target.z,ux=camera.up.x,uz=camera.up.z;camera.position.x=target.x+x*c-z*s;camera.position.z=target.z+x*s+z*c;camera.up.x=ux*c-uz*s;camera.up.z=ux*s+uz*c;camera.lookAt(target)}
    function focusNode(n){const x=n.fx??n.x,y=n.fy??n.y,z=n.fz??n.z;if(![x,y,z].every(Number.isFinite)){pendingFocus=n;return}pendingFocus=null;focus=n;followAfter=performance.now()+900;fitted=true;selected.textContent=n.sun?'All folders · vault center':n.isFolder?n.name+' · '+n.noteCount+' notes':n.name+' · '+n.degree+' connections';if(n.sun)highlightNote(null);else if(n.isFolder)revealFolder(n.folderPath);else revealNote(n.id);folderAction.hidden=!n.isFolder;orbit.hidden=false;orbitEnabled=!reducedMotion;orbit.textContent=orbitEnabled?'Pause orbit':'Start orbit';activeGraph.nodeColor(activeGraph.nodeColor());const camera=activeGraph.cameraPosition(),dx=camera.x-x,dy=camera.y-y,dz=camera.z-z,length=Math.hypot(dx,dy,dz)||1,distance=n.sun?Math.max(150,sunRadius*4.4):Math.max(45,Math.cbrt(n.degree>=planetThreshold?Math.pow(1+n.degree,1.5):1)*20);activeGraph.cameraPosition({x:x+dx/length*distance,y:y+dy/length*distance,z:z+dz/length*distance},{x,y,z},reducedMotion?0:900);placeFolderAction()}
    requestGraphFocus=id=>{const node=byPath.get(id);if(node)focusNode(node)};
    activeGraph=ForceGraph3D({controlType:'trackball'})(container).backgroundColor(theme==='dark'?'#101114':'#ffffff').nodeColor(nodeColor).nodeThreeObject(n=>n.sun?window.createTalismanStar(sunRadius):null).nodeRelSize(3).nodeResolution(20).nodeVal(n=>n.sun?sunValue:(n.degree>=planetThreshold?Math.pow(1+n.degree,1.5):1)*(matchesDate(n)?5:1)).nodeLabel(n=>escapeHtml(n.name+(n.visualGroup?' · grouped near '+n.visualGroup:''))).linkColor(()=>theme==='dark'?'#7d899c':'#c6ccd2').linkOpacity(.3).linkVisibility(false).showNavInfo(false).cooldownTicks(Infinity).cooldownTime(Infinity).onEngineTick(()=>{ticks++;if(sunReturn&&!sun.dragging){const t=Math.min(1,(performance.now()-sunReturn.start)/1200),remaining=Math.pow(1-t,3);sun.fx=sunReturn.x*remaining;sun.fy=sunReturn.y*remaining;sun.fz=sunReturn.z*remaining;if(t===1)sunReturn=null}const time=reducedMotion?0:performance.now()*.00015;if(sun.__threeObj?.userData.starMaterial)sun.__threeObj.userData.starMaterial.uniforms.time.value=time*4;planets.forEach((planet,index)=>{const parent=planet.systemParent,slot=parent?planet.systemIndex:topIndex.get(planet.id),angle=planet.orbitPhase+time*(parent?.12/(1+slot*.02):.07/(1+slot*.08)),radius=planet.orbitRadius,tilt=planet.orbitTilt,yaw=planet.orbitYaw,px=parent?(parent.fx??parent.x??0):0,py=parent?(parent.fy??parent.y??0):0,pz=parent?(parent.fz??parent.z??0):0,x=Math.cos(angle)*radius,z=Math.sin(angle)*radius;setOrbitTarget(planet,px+x*Math.cos(yaw)-z*Math.sin(yaw)*Math.cos(tilt),py+z*Math.sin(tilt),pz+x*Math.sin(yaw)+z*Math.cos(yaw)*Math.cos(tilt))});for(const {node,hub,index,phase,unlinked} of satellites){if(unlinked){const slot=unlinkedSlots.get(node.id),angle=slot*2.399963+time*.035,radius=sunRadius*5.5+Math.sqrt(slot)*32;setOrbitTarget(node,Math.cos(angle)*radius,Math.sin(slot*1.7)*radius*.12,Math.sin(angle)*radius);continue}if(!Number.isFinite(hub.x))continue;const angle=phase+time*.65/(1+index*.015),radius=32+Math.sqrt(index)*16;setOrbitTarget(node,hub.x+Math.cos(angle)*radius,hub.y+Math.sin(angle*.7+phase)*radius*(unlinked?.7:.35),hub.z+Math.sin(angle)*radius)}if(pendingFocus&&activeGraph)focusNode(pendingFocus);if(traffic)traffic.update(performance.now());if(focus&&activeGraph&&performance.now()>=followAfter){const target=activeGraph.controls().target, camera=activeGraph.camera(), x=focus.fx??focus.x,y=focus.fy??focus.y,z=focus.fz??focus.z;if([x,y,z].every(Number.isFinite)){camera.position.x+=x-target.x;camera.position.y+=y-target.y;camera.position.z+=z-target.z;target.set(x,y,z)}}updateCameraOrbit(performance.now());if(ticks===120&&!fitted&&!focus&&activeGraph){fitted=true;showOverview(700)}}).onNodeDrag((node,delta)=>{node.dragging=true;node.returnOffset=null;if(node.sun)sunReturn=null;const resistance=node.sun?30:1+Math.sqrt(node.degree)*.7;for(const axis of ['x','y','z']){node[axis]-=delta[axis]*(1-1/resistance);node['f'+axis]=node[axis]}}).onNodeDragEnd(node=>{node.dragging=false;if(node.sun){if(reducedMotion){node.x=node.fx=0;node.y=node.fy=0;node.z=node.fz=0}else sunReturn={x:node.x,y:node.y,z:node.z,start:performance.now()}}else if(node.orbitTarget&&!reducedMotion){node.returnOffset={x:node.x-node.orbitTarget.x,y:node.y-node.orbitTarget.y,z:node.z-node.orbitTarget.z,start:performance.now()}}}).onNodeClick(focusNode).graphData({nodes,links});
    if(!reducedMotion&&travelLinks.length){traffic=window.createTalismanTraffic(travelLinks,nodes,sunRadius);activeGraph.scene().add(traffic.group)}
    function refreshFilter(){const total=nodes.filter(matchesDate).length,missing=nodes.filter(n=>!n.sun&&!n.isFolder&&!n[mode.value]).length;count.textContent=total+' highlighted'+(missing?' · '+missing+' dates unavailable':'');activeGraph.nodeColor(activeGraph.nodeColor());activeGraph.nodeVal(activeGraph.nodeVal())}
    mode.onchange=day.onchange=refreshFilter;refreshFilter();
    activeGraph.d3Force('charge').strength(n=>n.sun?-1800:n.degree>=planetThreshold?-800:-25);
    activeGraph.d3Force('link').distance(l=>l.root?450:byPath.get(typeof l.source==='object'?l.source.id:l.source).degree>=planetThreshold && byPath.get(typeof l.target==='object'?l.target.id:l.target).degree>=planetThreshold?240:55).strength(l=>l.root?.025:.4);
    activeGraph.d3ReheatSimulation();
    orbit.onclick=()=>{orbitEnabled=!orbitEnabled;orbit.textContent=orbitEnabled?'Pause orbit':'Start orbit'};
    const controls=activeGraph.controls();controls.staticMoving=reducedMotion;controls.dynamicDampingFactor=.08;controls.addEventListener('start',()=>{interacting=true});controls.addEventListener('end',()=>{interacting=false;resumeOrbitAt=performance.now()+1200});
    folderAction.onclick=()=>{if(focus?.isFolder)openFolder(focus.folderPath)};controls.addEventListener('change',placeFolderAction);
    overview.onclick=()=>{focus=null;highlightNote(null);fitted=true;orbitEnabled=false;selected.textContent='All notes';orbit.hidden=true;folderAction.hidden=true;activeGraph.nodeColor(activeGraph.nodeColor());showOverview(900)};
    const resize=()=>{if(activeGraph){activeGraph.width(container.clientWidth).height(container.clientHeight)}};
    graphObserver=new ResizeObserver(resize);graphObserver.observe(container);resize();
  } catch(e){view.replaceChildren(text('p','3D graph unavailable: '+e.message,'content error'))}
}

const date=x=>x?new Date(x).toLocaleString(): '—';
async function activity(){
  const wrap=text('div','','content'),status=text('p','Loading activity…','muted'),rows=text('div',''),refresh=text('button','Refresh','back');
  const filters=text('div','','activity-filters'),project=document.createElement('input'),stage=document.createElement('select'),toggle=text('button','Show all','back'),shown=text('span','','muted');
  project.type='search';project.placeholder='Filter projects';project.setAttribute('aria-label','Filter by project');stage.setAttribute('aria-label','Filter by status');
  for(const [value,label] of [['','All statuses'],['waiting','Waiting'],['processing','Processing'],['needs_review','Needs project review'],['vault','Waiting for vault'],['saved','Saved to vault'],['failed','Needs attention']]){const o=document.createElement('option');o.value=value;o.textContent=label;stage.append(o)}
  filters.append(project,stage,toggle,shown);wrap.append(status,refresh,filters,rows);$('activityPanel').append(wrap);let fetching=false,all=false,latest=null;const reviewSelections=new Map();
  function stageOf(c){if(c.status==='needs_review')return 'needs_review';if(c.status==='error'||c.status==='done'&&c.write_status==='failed')return 'failed';if(c.status==='waiting')return 'waiting';if(c.status==='summarizing')return 'processing';if(c.status==='done'&&c.write_status==='saved')return 'saved';if(c.status==='done'&&(c.write_status==='queued'||c.write_status==='applying'))return 'vault';return 'processing'}
  function render(data){
      rows.replaceChildren(text('h2','Received transcripts'));
      const matches=data.captures.filter(c=>(c.project||'').toLowerCase().includes(project.value.trim().toLowerCase())&&(!stage.value||stageOf(c)===stage.value));
      const visible=all?matches:matches.slice(0,10);shown.textContent='Showing '+visible.length+' of '+matches.length;toggle.textContent=all?'Show recent 10':'Show all';
      if(!visible.length)rows.append(text('p',data.captures.length?'No transcripts match these filters.':'No transcripts received yet.','muted'));
      for(const c of visible){

        const row=text('div','','row'),info=text('div',''),detail=text('div',''),more=document.createElement('details');
        const heading=text('div','','activity-title'),when=text('time',c.received_at?new Date(c.received_at).toLocaleString(undefined,{month:'numeric',day:'numeric',year:'2-digit',hour:'numeric',minute:'2-digit'}):'—');if(c.received_at)when.dateTime=c.received_at;heading.append(text('strong',c.project||(c.status==='done'?'No project identified':'Project not identified yet')),when);info.append(heading,text('small',c.source||'Unknown source'));
        let title,description;
        if(c.status==='needs_review'){title='Needs project review';description=c.summary||'Choose a project for this transcript.'}
        else if(c.status==='error'){title='Processing stopped';description='Automatic retries were exhausted. This transcript needs attention.'}
        else if(c.status==='summarizing'){title='Processing';description='Creating a summary.'}
        else if(c.status==='waiting'){title='Received · waiting';description=(c.quiet_until?'Eligible after '+date(c.quiet_until)+'. ':'')+(c.attempts?'Retry '+c.attempts+' of 3 attempted. ':'')+(data.processing.provider==='local'&&!data.manager.online?'Waiting for the local processor.':!data.processing.configured?'Summary processor is not configured.':'The scheduled sweep processes eligible transcripts.');}
        else if(c.status==='done'&&c.summarized_rev===c.revision){if(c.write_status==='saved'){title='Saved to vault';description=c.summary||'No summary available.'}
          else if(c.write_status==='failed'){title='Vault save failed';description='The transcript was summarized, but its note needs attention.'}
          else if(c.write_status==='queued'||c.write_status==='applying'){title='Summarized · waiting for vault';description=data.writer.online?'Waiting for the vault writer to finish.':'Waiting for the vault writer to come online.'}
          else{title='Summarized';description='Vault save status unavailable.'}}
        else{title='Received';description='Processing status: '+c.status}
        const summary=c.summary?(typeof Intl.Segmenter==='function'?[...new Intl.Segmenter(undefined,{granularity:'sentence'}).segment(c.summary)][0]?.segment.trim():c.summary.match(/^.*?[.!?](?:\\s|$)/)?.[0].trim())||c.summary:'Summary pending.';
        detail.append(text('div',description),text('small','Revision '+c.revision));more.append(text('summary',title),detail);if(c.status==='needs_review')more.open=true;
        if(c.status==='needs_review'){
          if(c.review_reason)detail.append(text('small',c.review_reason));
          const choose=document.createElement('select');choose.setAttribute('aria-label','Project for '+(c.project||'transcript'));
          const none=document.createElement('option');none.value='';none.textContent='Leave unassigned';choose.append(none);
          for(const name of data.projects||[]){const option=document.createElement('option');option.value=name;option.textContent=name;choose.append(option)}
          const selectionKey=c.id+':'+c.revision;choose.value=reviewSelections.get(selectionKey)??c.project??'';choose.onchange=()=>reviewSelections.set(selectionKey,choose.value);const save=text('button','Confirm project','back');
          save.onclick=async()=>{save.disabled=true;try{const r=await fetch('/viewer/api/review',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:c.id,revision:c.revision,project:choose.value})});const result=await r.json();if(!r.ok)throw Error(result.error||'Could not save review');await load()}catch(e){detail.append(text('small',e.message,'error'))}finally{save.disabled=false}};
          detail.append(choose,save);
        }
        if(c.error)detail.append(text('small',c.error,'error'));if(c.write_error&&c.write_status==='failed')detail.append(text('small',c.write_error,'error'));
        row.append(info,text('p',summary),more);rows.append(row);
      }
  }
  async function load(){if(fetching)return;fetching=true;refresh.disabled=true;
    try{
      const data=await get('/viewer/api/activity');if(sidePage!=='activity')return;
      const processor=data.processing.provider==='local'?(data.manager.online?'Local processor ready':'Local processor offline or not ready'):(data.processing.configured?'Summary processor configured':'Summary processor not configured');
      status.textContent=processor+' · Vault writer '+(data.writer.online?'online':'offline')+'. Updates every 10 seconds.';
      latest=data;render(data);
    }catch(e){if(sidePage==='activity')status.textContent='Could not load activity: '+e.message}finally{fetching=false;refresh.disabled=false}
  }
  refresh.onclick=load;project.oninput=stage.onchange=()=>{if(latest)render(latest)};toggle.onclick=()=>{all=!all;if(latest)render(latest)};activityLoad=load;load();
}
$('graphButton').onclick=()=>{switchSidebar('notes');if(current!=='graph')graph()};$('activityButton').onclick=()=>switchSidebar('activity');$('search').oninput=folders;get('/viewer/api/graph').then(data=>{notes=data.notes;folders();if(current==='graph')graph()}).catch(e=>{$('folders').textContent=e.message;if(current==='graph')view.replaceChildren(text('p',e.message,'content error'))});graph();
</script></body></html>`;
