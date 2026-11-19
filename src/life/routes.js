// Geometry helpers operate in the city's X/Z plane.
const boundsCache=new WeakMap();
export function inRing([x,z], ring) {
  let inside = false;
  for (let i=0,j=ring.length-1;i<ring.length;j=i++) {
    const [a,b]=ring[i], [c,d]=ring[j];
    if ((b>z)!==(d>z) && x<(c-a)*(z-b)/(d-b)+a) inside=!inside;
  }
  return inside;
}
export function segmentDistance(p,a,b) {
  const dx=b[0]-a[0], dz=b[1]-a[1], l=dx*dx+dz*dz;
  const t=l ? Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dz)/l)) : 0;
  return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dz);
}
export function groundClear(p, obstacles, margin=0) {
  return obstacles.every(o => {
    const ring=o.footprint || o.points;
    if (!ring?.length) return true;
    let bounds=boundsCache.get(o);
    if (!bounds) { bounds=ring.reduce((b,[x,z])=>[Math.min(b[0],x),Math.max(b[1],x),Math.min(b[2],z),Math.max(b[3],z)],[Infinity,-Infinity,Infinity,-Infinity]); boundsCache.set(o,bounds); }
    if (p[0]<bounds[0]-margin || p[0]>bounds[1]+margin || p[1]<bounds[2]-margin || p[1]>bounds[3]+margin) return true;
    if (inRing(p,ring) && !(o.holes || []).some(h=>inRing(p,h))) return false;
    return !margin || [ring,...(o.holes||[])].every(r=>r.every((a,i)=>segmentDistance(p,a,r[(i+1)%r.length])>=margin));
  });
}
export function sampleSegment(a,b,t,offset=0) {
  const dx=b[0]-a[0], dz=b[1]-a[1], len=Math.hypot(dx,dz);
  if (!len) return null;
  return [a[0]+dx*t-dz/len*offset,a[1]+dz*t+dx/len*offset];
}
// Split at short intervals, so no accepted route jumps across an obstacle.
export function safeSegments(a,b,offset,obstacles,margin=0.4) {
  const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
  if (len<2) return [];
  const count=Math.ceil(len/Math.max(.2,margin)), result=[]; let start=null;
  for(let i=0;i<=count;i++) {
    const p=sampleSegment(a,b,i/count,offset), safe=groundClear(p,obstacles,margin);
    if(safe && start===null) start=i;
    if((!safe || i===count) && start!==null) {
      const end=safe ? i : i-1;
      if(end>start && (end-start)*len/count>=4) result.push([sampleSegment(a,b,start/count,offset),sampleSegment(a,b,end/count,offset)]);
      start=null;
    }
  }
  return result;
}
export function advanceWithSeparation(position, step, others, gap=7) {
  let allowed=step;
  for(const other of others) if(other>=position) allowed=Math.min(allowed,Math.max(0,other-position-gap));
  return position+allowed;
}
export function intersection(a,b,c,d) {
  const ax=b[0]-a[0],az=b[1]-a[1],bx=d[0]-c[0],bz=d[1]-c[1], den=ax*bz-az*bx;
  if(Math.abs(den)<1e-6) return null;
  const x=c[0]-a[0],z=c[1]-a[1], t=(x*bz-z*bx)/den,u=(x*az-z*ax)/den;
  return t>0 && t<1 && u>0 && u<1 ? t : null;
}

