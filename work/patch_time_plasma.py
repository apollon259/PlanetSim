from pathlib import Path
import re,base64
root=Path(__file__).resolve().parent.parent
original=root/'outputs/StarSim_Plasma_Korrigiert.html'
outer=original.read_text(encoding='utf8')
m=re.search(r'(<script[^>]*id="__viewer64"[^>]*>)(.*?)(</script>)',outer,re.S)
viewer=base64.b64decode(m.group(2)).decode('utf8')
def rep(s,a,b,desc):
 n=s.count(a)
 if n!=1:raise RuntimeError(f'{desc}: {n} occurrences')
 return s.replace(a,b,1)

# A zero age is a valid input that the model clamps to its lower bound. Do
# not silently replace it by the solar age because zero is falsy in JS.
viewer=rep(viewer,'age = Math.max(0.0005, +inp.ageGyr || 4.57);', 'age = Math.max(0.0005, inp.ageGyr == null || !Number.isFinite(+inp.ageGyr) ? 4.57 : +inp.ageGyr);', 'zero stellar age')
viewer=rep(viewer,'ageGyr:+v.ageGyr||4.57,feh:+v.feh||0', 'ageGyr:v.ageGyr == null || !Number.isFinite(+v.ageGyr) ? 4.57 : +v.ageGyr,feh:+v.feh||0', 'zero age in builder message')
viewer=rep(viewer,'st.mainSequenceFraction<1 && !st.brownDwarf) return p;', 'st.mainSequenceFraction<1 && !st.brownDwarf && !st.preMainSequence) return p;', 'random main sequence excludes contraction')
viewer=rep(viewer,'if(index>=0&&d<err){best=p;err=d;}', 'if(index>=0&&d<err&&!st.preMainSequence&&!st.brownDwarf&&st.mainSequenceFraction<1){best=p;err=d;}', 'main sequence fallback')

# Cover the full ray even when adaptive small steps reach the sample limit.
# A previously abrupt change of sampling at the rope bounding sphere left a
# dark circular silhouette over the background corona.
viewer=rep(viewer,"if(ropeRay)dt=min(dt,max(.008,h*.035));dt=min(dt,t1-t);", "if(ropeRay)dt=min(dt,max(.008,h*.035));dt=max(dt,(t1-t)/float(96-k));dt=min(dt,t1-t);",'complete integration')
# GLSL smoothstep is undefined if its edges are reversed.
viewer=rep(viewer,"smoothstep(top,top*.7,h)","(1.0-smoothstep(top*.7,top,h))",'chromosphere edge')
viewer=rep(viewer,"smoothstep(top+s*.1,top-s*.2,ht)","(1.0-smoothstep(top-s*.2,top+s*.1,ht))",'plasma upper edge')
viewer=rep(viewer,"smoothstep(L,L*.5,abs(dot(P-C,N)))", "(1.0-smoothstep(L*.5,L,abs(dot(P-C,N))))",'plasma side edge')
viewer=rep(viewer,"smoothstep(L*1.08,L*.65,abs(al))", "(1.0-smoothstep(L*.65,L*1.08,abs(al)))",'ejected edge')

# Preserve individuality beyond the old 997-value visual seed cycle.  Mix the
# full 32-bit seed before mapping it to the shader's compact coordinate range.
viewer=rep(viewer,"U.uSeed.value = (st.seed % 997) * .0137;", "U.uSeed.value = ((Math.imul((st.seed >>> 0) ^ 0x9e3779b9, 0x85ebca6b) >>> 0) / 4294967296) * 16;", 'full-width visual seed')

# Large-scale hot-star brightness is a phenomenological pattern, not resolved
# granulation. Slowly deform it in the rotating stellar frame using the shared
# simulation clock and the star's existing wind crossing time.
viewer=rep(viewer,"vec3 macroP=(nd+warp*.16)*mix(1.8,.85,hot)+vec3(uSeed*.13);", """float macroPhase=uTime/max(3600.0,uWindCrossing*8.0);
  vec3 macroDrift=vec3(sin(macroPhase*.37),sin(macroPhase*.23+1.7),cos(macroPhase*.29+.8))*.12*hot;
  vec3 macroP=(nd+warp*.16)*mix(1.8,.85,hot)+vec3(uSeed*.13)+macroDrift;""", 'hot surface evolution')
# The photospheric intensity is converted to a brightness temperature before
# Planck colour and display tone mapping. This compresses the imposed surface
# contrast, especially on the Rayleigh-Jeans tail of very hot stars.
viewer=rep(viewer,'(macroN.r-.43)*mix(.34,.60,hot)', '(macroN.r-.43)*mix(.34,1.15,hot)', 'hot star visible surface contrast')
# Use a smaller fractional temperature depression on cool dwarfs. The same
# 30% depression becomes disproportionately dark in their visible spectrum.
# This is a gradual visual approximation, not a measured spot temperature.
viewer=rep(viewer,'float th=tg*(1.0-.30*um-.07*pe)+dth', 'float th=tg*(1.0-mix(.16,.30,smoothstep(3000.0,5800.0,uTeff))*um-.07*pe)+dth', 'temperature dependent spot contrast')
# A second, softer scale breaks up the uniform cellular appearance. It is
# star-fixed, evolves on the same slow clock and vanishes for cool stars.
viewer=rep(viewer,'float facula=smoothstep(18.0,120.0,B)', 'if(hot>.001){vec3 p2=(nd-warp*.10)*2.3+vec3(uSeed*.31)+macroDrift.yzx*.55; mottling+=hot*(texture(uNoise,p2).b-.43)*.38;}\n  float facula=smoothstep(18.0,120.0,B)', 'hot star second brightness scale')
# The quiescent arc joins the spherical photosphere at two footpoints.  An
# erupting structure transitions from this anchored arch to the moving volume.
viewer=rep(viewer,"float pd=mix(sheet*thr,rp,smoothstep(0.0,.15,er))*(1.0-er*er);cool+=pd;", """float footL=max(s*.7,.001),footH=max(s*.52,.001),crossWidth=max(s*.055,.0005);
  float along=dot(P-C,N),outOfPlane=dot(P-C,Tx);
  float path=clamp(along/footL,-1.2,1.2),height=clamp(ht/footH,0.0,1.4);
  float sway=sin(path*3.2+uSeed*2.3+uTime/42000.0)*height*.07;
  float elliptical=length(vec2(path,height));
  float offset=(elliptical-1.0-sway)/.13;
  float lateral=(outOfPlane/crossWidth)-.22*sin(path*4.5+uSeed)*height;
  float arch=exp(-offset*offset-lateral*lateral);
  float filament=exp(-pow((offset-.65-.22*sin(path*8.0+uSeed)),2.0)*2.0-pow(lateral+.55,2.0)*1.4);
  arch=(arch*.65+filament*.20)*(.55+.45*clamp(cl,0.0,1.0));
  arch*=smoothstep(0.0,max(.00001,s*.001),ht)*(1.0-smoothstep(.95,1.08,abs(path)));
  float rising=smoothstep(.06,.65,er);
  float stemWidth=max(s*.16,.0005);
  float stem=exp(-pow(along/(s*.34),2.0)-pow(outOfPlane/stemWidth,2.0));
  stem*=smoothstep(0.0,max(.00001,s*.015),ht)*(1.0-smoothstep(hr*.8,hr*1.18,ht));
  float pd=(arch*(1.0-smoothstep(.18,.85,er))*.7+stem*rising*.20+rp*rising*.24)*(1.0-er*er);cool+=pd;""",'anchored plasma arc')

