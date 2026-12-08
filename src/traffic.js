// Sample curved routes and reject any that intersect a planet's protected sphere.
export function segmentClear(a, b, obstacles) {
  const dx=b.x-a.x, dy=b.y-a.y, dz=b.z-a.z, length=dx*dx+dy*dy+dz*dz;
  return obstacles.every(o=>{
    const t=length?Math.max(0,Math.min(1,((o.x-a.x)*dx+(o.y-a.y)*dy+(o.z-a.z)*dz)/length)):0;
    return Math.hypot(a.x+dx*t-o.x,a.y+dy*t-o.y,a.z+dz*t-o.z)>=o.radius;
  });
}
export function planRoute(start, end, obstacles) {
  const dx=end.x-start.x, dy=end.y-start.y, dz=end.z-start.z, distance=Math.hypot(dx,dy,dz);
  if (!distance || distance<=start.radius+end.radius+4) return null;
  const u={x:dx/distance,y:dy/distance,z:dz/distance};
  const a={x:start.x+u.x*(start.radius+2),y:start.y+u.y*(start.radius+2),z:start.z+u.z*(start.radius+2)};
  const b={x:end.x-u.x*(end.radius+2),y:end.y-u.y*(end.radius+2),z:end.z-u.z*(end.radius+2)};
  let v={x:-u.z,y:0,z:u.x}, vl=Math.hypot(v.x,v.z); if(vl<.01){v={x:1,y:0,z:0};vl=1} v.x/=vl;v.z/=vl;
  const w={x:u.y*v.z-u.z*v.y,y:u.z*v.x-u.x*v.z,z:u.x*v.y-u.y*v.x};
  for (const height of [0,.25,.5,1,1.8]) for(let direction=0;direction<(height?8:1);direction++) {
    const angle=direction*Math.PI/4, off=distance*height;
    const c={x:(a.x+b.x)/2+off*(v.x*Math.cos(angle)+w.x*Math.sin(angle)),y:(a.y+b.y)/2+off*(v.y*Math.cos(angle)+w.y*Math.sin(angle)),z:(a.z+b.z)/2+off*(v.z*Math.cos(angle)+w.z*Math.sin(angle))};
    const points=[];let clear=true;
    for(let i=0;i<=24;i++){const t=i/24,s=1-t,p={x:s*s*a.x+2*s*t*c.x+t*t*b.x,y:s*s*a.y+2*s*t*c.y+t*t*b.y,z:s*s*a.z+2*s*t*c.z+t*t*b.z};if(i&&!segmentClear(points[i-1],p,obstacles)){clear=false;break}points.push(p)}
    if(clear)return points;
  }
  return null;
}