// Join consecutive segments of the same OSM way; at a dead end, turn into its other lane.
export function trafficLinks(routes, obstacles) {
  const links=new Map(), groups=new Map();
  for(const r of routes) {
    let bySegment=groups.get(r.line); if(!bySegment) groups.set(r.line,bySegment=new Map());
    if(!bySegment.has(r.index)) bySegment.set(r.index,[]);
    bySegment.get(r.index).push(r);
    r.trim=(r.line.width||7)/4;
  }
  const point=(r,dist)=>sampleSegment(r.a,r.b,r.direction>0?dist/r.length:1-dist/r.length);
  for(const r of routes) {
    if(r.length<2*r.trim+4) continue;
    const bySegment=groups.get(r.line), end=point(r,r.length-r.trim);
    const adjacent=bySegment.get(r.index+r.direction)||[], opposite=bySegment.get(r.index)||[];
    const choices=[...adjacent.filter(s=>s.direction===r.direction),...opposite.filter(s=>s.direction===-r.direction)];
    for(const s of choices) {
      if(s.length<2*s.trim+4) continue;
      const start=point(s,s.trim), sameSegment=s.index===r.index, points=[end];
      const vertex=r.line.points[r.direction>0?r.index:r.index-1];
      if(!sameSegment && (Math.hypot(end[0]-vertex[0],end[1]-vertex[1])>r.trim*3+1 || Math.hypot(start[0]-vertex[0],start[1]-vertex[1])>s.trim*3+1)) continue;
      if(sameSegment && Math.abs(Math.hypot(start[0]-end[0],start[1]-end[1])-2*r.trim)>.2) continue;
      const rEnd=r.direction>0?r.b:r.a, sStart=s.direction>0?s.a:s.b;
      const control=[(rEnd[0]+sStart[0])/2,(rEnd[1]+sStart[1])/2];
      const dx=(r.b[0]-r.a[0])/r.length*r.direction,dz=(r.b[1]-r.a[1])/r.length*r.direction;
      const mid=[(end[0]+start[0])/2,(end[1]+start[1])/2];
      const count=12;
      for(let i=1;i<=count;i++) {
        const t=i/count;
        if(sameSegment) {
          const angle=Math.PI*t, side=[(end[0]-start[0])/2,(end[1]-start[1])/2];
          points.push([mid[0]+side[0]*Math.cos(angle)+dx*r.trim*Math.sin(angle),mid[1]+side[1]*Math.cos(angle)+dz*r.trim*Math.sin(angle)]);
        } else {
          points.push([(1-t)**2*end[0]+2*(1-t)*t*control[0]+t*t*start[0],(1-t)**2*end[1]+2*(1-t)*t*control[1]+t*t*start[1]]);
        }
      }
      const corridor=[r.line.points.slice(r.index-1,r.index+1),s.line.points.slice(s.index-1,s.index+1)];
      if(points.some(p=>!groundClear(p,obstacles,1.05) || Math.min(...corridor.map(([a,b])=>segmentDistance(p,a,b)))>(r.line.width||7)/2-.9)) continue;
      links.set(r,{route:s,points}); break;
    }
  }
  // Do not send cars into a segment with no safe continuation.
  let removed;
  do {
    removed=false;
    for(const [route,link] of links) if(!links.has(link.route)) {links.delete(route);removed=true;}
  } while(removed);
  return links;
}

export function trafficPoint(car) {
  if(car.turn) {
    const {points,index,progress}=car.turn;
    return sampleSegment(points[index],points[index+1],progress);
  }
  const r=car.route;
  return sampleSegment(r.a,r.b,r.direction>0?car.position/r.length:1-car.position/r.length);
}

// Walk through a link in small straight pieces, carrying any unused distance forward.
export function advanceTraffic(car, distance, links) {
  while(distance>1e-8) {
    if(car.turn) {
      const turn=car.turn, a=turn.points[turn.index],b=turn.points[turn.index+1], length=Math.hypot(b[0]-a[0],b[1]-a[1]);
      const remaining=(1-turn.progress)*length, used=Math.min(distance,remaining);
      turn.progress+=length?used/length:1; distance-=used;
      if(turn.progress>=1-1e-8) {
        turn.index++; turn.progress=0;
        if(turn.index>=turn.points.length-1) {car.route=turn.route;car.position=car.route.trim;car.turn=null;}
      }
    } else {
      const end=car.route.length-car.route.trim, used=Math.min(distance,Math.max(0,end-car.position));
      car.position+=used; distance-=used;
      if(car.position>=end-1e-8) {
        const link=links.get(car.route); if(!link) break;
        car.turn={...link,index:0,progress:0};
      }
    }
  }
}

export function trafficStep(position, direction, wanted, cars, pedestrians) {
  const ahead=(p,width)=>{
    const dx=p[0]-position[0],dz=p[1]-position[1],forward=dx*direction[0]+dz*direction[1];
    return forward>0 && Math.abs(dx*direction[1]-dz*direction[0])<width ? forward : Infinity;
  };
  let step=wanted;
  for(const car of cars) step=Math.min(step,Math.max(0,ahead(car,2.1)-7));
  for(const person of pedestrians) step=Math.min(step,Math.max(0,ahead(person,1.5)-4.5));
  return step;
}

