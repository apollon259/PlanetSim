/* Renderer-only geological material library. Linear reflectance, not new mineral inventories. */
(function(root){
 'use strict';const C=root.PlanetSim3Core,mix=(a,b,t)=>a.map((v,i)=>C.mix(v,b[i],C.clamp(t,0,1)));
 const cache=new WeakMap();
 function palette(p){
  if(cache.has(p))return cache.get(p);
  let rock=[.29,.28,.26],dust=[.36,.32,.26],grains=[.11,.105,.095];
  if(p.material==='silicate'){
   const basalt=C.smooth(.28,.85,p.basaltFraction),oxide=p.oxideFraction;
   rock=mix([.36,.355,.34],[.047,.052,.059],basalt);grains=mix([.17,.165,.15],[.026,.030,.035],basalt);
   dust=mix([.30,.285,.265],[.14,.135,.13],basalt);
   if(p.pressurePa<50){dust=mix([.28,.27,.25],[.105,.11,.115],basalt);if(p.type==='mercurian'){rock=[.23,.225,.215];dust=[.18,.175,.16];}}
   if(p.sedimentM>5&&p.pressurePa>50){
    dust=p.liquid==='water'?[.26,.245,.19]:[.56,.43,.27];
    if(p.type==='superrock')dust=[.31,.29,.235];
   }
   dust=mix(dust,[.47,.175,.075],oxide);rock=mix(rock,[.285,.145,.09],oxide*.42);
  }else{
   rock=[.26,.39,.44];dust=p.material==='nitrogenIce'?[.73,.69,.60]:[.73,.80,.82];grains=[.14,.24,.29];
   if(p.sedimentMaterial==='organic'){dust=[.20,.105,.038];grains=[.037,.025,.014];rock=[.25,.30,.29];}
  }
  const result={rock,dust,grains};cache.set(p,result);return result;
 }
 function color(p,s,footprint=0){
  if(s&&s.regionBiome&&Array.isArray(s.regionBiome.color)){let c=s.regionBiome.color.slice();const ej=C.clamp(s.craterEjectaWeight||0,0,1)*(1-C.smooth(2000,20000,footprint));c=mix(c,c.map(v=>Math.min(.9,v*1.5)),ej*.4);if(p.water&&p.liquid==='water'&&s.temperatureK>273.15){const wet=1-C.smooth(0,40,Math.abs(s.heightM-p.seaLevelM));c=c.map(v=>v*(1-wet*.3))}return c.map(v=>C.clamp(v,.012,.92))}
  const q=palette(p),cover=1-Math.exp(-Math.max(0,s.coverM)/16),sediment=1-Math.exp(-Math.max(0,s.sedimentM)/12);
  const fracture=C.clamp(s.structureWeight*1.5+s.craterRimWeight*.6,0,1),old=C.smooth(100,4300,s.ageMa);
  const exposure=C.clamp(C.smooth(p.reliefM*.012,p.reliefM*.20,Math.max(0,s.mountainM))*.7+fracture*.45,0,1);
  const shelter=C.smooth(0,p.reliefM*.10,Math.max(0,-s.valleyM));
  const mafic=C.smooth(Math.max(0,p.basaltFraction-.18),Math.min(1,p.basaltFraction+.18),s.mafic);
  const pm=p.__scientific?.processState?.materials||null,scientificTint=pm?[C.clamp(.26+pm.metal*.18+pm.oxidation*.32,0,1),C.clamp(.29+pm.silicate*.18+pm.ice*.42,0,1),C.clamp(.32+pm.ice*.5+pm.volatile*.12,0,1)]:null;let bed=mix(q.rock,q.grains,mafic*.50),fines=mix(q.dust,q.grains,mafic*.18+old*.09);if(scientificTint){bed=mix(bed,scientificTint,.18+.42*Math.max(pm.metal,pm.ice,pm.oxidation));fines=mix(fines,scientificTint,.12+.28*pm.maturity)}
  const scientificFines=C.clamp(s.scientificFinesPotential||0,0,1),scientificBlocks=C.clamp(s.scientificBlockiness||0,0,1),scientificFrost=C.clamp(s.scientificFrostPotential||0,0,1);bed=bed.map(v=>C.clamp(v*(.82+scientificBlocks*.36),0,1));let c=mix(bed,fines,C.clamp(cover*.48+sediment*.42+shelter*.23-exposure*.45+scientificFines*.22-scientificBlocks*.12,0,.9));c=mix(c,[.72,.80,.86],scientificFrost*.42);
  const lava=C.smooth(1,Math.max(30,p.lavaThicknessM*.3),s.lavaM);
  if(p.material==='silicate')c=mix(c,[.024,.028,.033],lava*(1-cover*.65));
  else {c=mix(q.dust,q.rock,old*.38+fracture*.38);if(p.sedimentMaterial==='organic')c=mix(c,q.dust,sediment);}
  const ejecta=C.clamp(s.craterEjectaWeight,0,1)*(1-C.smooth(2000,20000,footprint))*(1-cover*.7);
  c=mix(c,q.rock.map(v=>Math.min(.88,v*1.4)),ejecta*.48);
  if(p.liquid==='water'&&p.volatileDepthM>0){
   const frost=1-C.smooth(246,271,s.temperatureK);c=mix(c,[.73,.80,.82],frost*.88);
   if(p.water&&s.temperatureK>273.15){const wet=1-C.smooth(0,55,Math.abs(s.heightM-p.seaLevelM));c=c.map(v=>v*(1-wet*.30));}
  }
  return c.map(v=>C.clamp(v,.012,.9));
 }
 function water(p,s){if(p.liquid==='methane')return [.045,.064,.065];return mix([.012,.07,.115],[.55,.67,.71],1-C.smooth(263,273.15,s.temperatureK));}
 root.PlanetSimMaterials=Object.freeze({version:'1.0',palette,color,water});
})(globalThis);