# Magnetic regions form, strengthen and decay on the shared simulation clock.
# The worker supplies their age and flux-dependent build timescale; keep the
# feet anchored while the height and emissivity develop through that lifecycle.
viewer=rep(viewer,'uniform vec4 uRope[4],uRopeA[4];', 'uniform vec4 uRope[4],uRopeA[4],uRopeLife[4];', 'rope lifecycle uniform')
viewer=rep(viewer,'float footL=max(s*.7,.001),footH=max(s*.52,.001),crossWidth=max(s*.055,.0005);', '''float ageDays=max(0.0,uRopeLife[i].x),buildDays=max(.05,uRopeLife[i].y);
  float growth=smoothstep(0.0,1.0,clamp(ageDays/buildDays,0.0,1.0));
  float presence=smoothstep(0.0,min(.35,buildDays*.25),ageDays)*(1.0-smoothstep(30.0,45.0,ageDays));
  float footL=max(s*.7,.001),footH=max(s*.52*mix(.3,1.3,growth),.001),crossWidth=max(s*.055,.0005);''', 'time-dependent arc growth')
viewer=rep(viewer,'arch=(arch*.65+filament*.20)*(.55+.45*clamp(cl,0.0,1.0));', 'arch=(arch*.65+filament*.20)*(.55+.45*clamp(cl,0.0,1.0))*mix(.25,1.0,growth)*presence;', 'arc birth and decay')
viewer=rep(viewer,"ropes.push({ev:e,sep,state:'build',t0:now,tE:-1", "ropes.push({ev:e,sep,state:'build',t0:e.t,tE:-1", 'region age begins at emergence')
viewer=rep(viewer,'age:r.tE>=0?sft.t-r.tE:-1,v:r.v,seed:r.seed,n:r.n||0,flux:r.ev.flux', 'age:r.tE>=0?sft.t-r.tE:-1,buildAge:Math.max(0,sft.t-r.t0),buildDuration:8*DAY*Math.pow(1e22/r.ev.flux,.3),v:r.v,seed:r.seed,n:r.n||0,flux:r.ev.flux', 'transport region lifecycle')
viewer=rep(viewer,'uRopeN: { value: 0 } };', 'uRopeLife: { value: [V4(0,1,0,0),V4(0,1,0,0),V4(0,1,0,0),V4(0,1,0,0)] }, uRopeN: { value: 0 } };', 'lifecycle uniform values')

# Approximate a hot-star wind as a faint, body-fixed and slowly advecting
# volume, driven by this star's existing mass-loss and terminal-speed values.
# This is a visual proxy, not a radiation-transport or wind solver.
viewer=rep(viewer,"uCentralT,uCorReady,uPlasma;", "uCentralT,uCorReady,uPlasma,uWind,uWindCrossing,uWindPhase;", 'wind uniforms')
viewer=rep(viewer,"uCentralT: {value: 1.57e7}, uPlasma: {value: 1},", "uCentralT: {value: 1.57e7}, uPlasma: {value: 1}, uWind: {value: 0}, uWindCrossing: {value: 3600}, uWindPhase: {value: 0},", 'wind uniform values')
viewer=rep(viewer,"U.uPlasma.value = o.plasma ?? 1; U.uGT.value", "U.uPlasma.value = o.plasma ?? 1; U.uWind.value = Math.max(0,Math.min(1,Math.log10(1+Math.max(0,st.wind.massLossSunPerYr||0)/1e-9)/3)); U.uWindCrossing.value = Math.max(60,st.radiusM/Math.max(1,st.wind.terminalVelocityMs||1)); U.uWindPhase.value = (simTime / U.uWindCrossing.value * .4) % 1; U.uGT.value", 'wind stellar parameters')
viewer=rep(viewer,"(uRopeN>0||uCorReady>.5))))", "(uRopeN>0||uCorReady>.5||uWind>.001))))", 'hot wind render eligibility')
viewer=rep(viewer,"e=vec3(.72,.80,1.0)*cn.x*.018*step(.5,uOccult)+uPlasma*plasmaColor*(cn.x*cn.x*.008+rp.x*1.4+rp.y*2.2);}", """e=vec3(.72,.80,1.0)*cn.x*.018*step(.5,uOccult)+uPlasma*plasmaColor*(cn.x*cn.x*.008+rp.x*1.4+rp.y*2.2);
    float wh=length(Pm)-1.0;
    if(uWind>.001&&wh>0.0&&wh<.35){
     vec3 wd=rotY(normalize(Pm),-uRot);
     float cloud=texture(uNoise,wd*4.0+vec3(uSeed*.1,uSeed*.1,uSeed*.1+wh*2.0-uWindPhase)).r;
     float wind=uWind*exp(-wh/.14)*(1.0-smoothstep(.18,.35,wh))*smoothstep(.28,.68,1.0-cloud);
     e+=uPlasma*vec3(.62,.76,1.0)*wind*.002;
    }}""", 'hot wind volume')
# The coronal grid is a proxy for hot plasma. Its contribution in ordinary
# visible light must remain subdued even for very active small stars; the
# separate three-dimensional eruption volume remains independently visible.
viewer=rep(viewer,'cn.x*cn.x*.008+rp.x*1.4+rp.y*2.2', 'cn.x*cn.x*.002+rp.x*1.4+rp.y*2.2', 'subdued visible coronal grid')

# All bounds use the same height law as the emitted volume. A slower early
# rise leaves room for an anchored column rather than an instantaneous gap.
assert viewer.count('40.0*er*er*er')==2 and viewer.count('40.0*e*e*e')==2
viewer=viewer.replace('40.0*er*er*er','12.0*er*er*er').replace('40.0*e*e*e','12.0*e*e*e')

# The old hot eruption front was a mathematically thin spherical shell. Seen
# from the side it produces a perfect glowing circle, even in a noisy plasma.
# Use a broad, irregular volume in the local magnetic frame instead.
viewer=rep(viewer,"hot+=er>0.0?exp(-pow((length(q)-rw*1.8)/(rw*.3),2.0))*er*(1.0-er)*6.0+pd*er*4.0:0.0;", """if(er>0.0){
   vec3 localFront=vec3(dot(q,N)/(rw*2.5),dot(q,Tx)/(rw*1.45),dot(q,C)/(rw*1.8));
   float frontDist=length(localFront);
   float frontNoise=texture(uNoise,(P-C)/(s*.26)+vec3(uSeed*.17,uTime/12000.0,0.0)).r;
   float front=exp(-pow((frontDist-(.9+.35*(frontNoise-.4)))/.42,2.0));
   hot+=(front*(.55+.45*frontNoise)*.55+pd*.8)*er*(1.0-er);
  }""",'irregular ejection front')

# Flux is spread over the generated star's actual surface area. A fixed
# solar radius makes the same bipolar region inconsistent across star sizes.
area_old="const area = 2 * Math.PI * Math.pow(sig * 6.957e8 * 100, 2), peak = flux / area;"
area_new="const area = 2 * Math.PI * Math.pow(sig * R * 100, 2), peak = flux / area;"
assert viewer.count(area_old)==2
viewer=viewer.replace(area_old,area_new)

# Limit the meridional advection Courant number for small stellar radii and
# long clock jumps.  The latitude grid is conservative and polar face speeds
# vanish, but one unrestricted day can still overshoot near a pole.
flow_start="""      // 2. meridional flow (conservative upwind on cell faces), poleward v = v0 sin(2 phi), vanishing at the poles
      for (let i = 0; i < NL; i++) {"""
flow_end="""      B.set(tmp);
      // 3. diffusion: latitude explicit (substeps), longitude implicit per row"""
assert viewer.count(flow_start)==2 and viewer.count(flow_end)==2
viewer=viewer.replace(flow_start,"""      // 2. Conservative flow with CFL-limited substeps at every stellar radius.
      const flowSteps=Math.max(1,Math.ceil(dt*Math.abs(v0)/(R*DPHI*.35))),flowDt=dt/flowSteps;
      for(let flowStep=0;flowStep<flowSteps;flowStep++) {
      for (let i = 0; i < NL; i++) {""")
