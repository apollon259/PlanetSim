const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const file=path.join(__dirname,'Referenzwerte.json');
const html=fs.readFileSync(path.join(__dirname,'../../dist/PlanetSim.html'),'utf8');
const scripts=t=>[...t.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]);
const outer=scripts(html),viewer=scripts(Buffer.from(outer[0],'base64').toString());
function run(blocks,ids){const ctx=vm.createContext({});for(const id of ids)vm.runInContext(blocks[id],ctx,{timeout:30000});return ctx;}
const forge=run(outer,[3,4,5]),v=run(viewer,[0,7,8,9,10,11]);
const coords=[[0,0],[27,-132],[89.99,179.99],[-90,0]];
function rock(core,seed){
 const p=core.generateProfile(seed,'temperate'),planet=core.createPlanet(p);
 return {radiusM:p.radiusM,heightsM:coords.map(([lat,lon])=>planet.height(core.geographic(lat*Math.PI/180,lon*Math.PI/180)))};
}
const values={coordinatesDeg:coords,rocks:[],gas:[],stars:[]};
function probeRock(core,seed){try{return rock(core,seed)}catch(e){return {error:e.message}}}
for(const seed of [240923,817]){
 values.rocks.push({seed,forge:probeRock(forge.PlanetSim3Core,seed),viewer:probeRock(v.PlanetSim3Core,seed)});
 const gas=v.GasPlanetSim1Core.generateProfile(seed,'jupiter');
 values.gas.push({seed,type:gas.type,radiusM:gas.radiusM});
 for(const spectralClass of 'OBAFGKM'){
  const star=v.StarSimEngine.generate(seed,spectralClass);
  values.stars.push({seed,requested:spectralClass,massSun:star.massSun,radiusM:star.radiusM,teffK:star.teffK});
 }
}
for(const r of values.rocks)for(const m of [r.forge,r.viewer])if(!m.error)assert([m.radiusM,...m.heightsM].every(Number.isFinite));
for(const s of values.stars)assert([s.massSun,s.radiusM,s.teffK].every(Number.isFinite));
for(const g of values.gas)assert(Number.isFinite(g.radiusM));
const out=JSON.stringify(values,null,2)+'\n';
if(process.argv.includes('--write'))fs.writeFileSync(file,out);else assert.deepEqual(JSON.parse(out),JSON.parse(fs.readFileSync(file,'utf8')));
console.log('OK: zwei Seeds, Viewer-Gelände und bekannte Forge-Altersgrenze, zwei Gasprofile und 14 Sternprofile');
