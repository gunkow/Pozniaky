import * as THREE from 'three';
import { inRing } from '../life/routes.js';
import { attachWindowGlowShader, lightingMix } from './window-lighting.js';

export const FACADE_STYLES = {
  // Style 1: Pale beige KTU panel with grey-mauve vertical bays, red-brown balcony bands, and dark reddish base (Hryhorenka 14, 16)
  'ktu-red-accents': {
    label: 'КТУ бежевий з червоними акцентами',
    wall: '#c5bca9',
    core: '#91817c',
    accent: '#9b5553',
    base: '#713c37',
    roof: '#a79b8a',
    kind: 'panel'
  },
  // Style 2: Warm sandy-cream KTU tower with golden yellow-ochre & brick-terracotta alternating bays, terracotta crown & 2-level base (Hryhorenka 12)
  'ktu-yellow-ochre': {
    label: 'КТУ кремовий з жовто-вохристими та теракотовими акцентами',
    wall: '#ded1b4',
    core: '#944337',
    accent: '#d9a441',
    base: '#783b32',
    roof: '#944337',
    kind: 'ochre-tower'
  },
  // Style 3: Terracotta-red T-25 tower with pale cream vertical loggia bands, charcoal spandrels, and red crown (Hryhorenka 12-A)
  't25-terracotta': {
    label: 'Т-25 червоно-цегляний з кремовими смугами',
    wall: '#b24433',
    core: '#dfd7c4',
    accent: '#d9d0bb',
    spandrel: '#3f4448',
    base: '#6e2e26',
    roof: '#b84836',
    kind: 'terracotta-tower'
  },
  'apps-sand-tower': {
    label: 'Вежа пісочно-коричнева',
    wall: '#c6b599',
    core: '#8d7162',
    accent: '#b7a06e',
    base: '#654a3b',
    roof: '#b5a17f',
    kind: 'tower'
  },
  'ktu-dark-balcony': {
    label: 'КТУ з темно-коричневими балконами',
    wall: '#c8c3ae',
    core: '#9b8c89',
    accent: '#5e4848',
    base: '#765650',
    roof: '#aaa08e',
    kind: 'balcony'
  },
  'commercial-podium': {
    label: 'Висотка з комерційним подіумом',
    wall: '#d0c8b9',
    core: '#90766b',
    accent: '#c3a36b',
    base: '#51423f',
    roof: '#afa398',
    kind: 'commercial'
  },
  'apps-checker': {
    label: 'АППС кремово-сіра шахівниця',
    wall: '#d7d2c4',
    panelAlt: '#b3b4ae',
    base: '#89847f',
    trim: '#a6a49d',
    kind: 'checker'
  },
  'ktu-ochre-charcoal': {
    label: 'КТУ світлий з жовтими фартухами й темним ядром',
    wall: '#e1dfd2',
    core: '#343b3c',
    accent: '#d5a73f',
    balcony: '#686c6c',
    base: '#999993',
    trim: '#c5c2b7',
    kind: 'urlivska'
  }
};

export const BUILDING_STYLES = {
  'way/151482056': 'ktu-red-accents',    // проспект Петра Григоренка 14
  'way/51965651': 'ktu-red-accents',     // проспект Петра Григоренка 16
  'way/336648844': 'ktu-yellow-ochre',   // проспект Петра Григоренка 12
  'way/377556445': 't25-terracotta',     // проспект Петра Григоренка 12-А
  'way/51965645': 'apps-sand-tower',     // проспект Петра Григоренка 20
  'way/51965653': 'ktu-dark-balcony',    // проспект Петра Григоренка 20-А
  'way/51965403': 'commercial-podium',   // проспект Петра Григоренка 22/20
  'way/51965650': 'apps-checker',        // проспект Петра Григоренка 18-А
  'way/333088370': 'ktu-ochre-charcoal'  // Урлівська вулиця 24
};

export const getFacadeStyle = id => FACADE_STYLES[BUILDING_STYLES[id]] || null;
export const hasLandmarkFacade = id => Boolean(BUILDING_STYLES[id]);