# Limit replacement to the flow update formula shared by both SFT copies.
old_flow="tmp[j * NL + i] = B[j * NL + i] - dt / (R * DPHI * cosl[j]) * (Fp - Fm); Fm = Fp;"
assert viewer.count(old_flow)==2
viewer=viewer.replace(old_flow,"tmp[j * NL + i] = B[j * NL + i] - flowDt / (R * DPHI * cosl[j]) * (Fp - Fm); Fm = Fp;")
viewer=viewer.replace(flow_end,"""      B.set(tmp);
      }
      // 3. diffusion: latitude explicit (substeps), longitude implicit per row""")
viewer=viewer.replace("(p.differential || .2)","(p.differential ?? .2)").replace("(P.differential||.2)","(P.differential??.2)")

# Dense maps of hundreds of equally emphasized loops overwhelmed the visible
# photosphere, especially after correcting the field strength of small stars.
# Keep a bounded activity-dependent sample; magnetic field state is unchanged.
viewer=rep(viewer,"StarSimMag.traceLoops(sft,pf,{count:700,minB:8,seed:(sft.t/86400)|0})", "StarSimMag.traceLoops(sft,pf,{count:Math.round(100+200*(1-Math.exp(-Math.max(0,self.P.activity||0)))),minB:8,seed:(sft.t/86400)|0})", 'activity dependent loop budget')

# The active volume renderer consumes the coronal grid, not the older ribbon
# mesh or its open-field texture. Keep tracing for the grid and eruption model,
# but avoid constructing, tracing and transferring the unused side products.
viewer=rep(viewer,');const om=StarSimMag.openMap(pf,64,32);\n  let nv=0;for(const l of L.loops)nv+=l.pts.length;const P=new Float32Array(nv*3),Q=new Float32Array(nv*3),S=new Uint32Array(L.loops.length+1);let k=0,li=0;\n  for(const l of L.loops){S[li++]=k;for(const p of l.pts){P[k*3]=p[0];P[k*3+1]=p[1];P[k*3+2]=p[2];Q[k*3]=l.T;Q[k*3+1]=l.n;Q[k*3+2]=l.footB;k++;}}S[li]=k;\n  msg.loops={P,Q,S,open:L.open.length};msg.openMap=om;tr.push(P.buffer,Q.buffer,S.buffer,om.buffer);', ');', 'skip unused loop buffers and open map')
viewer=rep(viewer,'        if (m.openMap) { openTex.image.data.set(m.openMap); openTex.needsUpdate = true; uniforms.uOpenReady.value = 1; }\n', '', 'skip unused open field upload')

# Worker time starts after the initial 180-day field warm-up.  Every later
# message carries that origin-relative time so delayed natural eruptions are
# aged against the requested clock, not restarted on delivery.
viewer=rep(viewer,"pfReady=false;\nconst DAY=86400;", "pfReady=false,baseT=null;\nconst DAY=86400;", 'worker time origin')
viewer=rep(viewer,"pf=StarSimMag.createPFSS(24,2.5);post(true);return;", "baseT=sft.t;pf=StarSimMag.createPFSS(24,2.5);post(true);return;", 'worker warmup origin')
viewer=rep(viewer,"best.state='erupt';best.tE=sft.t;eruptions++;post(false);return;", "best.state='erupt';best.tE=sft.t;best.manual=true;eruptions++;post(false);return;", 'manual event marker')
viewer=rep(viewer,"age:r.tE>=0?sft.t-r.tE:-1,buildAge:", "age:r.tE>=0?sft.t-r.tE:-1,manual:!!r.manual,buildAge:", 'manual event transport')
viewer=rep(viewer,"stats:sft.stats(),backlogS:acc,ropes:ropeMsg(self.P)", "stats:sft.stats(),simT:baseT===null?null:Math.max(0,sft.t-baseT),backlogS:acc,ropes:ropeMsg(self.P)", 'worker message time')
# One clock for all objects. Explicit advancement and reset are routed to the
# star rather than the underlying gas renderer.
viewer=rep(viewer,"dtw = Math.min(.25, (now - lastWall) / 1000)","dtw = Math.max(0, (now - lastWall) / 1000)",'clock elapsed time')
viewer=rep(viewer,"const dts = dtw * timeScale * (o.boost || 1); simTime += dts;","const dts = dtw * timeScale; simTime += dts;",'common time rate')
viewer=rep(viewer,"const k = st.seed + '|' + st.massSun + '|' + st.ageGyr + '|' + st.metallicityFeH; if (k !== key) { key = k; start(st); }\n      if (Number.isFinite(o.timeScale)) timeScale = Math.max(0, o.timeScale);\n      const dts = dtw * timeScale; simTime += dts;", "const k = st.seed + '|' + st.massSun + '|' + st.ageGyr + '|' + st.metallicityFeH; const changed = k !== key; if (changed) { key = k; start(st); }\n      const dts = changed ? 0 : dtw * timeScale; simTime += dts;\n      if (Number.isFinite(o.timeScale)) timeScale = Math.max(0, o.timeScale);", 'clock rate transition')
viewer=rep(viewer,"workerAccum = 0, lastWorkerSend = 0, stats =", "workerAccum = 0, lastWorkerSend = 0, pausedAdvance = false, workerEpoch = 0, stats =",'paused jump state')
viewer=rep(viewer,"function start(st) {\n      if (worker)", "function start(st) {\n      const epoch=++workerEpoch; pausedAdvance=false;\n      if (worker)", 'isolate star workers')
viewer=rep(viewer,"worker.onmessage = e => {\n        const m = e.data; pending = false;", "worker.onmessage = e => {\n        if(epoch!==workerEpoch)return;\n        const m = e.data; pending = false;", 'discard stale worker messages')
viewer=rep(viewer,"worker.onerror = e => { root.__starSimErr = String(e.message || e); };", "worker.onerror = e => { if(epoch===workerEpoch)root.__starSimErr = String(e.message || e); };", 'discard stale worker errors')
viewer=rep(viewer,"if (worker && !pending && now-lastWorkerSend>250)", "if (worker && !pending && (timeScale>0||pausedAdvance) && now-lastWorkerSend>250)",'pause weather processing')
viewer=rep(viewer,"if(m.type==='idle'){stats.backlogDays=(m.backlogS||0)/86400;return;}", "if(m.type==='idle'){stats.backlogDays=(m.backlogS||0)/86400;if((m.backlogS||0)<60&&workerAccum<60)pausedAdvance=false;return;}",'finish paused jump')
viewer=rep(viewer,"loopEveryMs: (o.filter==='visible'&&!o.eclipse)?60000:10000", "loopEveryMs: Math.max(2500,Math.min(60000,3*86400*1000/Math.max(1,timeScale)))",'field cadence follows simulation speed')
viewer=rep(viewer,"ropes = m.ropes || []; stats.ropes = ropes.length;", "const priorAges=new Map(ropes.filter(r=>r.state==='erupt').map(r=>[r.seed,r.age+Math.max(0,simTime-(stats.messageAtSim??simTime))]));ropes=(m.ropes||[]).map(r=>{if(r.state!=='erupt')return r;const lag=!r.manual&&Number.isFinite(m.simT)?Math.max(0,simTime-m.simT):0;return {...r,age:Math.max(r.age+lag,priorAges.get(r.seed)||0)};});stats.messageAtSim = simTime; stats.ropes = ropes.length;",'event clock anchor')
viewer=rep(viewer,"{ const list = ropes.slice().sort((a, b) => (b.state === 'erupt') - (a.state === 'erupt')).slice(0, 4); U.uRopeN.value = list.length;\n        list.forEach((r, i) => { const e = r.state === 'erupt' ? Math.min(.999, r.age / (3 * 3600)) : -1; U.uRope.value[i].set(r.c[0], r.c[1], r.c[2], r.sep); U.uRopeA.value[i].set(r.ax[0], r.ax[1], r.ax[2], e); }); }", """{ const ageAtFrame=r=>r.age+Math.max(0,simTime-(stats.messageAtSim??simTime));
        const list=ropes.filter(r=>r.state!=='erupt'||ageAtFrame(r)<3*3600).sort((a,b)=>(b.state==='erupt')-(a.state==='erupt')).slice(0,4);
        U.uRopeN.value=list.length;stats.erupting=0;
        list.forEach((r,i)=>{const e=r.state==='erupt'?Math.min(.999,ageAtFrame(r)/(3*3600)):-1;if(e>=0)stats.erupting++;U.uRope.value[i].set(r.c[0],r.c[1],r.c[2],r.sep);U.uRopeA.value[i].set(r.ax[0],r.ax[1],r.ax[2],e);const lag=Math.max(0,simTime-(stats.messageAtSim??simTime));U.uRopeLife.value[i].set((Math.max(0,r.buildAge||0)+lag)/86400,Math.max(.05,(r.buildDuration||86400)/86400),0,0);}); }""",'continuous eruption timing')
