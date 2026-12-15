/* PlanetAtmoSim 3: atmosphere and volumetric clouds driven by WetterSim 2.0 and the Planet Builder state.
   Optics from composition (Rayleigh per gas, aerosol per haze type); clouds from layer fields (optical depth,
   base, top, coverage, convective fraction). LOD and culling only change how the same body-fixed field is
   displayed (step length, noise octaves resolved per pixel, render resolution) — never the field itself. */
(function (root) {
  'use strict';
  const C = root.PlanetSim3Core;
  // Rayleigh cross-sections relative to N2 at 550 nm
  const KR = {
    N2: 1,
    O2: 0.86,
    CO2: 2.45,
    H2: 0.21,
    He: 0.065,
    CH4: 2.2,
    H2O: 0.75,
    Ar: 0.91,
    SO2: 4.6,
    CO: 1.2,
    O3: 2.5,
  };
  // visible absorption cross-sections (cm², channels 610/550/465 nm): O3 Chappuis band; CH4 619/727 nm bands averaged over the red channel
  const SIG = { O3: [2.6e-21, 3.3e-21, 0.45e-21], CH4: [1e-26, 6e-28, 0] };
  // stellar colour: Planck spectrum at the channel wavelengths relative to the Sun (5772 K = white), normalised to equal luminance.
  // 20 % chromatic adaptation (camera/eye white balance) - a 3300 K M dwarf still lights the scene distinctly orange.
  function starColor(T) {
    const pl = (l, t) => 1 / (Math.pow(l, 5) * (Math.exp(14388 / (l * t)) - 1)),
      L = [0.61, 0.55, 0.465],
      c = L.map((l) => pl(l, T) / pl(l, 5772)),
      y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    return c.map((v) => C.clamp(C.mix(v / y, 1, 0.2), 0.05, 3));
  }
  function atmName(comp, st) {
    const n = {
        N2: 'N₂',
        O2: 'O₂',
        CO2: 'CO₂',
        CH4: 'CH₄',
        H2O: 'H₂O',
        Ar: 'Ar',
        SO2: 'SO₂',
        CO: 'CO',
        H2: 'H₂',
        He: 'He',
      },
      e = Object.entries(comp)
        .filter(([k]) => n[k])
        .sort((a, b) => b[1] - a[1]);
    const top = e
        .filter(([, v]) => v >= 0.05)
        .slice(0, 3)
        .map(([k]) => k),
      main = top.map((k) => n[k]).join('–') || (e[0] ? n[e[0][0]] : '');
    const ex = [];
    if ((comp.O2 || 0) > 0.002 && !top.includes('O2'))
      ex.push('O₂ ' + (comp.O2 * 100).toFixed(comp.O2 < 0.01 ? 2 : 1) + ' %');
    if ((comp.O3 || 0) * 1e6 > 0.08) ex.push('Ozonschicht');
    if (st.haze.kind === 'organic') ex.push('organischer Dunst');
    else if (st.haze.kind === 'dust') ex.push('Staub');
    else if (st.kind === 'acid') ex.push('Schwefelsäurewolken');
    return main + '-Atmosphäre' + (ex.length ? ' · ' + ex.join(', ') : '');
  }
  function profile(p) {
    const W = root.WetterSim1Core,
      st = W.state(p),
      comp = (p.__scientific && p.__scientific.atmosphere && p.__scientific.atmosphere.composition) || {
        N2: 0.78,
        O2: 0.21,
      };
    const enabled = p.pressurePa > 1;
    let F = 0,
      xs = 0;
    for (const [k, x] of Object.entries(comp)) {
      if (KR[k] == null) continue;
      F += x * KR[k];
      xs += x;
    }
    F = xs > 0 ? F / xs : 1;
    const nd = ((p.pressurePa / 101325) * 288) / Math.max(30, p.meanTemperatureK),
      H = C.clamp(st.H, 0.05, (p.radiusM * 0.04) / 1000);
    const betaR = [0.0058, 0.0135, 0.0331].map((v) => v * F * nd),
      hazeH = Math.max(0.2, Math.min(st.haze.H, H * 3)),
      betaM = enabled ? st.haze.tau / hazeH : 0;
    // gas absorption from the composition: well-mixed CH4 follows the air density; O3 sits in a stratospheric layer
    const S = p.__scientific || {},
      at = S.atmosphere || {},
      chem = at.chemistry || {},
      Mm = Math.max(0.002, +p.gasMolarMass || 0.029),
      g = Math.max(0.05, +p.gravityMs2 || 9.81),
      Ncol = p.pressurePa / ((g * Mm) / 6.022e23) / 1e4;
    const o3col = (+chem.ozoneColumnDU || 0) > 0 ? chem.ozoneColumnDU * 2.687e16 : (comp.O3 || 0) * Ncol,
      ch4col = (comp.CH4 || 0) * Ncol;
    const gasAbs = SIG.CH4.map((v) => (enabled ? (v * ch4col) / H : 0)),
      o3 = SIG.O3.map((v) => (enabled ? v * o3col : 0));
    const teff =
        +((S.formationState && S.formationState.starTeffK) || chem.stellarTeffK) ||
        { M: 3300, K: 4600, G: 5772, F: 6500 }[S.formationState && S.formationState.starType] ||
        5772,
      star = starColor(teff);
    const clouds = st.kind !== 'none';
    const top = Math.max(H * 9, clouds ? st.high.top * 1.25 : 0, st.haze.kind !== 'none' ? hazeH * 8 : 0);
    return {
      enabled,
      H,
      hazeH,
      betaR,
      betaM,
      gasAbs,
      o3,
      o3H: Math.max(3 * H, 8),
      o3W: Math.max(1.2 * H, 4),
      star,
      teff,
      composition: atmName(comp, st),
      aerosol: st.haze.color.slice(),
      absorb: st.haze.absorb.slice(),
      cloudBase: clouds ? st.low.base : 0,
      cloudDepth: clouds ? st.high.top - st.low.base : 0,
      coverage: clouds ? 1 : 0,
      cloudKind: st.cloudKind,
      kind: !enabled ? 'Luftlos' : atmName(comp, st),
      top,
      colLow: st.low.color,
      colHigh: st.high.color,
      climate: st,
      status: 'WetterSim 2.0: Zirkulation, Kondensat und Wettersysteme aus dem Planet Builder',
    };
  }
  /*{{src/weather/adapter.js}}*/

  function makeWeather(T, p, timeScale, expose = true) {
    const tex = () => {
      const t = new T.DataTexture(new Float32Array(4), 1, 1, T.RGBAFormat, T.FloatType);
      t.needsUpdate = true;
      return t;
    };
    const v3 = () => {
      const t = new T.Data3DTexture(new Uint8Array(4), 1, 1, 1);
      t.format = T.RGBAFormat;
      t.type = T.UnsignedByteType;
      t.minFilter = T.LinearFilter;
      t.magFilter = T.LinearFilter;
      t.wrapS = T.RepeatWrapping;
      t.wrapT = T.ClampToEdgeWrapping;
      t.wrapR = T.ClampToEdgeWrapping;
      t.generateMipmaps = false;
      t.unpackAlignment = 1;
      t.needsUpdate = true;
      return t;
    };
    const entry = {
      clock: 0,
      clockAt: null,
      clockScale: +timeScale || 0,
      texture: tex(),
      upper: tex(),
      climate: tex(),
      regime: tex(),
      mid: tex(),
      phys: tex(),
      phys2: tex(),
      dyn: tex(),
      dyn2: tex(),
      surf: tex(),
      dbg3: v3(),
      cloudFrames: [null, null],
      wind3: v3(),
      chunk3: v3(),
      atm: [null, null],
      cvx: [null, null],
      terr: null,
      terrReq: false,
      chunk: null,
      chunkPending: false,
      chunkReq: 0,
      volIdx: 0,
      model: null,
      tArrive: 0,
      interval: 1000,
      simPrev: 0,
      simCur: 0,
      stats: { version: '4.0', state: 'building' },
      revision: 0,
      worker: null,
      disposed: false,
      dispose() {
        this.disposed = true;
        if (this.worker) this.worker.terminate();
        for (const k of [
          'texture',
          'upper',
          'climate',
          'regime',
          'mid',
          'phys',
          'phys2',
          'dyn',
          'dyn2',
          'surf',
          'dbg3',
          'wind3',
          'chunk3',
        ])
          this[k].dispose();
        for (const f of this.cloudFrames)
          if (f) {
            f.mass.dispose();
            f.flow.dispose();
            f.column.dispose();
          }
        for (const t of [...this.atm, ...this.cvx, this.terr]) if (t) t.dispose();
      },
    };
    // model fields as float 3-D textures (linear filtering of float textures: OES_texture_float_linear, present on desktop GPUs)
    const mkF = (arr, d) => {
      const t = new T.Data3DTexture(arr, d.w, d.h, d.k);
      t.format = T.RGBAFormat;
      t.type = T.FloatType;
      t.minFilter = T.LinearFilter;
      t.magFilter = T.LinearFilter;
      t.wrapS = T.RepeatWrapping;
      t.wrapT = T.ClampToEdgeWrapping;
      t.wrapR = T.ClampToEdgeWrapping;
      t.generateMipmaps = false;
      t.unpackAlignment = 1;
      t.needsUpdate = true;
      return t;
    };
    const putF = (key, idx, arr, d) => {
      const cur = entry[key][idx];
      if (!cur || cur.image.width !== d.w || cur.image.height !== d.h || cur.image.depth !== d.k) {
        if (cur) cur.dispose();
        entry[key][idx] = mkF(arr, d);
      } else {
        cur.image.data = arr;
        cur.needsUpdate = true;
      }
    };
    entry.onTerrain = (tr) => {
      if (entry.disposed) return;
      const h = tr.h;
      for (let i = 0; i < h.length; i++) h[i] = Math.max(h[i], tr.sea) / 1000;
      if (entry.terr) entry.terr.dispose();
      const t = new T.DataTexture(h, tr.nx, tr.ny, T.RedFormat, T.FloatType);
      t.wrapS = T.RepeatWrapping;
      t.wrapT = T.ClampToEdgeWrapping;
      t.magFilter = T.LinearFilter;
      t.minFilter = T.LinearFilter;
      t.needsUpdate = true;
      entry.terr = t;
    };
    // GPU storage of a 3-D texture is immutable in size: textures are (re)created at the model resolution, later updates reuse them
    const mk3 = (arr, d) => {
      const t = new T.Data3DTexture(arr, d.w, d.h, d.k);
      t.format = T.RGBAFormat;
      t.type = T.UnsignedByteType;
      t.minFilter = T.LinearFilter;
      t.magFilter = T.LinearFilter;
      t.wrapS = T.RepeatWrapping;
      t.wrapT = T.ClampToEdgeWrapping;
      t.wrapR = T.ClampToEdgeWrapping;
      t.generateMipmaps = false;
      t.unpackAlignment = 1;
      t.needsUpdate = true;
      return t;
    };
    const put3 = (key, idx, arr, d) => {
      const cur = idx == null ? entry[key] : entry[key][idx];
      if (cur.image.width !== d.w || cur.image.height !== d.h || cur.image.depth !== d.k) {
        cur.dispose();
        const t = mk3(arr, d);
        if (idx == null) entry[key] = t;
        else entry[key][idx] = t;
      } else {
        cur.image.data = arr;
        cur.needsUpdate = true;
      }
    };
    if (expose) globalThis.__wxEntry = entry;
    entry.p = p;
    const apply = (data) => {
      if (entry.disposed) return;
      for (const [key, arr] of [
        ['texture', data.map],
        ['upper', data.upper],
        ['climate', data.climate],
        ['regime', data.diagnostics],
        ['mid', data.mid || new Float32Array(data.w * data.h * 4)],
        ['phys', data.phys],
        ['phys2', data.phys2],
        ['dyn', data.dyn],
        ['dyn2', data.dyn2],
        ['surf', data.surf],
      ]) {
        if (!arr) continue;
        entry[key].dispose();
        const t = new T.DataTexture(arr, data.w, data.h, T.RGBAFormat, T.FloatType);
        t.wrapS = T.RepeatWrapping;
        t.wrapT = T.ClampToEdgeWrapping;
        t.magFilter = T.LinearFilter;
        t.minFilter = T.LinearFilter;
        t.needsUpdate = true;
        entry[key] = t;
      }
      if (data.cloud) {
        const now = performance.now(),
          first = !entry.model || data.model.timeS < entry.simCur;
        if (first && entry.model) {
          for (const f of entry.cloudFrames)
            if (f) {
              f.mass.dispose();
              f.flow.dispose();
              f.column.dispose();
            }
          entry.cloudFrames = [null, null];
          entry.clockAt = null;
        }
        entry.volIdx ^= 1;
        entry.cloudFrames[entry.volIdx] = uploadCloudFrame(T, data, entry.cloudFrames[entry.volIdx]);
        if (data.atm && data.cvx) {
          if (first || !entry.atm[0]) {
            putF('atm', 0, data.atm, data);
            putF('atm', 1, data.atm.slice(), data);
            putF('cvx', 0, data.cvx, data);
            putF('cvx', 1, data.cvx.slice(), data);
          } else {
            putF('atm', entry.volIdx, data.atm, data);
            putF('cvx', entry.volIdx, data.cvx, data);
          }
        }
        if (first && !entry.terrReq) {
          entry.terrReq = true;
          entry.command('gterrain', { nx: 1024, ny: 512 });
        }
        put3('wind3', null, data.wind, data);
        if (data.dbg3) put3('dbg3', null, data.dbg3, data);
        entry.interval = first ? 1000 : C.clamp(now - entry.tArrive, 150, 4000);
        entry.tArrive = now;
        entry.simPrev = first ? data.model.timeS : entry.simCur;
        entry.simCur = data.model.timeS;
        entry.model = data.model;
      }
      entry.data = {
        w: data.w,
        h: data.h,
        map: data.map,
        upper: data.upper,
        climate: data.climate,
        diagnostics: data.diagnostics,
        mid: data.mid,
        phys: data.phys,
        phys2: data.phys2,
        dyn: data.dyn,
        dyn2: data.dyn2,
        surf: data.surf || (entry.data && entry.data.surf),
        centres: data.centres || [],
        model: data.model,
      };
      entry.stats = data.stats;
      entry.revision++;
      if (entry.worker && !data.stats.live && entry.environment) {
        entry.worker.terminate();
        entry.worker = null;
      }
    };
    try {
      const sources = [
        'root.PlanetSim3Math=',
        'root.PlanetEnvironment=',
        'root.PlanetRegionField=',
        'root.PlanetSim3Core=',
        'root.WetterSim1Core=',
      ].map((m) => {
        const sc = Array.from(document.scripts).find((s) => s.textContent.includes(m));
        return sc ? sc.textContent : '';
      });
      const bundle = sources.join('\n');
      // physics thread: one latitude band of the column physics
      const physBoot = `
let B=null;self.onmessage=({data})=>{try{if(data.cmd==='hgt'){if(!self.PL)self.PL=PlanetSim3Core.createPlanet(data.p);const d=data.dirs,n=d.length/3,h=new Float32Array(n);for(let i=0;i<n;i++){try{h[i]=self.PL.height([d[i*3],d[i*3+1],d[i*3+2]])}catch(e){h[i]=0}}self.postMessage({hgt:h},[h.buffer]);return}
 if(data.cmd==='init'){const st=WetterSim1Core.state(data.p),S=WetterSim1Core.wxStatic(st,data.p,data.env);B=WetterSim1Core.wxBand(S,data.sf,data.y0,data.y1);return}
 const r=B.run(data),tr=[r.dth.buffer,r.qt.buffer,r.Q.buffer,r.convS.buffer,r.colBase.buffer,r.colTop.buffer,r.prec.buffer,r.Tsurf.buffer];
 if(r.snap){for(const k of ['vol','wind','map','upper','mid','climate','diagnostics','phys','phys2','atm','cvx'])tr.push(r.snap[k].buffer);if(r.snap.dbg)tr.push(r.snap.dbg.buffer)}self.postMessage(r,tr)}catch(e){self.postMessage({error:String(e&&e.stack||e)})}};`;
      // master thread: dynamical core, coupling, time control, snapshots
      const masterBoot = `
let M=null,P=null,O={},scale=${+timeScale || 0},clock=0,last=0,spinLeft=0,running=false,pool=null,rate=0,rateT=0,rateS=0,dbg3=false,surfSent=false,clkT=0;
const postClock=()=>{self.postMessage({clock:{t:clock,scale,model:M?M.time:0}});clkT=performance.now()};
const KEYS=['map','upper','climate','diagnostics','mid','phys','phys2','dyn','dyn2','vol','wind','atm','cvx'];
const packCloudSnapshot=${packCloudSnapshot.toString()};
const send=s=>{if(!s)return;const tr=[];
 if(s.vol&&s.wind&&s.model){s.cloud=packCloudSnapshot(s);delete s.vol;tr.push(s.cloud.mass.buffer,s.cloud.flow.buffer,s.cloud.column.buffer)}for(const k of KEYS)if(s[k])tr.push(s[k].buffer);if(s.dbg3)tr.push(s.dbg3.buffer);s.stats.simRate=rate;s.stats.threads=pool?pool.n:1;s.stats.params=M.params;
 if(!surfSent){s.surf=M.surfTex.slice();tr.push(s.surf.buffer);surfSent=true}self.postMessage(s,tr)};
function makePool(n){try{if(typeof Worker==='undefined'||n<2)return null;const url=URL.createObjectURL(new Blob([self.__SRC+physBoot],{type:'text/javascript'}));const ws=[],pend=[],ready=[],tp=[];
  for(let b=0;b<n;b++){const w=new Worker(url);ws.push(w);pend.push(null);ready.push(false);w.onmessage=({data})=>{if(data.hgt){const t=tp[b];tp[b]=null;t&&t(data.hgt);return}const r=pend[b];pend[b]=null;if(data.error){self.postMessage({error:'Physik-Thread: '+data.error});return}r&&r(data)}}URL.revokeObjectURL(url);
  const exec=(bi,msg)=>new Promise(res=>{const w=ws[bi];if(!ready[bi]){ready[bi]=true;const b=M.bands[bi];w.postMessage({cmd:'init',p:P,env:M.envLite,sf:M.bandSF(b),y0:b.y0,y1:b.y1})}
   pend[bi]=res;const tr=[];for(const k of ['ps','thD','u','v','kd','w500','dth','qt','wF'])if(msg[k])tr.push(msg[k].buffer);w.postMessage(msg,tr)});
  exec.n=n;exec.terminate=()=>ws.forEach(w=>w.terminate());
  exec.heights=dirs=>{const m=dirs.length/3,k=ws.length,parts=[];for(let b=0;b<k;b++){const a0=Math.floor(b*m/k),a1=Math.floor((b+1)*m/k),sub=dirs.slice(a0*3,a1*3);parts.push(new Promise(res=>{tp[b]=res;ws[b].postMessage({cmd:'hgt',p:P,dirs:sub},[sub.buffer])}))}return Promise.all(parts).then(hs=>{const o=new Float32Array(m);let q=0;for(const h of hs){o.set(h,q);q+=h.length}return o})};return exec}catch(e){return null}}
// ---- Environment for the biomes, computed once per planet in its own background thread (no influence on the live weather):
// a separate coarse WetterSim run (64 columns), averaged over 8 days after 2 warm-up days -> climatology (temperature mean/min/max,
// precipitation, snow and frost share, low-level wind, cloud); then drainage on a 1024x512 terrain grid with runoff =
// precipitation - evaporation demand. Biomes are fixed after this one hand-over.
function climMain(){
self.onmessage=async({data})=>{try{const P=data.p,CL={warm:1,days:6,every:6},st=WetterSim1Core.state(P),Tf=st.kind==='methane'?90.7:273.15;
 const M2=WetterSim1Core.build(P,{model:true,cols:64,bands:1,spinupDays:4,quality:'eco'});if(!M2||!M2.live){self.postMessage({none:1});return}self.postMessage({climLog:'modell bereit'});
 let CA=null,n=0;
 while(M2.time<(CL.warm+CL.days)*86400){n++;const fin=n%CL.every===0,s=await M2.step(fin);if(!fin||!s||M2.time<=CL.warm*86400)continue;const N=s.w*s.h;
  if(!CA)CA={w:s.w,h:s.h,n:0,T:new Float64Array(N),Tn:new Float64Array(N).fill(1e9),Tx:new Float64Array(N).fill(-1e9),Pr:new Float64Array(N),Sn:new Float64Array(N),Fr:new Float64Array(N),U:new Float64Array(N),V:new Float64Array(N),Cl:new Float64Array(N),Zs:new Float64Array(N)};
  for(let i=0;i<N;i++){const T=s.phys2[i*4],p=Math.max(0,s.phys[i*4])*24;CA.T[i]+=T;CA.Tn[i]=Math.min(CA.Tn[i],T);CA.Tx[i]=Math.max(CA.Tx[i],T);CA.Pr[i]+=p;if(T<Tf){CA.Sn[i]+=p;CA.Fr[i]+=1}
   CA.U[i]+=s.climate[i*4+2]*25;CA.V[i]+=s.climate[i*4+3]*25;CA.Cl[i]+=s.map[i*4+3];CA.Zs[i]=s.diagnostics[i*4]}CA.n++}
 if(!CA){self.postMessage({none:1});return}self.postMessage({climLog:'klima gemittelt n='+CA.n});
 const w=CA.w,h=CA.h,N=w*h,k=Math.max(1,CA.n),a=new Float32Array(N*4),b=new Float32Array(N*4),c=new Float32Array(N*4);
 for(let i=0;i<N;i++){a[i*4]=CA.T[i]/k;a[i*4+1]=CA.Tn[i];a[i*4+2]=CA.Tx[i];a[i*4+3]=CA.Pr[i]/k;b[i*4]=CA.Pr[i]>1e-6?CA.Sn[i]/CA.Pr[i]:(a[i*4]<Tf?1:0);b[i*4+1]=CA.Fr[i]/k;b[i*4+2]=CA.U[i]/k;b[i*4+3]=CA.V[i]/k;c[i*4]=CA.Cl[i]/k;c[i*4+1]=CA.Zs[i]}
 const clim={a:{w,h,data:a},b:{w,h,data:b},c:{w,h,data:c},samples:CA.n,days:CL.days,Tf};
 // terrain heights on the hydrology grid
 const nx=1024,ny=512,PL=PlanetSim3Core.createPlanet(P),wet=(P.liquid==='water'||P.liquid==='methane')&&(+P.volatileDepthM||0)>0,sea=wet?(+PL.profile.seaLevelM||0):-Infinity,hh=new Float32Array(nx*ny),run=new Float32Array(nx*ny),q=[0,0,0,0],E=PlanetEnvironment,liq=P.liquid==='methane'?.35:1;
 for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){const la=((j+.5)/ny-.5)*Math.PI,lo=((i+.5)/nx-.5)*2*Math.PI,d=[Math.cos(la)*Math.cos(lo),Math.sin(la),Math.cos(la)*Math.sin(lo)];
  try{hh[j*nx+i]=PL.height(d)}catch(e){hh[j*nx+i]=0}E.at(clim.a,d,q);run[j*nx+i]=Math.max(0,q[3]-Math.max(.03,(q[0]-Tf+4)*.15*liq))+.02}
 self.postMessage({climLog:'hoehen fertig'});const hydro=E.hydrology(hh,nx,ny,sea,run,P.radiusM);
 self.postMessage({environment:{version:'PlanetEnvironment 1.0',seed:P.seed,clim,hydro}},[a.buffer,b.buffer,c.buffer,hydro.data.buffer])}catch(e){self.postMessage({error:String(e&&e.stack||e)})}};}
const climBoot=';('+climMain.toString()+')();';
let climW=null,envStarted=false;
function climStart(){if(envStarted||!P||!M||!self.__SRC)return;envStarted=true;
 try{const url=URL.createObjectURL(new Blob([self.__SRC+climBoot],{type:'text/javascript'}));climW=new Worker(url);URL.revokeObjectURL(url);
  climW.onmessage=({data})=>{if(data.climLog){self.postMessage({climLog:data.climLog});return}if(data.none)self.postMessage({climLog:'kein Klima (Modell nicht lauffaehig)'});if(data.environment){const e=data.environment;self.postMessage({environment:e},[e.clim.a.data.buffer,e.clim.b.data.buffer,e.clim.c.data.buffer,e.hydro.data.buffer])}
   else if(data.error)self.postMessage({error:'Klimatologie: '+data.error});climW.terminate();climW=null};
  self.postMessage({climLog:'start'});climW.postMessage({p:P})}catch(e){self.postMessage({error:'Klimatologie: '+String(e&&e.message||e)})}}
function build(){if(pool&&pool.terminate)pool.terminate();const hc=(self.navigator&&navigator.hardwareConcurrency)||4,n=Math.max(1,Math.min(6,Math.floor(hc/2)-1));
 pool=makePool(n);M=WetterSim1Core.build(P,{model:true,quality:O.quality,bands:pool?pool.n:1,exec:pool||undefined,params:O.params});surfSent=false;if(M&&M.live&&M.setDbg3)M.setDbg3(dbg3);return M}
async function loop(){if(!M||running)return;running=true;try{const t0=performance.now();
  if(spinLeft>0){const n=Math.min(spinLeft,4);for(let s=0;s<n;s++){spinLeft--;const sn=await M.step(spinLeft===0);if(sn)send(sn)}last=performance.now();clock=M.time;postClock()}
  else{// the display clock runs with the chosen speed (real time included); the model stays one step ahead of it, so the viewer can
   // interpolate continuously between the two states that bracket the clock
   const c0=clock;clock+=(t0-last)/1000*scale;last=t0;
   while(M.time<clock+M.dt){const fin=M.time>=clock||performance.now()-t0>300;const sn=await M.step(fin);if(fin){send(sn);break}}
   if(clock>M.time)clock=M.time;const now=performance.now();rateS+=clock-c0;if(now-rateT>2000){rate=rateS/((now-rateT)/1000);rateS=0;rateT=now}
   if(now-clkT>250)postClock()}
  if(spinLeft<=0)climStart();
 }catch(e){self.postMessage({error:String(e&&e.stack||e)})}running=false;setTimeout(loop,spinLeft>0?0:60)}
self.onmessage=async({data})=>{try{if(data&&data.cmd){const c=data.cmd;
  if(c==='scale'){
   const now=performance.now();
   if(M&&spinLeft===0){clock=Math.min(M.time,clock+(now-last)*.001*scale);last=now}
   scale=+data.value||0;postClock();return
  }if(c==='quality'){O.quality=data.value;if(P){build();spinLeft=12}return}
  if(c==='params'){O.params=data.value||{};if(M&&M.setParams){M.setParams(O.params);if(scale===0&&!running){running=true;const sn=await M.step(true);running=false;send(sn)}}return}
  if(c==='dbg3'){dbg3=!!data.value;if(M&&M.setDbg3)M.setDbg3(dbg3);return}
  if(!M)return;
  if(c==='advance'){while(running)await new Promise(r=>setTimeout(r,20));running=true;const n=Math.min(2000,Math.max(1,Math.round((+data.seconds||3600)/M.dt)));for(let s=0;s<n;s++){const sn=await M.step(s===n-1||s%24===23);if(sn)send(sn)}clock=M.time;postClock();running=false;return}
  if(c==='reset'){while(running)await new Promise(r=>setTimeout(r,20));build();spinLeft=12;return}
  if(c==='gterrain'||c==='rterrain'){if(!self.__PL0){try{self.__PL0=PlanetSim3Core.createPlanet(P)}catch(e){self.__PL0=null}}const PL=self.__PL0,wet=(P.liquid==='water'||P.liquid==='methane')&&(+P.volatileDepthM||0)>0,sea=PL&&wet?(+PL.profile.seaLevelM||0):-1e9;
   const nx=data.nx,ny=data.ny,dirs=new Float32Array(nx*ny*3),R=P.radiusM;
   for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){const o=(j*nx+i)*3;if(c==='gterrain'){const la=((j+.5)/ny-.5)*Math.PI,lo=((i+.5)/nx-.5)*2*Math.PI;dirs[o]=Math.cos(la)*Math.cos(lo);dirs[o+1]=Math.sin(la);dirs[o+2]=Math.cos(la)*Math.sin(lo)}
    else{const x=(i-nx/2+.5)*data.dx/R,y=(j-ny/2+.5)*data.dx/R,d=[data.c[0]+x*data.e[0]+y*data.nv[0],data.c[1]+x*data.e[1]+y*data.nv[1],data.c[2]+x*data.e[2]+y*data.nv[2]],l=Math.hypot(...d);dirs[o]=d[0]/l;dirs[o+1]=d[1]/l;dirs[o+2]=d[2]/l}}
   let h;if(pool&&pool.heights)h=await pool.heights(dirs);else{h=new Float32Array(nx*ny);for(let i=0;i<nx*ny;i++){try{h[i]=PL?PL.height([dirs[i*3],dirs[i*3+1],dirs[i*3+2]]):0}catch(e){h[i]=0}}}
   if(c==='gterrain')self.__H={h:h.slice(),nx,ny,sea};self.postMessage({terrain:{h,sea,nx,ny,kind:c,req:data.req}},[h.buffer]);return}
  if(c==='column'){if(M.column)self.postMessage({column:M.column(+data.la,+data.lo),req:data.req});return}
  if(c==='snap'){if(!running){running=true;send(await M.step(true));running=false}return}
  return}
 P=data.p;O=data.opts||{};self.__SRC=data.src;const r=build();if(!r||!r.live){self.postMessage({error:'Kein Wettermodell'});return}
 spinLeft=12;last=performance.now();rateT=last;clock=M.time;climStart();loop()}catch(e){self.postMessage({error:String(e&&e.stack||e)})}};`;
      const code = bundle + '\nconst physBoot=' + JSON.stringify(physBoot) + ';\n' + masterBoot;
      const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
      try {
        entry.worker = new Worker(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      entry.worker.onmessage = ({ data }) => {
        if (data.climLog) {
          const m = 'Klimatologie: ' + data.climLog + ' @' + Math.round(performance.now() / 1000) + 's';
          (globalThis.__climLog = globalThis.__climLog || []).push(m);
          console.info(m);
          return;
        }
        if (data.environment) {
          (globalThis.__climLog = globalThis.__climLog || []).push(
            'environment @' + Math.round(performance.now() / 1000) + 's',
          );
          entry.environment = data.environment;
          if (entry.worker && entry.stats && entry.stats.live === false && entry.data) {
            entry.worker.terminate();
            entry.worker = null;
          }
          return;
        }
        if (data.terrain) {
          entry.onTerrain && entry.onTerrain(data.terrain);
          return;
        }
        if (data.column) {
          entry.onColumn && entry.onColumn(data.column, data.req);
          return;
        }
        if (data.clock) {
          if (data.clock.scale !== entry.clockScale) return;
          entry.clock = data.clock.t;
          entry.clockAt = performance.now();
          entry.clockScale = data.clock.scale;
          return;
        }
        if (data.chunk) {
          entry.chunkPending = false;
          return;
        }
        if (data.error) {
          entry.stats = {
            ...(entry.stats || {}),
            version: '5.0',
            state: entry.model ? entry.stats.state : 'error',
            error: data.error,
          };
          console.warn('WetterSim5', data.error);
          if (!entry.model) {
            entry.worker.terminate();
            entry.worker = null;
          }
        } else apply(data);
      };
      entry.worker.onerror = (e) => {
        entry.stats = { version: '5.0', state: 'error', error: e.message };
        entry.worker.terminate();
        entry.worker = null;
      };
      entry.worker.postMessage({ p, src: bundle, opts: { quality: entry.quality, params: entry.params } });
    } catch (e) {
      entry.stats = { version: '5.0', state: 'error', error: e.message };
    }
    entry.setScale = (v) => {
      entry.clock = entry.dispT();
      entry.clockAt = performance.now();
      entry.clockScale = v;
      if (entry.worker) entry.worker.postMessage({ cmd: 'scale', value: v });
    };
    // display time: worker clock extrapolated with the current speed, never beyond the newest model state
    entry.dispT = () => {
      if (entry.clockAt == null) return entry.simCur;
      return Math.max(
        entry.simPrev,
        Math.min(entry.simCur, entry.clock + ((performance.now() - entry.clockAt) / 1000) * entry.clockScale),
      );
    };
    entry.blend = () =>
      entry.simCur > entry.simPrev
        ? C.clamp((entry.dispT() - entry.simPrev) / (entry.simCur - entry.simPrev), 0, 1)
        : 1;
    entry.command = (cmd, extra) => {
      if (entry.worker) entry.worker.postMessage({ cmd, ...(extra || {}) });
    };
    entry.setParams = (v) => {
      entry.params = v;
      entry.command('params', { value: v });
    };
    entry.setDbg3 = (v) => entry.command('dbg3', { value: v });
    return entry;
  }
  // Tileable 64³ noise: R perlin fbm, G inverted worley (puffs), B/A perlin octaves.
  function volumeData() {
    const size = 64,
      data = new Uint8Array(size * size * size * 4),
      rng = C.random(740193),
      gradients = [];
    for (let i = 0; i < 512; i++) gradients.push(C.normalize([rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1]));
    const hash = (x, y, z, n) => {
      x = ((x % n) + n) % n;
      y = ((y % n) + n) % n;
      z = ((z % n) + n) % n;
      return ((Math.imul(x, 1597334677) ^ Math.imul(y, 3812015801) ^ Math.imul(z, 958282651)) >>> 0) % 512;
    };
    function perlin(x, y, z, n) {
      const ix = Math.floor(x),
        iy = Math.floor(y),
        iz = Math.floor(z),
        r = [x - ix, y - iy, z - iz],
        f = r.map((v) => v * v * v * (v * (v * 6 - 15) + 10));
      let s = 0;
      for (let k = 0; k < 2; k++)
        for (let j = 0; j < 2; j++)
          for (let i = 0; i < 2; i++) {
            const g = gradients[hash(ix + i, iy + j, iz + k, n)];
            s +=
              (g[0] * (r[0] - i) + g[1] * (r[1] - j) + g[2] * (r[2] - k)) *
              (i ? f[0] : 1 - f[0]) *
              (j ? f[1] : 1 - f[1]) *
              (k ? f[2] : 1 - f[2]);
          }
      return s;
    }
    const sites = Array.from({ length: 6 * 6 * 6 }, () => [rng(), rng(), rng()]);
    for (let z = 0; z < size; z++)
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const X = x / size,
            Y = y / size,
            Z = z / size;
          let nearest = 9;
          const cx = Math.floor(X * 6),
            cy = Math.floor(Y * 6),
            cz = Math.floor(Z * 6);
          for (let dz = -1; dz <= 1; dz++)
            for (let dy = -1; dy <= 1; dy++)
              for (let dx = -1; dx <= 1; dx++) {
                const px = cx + dx,
                  py = cy + dy,
                  pz = cz + dz,
                  q = sites[(((pz % 6) + 6) % 6) * 36 + (((py % 6) + 6) % 6) * 6 + (((px % 6) + 6) % 6)];
                nearest = Math.min(
                  nearest,
                  (px + q[0] - X * 6) ** 2 + (py + q[1] - Y * 6) ** 2 + (pz + q[2] - Z * 6) ** 2,
                );
              }
          const p4 = perlin(X * 4, Y * 4, Z * 4, 4),
            p8 = perlin(X * 8, Y * 8, Z * 8, 8),
            p16 = perlin(X * 16, Y * 16, Z * 16, 16),
            i = ((z * size + y) * size + x) * 4;
          data[i] = Math.round(C.clamp(0.5 + p4 * 0.85 + p8 * 0.3 + p16 * 0.12, 0, 1) * 255);
          data[i + 1] = Math.round(C.clamp(1 - Math.sqrt(nearest) * 0.95, 0, 1) * 255);
          data[i + 2] = Math.round(C.clamp(0.5 + p8 * 0.9, 0, 1) * 255);
          data[i + 3] = Math.round(C.clamp(0.5 + p16 * 0.9, 0, 1) * 255);
        }
    return { size, data };
  }
  const FRAG = `
  precision highp float;precision highp sampler3D;varying vec2 vUv;
  layout(location=0) out highp vec4 outRadiance;layout(location=1) out highp vec4 outTransmission;
  uniform highp sampler2D uDepth,uAir;uniform float uBlend;uniform highp sampler3D uVolume;
  uniform mat4 uInvProjection,uCameraMatrix;uniform vec3 uCamera,uSun,uSeed,uBetaR,uAerosol,uAbsorb,uColLow,uColHigh;uniform vec2 uScale,uShell;uniform vec3 uGasAbs,uStar;uniform vec4 uO3;
  uniform float uRadius,uFar,uBetaM,uTop,uSunEv,uCloudOn,uSteps,uCloudSteps,uLightSteps;uniform vec2 uWSize;uniform vec2 uSunCos;
  const float PI=3.14159265359;float rayLimit;
  vec2 sphere(vec3 ro,vec3 rd,float r){float b=dot(ro,rd),impact=length(cross(ro,rd)),h=(r-impact)*(r+impact);if(h<0.0)return vec2(1.0,-1.0);h=sqrt(h);return vec2(-b-h,-b+h);}
  vec2 wuv(vec3 p){vec3 d=normalize(p);return vec2((dot(d.xz,d.xz)>1e-18?atan(d.z,d.x):0.0)/(2.0*PI)+.5,asin(clamp(d.y,-1.0,1.0))/PI+.5);}
  float hg(float mu,float g){float g2=g*g;return (1.0-g2)/(4.0*PI*pow(max(1e-4,1.0+g2-2.0*g*mu),1.5));}
  // planet shadow with a soft penumbra; no hard day/night step
  float sunVis(vec3 p){float r=length(p),mu=dot(p/r,uSun),hz=-sqrt(max(0.0,1.0-uRadius*uRadius/(r*r)));return smoothstep(hz-.02,hz+.02,mu);}
  // Chapman-type column for an exponential atmosphere: exact limits at zenith and horizon
  float chap(float h,float r,float mu,float H){mu=max(mu,-.25);return H*exp(-h/H)*2.0/(mu+sqrt(mu*mu+8.0*H/(PI*r)));}
  // ozone: thin stratospheric shell (centre uO3.a, width .4·uO3.a); column above h times the slant factor through that shell
  vec3 o3Col(float h,float r,float mu){float hc=uO3.a,w=hc*.4,above=1.0-smoothstep(hc-1.5*w,hc+1.5*w,h),rs=uRadius+max(h,hc),s=r/rs;float am=1.0/sqrt(max(.0025,1.0-s*s*(1.0-mu*mu)));return uO3.rgb*above*(mu<0.0&&h<hc?am*1.2:am);}
  vec3 o3Den(float h){float hc=uO3.a,w=hc*.4;return uO3.rgb*exp(-pow((h-hc)/w,2.0))/(w*1.7725);}
  vec3 atmTrans(vec3 p){float r=length(p),h=max(0.0,r-uRadius),mu=dot(p/r,uSun);return exp(-((uBetaR+uGasAbs)*chap(h,r,mu,uScale.x)+uAbsorb*uBetaM*chap(h,r,mu,uScale.y))-o3Col(h,r,mu));}
  // diffuse sky irradiance: light scattered out of the sun beam in the column above the point
  // diffuse irradiance below the column above p: two-stream transmission per channel minus the direct beam.
  // Single-scattering albedo w = scattering/extinction (Rayleigh, aerosol colour vs aerosol/gas absorption), asymmetry g from the aerosol share.
  // Conservative scattering (w=1) -> 1/(1+.75(1-g)tau); absorbing haze -> exp(-sqrt(3(1-w)(1-gw)) tau): tholin haze passes orange, dust passes tan.
  vec3 skyIrr(vec3 p){float r=length(p),h=max(0.0,r-uRadius),mu=dot(p/r,uSun);vec3 tR=uBetaR*uScale.x*exp(-h/uScale.x),tM=vec3(uBetaM*uScale.y*exp(-h/uScale.y));
    vec3 ts=tR+tM*uAerosol,te=tR+uGasAbs*uScale.x*exp(-h/uScale.x)+tM*uAbsorb+o3Col(h,r,1.0),w=clamp(ts/max(te,vec3(1e-6)),0.0,.9999),gg=tM*uAerosol*.7/max(ts,vec3(1e-6));
    float m0=max(.1,mu);vec3 k=sqrt(3.0*(1.0-w)*(1.0-gg*w)),Ttot=exp(-k*te/sqrt(m0))/(1.0+.75*(1.0-gg)*w*te/m0),Tdir=exp(-te/m0);
    return (uSunEv*uStar)*max(vec3(0.0),Ttot-Tdir)*m0*smoothstep(-.2,.3,mu)*sunVis(p);}
uniform float uCloudStepScale;
#ifdef CLOUD_LAB
  uniform float labOpacity,labFixture;
  uniform vec3 labCenter,labUp,labEast;
#endif
  void airProps(vec3 p,float phR,float phM,out vec3 ext,out vec3 src){
#ifdef CLOUD_LAB
    if(labOpacity>.5){ext=vec3(0.);src=vec3(0.);return;}
#endif
    float h=max(-1.0,length(p)-uRadius),rR=exp(-h/uScale.x),rM=exp(-h/uScale.y),edge=1.0-smoothstep(uTop*.8,uTop,h);rR*=edge;rM*=edge;
    vec4 air=texture(uAir,wuv(p));float dust=max(1.0,air.g),fog=0.0;
    ext=(uBetaR+uGasAbs)*rR+uAbsorb*uBetaM*rM*dust+vec3(fog)+o3Den(h)*edge;vec3 sun=atmTrans(p)*sunVis(p)*(uSunEv*uStar);
    src=(uBetaR*rR*phR+uAerosol*uBetaM*rM*dust*phM)*sun+vec3(fog)*sun*phM*.6;
    src+=(uBetaR*rR+uAerosol*uBetaM*rM*dust+vec3(fog))*skyIrr(p)*.3;}
  void stepMedium(vec3 ext,vec3 src,float ds,inout vec3 tr,inout vec3 li){vec3 at=exp(-ext*ds);li+=tr*src*(vec3(1.0)-at)/max(ext,vec3(1e-6));tr*=at;}
  void airSeg(vec3 rd,float a,float b,float phR,float phM,inout vec3 tr,inout vec3 li){
    b=min(b,rayLimit);if(b<=a)return;float N=uSteps;
    for(int i=0;i<48;i++){if(float(i)>=N||max(tr.r,max(tr.g,tr.b))<.002)break;float f0=float(i)/N,f1=float(i+1)/N;f0*=f0;f1*=f1;
      float t0=mix(a,b,f0),t1=mix(a,b,f1),t=(t0+t1)*.5;vec3 e,s;airProps(uCamera+rd*t,phR,phM,e,s);stepMedium(e,s,t1-t0,tr,li);}}
  {{src/weather/clouds.glsl}}

  vec3 eyeRay(vec2 uv){
    vec4 view=uInvProjection*vec4(uv*2.0-1.0,1.0,1.0);
    return normalize(view.xyz);
  }
  void traceAtmosphere(vec2 uvJ,out vec4 radiance,out vec4 transmission){
    vec3 vr=eyeRay(uvJ),rd=normalize(mat3(uCameraMatrix)*vr);
    float depth=texture(uDepth,uvJ).r;
    float terrain=depth<.999999?(exp2(depth*log2(uFar+1.0))-1.0)/max(.0001,-vr.z)/1000.0:1.e10;rayLimit=terrain;
    vec2 ground=sphere(uCamera,rd,uRadius);float farDepth=smoothstep(uRadius*.10,uRadius*.50,max(0.0,length(uCamera)-uRadius));
    if(ground.y>=ground.x&&ground.x>0.0)rayLimit=farDepth>=1.0?ground.x:min(mix(rayLimit,ground.x,farDepth),ground.x);else if(farDepth>=1.0)rayLimit=1.e10;
    vec2 air=sphere(uCamera,rd,uRadius+uTop);float begin=max(0.0,air.x),end=min(air.y,rayLimit);
    float muS=dot(rd,uSun),phR=.0596831*(1.0+muS*muS),phM=mix(hg(muS,.76),hg(muS,-.2),.15);
    vec3 tr=vec3(1.0),li=vec3(0.0);
    if(end>begin){
      float cur=begin;
      if(uCloudOn>.5&&uShell.y>uShell.x){float lb=uShell.x,lt=uShell.y;
        vec2 o=sphere(uCamera,rd,uRadius+lt),n=sphere(uCamera,rd,uRadius+lb);if(lt<=lb)o=vec2(1.0,-1.0);
        float o0=max(o.x,begin),o1=min(o.y,end);
        if(o.y>=o.x&&o1>o0){float a0=o0,a1=o1,b0=1.0,b1=0.0;
          if(n.y>=n.x&&n.y>0.0){a1=min(o1,max(o0,n.x));b0=max(o0,n.y);b1=o1;if(n.x<o0&&n.y>o0){a1=o0;}}
          airSeg(rd,cur,a0,phR,phM,tr,li);cloudSeg(rd,a0,a1,muS,phR,phM,tr,li);cur=max(cur,a1);
          if(b1>b0){airSeg(rd,cur,b0,phR,phM,tr,li);cloudSeg(rd,b0,b1,muS,phR,phM,tr,li);cur=max(cur,b1);}}}
      airSeg(rd,cur,end,phR,phM,tr,li);}
#ifdef CLOUD_LAB
    if(labOpacity>.5){radiance=vec4(1.-tr,depth);transmission=vec4(0.);return;}
#endif
    float gmod=1.0;vec3 gtint=vec3(1.0);
    // ground fog: thin layer attached to the surface, integrated analytically along the view ray
    if(depth<.999999||(ground.y>=ground.x&&ground.x>0.0)){float tg=rayLimit<1.e9?rayLimit:ground.x;vec3 pg=uCamera+rd*tg;float fogE=texture(uAir,wuv(pg)).r;
      if(fogE>.01){float camH=length(uCamera)-uRadius,muV=abs(dot(rd,normalize(pg))),path=camH<.3?min(tg,8.0):min(.3/max(.03,muV),12.0),ft=fogE*1.2*path;vec3 fl=atmTrans(pg)*sunVis(pg)*(uSunEv*uStar)*.18+skyIrr(pg)*.25;li+=tr*fl*(1.0-exp(-ft));tr*=exp(-ft);}}
    if(depth<.999999||(ground.y>=ground.x&&ground.x>0.0)){float tg=rayLimit<1.e9?rayLimit:ground.x;vec3 pg=uCamera+rd*tg;
      float muG=dot(normalize(pg),uSun);gtint=mix(vec3(1.0),atmTrans(pg)*uStar+skyIrr(pg)/max(.001,uSunEv)*.9,.92);gmod=groundShadow(pg)*mix(.03,1.0,smoothstep(-.14,.06,muG));}
    else li+=vec3(5.0,4.7,4.2)*smoothstep(uSunCos.x,uSunCos.y,muS)*tr*sunVis(uCamera);
    radiance=vec4(max(vec3(0.0),li),depth);transmission=vec4(tr*gtint,gmod);
  }
  void main(){
    vec3 rd=normalize(mat3(uCameraMatrix)*eyeRay(vUv));
    float cone=max(length(dFdx(rd)),length(dFdy(rd)));
    pixelCone=cone;
    vec2 pixel=vec2(dFdx(vUv.x),dFdy(vUv.y));
    vec2 shell=sphere(uCamera,rd,uRadius+uShell.y);
    float width=uCloudOn>.5 && shell.y>max(0.0,shell.x)?max(0.0,shell.x)*cone:0.0;
    float spread=smoothstep(.35,1.6,width);
    // Integrate actual neighbouring rays and average transmitted light. A
    // bigger projected pixel can cover more of the same cloud and clear sky.
    float depth=textureLod(uDepth,vUv,0.0).r;
    int count=spread==0.0||width>=45.0?1:(uCloudSteps>96.0?4:2);
    vec4 sumL=vec4(0.0),sumT=vec4(0.0);
    for(int i=0;i<4;i++){
      if(i>=count)break;
      vec2 offset=i<2?vec2(.32,.16):vec2(-.16,.32);
      if(i==1||i==3)offset=-offset;
      vec2 uv=vUv+offset*pixel*spread;
      if(count>1&&abs(textureLod(uDepth,uv,0.0).r-depth)>.001)uv=vUv;
      vec4 L,T;traceAtmosphere(uv,L,T);sumL+=L;sumT+=T;
    }
    outRadiance=vec4(sumL.rgb/float(count),depth);outTransmission=sumT/float(count);
  }`;
  function createView(T, renderer, lab = null) {
    let selectedCloudStyle = null,
      refinedEdges = false;
    const is3D = renderer.capabilities.isWebGL2;
    const target = new T.WebGLRenderTarget(1, 1, {
      type: renderer.extensions.has('EXT_color_buffer_float') ? T.HalfFloatType : T.UnsignedByteType,
      depthBuffer: true,
    });
    target.texture.colorSpace = T.LinearSRGBColorSpace;
    target.depthTexture = new T.DepthTexture(1, 1, T.UnsignedIntType);
    let volume = null;
    if (is3D) {
      const vd = volumeData();
      // Calibrated ranks define the material in planet coordinates. The final
      // atmospheric pass filters radiance and transmission across a screen pixel.
      const d = vd.data,
        hist = Array.from({ length: 4 }, () => new Uint32Array(256));
      for (let i = 0; i < d.length; i += 4) {
        const perlin = d[i],
          cell = d[i + 1],
          fine = d[i + 2],
          ridge = d[i + 3];
        d[i + 2] = Math.round(0.63 * cell + 0.27 * perlin + 0.1 * fine);
        d[i + 3] = Math.round(0.54 * perlin + 0.31 * (255 - Math.abs(2 * fine - 255)) + 0.15 * ridge);
        for (let j = 0; j < 4; j++) hist[j][d[i + j]]++;
      }
      const ranks = hist.map((h) => {
        let sum = 0;
        return Uint8Array.from(h, (n) => {
          const q = (sum + n * 0.5) / (d.length / 4);
          sum += n;
          return Math.round(255 * q);
        });
      });
      for (let i = 0; i < d.length; i++) d[i] = ranks[i % 4][d[i]];
      volume = new T.Data3DTexture(vd.data, vd.size, vd.size, vd.size);
      volume.format = T.RGBAFormat;
      volume.wrapS = volume.wrapT = volume.wrapR = T.RepeatWrapping;
      volume.minFilter = volume.magFilter = T.LinearFilter;
      volume.generateMipmaps = false;
      volume.needsUpdate = true;
    }
    let timeScale = 1;
    const camera = new T.Camera(),
      geometry = new T.PlaneGeometry(2, 2),
      size = new T.Vector2();
    let current = null,
      weather = null,
      a = null;
    const weatherCache = new Map();
    const stats = {
      version: '3.0',
      enabled: false,
      kind: '',
      cloudKind: '',
      lod: 'world-space density and pixel-ray integration',
      culling: 'weather-shell+terrain-depth+opaque-ray',
      steps: 0,
      width: 0,
      height: 0,
    };
    const uniforms = {
      uScene: { value: target.texture },
      uDepth: { value: target.depthTexture },
      uAir: { value: null },
      uMass0: { value: null },
      uMass1: { value: null },
      uFlow0: { value: null },
      uFlow1: { value: null },
      uColumn0: { value: null },
      uColumn1: { value: null },
      uUseTerr: { value: 0 },
      uTerr: { value: null },
      uModel: { value: new T.Vector4() },
      uCond: { value: new T.Vector4() },
      uBlend: { value: 1 },
      uWindInv: { value: 1 },
      uBodyClock: { value: new T.Vector4() },
      uBankClock: { value: new T.Vector4() },
      uVolume: { value: volume },
      uCamera: { value: new T.Vector3() },
      uInvProjection: { value: new T.Matrix4() },
      uCameraMatrix: { value: new T.Matrix4() },
      uSun: { value: new T.Vector3() },
      uSeed: { value: new T.Vector3() },
      uRadius: { value: 1 },
      uFar: { value: 1 },
      uScale: { value: new T.Vector2(8, 1) },
      uBetaR: { value: new T.Vector3() },
      uBetaM: { value: 0 },
      uAerosol: { value: new T.Vector3(1, 1, 1) },
      uAbsorb: { value: new T.Vector3(1, 1, 1) },
      uColLow: { value: new T.Vector3(1, 1, 1) },
      uColHigh: { value: new T.Vector3(1, 1, 1) },
      uTop: { value: 80 },
      uShell: { value: new T.Vector2(0, 0) },
      uSunEv: { value: 2.7 },
      uGasAbs: { value: new T.Vector3() },
      uStar: { value: new T.Vector3(1, 1, 1) },
      uO3: { value: new T.Vector4(0, 0, 0, 25) },
      uCloudOn: { value: 0 },
      uSteps: { value: 16 },
      uCloudSteps: { value: 96 },
      uLightSteps: { value: 3 },
      uSunCos: { value: new T.Vector2(0.99997, 0.99999) },
      uWSize: { value: new T.Vector2(384, 192) },
    };
    const mkT = (n, f) => {
      const t = new T.WebGLMultipleRenderTargets(1, 1, n, {
        type: T.HalfFloatType,
        depthBuffer: false,
        magFilter: f,
        minFilter: f,
      });
      t.texture.forEach((v) => (v.colorSpace = T.LinearSRGBColorSpace));
      return t;
    };
    const targets = is3D ? mkT(2, T.NearestFilter) : null,
      resolved = is3D ? mkT(2, T.LinearFilter) : null;
    // cloud plan step 3: the march resolution follows the measured GPU time of the march pass (timer query, when the browser offers it).
    // Range: the quality's own factor (2, or 3 for eco / far views) up to 3; steps of 0.25 with a dwell time, so there is no hunting.
    const dyn = { s: 2, base: 2, ms: null, pend: [], last: 0, bad: 0, good: 0, sinceChange: 0 };
    const dynGL = renderer.getContext(),
      dynExt = dynGL.getExtension('EXT_disjoint_timer_query_webgl2');
    function dynBegin() {
      if (!dynExt || window.__cloudDynOff || dyn.pend.length > 3) return null;
      const q = dynGL.createQuery();
      dynGL.beginQuery(dynExt.TIME_ELAPSED_EXT, q);
      return q;
    }
    function dynEnd(q) {
      if (q) {
        dynGL.endQuery(dynExt.TIME_ELAPSED_EXT);
        dyn.pend.push(q);
      }
    }
    function dynTick(base, quality) {
      if (dyn.base !== base) {
        dyn.base = base;
        dyn.s = base;
        dyn.bad = dyn.good = 0;
        dyn.ms = null;
        dyn.resets = (dyn.resets || 0) + 1;
      }
      for (let i = dyn.pend.length - 1; i >= 0; i--) {
        const q = dyn.pend[i];
        if (dynGL.getQueryParameter(q, dynGL.QUERY_RESULT_AVAILABLE)) {
          if (!dynGL.getParameter(dynExt.GPU_DISJOINT_EXT)) {
            const v = dynGL.getQueryParameter(q, dynGL.QUERY_RESULT) / 1e6;
            dyn.ms = dyn.ms == null ? v : dyn.ms * 0.9 + v * 0.1;
          }
          dynGL.deleteQuery(q);
          dyn.pend.splice(i, 1);
        }
      }
      if (dyn.ms == null || window.__cloudDynOff) return;
      const budget = quality === 'eco' ? 3.5 : quality === 'high' ? 9 : 6;
      dyn.sinceChange++;
      const pred = dyn.s > dyn.base ? dyn.ms * Math.pow(dyn.s / (dyn.s - 0.25), 2) : 1e9;
      if (dyn.ms > budget * 1.25) {
        dyn.bad++;
        dyn.good = 0;
      } else if (pred < budget) {
        dyn.good++;
        dyn.bad = 0;
      } else {
        dyn.bad = dyn.good = 0;
      }
      if (dyn.bad >= 30 && dyn.s < 3 && dyn.sinceChange > 120) {
        dyn.s = Math.min(3, dyn.s + 0.25);
        dyn.bad = 0;
        dyn.sinceChange = 0;
        dyn.ms = null;
      } else if (dyn.good >= 180 && dyn.s > dyn.base && dyn.sinceChange > 240) {
        dyn.s = Math.max(dyn.base, dyn.s - 0.25);
        dyn.good = 0;
        dyn.sinceChange = 0;
        dyn.ms = null;
      }
    }

    uniforms.uCloudStepScale = { value: 1 };
    uniforms.uCloudStyle = { value: 0 };
    if (lab) Object.assign(uniforms, lab.uniforms);
    const material = is3D
      ? new T.ShaderMaterial({
          defines: lab ? { CLOUD_LAB: 1 } : {},
          glslVersion: T.GLSL3,
          depthTest: false,
          depthWrite: false,
          uniforms,
          vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}',
          fragmentShader: FRAG,
        })
      : null;
    const scene = new T.Scene();
    if (material) {
      const q = new T.Mesh(geometry, material);
      q.frustumCulled = false;
      scene.add(q);
    }
    const resU = {
      uCurL: { value: null },
      uCurT: { value: null },
      uDepth: { value: target.depthTexture },
      uLowSize: { value: new T.Vector2(1, 1) },
    };
    const resMat = is3D
      ? new T.ShaderMaterial({
          glslVersion: T.GLSL3,
          depthTest: false,
          depthWrite: false,
          uniforms: resU,
          vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}',
          fragmentShader: `
    precision highp float;
    varying vec2 vUv;
    layout(location=0) out highp vec4 oL;
    layout(location=1) out highp vec4 oT;
    uniform highp sampler2D uCurL,uCurT,uDepth;
    uniform vec2 uLowSize;
    void main(){
     float depth=texture(uDepth,vUv).r;
     vec2 g=vUv*uLowSize-.5,f=fract(g);
     ivec2 base=ivec2(floor(g)),last=ivec2(uLowSize)-1;
     vec3 light=vec3(0.0);
     vec4 transmission=vec4(0.0);
     float total=0.0;
     for(int y=0;y<2;y++)for(int x=0;x<2;x++){
      ivec2 q=clamp(base+ivec2(x,y),ivec2(0),last);
      vec4 L=texelFetch(uCurL,q,0),T=texelFetch(uCurT,q,0);
      float depthWeight=max(.001,exp(-abs(L.a-depth)*800.0));
      float weight=(x==0?1.0-f.x:f.x)*(y==0?1.0-f.y:f.y)*depthWeight;
      light+=L.rgb*weight;
      transmission+=T*weight;
      total+=weight;
     }
     oL=vec4(light/total,depth);
     oT=transmission/total;
    }`,
        })
      : null;
    const resScene = new T.Scene();
    if (resMat) {
      const q = new T.Mesh(geometry, resMat);
      q.frustumCulled = false;
      resScene.add(q);
    }
    const terr0 = new T.DataTexture(new Float32Array([0]), 1, 1, T.RedFormat, T.FloatType);
    terr0.needsUpdate = true;
    // ---- Weather Inspector debug layers: one CPU-built data texture for the selected layer, drawn over the planet in the
    // composite pass (colour scale, isobars/contours, wind arrows, pressure-centre letters). Uses only the model's own fields.
    const DBG = {
      layer: null,
      level: 0.35,
      compare: false,
      A: null,
      hideClouds: false,
      rev: -1,
      key: '',
      info: null,
    };
    const dbgTex = new T.DataTexture(new Float32Array(4), 1, 1, T.RGBAFormat, T.FloatType);
    dbgTex.needsUpdate = true;
    const LAYERS = {
      wind: { name: 'Wind', unit: 'm/s', mode: 3, lo: 0, hi: 60, level: true },
      jet: { name: 'Jetstream (Höhenwind)', unit: 'm/s', mode: 1, lo: 0, hi: 80, cmap: 0 },
      slp: { name: 'Bodendruck (Meeresniveau)', unit: 'hPa', mode: 1, cmap: 1, contour: 4, auto: true },
      t850: { name: 'Temperatur untere Troposphäre', unit: 'K', mode: 1, cmap: 1, auto: true },
      tsurf: { name: 'Oberflächentemperatur', unit: 'K', mode: 1, cmap: 1, auto: true },
      tlev: {
        name: 'Temperatur (Höhe wählbar)',
        unit: 'K',
        mode: 1,
        cmap: 1,
        auto: true,
        level: true,
        vol: true,
      },
      rh: {
        name: 'Relative Feuchte (Höhe wählbar)',
        unit: '%',
        mode: 1,
        lo: 0,
        hi: 110,
        cmap: 2,
        level: true,
        vol: true,
      },
      w500: { name: 'Vertikalbewegung mittlere Troposphäre', unit: 'cm/s', mode: 1, lo: -8, hi: 8, cmap: 3 },
      wlev: {
        name: 'Vertikalbewegung (Höhe wählbar)',
        unit: 'cm/s',
        mode: 1,
        lo: -10,
        hi: 10,
        cmap: 3,
        level: true,
        vol: true,
      },
      cloudLMH: { name: 'Wolkenbedeckung tief/mittel/hoch (R/G/B)', unit: '', mode: 4 },
      ctype: { name: 'Wolkentyp', unit: '', mode: 2 },
      ctop: { name: 'Wolkenobergrenze', unit: 'km', mode: 1, lo: 0, hi: 16, cmap: 0, auto: true },
      precip: { name: 'Niederschlag', unit: 'mm/h', mode: 1, lo: 0, hi: 8, cmap: 2, log: true },
      cape: { name: 'CAPE / Labilität', unit: 'J/kg', mode: 1, lo: 0, hi: 3000, cmap: 0 },
      pbl: { name: 'Grenzschichthöhe', unit: 'm', mode: 1, lo: 0, hi: 3000, cmap: 0 },
      inv: { name: 'Inversionsstärke (LTS-Anomalie)', unit: 'K', mode: 1, lo: -6, hi: 10, cmap: 3 },
      front: { name: 'Fronten (blau kalt, rot warm)', unit: '', mode: 5, lo: 0, hi: 3 },
      satr: {
        name: 'Sättigung Gesamtwasser qt/qs (Höhe wählbar)',
        unit: '%',
        mode: 1,
        lo: 40,
        hi: 120,
        cmap: 2,
        level: true,
        atm: 1,
      },
      convf: {
        name: 'Konvektiver Flächenanteil (Höhe wählbar)',
        unit: '%',
        mode: 1,
        lo: 0,
        hi: 40,
        cmap: 0,
        level: true,
        atm: 2,
      },
      z0: { name: 'Rauigkeit (Regionen)', unit: 'm', mode: 1, lo: -4, hi: 0.6, cmap: 0, log10: true },
      albedo: { name: 'Albedo', unit: '', mode: 1, lo: 0, hi: 0.8, cmap: 0 },
      soil: { name: 'Bodenfeuchte', unit: '', mode: 1, lo: 0, hi: 1, cmap: 2 },
      aerosol: { name: 'Aerosolquellen', unit: '', mode: 1, lo: 0, hi: 1, cmap: 0 },
      magB: {
        name: 'Magnetfeld Betrag |B|',
        unit: 'µT',
        mode: 1,
        cmap: 0,
        auto: true,
        level: true,
        sci: true,
        mag: 'B',
      },
      magBr: {
        name: 'Radialfeld Bᵣ (rot = nach außen, blau = nach innen)',
        unit: 'µT',
        mode: 1,
        cmap: 1,
        auto: true,
        sym: true,
        level: true,
        sci: true,
        mag: 'Br',
      },
      magInc: {
        name: 'Inklination',
        unit: '°',
        mode: 1,
        cmap: 3,
        lo: -90,
        hi: 90,
        level: true,
        sci: true,
        mag: 'inc',
      },
      magDec: {
        name: 'Deklination',
        unit: '°',
        mode: 1,
        cmap: 3,
        lo: -90,
        hi: 90,
        level: true,
        sci: true,
        mag: 'dec',
      },
      magH: {
        name: 'Horizontalfeld (Pfeile = Kompassnadel)',
        unit: 'µT',
        mode: 3,
        auto: true,
        level: true,
        sci: true,
        mag: 'H',
      },
      magCrust: {
        name: 'Krustenfeld (Remanenz)',
        unit: 'nT',
        mode: 1,
        cmap: 0,
        auto: true,
        level: true,
        sci: true,
        mag: 'crust',
      },
    };
    // ---- planetary magnetic field (PlanetMagnetism): model derived from the profile, layers in the weather overlay ----
    const magCache = { p: null, m: null };
    function magAdapter(p) {
      const sc = p.__scientific || {},
        der = sc.derived || {},
        ba = sc.bodyAuthority || {},
        fs = sc.formationState || {},
        R = p.radiusM;
      return {
        seed: p.seed,
        kind: 'rocky',
        radiusM: R,
        massKg:
          p.massKg || der.massKg || ba.massKg || (4 / 3) * Math.PI * R * R * R * (p.densityKgM3 || 5000),
        metalFraction: p.metalFraction,
        differentiation: p.differentiation,
        bodyAgeMa: p.bodyAgeMa,
        rotationPeriodS: p.rotationPeriodS,
        heatFluxWm2: p.heatFluxWm2,
        windPressure1AU: (() => {
          try {
            const st = (p.__scientific || {}).star || {};
            if (typeof StarPhysics === 'undefined' || !(st.massSun > 0)) return null;
            return StarPhysics.derive({
              massSun: st.massSun,
              ageGyr: (p.bodyAgeMa || 4500) / 1000,
              feh: 0,
              seed: p.seed,
            }).wind.pressureAt1AuPa;
          } catch (e) {
            return null;
          }
        })(),
        regime: p.regime,
        basaltFraction: p.basaltFraction,
        crustThicknessM: p.crustThicknessM,
        surfaceAgeMa: p.surfaceAgeMa,
        volatileFraction: p.volatileFraction,
        orbitAU: fs.orbitAU,
      };
    }
    function magModel(p) {
      if (!p) return null;
      if (magCache.p !== p) {
        magCache.p = p;
        magCache.m = PlanetMagnetism.derive(magAdapter(p));
      }
      return magCache.m;
    }
    function sciField(id) {
      const p = current,
        m = magModel(p);
      if (!m) return null;
      const L = LAYERS[id],
        W = 256,
        H = 128,
        out = new Float32Array(W * H * 4),
        R = p.radiusM,
        lvl = DBG.level,
        alt = lvl * lvl * 2 * R;
      let mm = m;
      if (L.mag === 'crust') {
        mm = Object.assign({}, m, {
          dipole: Object.assign({}, m.dipole, { momentAm2: 0 }),
          _src: null,
          _dip: null,
          _quad: null,
        });
      }
      const vals = new Float32Array(W * H * 4);
      let mx = 0;
      for (let j = 0; j < H; j++) {
        const lat = ((j + 0.5) / H - 0.5) * Math.PI;
        for (let i = 0; i < W; i++) {
          const lon = ((i + 0.5) / W - 0.5) * 2 * Math.PI,
            f = PlanetMagnetism.fieldAt(mm, lat, lon, alt, window.__magEpochKyr || 0),
            o = (j * W + i) * 4;
          vals[o] = f.total;
          vals[o + 1] = f.radial;
          vals[o + 2] = f.horizontal;
          vals[o + 3] = f.inclination;
          out[o + 1] = f.east;
          out[o + 2] = f.north;
          out[o + 3] = f.declination;
          if (f.total > mx) mx = f.total;
        }
      }
      const unitT = mx > 3e-6 || L.mag === 'inc' || L.mag === 'dec',
        k = unitT ? 1e6 : 1e9,
        unit = L.mag === 'inc' || L.mag === 'dec' ? '°' : unitT ? 'µT' : 'nT';
      for (let n = 0; n < W * H; n++) {
        const o = n * 4;
        let v = 0;
        if (L.mag === 'B' || L.mag === 'crust') v = vals[o] * k;
        else if (L.mag === 'Br') v = vals[o + 1] * k;
        else if (L.mag === 'inc') v = (vals[o + 3] * 180) / Math.PI;
        else if (L.mag === 'dec') v = (out[o + 3] * 180) / Math.PI;
        else if (L.mag === 'H') v = vals[o + 2] * k;
        const e = out[o + 1],
          no = out[o + 2];
        out[o] = v;
        out[o + 1] = L.mag === 'H' ? e * k : 0;
        out[o + 2] = L.mag === 'H' ? no * k : 0;
        out[o + 3] = 1;
      }
      return { out, W, H, unit };
    }
    let sciDark = null,
      sciOne = null;
    function sciComposite(world, viewCamera, p, position) {
      renderer.getDrawingBufferSize(size);
      if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);
      if (!sciDark) {
        sciDark = new T.DataTexture(new Float32Array([0, 0, 0, 0]), 1, 1, T.RGBAFormat, T.FloatType);
        sciDark.needsUpdate = true;
        sciOne = new T.DataTexture(new Float32Array([1, 1, 1, 1]), 1, 1, T.RGBAFormat, T.FloatType);
        sciOne.needsUpdate = true;
      }
      uniforms.uCamera.value.set(...position.map((v) => v / 1000));
      uniforms.uInvProjection.value.copy(viewCamera.projectionMatrixInverse);
      uniforms.uCameraMatrix.value.copy(viewCamera.matrixWorld);
      uniforms.uRadius.value = p.radiusM / 1000;
      compU.uLight.value = sciDark;
      compU.uTrans.value = sciOne;
      const old = renderer.getRenderTarget(),
        tone = renderer.toneMapping;
      try {
        renderer.setRenderTarget(target);
        renderer.toneMapping = T.NoToneMapping;
        renderer.render(world, viewCamera);
        renderer.setRenderTarget(old);
        renderer.toneMapping = tone;
        renderer.render(compScene, camera);
      } finally {
        renderer.setRenderTarget(old);
        renderer.toneMapping = tone;
      }
    }

    function dbgField(e, id) {
      if (LAYERS[id] && LAYERS[id].sci) return sciField(id);
      const d = e.data;
      if (!d) return null;
      const W = d.w,
        H = d.h,
        N = W * H,
        out = new Float32Array(N * 4),
        L = LAYERS[id],
        K = d.model ? d.model.K : 24;
      const ch = (arr, c) => {
        if (!arr) return false;
        for (let i = 0; i < N; i++) out[i * 4] = arr[i * 4 + c];
        return true;
      };
      const lev = Math.min(K - 1, Math.max(0, Math.round(DBG.level * (K - 1))));
      if (id === 'wind') {
        const wd = e.wind3 && e.wind3.image && e.wind3.image.data,
          ws = (d.model && d.model.windScale) || 2;
        if (!wd || wd.length < N * K * 4) return null;
        for (let i = 0; i < N; i++) {
          const o = (lev * N + i) * 4;
          out[i * 4 + 1] = (wd[o] - 128) / ws;
          out[i * 4 + 2] = (wd[o + 1] - 128) / ws;
          out[i * 4] = Math.hypot(out[i * 4 + 1], out[i * 4 + 2]);
        }
      } else if (L.atm) {
        const s = L.atm === 1 ? e.atm[e.volIdx] : e.cvx[e.volIdx],
          v = s && s.image && s.image.data;
        if (!v || v.length < N * K * 4) return null;
        const c = L.atm === 1 ? 1 : 2;
        for (let i = 0; i < N; i++) out[i * 4] = v[(lev * N + i) * 4 + c] * 100;
      } else if (L.vol) {
        const v = e.dbg3 && e.dbg3.image && e.dbg3.image.data;
        if (!v || v.length < N * K * 4) return null;
        const db = d.model.dbg;
        for (let i = 0; i < N; i++) {
          const o = (lev * N + i) * 4;
          out[i * 4] =
            id === 'tlev'
              ? db.T0 + (v[o] / 255) * db.Ts
              : id === 'rh'
                ? (v[o + 1] / 255) * 120
                : ((v[o + 2] - 128) / db.W) * 100;
        }
      } else if (id === 'jet') ch(d.dyn, 2);
      else if (id === 'slp') ch(d.dyn, 0);
      else if (id === 't850') ch(d.dyn, 1);
      else if (id === 'w500') ch(d.dyn, 3);
      else if (id === 'tsurf') ch(d.phys2, 0);
      else if (id === 'ctop') ch(d.phys2, 2);
      else if (id === 'precip') ch(d.phys, 0);
      else if (id === 'cape') ch(d.phys, 1);
      else if (id === 'pbl') ch(d.phys, 2);
      else if (id === 'inv') ch(d.phys, 3);
      else if (id === 'front') ch(d.dyn2, 0);
      else if (id === 'ctype') ch(d.diagnostics, 3);
      else if (id === 'cloudLMH') {
        for (let i = 0; i < N; i++) {
          out[i * 4] = d.mid[i * 4];
          out[i * 4 + 1] = d.mid[i * 4 + 1];
          out[i * 4 + 2] = d.mid[i * 4 + 2];
        }
      } else if (id === 'z0' || id === 'albedo' || id === 'soil' || id === 'aerosol') {
        if (!d.surf) return null;
        const c = { z0: 0, albedo: 1, soil: 2, aerosol: 3 }[id];
        for (let i = 0; i < N; i++)
          out[i * 4] = id === 'z0' ? Math.log10(Math.max(1e-5, d.surf[i * 4])) : d.surf[i * 4 + c];
      } else return null;
      if (L.log) for (let i = 0; i < N; i++) out[i * 4] = Math.log1p(Math.max(0, out[i * 4]));
      return { out, W, H };
    }
    function dbgUpdate(e) {
      const sci = !!(DBG.layer && LAYERS[DBG.layer] && LAYERS[DBG.layer].sci);
      if (!DBG.layer || (!sci && (!e || !e.data))) {
        compU.uDbgMode.value = 0;
        return;
      }
      const L = LAYERS[DBG.layer],
        key =
          DBG.layer +
          '|' +
          DBG.level +
          '|' +
          DBG.compare +
          '|' +
          (e ? e.revision : 0) +
          (sci ? '|' + (current ? current.seed : 0) + '|' + (window.__magEpochKyr || 0) : '');
      if (key === DBG.key) return;
      DBG.key = key;
      const f = dbgField(e, DBG.layer);
      if (!f) {
        compU.uDbgMode.value = 0;
        DBG.info = { layer: DBG.layer, name: L.name, missing: true };
        return;
      }
      let out = f.out;
      const N = f.W * f.H;
      if (DBG.compare && DBG.A && DBG.A.layer === DBG.layer && DBG.A.W === f.W) {
        const a = DBG.A.out,
          o2 = new Float32Array(out.length);
        for (let i = 0; i < out.length; i++) o2[i] = out[i] - a[i];
        out = o2;
      }
      // value range: fixed per layer, or robust percentiles for auto layers and differences
      let lo = L.lo != null ? L.lo : 0,
        hi = L.hi != null ? L.hi : L.mode === 2 ? 8 : 1;
      const vals = [];
      for (let i = 0; i < N; i += 7) vals.push(out[i * 4]);
      vals.sort((a, b) => a - b);
      const pc = (q) => vals[Math.min(vals.length - 1, Math.max(0, Math.floor(q * vals.length)))];
      if (L.auto || DBG.compare) {
        lo = pc(0.02);
        hi = pc(0.98);
        if (L.sym && !DBG.compare) {
          const mm = Math.max(Math.abs(lo), Math.abs(hi), 1e-9);
          lo = -mm;
          hi = mm;
        }
        if (DBG.compare) {
          const m = Math.max(Math.abs(lo), Math.abs(hi), 1e-6);
          lo = -m;
          hi = m;
        }
        if (hi - lo < 1e-6) hi = lo + 1;
      }
      if (L.log) {
        lo = Math.log1p(Math.max(0, lo));
        hi = Math.log1p(hi);
      }
      if (dbgTex.image.width !== f.W || dbgTex.image.height !== f.H) {
        dbgTex.dispose();
        dbgTex.image = { data: out, width: f.W, height: f.H };
      } else dbgTex.image.data = out;
      dbgTex.wrapS = T.RepeatWrapping;
      dbgTex.wrapT = T.ClampToEdgeWrapping;
      const cat = L.mode === 2;
      dbgTex.magFilter = cat ? T.NearestFilter : T.LinearFilter;
      dbgTex.minFilter = cat ? T.NearestFilter : T.LinearFilter;
      dbgTex.needsUpdate = true;
      compU.uDbg.value = dbgTex;
      compU.uDbgMode.value = DBG.compare && L.mode !== 2 && L.mode !== 4 ? 1 : L.mode;
      compU.uDbgR.value.set(lo, hi, DBG.compare ? 0 : L.contour || 0, DBG.compare ? 3 : L.cmap || 0);
      compU.uDbgSize.value.set(f.W, f.H);
      // pressure centres (H/T letters)
      const cs = (DBG.layer === 'slp' && !DBG.compare && e && e.data && e.data.centres) || [];
      compU.uDbgNC.value = Math.min(48, cs.length);
      for (let k = 0; k < 48; k++) {
        const c = cs[k];
        if (c)
          compU.uDbgC.value[k].set(
            Math.cos(c.la) * Math.cos(c.lo),
            Math.sin(c.la),
            Math.cos(c.la) * Math.sin(c.lo),
            c.type === 'H' ? 1 : -1,
          );
        else compU.uDbgC.value[k].set(0, 0, 0, 0);
      }
      DBG.info = {
        layer: DBG.layer,
        name: L.name,
        unit: DBG.compare ? L.unit + ' (Differenz zu A)' : f.unit || L.unit,
        lo: +lo.toPrecision(4),
        hi: +hi.toPrecision(4),
        log: !!L.log,
        level: L.level ? DBG.level : null,
        cmap: DBG.compare ? 3 : L.cmap || 0,
        mode: L.mode,
        centres: cs.length,
      };
    }
    function setDebug(o) {
      o = o || {};
      if ('layer' in o) DBG.layer = o.layer && LAYERS[o.layer] ? o.layer : null;
      if ('level' in o) DBG.level = Math.max(0, Math.min(1, +o.level || 0));
      if ('hideClouds' in o) DBG.hideClouds = !!o.hideClouds;
      if ('compare' in o) DBG.compare = !!o.compare && !!DBG.A;
      if (o.snapshotA && weather && DBG.layer) {
        const f = dbgField(weather, DBG.layer);
        DBG.A = f ? { layer: DBG.layer, W: f.W, out: f.out.slice(), simT: weather.simCur } : null;
      }
      const needVol = !!(DBG.layer && LAYERS[DBG.layer].vol);
      weatherCache.forEach((e) => {
        if (e.setDbg3 && e.dbg3On !== needVol) {
          e.dbg3On = needVol;
          e.setDbg3(needVol);
        }
      });
      DBG.key = '';
      return debugState();
    }
    function debugState() {
      return {
        layer: DBG.layer,
        level: DBG.level,
        hideClouds: DBG.hideClouds,
        compare: DBG.compare,
        hasA: !!DBG.A,
        aLayer: DBG.A && DBG.A.layer,
        aSimHours: DBG.A ? +(DBG.A.simT / 3600).toFixed(1) : null,
        info: DBG.info,
        layers: Object.entries(LAYERS).map(([id, L]) => ({
          id,
          name: L.name,
          unit: L.unit,
          level: !!L.level,
        })),
      };
    }
    const compU = {
      uSurface: { value: target.texture },
      uLight: { value: null },
      uTrans: { value: null },
      uDbg: { value: null },
      uDbgMode: { value: 0 },
      uDbgR: { value: new T.Vector4(0, 1, 0, 0) },
      uDbgSize: { value: new T.Vector2(1, 1) },
      uDbgNC: { value: 0 },
      uDbgC: { value: Array.from({ length: 48 }, () => new T.Vector4()) },
      uDbgArrow: { value: 64 },
      uInvProjection: uniforms.uInvProjection,
      uCameraMatrix: uniforms.uCameraMatrix,
      uCamera: uniforms.uCamera,
      uRadius: uniforms.uRadius,
    };
    const compMat = new T.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: compU,
      vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}',
      fragmentShader: `
   varying vec2 vUv;uniform highp sampler2D uSurface,uLight,uTrans,uDbg;uniform mat4 uInvProjection,uCameraMatrix;uniform vec3 uCamera;uniform float uRadius,uDbgMode,uDbgNC,uDbgArrow;uniform vec4 uDbgR;uniform vec2 uDbgSize;uniform vec4 uDbgC[48];
   const float PI=3.14159265359;
   vec3 cmap(float t,float m){t=clamp(t,0.0,1.0);
    if(m<.5)return mix(mix(vec3(.27,.0,.33),vec3(.13,.57,.55),smoothstep(0.0,.5,t)),vec3(.99,.91,.14),smoothstep(.5,1.0,t));
    if(m<1.5)return t<.5?mix(vec3(.12,.22,.72),vec3(.94),t*2.0):mix(vec3(.94),vec3(.78,.12,.08),t*2.0-1.0);
    if(m<2.5)return mix(mix(vec3(.96,.93,.84),vec3(.30,.68,.44),smoothstep(0.0,.55,t)),vec3(.10,.24,.74),smoothstep(.55,1.0,t));
    return t<.5?mix(vec3(.08,.28,.85),vec3(.97),t*2.0):mix(vec3(.97),vec3(.86,.10,.08),t*2.0-1.0);}
   vec3 catCol(float k){if(k<.5)return vec3(.10,.10,.12);if(k<1.5)return vec3(1.0,.85,.25);if(k<2.5)return vec3(.85,.10,.15);if(k<3.5)return vec3(.25,.60,.95);if(k<4.5)return vec3(.35,.90,.85);
    if(k<5.5)return vec3(.70,.70,.70);if(k<6.5)return vec3(.20,.30,.65);if(k<7.5)return vec3(.60,.45,.85);return vec3(.95,.95,1.0);}
   float segD(vec2 p,vec2 a,vec2 b){vec2 pa=p-a,ba=b-a;float h=clamp(dot(pa,ba)/max(1e-6,dot(ba,ba)),0.0,1.0);return length(pa-ba*h);}
   void main(){vec3 base=texture2D(uSurface,vUv).rgb;vec4 L=texture2D(uLight,vUv),Tm=texture2D(uTrans,vUv);gl_FragColor=vec4(max(vec3(0.0),base*Tm.a*Tm.rgb+L.rgb),1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    if(uDbgMode>.5){vec4 view=uInvProjection*vec4(vUv*2.0-1.0,1.0,1.0);vec3 rd=normalize(mat3(uCameraMatrix)*normalize(view.xyz)),oc=uCamera;float b=dot(oc,rd),c=dot(oc,oc)-uRadius*uRadius,h=b*b-c;
     if(h>0.0){float t=-b-sqrt(h);if(t>0.0){vec3 p=normalize(uCamera+rd*t);vec2 uv=vec2(atan(p.z,p.x)/(2.0*PI)+.5,asin(clamp(p.y,-1.0,1.0))/PI+.5);
      vec4 s=texture2D(uDbg,uv);float v=(s.r-uDbgR.x)/max(1e-9,uDbgR.y-uDbgR.x),a=.74;vec3 col;
      if(uDbgMode<1.5){col=cmap(v,uDbgR.w);if(uDbgR.z>0.0){float q=s.r/uDbgR.z,fw=max(fwidth(q),1e-4),l=1.0-smoothstep(0.0,1.4*fw,abs(fract(q+.5)-.5));col=mix(col,vec3(.08),l*.85);}}
      else if(uDbgMode<2.5){col=catCol(floor(s.r+.5));a=s.r<.5?.35:.8;}
      else if(uDbgMode<3.5){col=cmap(v,0.0);
       // wind arrows in roughly square cells (column count shrinks with cos(latitude))
       float rows=uDbgArrow*.5,r=floor(uv.y*rows),latc=((r+.5)/rows-.5)*PI,nx=max(4.0,floor(uDbgArrow*cos(latc))),ci=floor(uv.x*nx);
       vec2 cuv=vec2((ci+.5)/nx,(r+.5)/rows),lc=vec2(uv.x*nx-ci-.5,uv.y*rows-r-.5);vec4 cw=texture2D(uDbg,cuv);float sp=length(cw.gb);
       if(sp>.3){vec2 dir=cw.gb/sp,nr=vec2(-dir.y,dir.x);float ln=mix(.22,.46,clamp(sp/max(1.0,uDbgR.y),0.0,1.0));vec2 tip=dir*ln,tail=-dir*ln;
        float d=min(segD(lc,tail,tip),min(segD(lc,tip,tip-dir*.13+nr*.08),segD(lc,tip,tip-dir*.13-nr*.08))),fw=max(fwidth(lc.x),1e-4)*1.2;
        col=mix(col,vec3(1.0),1.0-smoothstep(.07,.07+fw,d));col=mix(col,vec3(.04),1.0-smoothstep(.03,.03+fw,d));}}
      else if(uDbgMode<4.5){col=clamp(vec3(s.r,s.g,s.b)*1.15,0.0,1.0);a=.82;}
      else{float f=s.r;col=f<0.0?vec3(.15,.40,1.0):vec3(1.0,.22,.12);a=clamp(abs(f)/max(.1,uDbgR.y),0.0,1.0)*.9;col=mix(gl_FragColor.rgb,col,1.0);}
      gl_FragColor.rgb=mix(gl_FragColor.rgb,col,a);
      // pressure centres: H (high, blue) and T (low, red)
      for(int k=0;k<48;k++){if(float(k)>=uDbgNC)break;vec4 C=uDbgC[k];vec3 cd=C.xyz;if(dot(cd,p)<.98)continue;vec3 e=normalize(cross(vec3(0.0,1.0,0.0),cd)+vec3(1e-5,0.0,0.0)),n=cross(cd,e);
       vec2 q=vec2(dot(p-cd,e),dot(p-cd,n))/.045;float fw=max(fwidth(q.x),1e-3)*1.2,d=1e3;
       if(C.w>0.0)d=min(min(segD(q,vec2(-.55,-1.0),vec2(-.55,1.0)),segD(q,vec2(.55,-1.0),vec2(.55,1.0))),segD(q,vec2(-.55,0.0),vec2(.55,0.0)));
       else d=min(segD(q,vec2(-.7,1.0),vec2(.7,1.0)),segD(q,vec2(0.0,1.0),vec2(0.0,-1.0)));
       float m=1.0-smoothstep(.16,.16+fw,d),halo=1.0-smoothstep(.3,.3+fw,d);gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(1.0),halo*.85);gl_FragColor.rgb=mix(gl_FragColor.rgb,C.w>0.0?vec3(.1,.3,.95):vec3(.9,.1,.1),m);}}}}
   }`,
    });
    const compScene = new T.Scene();
    {
      const q = new T.Mesh(geometry, compMat);
      q.frustumCulled = false;
      compScene.add(q);
    }
    function render(world, viewCamera, p, position, sun, quality, enabled) {
      if (current !== p) {
        current = p;
        a = profile(p);
        const key = JSON.stringify([
          p.seed,
          p.radiusM,
          p.pressurePa,
          p.meanTemperatureK,
          p.liquid,
          p.volatileDepthM,
          p.rotationPeriodS,
          p.__scientific && p.__scientific.atmosphere,
          p.__scientific && p.__scientific.relief && p.__scientific.relief.key,
        ]);
        weather = lab?.borrowed || weatherCache.get(key);
        if (!weather) {
          weather = makeWeather(T, p, timeScale, !lab);
          weatherCache.set(key, weather);
          while (weatherCache.size > 1) {
            const k = weatherCache.keys().next().value;
            weatherCache.get(k).dispose();
            weatherCache.delete(k);
          }
        }
        const rng = C.random((p.seed | 0) + 7183);
        uniforms.uSeed.value.set(rng() * 7, rng() * 7, rng() * 7);
      }
      uniforms.uAir.value = weather.climate;
      const latest = weather.cloudFrames[weather.volIdx],
        prev = weather.cloudFrames[weather.volIdx ^ 1] || latest;
      let shell = [0, 0];
      if (latest && weather.model) {
        const m = weather.model,
          U = uniforms,
          b = weather.blend(),
          t = C.mix(weather.simPrev, weather.simCur, b);
        // Both snapshots use the same spherical grid and material coordinates.
        U.uMass0.value = prev.mass;
        U.uMass1.value = latest.mass;
        U.uFlow0.value = prev.flow;
        U.uFlow1.value = latest.flow;
        U.uColumn0.value = prev.column;
        U.uColumn1.value = latest.column;
        U.uModel.value.set(m.ztopKm, m.gam, m.lwcMax, m.iwcMax);
        U.uCond.value.set(m.kL, m.kI, m.zTropKm, 0);
        U.uWindInv.value = 1 / m.windScale;
        U.uTerr.value = weather.terr || terr0;
        U.uUseTerr.value = weather.terr ? 1 : 0;
        U.uWSize.value.set(weather.data.w, weather.data.h);
        U.uBlend.value = b;
        setCloudClock(U.uBodyClock.value, t, 5400);
        setCloudClock(U.uBankClock.value, t, 21600);
        shell = [Math.min(prev.shell[0], latest.shell[0]), Math.max(prev.shell[1], latest.shell[1])];
        stats.fineField = {
          source: 'weather condensate',
          grid: [weather.data.w, weather.data.h, m.K],
          atlas: '64³ RGBA',
          simHours: +(t / 3600).toFixed(3),
        };
      } else {
        stats.fineField = null;
      }
      dbgUpdate(weather);
      {
        const altK = (Math.hypot(...position) - p.radiusM) / 1000;
        compU.uDbgArrow.value =
          Math.round(
            C.clamp(48 * Math.pow(Math.max(1, p.radiusM / 1000) / Math.max(50, altK), 0.6), 32, 768) / 8,
          ) * 8;
      }
      stats.enabled = a.enabled && enabled && !!material;
      stats.kind = a.kind;
      stats.cloudKind = a.cloudKind;
      stats.weather = { ...weather.stats };
      if (!stats.enabled) {
        stats.steps = 0;
        if (compU.uDbgMode.value > 0.5 && DBG.layer && LAYERS[DBG.layer] && LAYERS[DBG.layer].sci)
          sciComposite(world, viewCamera, p, position);
        else renderer.render(world, viewCamera);
        return;
      }
      renderer.getDrawingBufferSize(size);
      if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);
      const nB0 = quality === 'eco' ? 2.5 : quality === 'high' ? 1.5 : 2;
      if (!lab) dynTick(nB0, quality);
      const sB = lab
          ? 1
          : Math.max(
              nB0,
              Math.min(3, dyn.s),
              refinedEdges ||
                uniforms.uCloudStepScale.value < 1 ||
                (selectedCloudStyle ?? (p.liquid === 'water' ? 1 : 0)) === 1
                ? Math.sqrt((size.x * size.y) / 90000)
                : 0,
            ),
        w = Math.max(1, Math.ceil(size.x / sB)),
        h = Math.max(1, Math.ceil(size.y / sB));
      if (targets.width !== w || targets.height !== h) targets.setSize(w, h);
      if (resolved.width !== size.x || resolved.height !== size.y) resolved.setSize(size.x, size.y);
      uniforms.uCamera.value.set(...position.map((v) => v / 1000));
      uniforms.uInvProjection.value.copy(viewCamera.projectionMatrixInverse);
      uniforms.uCameraMatrix.value.copy(viewCamera.matrixWorld);
      uniforms.uSun.value.copy(sun).normalize();
      uniforms.uRadius.value = p.radiusM / 1000;
      uniforms.uFar.value = viewCamera.far;
      {
        const key = p.seed + '|' + p.radiusM,
          c = window.__sunDiscCache || (window.__sunDiscCache = {});
        if (!c[key])
          c[key] = (() => {
            try {
              const S = p.__scientific || {},
                st = S.star || {},
                fs = S.formationState || {};
              if (typeof StarPhysics === 'undefined' || !(st.massSun > 0)) return [0.99997, 0.99999];
              const d = StarPhysics.derive({
                  massSun: st.massSun,
                  ageGyr: (p.bodyAgeMa || 4500) / 1000,
                  feh: 0,
                  seed: p.seed,
                }),
                au = fs.orbitAU || 1,
                ang = d.radiusM / (au * 1.495978707e11);
              return [Math.cos(ang * 1.12), Math.cos(ang * 0.94)];
            } catch (e) {
              return [0.99997, 0.99999];
            }
          })();
        uniforms.uSunCos.value.set(c[key][0], c[key][1]);
      }
      uniforms.uScale.value.set(a.H, a.hazeH);
      uniforms.uBetaR.value.set(...a.betaR);
      uniforms.uBetaM.value = a.betaM;
      uniforms.uAerosol.value.set(...a.aerosol.map((v, k) => Math.min(v, a.absorb[k] * 0.999)));
      uniforms.uAbsorb.value.set(...a.absorb);
      uniforms.uColLow.value.set(...a.colLow);
      uniforms.uGasAbs.value.set(...a.gasAbs);
      uniforms.uStar.value.set(...a.star);
      uniforms.uO3.value.set(a.o3[0], a.o3[1], a.o3[2], a.o3H);
      stats.composition = a.composition;
      stats.stellarTeffK = Math.round(a.teff);
      stats.ozoneTau = +a.o3[1].toFixed(4);
      stats.starColor = a.star.map((v) => +v.toFixed(3));
      uniforms.uColHigh.value.set(...a.colHigh);
      uniforms.uTop.value = Math.max(a.top, shell[1] * 1.15);
      uniforms.uShell.value.set(Math.max(0, shell[0] - 0.8), shell[1] + 0.4);
      uniforms.uCloudOn.value = shell[1] > shell[0] && latest && !DBG.hideClouds ? 1 : 0;
      uniforms.uSteps.value = quality === 'eco' ? 10 : quality === 'high' ? 24 : 16;
      uniforms.uCloudSteps.value = quality === 'eco' ? 40 : quality === 'high' ? 112 : 64;
      uniforms.uLightSteps.value = quality === 'eco' ? 2 : quality === 'high' ? 5 : 3;
      uniforms.uCloudStyle.value = lab
        ? uniforms.uCloudStyle.value
        : (selectedCloudStyle ?? (p.liquid === 'water' ? 1 : 0));
      const refine = lab ? lab.refine() : refinedEdges;
      if (Boolean(material.defines.CLOUD_REFINED) !== refine) {
        if (refine) material.defines.CLOUD_REFINED = 1;
        else delete material.defines.CLOUD_REFINED;
        material.needsUpdate = true;
      }
      if (lab?.uniforms.labFixture.value) {
        uniforms.uShell.value.set(0, 12);
        uniforms.uTop.value = Math.max(a.top, 15);
        uniforms.uCloudOn.value = 1;
      }
      stats.steps = uniforms.uSteps.value;
      stats.cloudSteps = uniforms.uCloudSteps.value;
      stats.lightSteps = uniforms.uLightSteps.value;
      stats.refinedEdges = refine;
      stats.cloudStepScale = uniforms.uCloudStepScale.value;
      stats.cloudStyle = uniforms.uCloudStyle.value;
      stats.width = w;
      stats.height = h;
      stats.shellKm = shell;
      resU.uCurL.value = targets.texture[0];
      resU.uCurT.value = targets.texture[1];
      resU.uLowSize.value.set(w, h);
      compU.uLight.value = resolved.texture[0];
      compU.uTrans.value = resolved.texture[1];
      stats.resolve = 'depth-weighted spatial upsampling';
      stats.cloudMarch = {
        scale: sB,
        gpuMs: dyn.ms == null ? null : +dyn.ms.toFixed(2),
        base: dyn.base,
        resets: dyn.resets || 0,
      };
      const old = renderer.getRenderTarget(),
        tone = renderer.toneMapping;
      try {
        renderer.setRenderTarget(target);
        renderer.toneMapping = T.NoToneMapping;
        renderer.render(world, viewCamera);
        renderer.setRenderTarget(targets);
        const dq = dynBegin();
        renderer.render(scene, camera);
        dynEnd(dq);
        renderer.setRenderTarget(resolved);
        renderer.render(resScene, camera);
        renderer.setRenderTarget(old);
        renderer.toneMapping = tone;
        renderer.render(compScene, camera);
      } finally {
        renderer.setRenderTarget(old);
        renderer.toneMapping = tone;
      }
    }
    function sampleWeather(lat, lon) {
      if (!weather || weather.stats.state !== 'ready' || !weather.data)
        return { state: weather ? weather.stats.state : 'building' };
      const D = weather.data,
        read = (arr) => {
          const w = D.w,
            h = D.h,
            x = ((lon / (2 * Math.PI) + 0.5) * w - 0.5 + w) % w,
            y = C.clamp((lat / Math.PI + 0.5) * h - 0.5, 0, h - 1),
            ix = Math.floor(x),
            iy = Math.floor(y),
            fx = x - ix,
            fy = y - iy,
            i0 = (iy * w + ix) * 4,
            i1 = (iy * w + ((ix + 1) % w)) * 4,
            i2 = (Math.min(h - 1, iy + 1) * w + ix) * 4,
            i3 = (Math.min(h - 1, iy + 1) * w + ((ix + 1) % w)) * 4;
          return [0, 1, 2, 3].map((k) =>
            C.mix(C.mix(arr[i0 + k], arr[i1 + k], fx), C.mix(arr[i2 + k], arr[i3 + k], fx), fy),
          );
        };
      const L = read(D.map),
        U = read(D.upper),
        A = read(D.climate),
        G = read(D.diagnostics),
        tau = L[0] * L[3],
        up = U[0] * U[3];
      const TY = [
          'Wolkenlos',
          'Cumulus (Quellwolken)',
          'Cumulonimbus (Gewitter)',
          'Stratocumulus (geschlossene Zellen)',
          'Offene Zellen (Kaltluft über warmem Meer)',
          'Stratus / Nebel',
          'Nimbostratus (Landregen, Front)',
          'Altostratus / Altocumulus',
          'Cirrus',
        ],
        regime = TY[Math.round(G[3])] || TY[0];
      return {
        state: 'ready',
        kind: weather.stats.kind,
        opticalDepth: tau,
        cloudBaseM: L[1] * 1000,
        cloudTopM: (up > 0.2 ? U[2] : L[2]) * 1000,
        upperOpticalDepth: up,
        upperCloudBaseM: U[1] * 1000,
        upperCloudTopM: U[2] * 1000,
        coverage: L[3],
        windMs: Math.hypot(A[2], A[3]) * 25,
        relativeHumidity: G[1],
        cloudRegime: regime,
        fog: A[0],
        name:
          weather.stats.kind === 'dry'
            ? 'Keine Kondensatwolken'
            : weather.stats.kind === 'acid'
              ? 'Geschlossene Schwefelsäure-Wolkendecke'
              : A[0] > 0.3
                ? 'Bodennebel'
                : tau > 15
                  ? 'Dichte Bewölkung · ' + regime
                  : tau > 3
                    ? 'Bewölkt · ' + regime
                    : tau > 0.4
                      ? 'Aufgelockerte Bewölkung'
                      : up > 0.3
                        ? 'Hohe Eiswolken (Cirrus)'
                        : 'Weitgehend wolkenfrei',
      };
    }
    function setTimeScale(v) {
      timeScale = Math.max(0, +v || 0);
      weatherCache.forEach((e) => e.setScale && e.setScale(timeScale));
    }
    function weatherCommand(cmd, extra) {
      weatherCache.forEach((e) => e.command && e.command(cmd, extra));
    }
    function timeState() {
      const e = weather;
      if (!e || !e.model) return { state: e ? e.stats.state : 'none', scale: timeScale };
      const t = e.dispT();
      return {
        state: e.stats.state,
        simTimeS: t,
        scale: timeScale,
        paused: timeScale === 0,
        dtS: e.model.dt,
        solarDayS: e.model.solarDayS,
        locked: e.model.locked,
        sunLon: (-2 * Math.PI * t) / e.model.solarDayS,
        levels: e.model.K,
        chunk: null,
      };
    }
    function setWeatherParams(v) {
      weatherCache.forEach((e) => e.setParams && e.setParams(v));
    }
    function environment() {
      return (weather && weather.environment) || null;
    }
    // live surface fields for the terrain shader: precipitation (phys.r, mm/h) and surface temperature (phys2.r, K) of the current snapshot
    function surfaceFields() {
      const e = weather;
      if (!e || !e.model || !e.data) return null;
      const sat = e.model.sat || {};
      return {
        phys: e.phys,
        phys2: e.phys2,
        diag: e.regime,
        Tf: sat.mode === 1 ? 90.7 : 273.15,
        liquid: sat.mode === 0 || sat.mode === 1,
      };
    }
    function weatherState() {
      const e = weather;
      return {
        stats: e ? e.stats : null,
        params: (e && e.stats && e.stats.params) || null,
        debug: debugState(),
        timeScale,
      };
    }
    return {
      render,
      magAdapter,
      magModel: () => magModel(current),
      environment,
      surfaceFields,
      sampleWeather,
      setTimeScale,
      weatherCommand,
      timeState,
      setDebug,
      debugState,
      setWeatherParams,
      weatherState,
      setCloudStyle: (value) => {
        selectedCloudStyle = value;
      },
      setCloudStepScale: (value) => {
        uniforms.uCloudStepScale.value = value === 0.35 ? 0.35 : 1;
      },
      setRefinedEdges: (value) => {
        refinedEdges = !!value;
      },
      get refinedEdges() {
        return refinedEdges;
      },
      weatherFor: (p) => (current === p ? weather : null),
      get hideClouds() {
        return DBG.hideClouds;
      },
      get timeScale() {
        return timeScale;
      },
      stats: () => ({
        ...stats,
        scaleHeightM: a ? a.H * 1000 : 0,
        cloudBaseM: stats.shellKm ? stats.shellKm[0] * 1000 : 0,
        cloudTopM: stats.shellKm ? stats.shellKm[1] * 1000 : 0,
      }),
      dispose() {
        target.dispose();
        terr0.dispose();
        if (targets) targets.dispose();
        if (resolved) resolved.dispose();
        if (resMat) resMat.dispose();
        compMat.dispose();
        if (volume) volume.dispose();
        weatherCache.forEach((t) => t.dispose());
        weatherCache.clear();
        geometry.dispose();
        if (material) material.dispose();
      },
    };
  }
  root.PlanetAtmoSim = Object.freeze({ version: '3.0', profile, createView });
})(globalThis);
