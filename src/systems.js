// A smaller hub with at least two connected notes that have their own links forms a nested system.
export function classifySystems(nodes, links, threshold = 5) {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const neighbors = new Map(nodes.map(n => [n.id, new Set()]));
  for (const { source, target } of links) {
    if (!neighbors.has(source) || !neighbors.has(target) || source === target) continue;
    neighbors.get(source).add(target);
    neighbors.get(target).add(source);
  }
  const parents = new Map();
  for (const node of nodes) {
    const adjacent = [...neighbors.get(node.id)].map(id => byId.get(id));
    if (node.degree < threshold || adjacent.filter(n => n.degree > 1).length < 2) continue;
    const parent = adjacent.filter(n => n.degree >= threshold && n.degree > node.degree)
      .sort((a, b) => b.degree - a.degree || a.id.localeCompare(b.id))[0];
    if (parent) parents.set(node.id, parent.id);
  }
  return parents;
}

export function collectFolders(notes) {
  const folders = new Map();
  for (const note of notes) {
    const parts = (note.folder || '').split('/').filter(Boolean);
    if (!parts.length) folders.set('', (folders.get('') || 0) + 1);
    for (let i = 1; i <= parts.length; i++) {
      const path = parts.slice(0, i).join('/');
      folders.set(path, (folders.get(path) || 0) + 1);
    }
  }
  return folders;
}

// Allocate radial shells large enough for each planet and its nested planets.
export function assignPlanetOrbits(planets, sunRadius) {
  const gap = 10;
  const bodyRadius = node => 3 * Math.sqrt(1 + node.degree) * (node.isFolder ? 1 : Math.cbrt(5));
  const roots = planets.filter(node => !node.systemParent);
  let outerEdge = sunRadius * 1.8;
  for (const planet of roots) {
    const children = planets.filter(node => node.systemParent === planet)
      .sort((a, b) => a.systemIndex - b.systemIndex);
    let childEdge = bodyRadius(planet);
    for (const child of children) {
      const radius = bodyRadius(child);
      child.orbitRadius = childEdge + gap + radius;
      childEdge = child.orbitRadius + radius;
    }
    planet.orbitRadius = outerEdge + gap + childEdge;
    outerEdge = planet.orbitRadius + childEdge;
  }
  for (const [index, planet] of planets.entries()) {
    planet.orbitTilt = Math.acos(1 - 2 * (index + 0.5) / planets.length);
    planet.orbitYaw = index * 2.399963;
  }
}

export function groupFloatingNodes(nodes, links, threshold = 5) {
  const hubs=nodes.filter(n=>n.degree>=threshold).sort((a,b)=>b.degree-a.degree||a.id.localeCompare(b.id));
  if(!hubs.length){const byId=new Map(nodes.map(n=>[n.id,n]));return new Map(nodes.filter(n=>n.projectId&&n.projectId!==n.id&&byId.has(n.projectId)).map(n=>[n.id,byId.get(n.projectId)]))}
  const adjacent=new Map(nodes.map(n=>[n.id,[]]));
  for(const {source,target} of links){adjacent.get(source)?.push(target);adjacent.get(target)?.push(source)}
  const assigned=new Map(hubs.map(n=>[n.id,n])), queue=[...hubs];
  for(let i=0;i<queue.length;i++)for(const id of adjacent.get(queue[i].id)||[])if(!assigned.has(id)){assigned.set(id,assigned.get(queue[i].id));queue.push(nodes.find(n=>n.id===id))}
  for(const node of nodes){
    if(assigned.has(node.id))continue;
    const folder=node.id.split('/').slice(0,-1);
    let best=hubs[0], bestScore=0;
    for(const hub of hubs){const parts=hub.id.split('/').slice(0,-1);let score=0;while(score<folder.length&&folder[score]===parts[score])score++;if(score>bestScore){best=hub;bestScore=score}}
    assigned.set(node.id,best);
  }
  // A session's explicit project is stronger than its incidental links or folder.
  const byId=new Map(nodes.map(n=>[n.id,n]));
  for(const node of nodes)if(node.projectId&&node.projectId!==node.id&&byId.has(node.projectId))assigned.set(node.id,byId.get(node.projectId));
  return assigned;
}