viewer=rep(viewer,"return { render, triggerFlare, stats: () => ({ ...stats, simTimeS: simTime }), uniforms, get simTime() { return simTime; } };", "return { render, triggerFlare, advance: seconds=>{const v=Number(seconds),n=Number.isFinite(v)?Math.max(0,v):0;simTime+=n;workerAccum+=n;pausedAdvance=pausedAdvance||n>0;}, reset:()=>{simTime=0;workerAccum=0;pausedAdvance=false;key=null;}, stats: () => ({ ...stats, simTimeS: simTime }), uniforms, get simTime() { return simTime; } };",'star time commands')
viewer=rep(viewer,"stats: () => ({ ...stats, simTimeS: simTime }), uniforms, get simTime()", """stats: () => ({ ...stats, simTimeS: simTime }),
        snapshot: () => ({simTimeS:simTime, spotModelCoverage:stats.spotModelCoverage??null, spotMapCoverage:stats.spotMapCoverage??null,
          magneticMapAgeS:Number.isFinite(stats.mapAtSim)?Math.max(0,simTime-stats.mapAtSim):null,
          backlogS:Math.max(0,(stats.backlogDays||0)*86400+workerAccum),
          regions:ropes.map(r=>({direction:r.c.slice(),axis:r.ax.slice(),separation:r.sep,state:r.state,
            ageS:r.state==='erupt'?r.age+Math.max(0,simTime-(stats.messageAtSim??simTime)):null,fluxMx:r.flux??null,manual:!!r.manual}))}),
        isCurrent: st => key === (st.seed + '|' + st.massSun + '|' + st.ageGyr + '|' + st.metallicityFeH),
        uniforms, get simTime()""", 'state snapshot API')
viewer=rep(viewer,"const state=()=>{const ts=isGas()?gasView.timeState():planetAtmo.timeState();", "const state=()=>{const ts=starMode&&starView?{body:'star',state:'live',simTimeS:starView.simTime,scale:planetAtmo.timeScale,paused:planetAtmo.timeScale===0}:isGas()?gasView.timeState():planetAtmo.timeState();",'star time display')
viewer=rep(viewer,"else if(m.cmd==='advance'){if(isGas())gasView.command('advance',+v||3600);else planetAtmo.weatherCommand('advance',{seconds:+v||3600})}else if(m.cmd==='reset'){if(isGas())gasView.command('reset');else planetAtmo.weatherCommand('reset')}", "else if(m.cmd==='advance'){if(starMode&&starView)starView.advance(+v||3600);else if(isGas())gasView.command('advance',+v||3600);else planetAtmo.weatherCommand('advance',{seconds:+v||3600})}else if(m.cmd==='reset'){if(starMode&&starView)starView.reset();else if(isGas())gasView.command('reset');else planetAtmo.weatherCommand('reset')}",'time buttons')
viewer=rep(viewer,"exposure:starState.opts.exposure,boost:starState.opts.boost,filter:starState.opts.filter", "exposure:starState.opts.exposure,filter:starState.opts.filter",'remove secondary time rate')
viewer=rep(viewer,"if(m.type==='planetBuilder:starCatalog:get'){", """if(m.type==='planetBuilder:starState:get'){
    const ready=!!(starMode&&starState&&starView&&starView.isCurrent(starState.profile));
    starReply('planetBuilder:starState',{requestId:m.requestId,ready,profile:ready?{version:starState.profile.version,seed:starState.profile.seed,massSun:starState.profile.massSun,ageGyr:starState.profile.ageGyr,metallicityFeH:starState.profile.metallicityFeH}:null,state:ready?starView.snapshot():null});return;}
  if(m.type==='planetBuilder:starCatalog:get'){""", 'state snapshot message')

# Report the area represented by the actual quantized magnetic map separately
# from the activity model's reference coverage. This is a global map estimate,
# not a view-dependent measurement of the rendered disc.
viewer=rep(viewer,'pen=quant(Math.min(.35,cover*2.5))*scale', 'pen=quant(cover)*scale', 'align spot threshold with model coverage')
viewer=rep(viewer,'pending = false; workerAccum = 0; lastWorkerSend = 0; simTime = 0; ropes = []; stats.erupting=0; stats.backlogDays=0;', 'pending = false; workerAccum = 0; lastWorkerSend = 0; simTime = 0; ropes = []; stats.erupting=0; stats.backlogDays=0; stats.spotMapCoverage=null; stats.spotModelCoverage=st.activity.spotFraction;', 'reset coverage diagnostics')
viewer=rep(viewer,'stats.spotMapCoverage=null; stats.spotModelCoverage=st.activity.spotFraction;', 'stats.spotMapCoverage=null; stats.spotModelCoverage=st.activity.spotFraction; stats.mapAtSim=null;', 'reset map clock')
viewer=rep(viewer,'stats.messageAtSim = simTime; stats.ropes = ropes.length;', 'stats.messageAtSim = simTime; stats.mapAtSim=Number.isFinite(m.simT)?m.simT:null; stats.ropes = ropes.length;', 'map timestamp')
viewer=rep(viewer,'for(let q=0;q<mp.length;q++)b8[q]=Math.min(255,Math.round(Math.abs(mp[q])*scale/1500*255));\n          map8.needsUpdate=true;', """let covered=0;
          const smooth=(lo,hi,x)=>{const t=Math.max(0,Math.min(1,(x-lo)/(hi-lo)));return t*t*(3-2*t);};
          for(let j=0;j<NB;j++){const weight=Math.cos(-Math.PI/2+(j+.5)*Math.PI/NB);for(let i=0;i<NL;i++){
            const q=j*NL+i; b8[q]=Math.min(255,Math.round(Math.abs(mp[q])*scale/1500*255));
            const B=b8[q]*1500/255, um=smooth(U.uSpotUmb.value*.85,U.uSpotUmb.value*1.05,B), pe=smooth(U.uSpotPen.value*.85,U.uSpotPen.value*1.05,B);
            covered+=weight*(um+pe*(1-um));
          }}
          stats.spotMapCoverage=covered/total;stats.spotModelCoverage=st.activity.spotFraction;
          map8.needsUpdate=true;""", 'quantized map spot coverage diagnostics')