export function createWalkRouteIndex({ roads = [], paths = [], obstacles = [], cellSize = 150 } = {}) {
  const obstacleGrid = new Map();
  const cellKey = (gx, gz) => `${gx},${gz}`;
  const addToGrid = (grid, minX, maxX, minZ, maxZ, item) => {
    const x0 = Math.floor(minX / cellSize), x1 = Math.floor(maxX / cellSize);
    const z0 = Math.floor(minZ / cellSize), z1 = Math.floor(maxZ / cellSize);
    for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
      const key = cellKey(gx, gz);
      let bucket = grid.get(key);
      if (!bucket) grid.set(key, bucket = []);
      bucket.push(item);
    }
  };
  for (const o of obstacles || []) {
    const ring = o.footprint || o.points;
    if (!ring?.length) continue;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of ring) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    addToGrid(obstacleGrid, minX - 2, maxX + 2, minZ - 2, maxZ + 2, o);
  }
  const segmentList = [];
  const segmentGrid = new Map();
  for (const [lines, kind] of [[paths, 'path'], [roads, 'walk']]) {
    for (const line of lines || []) {
      const pts = line.points || [];
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 8) continue;
        const pad = kind === 'path' ? 1 : (line.width || 7) / 2 + 2;
        const minX = Math.min(a[0], b[0]) - pad, maxX = Math.max(a[0], b[0]) + pad;
        const minZ = Math.min(a[1], b[1]) - pad, maxZ = Math.max(a[1], b[1]) + pad;
        const segIdx = segmentList.length;
        segmentList.push({ a, b, line, index: i, kind, minX, maxX, minZ, maxZ, routes: null });
        addToGrid(segmentGrid, minX, maxX, minZ, maxZ, segIdx);
      }
    }
  }
  const seenStamp = new Int32Array(segmentList.length);
  let stamp = 0;

  function computeSegmentRoutes(seg) {
    if (seg.routes !== null) return seg.routes;
    const x0 = Math.floor(seg.minX / cellSize), x1 = Math.floor(seg.maxX / cellSize);
    const z0 = Math.floor(seg.minZ / cellSize), z1 = Math.floor(seg.maxZ / cellSize);
    const localObsSet = new Set();
    for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
      const bucket = obstacleGrid.get(cellKey(gx, gz));
      if (bucket) for (const o of bucket) localObsSet.add(o);
    }
    const localObs = localObsSet.size ? [...localObsSet] : [];
    const offsets = seg.kind === 'path' ? [0] : [-((seg.line.width || 7) / 2 + 1), (seg.line.width || 7) / 2 + 1];
    const out = [];
    for (const offset of offsets) {
      for (const [p, q] of safeSegments(seg.a, seg.b, offset, localObs, 0.5)) {
        const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (length < 8) continue;
        out.push({
          a: p,
          b: q,
          length,
          line: seg.line,
          index: seg.index,
          direction: offset < 0 ? 1 : -1,
          midX: (p[0] + q[0]) / 2,
          midZ: (p[1] + q[1]) / 2,
        });
      }
    }
    seg.routes = out;
    return out;
  }

  function routesNear(x, z, radius = 220) {
    if (!segmentList.length) return [];
    stamp++;
    const x0 = Math.floor((x - radius) / cellSize), x1 = Math.floor((x + radius) / cellSize);
    const z0 = Math.floor((z - radius) / cellSize), z1 = Math.floor((z + radius) / cellSize);
    const results = [];
    for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
      const bucket = segmentGrid.get(cellKey(gx, gz));
      if (!bucket) continue;
      for (const segIdx of bucket) {
        if (seenStamp[segIdx] === stamp) continue;
        seenStamp[segIdx] = stamp;
        const seg = segmentList[segIdx];
        if (seg.maxX < x - radius || seg.minX > x + radius || seg.maxZ < z - radius || seg.minZ > z + radius) continue;
        for (const r of computeSegmentRoutes(seg)) {
          const distance = Math.hypot(r.midX - x, r.midZ - z);
          if (distance <= radius) results.push({ ...r, distance });
        }
      }
    }
    return results;
  }

  return { routesNear, segmentCount: segmentList.length };
}