// Photo references: docs/SOURCES.md and assets-source/facades/source-references.json.
// shortcut: individual apartments and the unseen elevations are approximated; survey them to place exact openings.
export function createLandmarkFacades({ scene, buildings }) {
  const group = new THREE.Group();
  group.name = 'landmark facades';
  scene.add(group);
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial({ roughness: 0.88 });
  const nightUniforms = attachWindowGlowShader(material, 'landmark');
  const details = [];
  const dummy = new THREE.Object3D(), color = new THREE.Color();

  for (const building of buildings) {
    const profile = getFacadeStyle(building.id);
    if (!profile || !building.footprint?.length || !(building.height > 0)) continue;
    const ring = building.footprint;
    const edges = ring.map((a, i) => [a, ring[(i + 1) % ring.length]])
      .filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.1);
    if (!edges.length) continue;
    const longest = edges.reduce((best, edge) => Math.hypot(edge[1][0]-edge[0][0], edge[1][1]-edge[0][1]) > Math.hypot(best[1][0]-best[0][0], best[1][1]-best[0][1]) ? edge : best);
    const axisLength = Math.hypot(longest[1][0]-longest[0][0], longest[1][1]-longest[0][1]);
    const axis = [(longest[1][0]-longest[0][0])/axisLength, (longest[1][1]-longest[0][1])/axisLength];
    const projections = ring.map(p => p[0]*axis[0] + p[1]*axis[1]);
    const min = Math.min(...projections), span = Math.max(...projections)-min;
    const isLegacyGrid = profile.kind === 'checker' || profile.kind === 'urlivska';
    const isUrlivska = profile.kind === 'urlivska';
    const floors = Math.max(1, Math.round(building.height / 3.1)), floorHeight = building.height / floors;
    const solid = p => inRing(p, ring) && !(building.holes || []).some(h => inRing(p, h));
    const base = [], fine = [];

    for (const edgeRing of [ring, ...(building.holes || [])]) for (let i=0; i<edgeRing.length; i++) {
      const a=edgeRing[i], b=edgeRing[(i+1)%edgeRing.length];
      const dx=b[0]-a[0], dz=b[1]-a[1], length=Math.hypot(dx,dz);
      if (length < 0.1) continue;
      let nx=-dz/length, nz=dx/length;
      const x=(a[0]+b[0])/2, z=(a[1]+b[1])/2;
      const left=solid([x+nx*0.1,z+nz*0.1]), right=solid([x-nx*0.1,z-nz*0.1]);
      if (left === right) continue;
      if (left) { nx=-nx; nz=-nz; }
      const angle=Math.atan2(nx,nz);
      const put=(list,t,y,offset,w,h,depth,shade) => list.push([a[0]+dx*t+nx*offset,y,a[1]+dz*t+nz*offset,angle,w,h,depth,shade]);
      if (!isLegacyGrid) {
        // shortcut: photographed elevations guide the palette and rhythm; survey each face for exact openings.
        put(base,.5,building.height/2,.03,length,building.height,.04,profile.wall);
        const plinthFloors = profile.kind === 'commercial' || profile.kind === 'ochre-tower' ? 2 : 1;
        const groundHeight = Math.min(floorHeight * plinthFloors, building.height);
        put(base,.5,groundHeight/2,.065,length,groundHeight,.035,profile.base);
        const crownHeight = profile.kind === 'terracotta-tower'
          ? Math.min(floorHeight * 0.9, building.height * 0.2)
          : profile.kind === 'ochre-tower'
            ? Math.min(0.52, building.height * 0.12)
            : 0.32;
        put(base,.5,building.height-crownHeight/2,.065,length,crownHeight,.035,profile.roof);
        if ((profile.kind === 'tower' || profile.kind === 'ochre-tower') && length > 13 && building.height > 6) {
          for (let step=0;step<4;step++) {
            const stepShade = profile.kind === 'ochre-tower' && step < 2 ? profile.wall : profile.roof;
            put(base,.5,building.height-2.4+step*.55,.16,length*(.38-step*.08),.55,.04,stepShade);
          }
        }
        const cols = length >= 1.8 ? Math.max(1,Math.floor(length/3.1)) : 0;
        const cell = cols ? length/cols : 0;
        const upperLimit = profile.kind === 'terracotta-tower' ? Math.max(1, floors - 1) : floors;
        for (let col=0;col<cols;col++) {
          const t=(col+.5)/cols;
          const along=span > 0 ? ((a[0]+dx*t)*axis[0]+(a[1]+dz*t)*axis[1]-min)/span : 0.5;
          let stripe = false, core = false, balcony = false;
          if (profile.kind === 'ochre-tower') {
            if (cols >= 5) {
              core = col % 2 === 1 && col < cols - 1;
              balcony = core || (col > 0 && col < cols - 1 && col % 2 === 0);
            } else if (cols === 4) {
              core = col === 1;
              balcony = col === 1 || col === 2;
            } else if (cols === 3) {
              core = col === 1;
              balcony = col === 0 || col === 1;
            } else if (cols === 2) {
              balcony = col === 0;
            }
          } else if (profile.kind === 'terracotta-tower') {
            stripe = cols >= 7
              ? (col === 2 || col === cols - 3 || col === Math.floor(cols / 2))
              : cols >= 4
                ? (col === 1 || col === cols - 2)
                : cols === 3 && col === 1;
            balcony = stripe;
          } else {
            stripe = profile.kind === 'panel' ? col%4===1 : profile.kind === 'balcony' ? col%3===1 : col%4===2;
            core = profile.kind === 'tower' && along>.35 && along<.65;
            balcony = stripe || core;
          }
          const panel = stripe || core;
          const panelHeight = Math.max(0.1, building.height - groundHeight - (profile.kind === 'terracotta-tower' ? crownHeight : 0));
          if (panel) put(base,t,groundHeight+panelHeight/2,.065,cell*.96,panelHeight,.035,profile.core);
          const shopfront = profile.kind === 'commercial' || profile.kind === 'tower' || profile.kind === 'ochre-tower';
          put(base,t,groundHeight*.52,.1,cell*(shopfront ? .78 : .5),groundHeight*(shopfront ? .62 : .45),.032,'#68777a');
          for (let floor=Math.ceil(groundHeight/floorHeight);floor<upperLimit;floor++) {
            const y=(floor+.5)*floorHeight;
            if (profile.kind === 'ochre-tower' && !balcony && !core) {
              put(base,t,y-floorHeight*.27,.075,cell*.88,floorHeight*.22,.04,profile.accent);
            }
            if (profile.kind === 'terracotta-tower' && stripe && profile.spandrel) {
              put(base,t,y-floorHeight*.32,.085,cell*.86,floorHeight*.26,.04,profile.spandrel);
            }
            if (balcony) {
              const balconyShade = profile.kind === 'ochre-tower' && core ? profile.core : profile.accent;
              put(base,t,y-floorHeight*.25,.28,cell*.9,floorHeight*.35,.42,balconyShade);
            }
            const width=Math.min(cell*.78,balcony?2.35:1.65), height=Math.min(floorHeight*.55,1.7);
            const glassOffset=balcony?.50:.12, frameOffset=glassOffset+.03;
            put(base,t,y+.08,glassOffset,width,height,balcony||core?.030:.028,core?'#4e5554':'#769098');
            const frame='#e3e1d7';
            put(fine,t,y+.08+height/2,frameOffset,width+.07,.07,.04,frame);
            put(fine,t,y+.08-height/2,frameOffset,width+.07,.07,.04,frame);
            put(fine,t-width/(2*length),y+.08,frameOffset,.07,height,.04,frame);
            put(fine,t+width/(2*length),y+.08,frameOffset,.07,height,.04,frame);
          }
        }
        continue;
      }
      put(base,.5,building.height/2,.03,length,building.height,.04,profile.wall);
      put(base,.5,Math.min(floorHeight,building.height)/2,.065,length,Math.min(floorHeight,building.height),.035,profile.base);
      const cols=Math.floor(length / 3.1);
      if (!cols) continue;
      const cell=length/cols;
      const parallel=Math.abs((dx*axis[0]+dz*axis[1])/length) > .9;
      for (let col=0;col<cols;col++) {
        const t=(col+.5)/cols;
        const along=((a[0]+dx*t)*axis[0]+(a[1]+dz*t)*axis[1]-min)/span;
        const stair=isUrlivska && parallel && along>.43 && along<.57;
        const balcony=isUrlivska ? parallel && (along<.13 || along>.87) : col%5===1 || col%5===4;
        for (let floor=1;floor<floors;floor++) {
          const y=(floor+.5)*floorHeight;
          if (!isUrlivska) {
            const grey=(Math.floor(floor/4)+Math.floor(col/3))%2===1;
            put(base,t,y,.065,cell-.025,floorHeight-.025,.035,grey?profile.panelAlt:'#d7d1c2');
          } else if (stair) {
            put(base,t,y,.07,cell-.04,floorHeight-.04,.04,profile.core);
          } else {
            put(base,t,y-floorHeight*.31,.075,cell*.92,floorHeight*.32,.04,balcony?profile.balcony:profile.accent);
          }
          const open=!isUrlivska && balcony && (floor+col)%4===0;
          const width=Math.min(cell*.76, balcony?2.45:1.65), height=Math.min(floorHeight*.58,1.75);
          put(base,t,y+.1,.105,width,height,stair?.033:balcony?.030:.028,open?'#485356':stair?'#788184':'#769098');
          if (open) put(base,t,y-floorHeight*.26,.18,width+.08,floorHeight*.29,.18,'#b5b4ac');
          if (isUrlivska && balcony) put(base,t,y-floorHeight*.21,.21,cell*.86,floorHeight*.36,.23,profile.balcony);
          const frame='#e3e1d7';
          put(fine,t,y+.1+height/2,.135,width+.07,.07,.04,frame);
          put(fine,t,y+.1-height/2,.135,width+.07,.07,.04,frame);
          put(fine,t-width/(2*length),y+.1,.135,.07,height,.04,frame);
          put(fine,t+width/(2*length),y+.1,.135,.07,height,.04,frame);
          if (width>1.3) put(fine,t,y+.1,.14,.055,height,.04,frame);
        }
      }
      for (let floor=1;floor<floors;floor++) put(fine,.5,floor*floorHeight,.095,length,.045,.025,profile.trim);
    }
    function batch(name, entries) {
      if (!entries.length) return null;
      const mesh=new THREE.InstancedMesh(geometry,material,entries.length);
      mesh.name=name; mesh.userData.buildingId=building.id;
      entries.forEach(([x,y,z,angle,w,h,d,shade],i) => {
        dummy.position.set(x,y,z); dummy.rotation.set(0,angle,0); dummy.scale.set(w,h,d); dummy.updateMatrix();
        mesh.setMatrixAt(i,dummy.matrix); mesh.setColorAt(i,color.set(shade));
      });
      mesh.computeBoundingSphere();
      group.add(mesh); return mesh;
    }
    batch('landmark facade',base);
    const detail=batch('landmark facade detail',fine);
    if (detail) details.push({ mesh:detail, center:building.center || new THREE.Vector3((Math.min(...ring.map(p=>p[0]))+Math.max(...ring.map(p=>p[0])))/2,0,(Math.min(...ring.map(p=>p[1]))+Math.max(...ring.map(p=>p[1])))/2) });
  }
  return {
    group,
    setLighting(night = 0, blackout = 0) {
      const mix = lightingMix(night, blackout);
      nightUniforms.uWindowNight.value = mix.main;
      nightUniforms.uWindowBackup.value = mix.backup;
    },
    update(dt, playerPosition, quality) {
      for (const {mesh,center} of details) mesh.visible=quality !== 'low' && (!playerPosition || Math.hypot(center.x-playerPosition.x,center.z-playerPosition.z)<300);
    },
    dispose() { group.removeFromParent(); group.children.forEach(mesh => mesh.dispose()); geometry.dispose(); material.dispose(); }
  };
}