viewer=rep(viewer,'const mp=m.map,b8=map8.image.data,bins=new Float64Array(512);', """if(!(st.activity.spotFraction>0)){
            map8.image.data.fill(0);map8.needsUpdate=true;
            stats.spotMapCoverage=0;stats.spotModelCoverage=st.activity.spotFraction;
          } else {
          const mp=m.map,b8=map8.image.data,bins=new Float64Array(512);""", 'no forced spots without model coverage')
viewer=rep(viewer,'stats.spotMapCoverage=covered/total;stats.spotModelCoverage=st.activity.spotFraction;\n          map8.needsUpdate=true;\n        }', 'stats.spotMapCoverage=covered/total;stats.spotModelCoverage=st.activity.spotFraction;\n          map8.needsUpdate=true;\n          }\n        }', 'close spot coverage branch')

# Hide the extra star-specific multiplier entirely, including stale saved values.
outer=rep(outer,"+'<label class=\"p2-note\">Zeitraffer der Sternoberfläche</label>'+sel('stBoost',[['1','×1 (Echtzeit)'],['60','×60'],['3600','×3 600 (1 h/s)'],['86400','×86 400 (1 Tag/s)'],['2592000','×2,6 Mio. (1 Monat/s)']],String(st.opts.boost))", "+'<div class=\"p2-note\" style=\"margin:8px\">Zeit: gemeinsame Zeitsteuerung unter Fenster → Zeitsteuerung.</div>'",'remove extra time widget')
outer=rep(outer,"  q('#stBoost').onchange=e=>{st.opts.boost=+e.target.value;opt({boost:st.opts.boost})};\n",'', 'remove extra time handler')
outer=rep(outer,"exposure:st.opts.exposure,boost:st.opts.boost,filter:st.opts.filter||'composite'", "exposure:st.opts.exposure,filter:st.opts.filter||'visible',plasma:st.opts.plasma??1",'remove multiplier restore')
outer=rep(outer,'id="twScale" min="0" max="5"', 'id="twScale" min="0" max="4.9365"','time slider maximum')
outer=rep(outer,"setScale(v){this.scale=v;if(v>0)this.lastScale=v;", "setScale(v){v=Math.min(86400,Math.max(0,+v||0));this.scale=v;if(v>0)this.lastScale=v;",'time maximum')
outer=rep(outer,"q('#twInfo').textContent=(day?'Sonnentag '", "q('#twFollow').disabled=s.body==='star';q('#twHour').disabled=s.body==='star';if(s.body==='star'){q('#twInfo').textContent='Sternoberfläche und Plasma folgen dieser Simulationszeit.';return;}\n  q('#twInfo').textContent=(day?'Sonnentag '",'star time description')

# Send bounded phases instead of an ever-growing float32 time to the volume
# shader. The texture phases wrap exactly because uNoise repeats; the cell
# hashes wrap at an integer epoch and the alternating layers cross-fade there.
viewer=rep(viewer,'uniform sampler3D uNoise,uCor;uniform sampler2D uMap;', 'uniform vec4 uCellPhase,uTimeTex;uniform vec3 uMacroDrift;\nuniform sampler3D uNoise,uCor;uniform sampler2D uMap;', 'bounded phase uniforms')
viewer=rep(viewer,'float k=floor(ph);vec3 o=', 'float k=mod(floor(ph),4096.0);vec3 o=', 'cell epoch wrap')
viewer=rep(viewer,'float cells(vec3 x,float scale,float life,float seed)', 'float cells(vec3 x,float scale,float ph,float seed)', 'cell phase argument')
viewer=rep(viewer,'float ph=uTime/life,a=fract(ph),wa=', 'float a=fract(ph),wa=', 'cell phase use')
viewer=rep(viewer,'cells(x,g,uGT,uSeed)', 'cells(x,g,uCellPhase.x,uSeed)', 'main cell phase')
viewer=rep(viewer,'cells(x,g*.3,uGT*.4,uSeed+1.7)', 'cells(x,g*.3,uCellPhase.y,uSeed+1.7)', 'small cell phase')
viewer=rep(viewer,'cells(x,5.0*g,uGT*8.0,uSeed+3.1)', 'cells(x,5.0*g,uCellPhase.z,uSeed+3.1)', 'medium cell phase')
viewer=rep(viewer,'cells(x,30.0*g,uGT*60.0,uSeed+7.7)', 'cells(x,30.0*g,uCellPhase.w,uSeed+7.7)', 'large cell phase')
viewer=rep(viewer,'float macroPhase=uTime/max(3600.0,uWindCrossing*8.0);\n  vec3 macroDrift=vec3(sin(macroPhase*.37),sin(macroPhase*.23+1.7),cos(macroPhase*.29+.8))*.12*hot;', 'vec3 macroDrift=uMacroDrift*.12*hot;', 'bounded macro movement')
viewer=rep(viewer,'uTime/900.0', 'uTimeTex.x', 'bounded chromosphere time')
viewer=rep(viewer,'uTime/7200.0', 'uTimeTex.y', 'bounded rope time')
viewer=rep(viewer,'uTime/12000.0', 'uTimeTex.z', 'bounded front time')
viewer=rep(viewer,'uTime/42000.0', 'uTimeTex.w', 'bounded arch time')
viewer=rep(viewer,'uNoise: { value: null }, uCor:', 'uCellPhase: {value: V4(0,0,0,0)}, uTimeTex: {value: V4(0,0,0,0)}, uMacroDrift: {value: V3(0,0,0)}, uNoise: { value: null }, uCor:', 'phase uniform values')
viewer=rep(viewer,"U.uFilter.value = o.filter === 'visible'", """{const gt=U.uGT.value, cross=Math.max(3600,U.uWindCrossing.value*8), tau=2*Math.PI;
        U.uCellPhase.value.set((simTime/gt)%4096,(simTime/(gt*.4))%4096,(simTime/(gt*8))%4096,(simTime/(gt*60))%4096);
        U.uTimeTex.value.set((simTime/900)%1,(simTime/7200)%1,(simTime/12000)%1,(simTime/42000)%tau);
        U.uMacroDrift.value.set(Math.sin((simTime/cross*.37)%tau),Math.sin((simTime/cross*.23+1.7)%tau),Math.cos((simTime/cross*.29+.8)%tau));}
      U.uFilter.value = o.filter === 'visible'""", 'bounded phase updates')

# Coronal snapshots used to replace the whole volume at once. Interpolate the
# actual magnetic-field-derived grids in simulated time, and advect a bounded
# density modulation through the existing grid. This is a visual plasma-flow
# approximation; the magnetic worker remains the source of loop geometry.
viewer=rep(viewer,'uniform sampler3D uNoise,uCor;uniform sampler2D uMap;', 'uniform sampler3D uNoise,uCor,uCorPrev;uniform float uCorBlend,uCorPhase;uniform sampler2D uMap;', 'corona evolution uniforms')
viewer=rep(viewer,'vec4 c=texture(uCor,vec3(fract(lon/(2.0*PI)),lat/PI+.5,sqrt(h/.6)));', '''vec3 uvw=vec3(fract(lon/(2.0*PI)),lat/PI+.5,sqrt(h/.6));
 vec4 c=mix(texture(uCorPrev,uvw),texture(uCor,uvw),uCorBlend);
 if(c.r>.001){float flow=texture(uNoise,d*3.2+vec3(uSeed*.13,h*3.0-uCorPhase,.31)).r;c.r*=.48+1.25*flow;}''', 'interpolated flowing corona')
viewer=rep(viewer,'    const V4 = (a, b, c, d) => new T.Vector4(a, b, c, d);', '''    const corPrev = new T.Data3DTexture(new Uint8Array(256 * 128 * 48 * 4), 256, 128, 48);
    corPrev.format=T.RGBAFormat;corPrev.type=T.UnsignedByteType;corPrev.minFilter=corPrev.magFilter=T.LinearFilter;
    corPrev.wrapS=T.RepeatWrapping;corPrev.wrapT=corPrev.wrapR=T.ClampToEdgeWrapping;corPrev.unpackAlignment=1;corPrev.needsUpdate=true;
    let corBlendStart=0; const corBlendDuration=12*3600;
    const V4 = (a, b, c, d) => new T.Vector4(a, b, c, d);''', 'previous coronal volume')
viewer=rep(viewer,'uNoise: { value: null }, uCor: { value: corTex },', 'uNoise: { value: null }, uCor: { value: corTex }, uCorPrev: {value:corPrev}, uCorBlend: {value:0}, uCorPhase: {value:0},', 'corona evolution values')
viewer=rep(viewer,'corTex.image.data.fill(0); corTex.needsUpdate = true; U.uCorReady.value=0;', 'corTex.image.data.fill(0); corTex.needsUpdate = true; corPrev.image.data.fill(0);corPrev.needsUpdate=true;corBlendStart=0;U.uCorBlend.value=0; U.uCorReady.value=0;', 'reset both corona volumes')
viewer=rep(viewer,'if (m.cor) { corTex.image.data.set(m.cor); corTex.needsUpdate = true; U.uCorReady.value = 1; }', '''if (m.cor) {
          const alpha=Math.max(0,Math.min(1,(simTime-corBlendStart)/corBlendDuration));
          const old=corPrev.image.data, target=corTex.image.data;
          if(U.uCorReady.value<.5)old.set(m.cor);
          else for(let i=0;i<old.length;i++)old[i]=Math.round(old[i]+(target[i]-old[i])*alpha);
          corPrev.needsUpdate=true;target.set(m.cor);corTex.needsUpdate=true;
          corBlendStart=simTime;U.uCorBlend.value=0;U.uCorReady.value=1;
        }''', 'preserve continuity when replacing corona')
viewer=rep(viewer,'U.uTime.value = simTime; U.uRot.value = rot;', 'U.uCorBlend.value=Math.max(0,Math.min(1,(simTime-corBlendStart)/corBlendDuration)); U.uCorPhase.value=(simTime/(6*3600))%1; U.uTime.value = simTime; U.uRot.value = rot;', 'corona follows shared clock')

# Retain lifecycle information when traced loops are voxelized: link each loop
# to the nearest recently emerged magnetic region, not a random visual timer.
# Packed channels carry age and lifetime for the volumetric renderer. Loops
# grow from their footpoints towards their apex and fade after their lifetime.
assert viewer.count('emerge(flux, la, rnd() * 2 * Math.PI);')==2
viewer=viewer.replace('emerge(flux, la, rnd() * 2 * Math.PI);', 'emerge(flux, la, rnd() * 2 * Math.PI); events[events.length-1].t=t+rnd()*dt;')
viewer=rep(viewer,'W=new Float32Array(CL*CB*CR),WT=new Float32Array(CL*CB*CR);', 'W=new Float32Array(CL*CB*CR),WT=new Float32Array(CL*CB*CR),WA=new Float32Array(CL*CB*CR),WL=new Float32Array(CL*CB*CR);', 'coronal lifecycle grids')
viewer=rep(viewer,'for(const lp of L.loops){const pts=lp.pts;', '''for(const lp of L.loops){const pts=lp.pts;
   const foot=pts[0],fr=Math.hypot(...foot);let region=null,best=.94;
   for(const e of sft.events){const age=sft.t-e.t;if(age<0||age>2*DAY)continue;const q=arPos(e,self.P),d=dirOf(q.lat,q.lon),dot=(foot[0]*d[0]+foot[1]*d[1]+foot[2]*d[2])/fr;if(dot>best){best=dot;region=e;}}
   if(!region)continue;
   const lifeH=Math.max(8,Math.min(48,12+12*Math.log10(1+region.flux/1e21)));
   const ageH=Math.max(0,(sft.t-region.t)/3600);
   if(ageH>=lifeH)continue;''', 'associate corona with magnetic emergence')
viewer=rep(viewer,'W[qq]+=w*ne;WT[qq]+=w*ne*lp.T;', 'W[qq]+=w*ne;WT[qq]+=w*ne*lp.T;WA[qq]+=w*ne*ageH;WL[qq]+=w*ne*lifeH;', 'accumulate loop age and lifetime')
viewer=rep(viewer,'cd[q*4+3]=255;', 'cd[q*4+2]=W[q]>0?Math.min(255,Math.round(WA[q]/W[q]/48*255)):0;cd[q*4+3]=W[q]>0?Math.min(255,Math.round(WL[q]/W[q]/48*255)):0;', 'encode loop lifecycle')
viewer=rep(viewer,'uniform float uCorBlend,uCorPhase;', 'uniform float uCorBlend,uCorPhase,uCorElapsed;', 'coronal elapsed time uniform')
viewer=rep(viewer,'if(c.r>.001){float flow=texture(uNoise,d*3.2+vec3(uSeed*.13,h*3.0-uCorPhase,.31)).r;c.r*=.48+1.25*flow;}', '''if(c.r>.001){
  float ageH=c.b*48.0+uCorElapsed/3600.0,lifeH=max(1.0,c.a*48.0);
  float growth=smoothstep(0.0,max(1.0,lifeH*.24),ageH);
  float rise=1.0-smoothstep(growth*.58,growth*.58+.025,h);
  float fade=1.0-smoothstep(lifeH*.7,lifeH,ageH);
  c.r*=rise*fade;
 }''', 'grow and decay magnetic loops')
viewer=rep(viewer,'uCorBlend: {value:0}, uCorPhase: {value:0},', 'uCorBlend: {value:0}, uCorPhase: {value:0}, uCorElapsed: {value:0},', 'coronal elapsed uniform value')
viewer=rep(viewer,'U.uCorPhase.value=(simTime/(6*3600))%1;', 'U.uCorPhase.value=(simTime/(6*3600))%1; U.uCorElapsed.value=Math.max(0,simTime-corBlendStart);', 'advance coronal loops with clock')
viewer=rep(viewer,'3*86400*1000/Math.max(1,timeScale)', '12*3600*1000/Math.max(1,timeScale)', 'corona refresh cadence in simulated hours')
viewer=rep(viewer,'seed:(sft.t/86400)|0', 'seed:self.P.seed>>>0', 'stable magnetic loop sampling')

# Ordinary visible-light arcs are individual, persistent magnetic-region
# objects. The independently voxelized PFSS grid is still available for EUV,
# but must not overlay these objects as immobile visible-light semicircles.
viewer=rep(viewer,'uniform vec4 uRope[4],uRopeA[4],uRopeLife[4];', 'uniform vec4 uRope[8],uRopeA[8],uRopeLife[8];', 'eight region arc uniforms')
assert viewer.count('for(int i=0;i<4;i++){if(i>=uRopeN)break;')==2
viewer=viewer.replace('for(int i=0;i<4;i++){if(i>=uRopeN)break;', 'for(int i=0;i<8;i++){if(i>=uRopeN)break;')
assert viewer.count('for(int j=0;j<4;j++){if(j>=uRopeN)break;')==2
viewer=viewer.replace('for(int j=0;j<4;j++){if(j>=uRopeN)break;', 'for(int j=0;j<8;j++){if(j>=uRopeN)break;')
viewer=rep(viewer,'uRope: { value: [V4(1, 0, 0, .03), V4(1, 0, 0, .03), V4(1, 0, 0, .03), V4(1, 0, 0, .03)] }', 'uRope: { value: Array.from({length:8},()=>V4(1,0,0,.03)) }', 'eight region positions')
viewer=rep(viewer,'uRopeA: { value: [V4(0, 1, 0, -1), V4(0, 1, 0, -1), V4(0, 1, 0, -1), V4(0, 1, 0, -1)] }', 'uRopeA: { value: Array.from({length:8},()=>V4(0,1,0,-1)) }', 'eight region axes')
viewer=rep(viewer,'uRopeLife: { value: [V4(0,1,0,0),V4(0,1,0,0),V4(0,1,0,0),V4(0,1,0,0)] }', 'uRopeLife: { value: Array.from({length:8},()=>V4(0,1,0,0)) }', 'eight region ages')
viewer=rep(viewer,'cn.x*cn.x*.002+rp.x*1.4+rp.y*2.2', 'rp.x*1.4+rp.y*2.2', 'remove static visible grid arcs')
viewer=rep(viewer,'if(e.flux<4e21||now-e.t>40*DAY||e._rope)', 'if(e.flux<1e21||now-e.t>8*DAY||e._rope)', 'region-based arc eligibility')
assert viewer.count('8*DAY*Math.pow(1e22/r.ev.flux,.3)')==2
viewer=viewer.replace('8*DAY*Math.pow(1e22/r.ev.flux,.3)', 'DAY*Math.pow(1e22/r.ev.flux,.3)')
viewer=rep(viewer,'now-r.t0<45*DAY', 'now-r.t0<8*DAY', 'region loop lifetime')
viewer=rep(viewer,'smoothstep(30.0,45.0,ageDays)', 'smoothstep(6.0,8.0,ageDays)', 'region loop decay')
viewer=rep(viewer,'mix(.3,1.3,growth)', 'mix(.025,1.3,growth)', 'spatial growth from photosphere')
viewer=rep(viewer,".sort((a,b)=>(b.state==='erupt')-(a.state==='erupt')).slice(0,4)", ".sort((a,b)=>(b.state==='erupt')-(a.state==='erupt')||((b.flux||0)-(a.flux||0))).slice(0,8)", 'prioritize active magnetic regions')

# Each magnetic region has its own stable shape parameters. Both endpoints
# remain rooted in the same bipolar region; dimensions and asymmetry vary with
# its flux and seed rather than stamping the same elliptical arc everywhere.
viewer=rep(viewer,'float footL=max(s*.7,.001),footH=max(s*.52*mix(.025,1.3,growth),.001),crossWidth=max(s*.055,.0005);', '''float shape=uRopeLife[i].z, strength=uRopeLife[i].w;
  float footL=max(s*.7,.001),footH=max(s*mix(.30,.85,shape)*mix(.025,1.3,growth),.001),crossWidth=max(s*mix(.035,.085,strength),.0005);''', 'individual arc dimensions')
viewer=rep(viewer,'float elliptical=length(vec2(path,height));\n  float offset=(elliptical-1.0-sway)/.13;', '''float base=max(0.0,1.0-path*path);
  float archProfile=pow(base,mix(.38,1.05,shape))*(1.0+(shape-.5)*.55*path);
  float offset=(height-archProfile-sway*base)/mix(.065,.14,strength);''', 'individual anchored arc geometry')
viewer=rep(viewer,'Math.max(.05,(r.buildDuration||86400)/86400),0,0);', 'Math.max(.05,(r.buildDuration||86400)/86400),Math.max(0,Math.min(1,(r.seed||0)/6.28)),Math.max(0,Math.min(1,Math.log10(Math.max(1,r.flux||1e21)/1e21)/1.5)));', 'individual region morphology inputs')
viewer=rep(viewer,'if(r.n>1.5&&a>.3){', 'if(r.n>1.5&&a>(.3+.9*StarSimMagHash(r.ev.flux-r.ev.t))){', 'region-specific instability onset')

from patch_weather import apply_weather
viewer=apply_weather(viewer,root)
from patch_stellar_visual import apply_visual
viewer=apply_visual(viewer)

# Use fixed rays and segment midpoints. The horizontal integration distance
# also contributes to the density footprint, notably on grazing rays.
cloud_start=viewer.index('/* PlanetAtmoSim 3:')
cloud_end=viewer.index('root.PlanetAtmoSim=Object.freeze',cloud_start)
cloud_view=viewer[cloud_start:cloud_end]
def cloud_patch(before,after,description):
    global cloud_view
    cloud_view=rep(cloud_view,before,after,description)

cloud_patch('  // per-pixel, per-frame white noise for the ray offset (structured noise patterns alias into streaks along the rays)\n  float ign(vec2 c){return fract(dot(floor(c),vec2(.7548776662,.5698402910))+.5);}\n',
    '', 'remove atmospheric pixel dither')
cloud_patch('layout(location=2) out highp vec4 outMotion;', '', 'remove cloud motion output')
cloud_patch(',uLightSteps,uFrame,uHistW;uniform highp sampler2D uPrevLight,uPrevTrans;uniform vec2 uJitter,uWSize;uniform float uLod;uniform vec2 uSunCos;float gCW=0.0,gCT=0.0;',
    ',uLightSteps;uniform vec2 uWSize;uniform float uLod;uniform vec2 uSunCos;', 'remove shader history uniforms')
cloud_patch('bool gEmptyCol=false;', '', 'drop the unused empty-column flag')
cloud_patch('{gEmptyCol=true;return false;}', 'return false;', 'keep the empty weather-column rejection')
cloud_patch('hzOut=.5;gEmptyCol=false;', 'hzOut=.5;', 'remove the density flag reset')
cloud_patch('bool em=gEmptyCol;', '', 'remove the light-pass flag save')
cloud_patch('gIce=ice;gEmptyCol=em;', 'gIce=ice;', 'restore the current cloud phase after light sampling')
cloud_patch('float N=uSteps,j=ign(gl_FragCoord.xy+7.0);','float N=uSteps;', 'fixed air-segment sampling')
cloud_patch('t=mix(t0,t1,j);','t=(t0+t1)*.5;', 'air-segment midpoint')
cloud_patch('float t=a,j=ign(gl_FragCoord.xy);int empty=0,lc=0;float hz;bool first=true;',
    'float t=a;int empty=0,lc=0;float hz;', 'fixed cloud-segment sampling')
cloud_patch('''      // vertical extent per step <= 0.3 km so thin decks are never stepped over (steep rays), grazing rays keep long steps
      float vz=abs(dot(rd,normalize(uCamera+rd*t))),ds=clamp(min(max(t,a0)*kf,.4/max(vz,.06)),minS,max(minS,maxS));if(first){t+=ds*j;first=false;if(t>=b)break;}
      vec3 p=uCamera+rd*t;float fp=max(cone*t,.002),d=cloudDensity(p,fp,hz);
      vec3 e,s;airProps(p,phR,phM,e,s);
      if(d>.0005){if(empty>2){t-=ds*min(float(empty),3.0)*.6;empty=0;continue;}empty=0;vec3 col=mix(uColLow,uColHigh,gIce);''',
    '''      float vz=abs(dot(rd,normalize(uCamera+rd*t)));
      float ds=clamp(min(max(t,a0)*kf,.4/max(vz,.06)),minS,max(minS,maxS));
      float endT=min(b,t+ds),sampleT=(t+endT)*.5;
      vec3 p=uCamera+rd*sampleT;
      float along=(endT-t)*sqrt(max(0.0,1.0-vz*vz));
      float fp=max(.002,max(cone*sampleT,along*.35)),d=cloudDensity(p,fp,hz);
      vec3 e,s;airProps(p,phR,phM,e,s);
      if(d>.0005){empty=0;vec3 col=mix(uColLow,uColHigh,gIce);''', 'integrate the cloud interval around its midpoint')
cloud_patch('''      else{empty++;if(empty>1)ds*=gEmptyCol?min(4.0,1.0+float(empty)*.5):min(1.4,1.0+float(empty)*.1);}
      float l0=dot(tr,vec3(.3,.5,.2));stepMedium(e,s,min(ds,b-t),tr,li);if(d>.0005){float dA=max(0.0,l0-dot(tr,vec3(.3,.5,.2)));gCW+=dA;gCT+=dA*t;}t+=ds;}}''',
    '''      stepMedium(e,s,endT-t,tr,li);t=endT;}}''', 'advance the ray exactly once per integrated interval')
cloud_patch('int empty=0,lc=0;', 'int lc=0;', 'remove cloud backtracking counter')
cloud_patch('if(d>.0005){empty=0;vec3 col=', 'if(d>.0005){vec3 col=', 'remove cloud backtracking state')
cloud_patch('vec2 uvJ=vUv+uJitter*.5;', 'vec2 uvJ=vUv;', 'sample low-resolution pixel centers')
cloud_patch('// footprint of a full-resolution pixel: the temporal resolve reconstructs full resolution, so detail is selected for it',
    '// Use the actual march pixel footprint to filter sub-pixel density detail.', 'cloud footprint comment')
cloud_patch('''    float tg=rayLimit<1.e9?rayLimit:(ground.y>=ground.x&&ground.x>0.0?ground.x:1.e5),cd=gCW>.02?gCT/gCW:tg;
    outRadiance=vec4(max(vec3(0.0),li),depth);outTransmission=vec4(tr*gtint,gmod);outMotion=vec4(gCW>.25?cd:tg,gCW,0.0,1.0);''',
    '''    outRadiance=vec4(max(vec3(0.0),li),depth);outTransmission=vec4(tr*gtint,gmod);''', 'emit only cloud radiance and transmission')
cloud_patch('uFrame:{value:0},uHistW:{value:0},', '', 'drop frame-based atmosphere inputs')
cloud_patch('uJitter:{value:new T.Vector2()},', '', 'drop atmospheric screen jitter')
cloud_patch('uLod:{value:1},', 'uLod:{value:2.5},', 'preserve atmosphere detail filtering')
cloud_patch('uPrevLight:{value:null},uPrevTrans:{value:null},', '', 'drop atmospheric history texture inputs')
cloud_patch('const targets=is3D?mkT(3,T.NearestFilter):null,hist=is3D?[mkT(2,T.LinearFilter),mkT(2,T.LinearFilter)]:null;let frame=0,histN=0,histKey=\'\',histValid=false;',
    'const targets=is3D?mkT(2,T.NearestFilter):null,resolved=is3D?mkT(2,T.LinearFilter):null;', 'use one spatial reconstruction target')
cloud_patch('  const prevCam=new T.Matrix4(),prevProj=new T.Matrix4(),prevPos=new T.Vector3();\n', '', 'remove atmospheric reprojection state')

# Reconstruct radiance and transmission from the current sample positions,
# giving samples across a terrain depth discontinuity less weight.
resolve_start=cloud_view.index('  // Temporal resolve:')
resolve_end=cloud_view.index('  const resScene=',resolve_start)
cloud_view=cloud_view[:resolve_start]+'''   const resU={uCurL:{value:null},uCurT:{value:null},uDepth:{value:target.depthTexture},uLowSize:{value:new T.Vector2(1,1)}};
   const resMat=is3D?new T.ShaderMaterial({glslVersion:T.GLSL3,depthTest:false,depthWrite:false,uniforms:resU,vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}',fragmentShader:`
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
    }`}):null;
'''+cloud_view[resolve_end:]
cloud_patch('const sB=Math.max(nB0,Math.min(3,dyn.s)),nB=sB>2.5?3:2,w=Math.max(1,Math.ceil(size.x/sB)),h=Math.max(1,Math.ceil(size.y/sB));let resized=false;if(targets.width!==w||targets.height!==h){targets.setSize(w,h);resized=true}for(const t of hist)if(t.width!==size.x||t.height!==size.y){t.setSize(size.x,size.y);resized=true}',
    'const sB=Math.max(nB0,Math.min(3,dyn.s)),w=Math.max(1,Math.ceil(size.x/sB)),h=Math.max(1,Math.ceil(size.y/sB));if(targets.width!==w||targets.height!==h)targets.setSize(w,h);if(resolved.width!==size.x||resolved.height!==size.y)resolved.setSize(size.x,size.y);',
    'size atmospheric render targets')
sample_start=cloud_view.index('   // sub-pixel cycle')
sample_end=cloud_view.index('   finally{renderer.setRenderTarget(old);renderer.toneMapping=tone}',sample_start)
cloud_view=cloud_view[:sample_start]+'''    resU.uCurL.value=targets.texture[0];resU.uCurT.value=targets.texture[1];resU.uLowSize.value.set(w,h);
    compU.uLight.value=resolved.texture[0];compU.uTrans.value=resolved.texture[1];stats.resolve='depth-weighted spatial upsampling';stats.cloudMarch={scale:sB,gpuMs:dyn.ms==null?null:+dyn.ms.toFixed(2),base:dyn.base,resets:dyn.resets||0};
    const old=renderer.getRenderTarget(),tone=renderer.toneMapping;
    try{renderer.setRenderTarget(target);renderer.toneMapping=T.NoToneMapping;renderer.render(world,viewCamera);renderer.setRenderTarget(targets);const dq=dynBegin();renderer.render(scene,camera);dynEnd(dq);renderer.setRenderTarget(resolved);renderer.render(resScene,camera);renderer.setRenderTarget(old);renderer.toneMapping=tone;renderer.render(compScene,camera);}
'''+cloud_view[sample_end:]
cloud_patch('if(hist)hist.forEach(t=>t.dispose());','if(resolved)resolved.dispose();','dispose the atmosphere reconstruction target')
from patch_planet_clouds import apply_planet_clouds, apply_weather_physics
cloud_view=apply_planet_clouds(cloud_view,root/'work')
viewer=apply_weather_physics(viewer[:cloud_start]+cloud_view+viewer[cloud_end:])

# The embedded viewer still serves catalog messages when hidden, but has
# no visible frame to draw. Avoid running terrain or stellar rendering in
# parallel with the editor until the user switches to that viewport.
viewer=rep(viewer,'if(document.hidden||contextLost){lastTime=now;return;}',
    'if(document.hidden||contextLost||window.frameElement?.style.display==="none"){lastTime=now;return;}',
    'skip rendering in the hidden embedded viewer')
outer=rep(outer,'#timeWindow{width:440px;height:auto;',
    '#timeWindow{z-index:245;width:440px;height:auto;',
    'keep time controls above the open builder')
outer=rep(outer,'Komposit: sichtbare Scheibe + EUV-Plasma',
    'Komposit: Photosphäre, Chromosphäre und Plasma',
    'describe the included chromospheric emission')

from patch_cloud_lab import add_cloud_lab
outer, viewer = add_cloud_lab(outer, viewer, root/'work', rep)

# Include attribution in the standalone file, which can be distributed separately.
meteoros_notice=(root/'work/Meteoros-LICENSE.txt').read_text(encoding='utf-8-sig')
outer=outer.replace('<head>', '<head>\n<!-- Meteoros cloud shader portions (MIT)\n'+meteoros_notice+'-->\n', 1)

encoded=base64.b64encode(viewer.encode('utf8')).decode('ascii')
m=re.search(r'(<script[^>]*id="__viewer64"[^>]*>)(.*?)(</script>)',outer,re.S)
outer=outer[:m.start(2)]+encoded+outer[m.end(2):]
(root/'work/star_time_viewer.html').write_text(viewer,encoding='utf8')
(root/'outputs/StarSim_Zeit_und_Plasma.html').write_text(outer,encoding='utf8')
print('Built StarSim_Zeit_und_Plasma.html')
