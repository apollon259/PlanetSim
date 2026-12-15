"""Applied by patch_time_plasma.py before packaging the viewer."""
def apply_weather(viewer, root):
    def rep(a,b):
        nonlocal viewer
        assert viewer.count(a)==1, (a[:90],viewer.count(a))
        viewer=viewer.replace(a,b,1)
    def rep_mag(a,b):
        # The editor and its blob worker contain identical magnetism sources.
        nonlocal viewer
        assert viewer.count(a)==2, (a[:90],viewer.count(a))
        viewer=viewer.replace(a,b)
    rep_mag('function tri(a, b, c, d, x, n) { const cp2 = new Float64Array(n), dp = new Float64Array(n);',
        'const cp2 = new Float64Array(NL), dp = new Float64Array(NL);\n    function tri(a, b, c, d, x, n) {')
    rep_mag('const rowBuf = new Float64Array(NL);', '''const rowBuf = new Float64Array(NL);
    const faceCosNorth = Float64Array.from(lat,l=>Math.cos(l+DPHI/2));
    const faceCosSouth = Float64Array.from(lat,l=>Math.cos(l-DPHI/2));
    const faceVelocity = Float64Array.from(lat,l=>v0*Math.sin(2*(l+DPHI/2)));''')
    rep_mag('const lf = lat[j] + DPHI / 2, v = v0 * Math.sin(2 * lf), cf = Math.cos(lf);',
        'const v = faceVelocity[j], cf = faceCosNorth[j];')
    rep_mag('const cn = Math.cos(lat[j] + DPHI / 2), cs = Math.cos(lat[j] - DPHI / 2);',
        'const cn = faceCosNorth[j], cs = faceCosSouth[j];')
    rep_mag('    function fit(B) {\n      // coefficients of Br', '''    const longitudeCos=[],longitudeSin=[];
    for(let i=0;i<NL;i+=2){
      const longitude=(i+.5)*DLAM;
      longitudeCos[i]=Float64Array.from({length:lmax+1},(_,m)=>Math.cos(m*longitude));
      longitudeSin[i]=Float64Array.from({length:lmax+1},(_,m)=>Math.sin(m*longitude));
    }
    const pointCos=new Float64Array(lmax+1),pointSin=new Float64Array(lmax+1);
    function fit(B) {
      // coefficients of Br''')
    rep_mag('const b = B[j * NL + i], ph = (i + .5) * DLAM; for (let m = 0; m <= lmax; m++) { cm[m] += b * Math.cos(m * ph); sm[m] += b * Math.sin(m * ph); }',
        'const b = B[j * NL + i],cs=longitudeCos[i],sn=longitudeSin[i]; for (let m = 0; m <= lmax; m++) { cm[m] += b * cs[m]; sm[m] += b * sn[m]; }')
    rep_mag('      let br = 0, bt = 0, bp = 0;', '''      for(let m=0;m<=lmax;m++){pointCos[m]=Math.cos(m*ph);pointSin[m]=Math.sin(m*ph);}
      let br = 0, bt = 0, bp = 0;''')
    rep_mag('const c = Math.cos(m * ph), sn = Math.sin(m * ph), gc =', 'const c = pointCos[m], sn = pointSin[m], gc =')
    rep_mag('  function legendre(lmax, x, P, dP) {', '''  const legendreConstants=new Map();
  function legendre(lmax, x, P, dP) {
    let factors=legendreConstants.get(lmax);
    if(!factors){
      const diagonal=new Float64Array(lmax+1),a=[],b=[],derivative=[];
      for(let l=0;l<=lmax;l++){
        diagonal[l]=l?Math.sqrt((2*l-1)/(2*l)):0;
        a[l]=new Float64Array(l+1);b[l]=new Float64Array(l+1);derivative[l]=new Float64Array(l+1);
        for(let m=0;m<=l;m++){
          derivative[l][m]=Math.sqrt(l*l-m*m);
          if(m===l)continue;
          a[l][m]=(2*l-1)/derivative[l][m];
          b[l][m]=l-1>=m?Math.sqrt(((l-1)*(l-1)-m*m)/(l*l-m*m)):0;
        }
      }
      factors={diagonal,a,b,derivative};legendreConstants.set(lmax,factors);
    }''')
    rep_mag(' * Math.sqrt((2 * m - 1) / (2 * m)) * (m === 1 ? Math.SQRT2 : 1);',
        ' * factors.diagonal[m] * (m === 1 ? Math.SQRT2 : 1);')
    rep_mag('const a = (2 * l - 1) / Math.sqrt(l * l - m * m), b = l - 1 >= m ? Math.sqrt(((l - 1) * (l - 1) - m * m) / (l * l - m * m)) : 0;',
        'const a=factors.a[l][m],b=factors.b[l][m];')
    rep_mag(' - Math.sqrt(l * l - m * m) * (l - 1 >= m ?',
        ' - factors.derivative[l][m] * (l - 1 >= m ?')
    radial_start='    function fr(l, r) { const q = Math.pow(1 / rss, 2 * l + 1);'
    radial_end='    const P2 = [], dP2 = [];'
    radial=viewer[viewer.index(radial_start):viewer.index(radial_end,viewer.index(radial_start))]
    rep_mag(radial,'''    const rssPower=Float64Array.from({length:lmax+1},(_,l)=>Math.pow(1/rss,l+2));
    const divisor=Float64Array.from({length:lmax+1},(_,l)=>l+1+l*Math.pow(1/rss,2*l+1));
''')
    rep_mag('const a = fr(l, r), b = ft(l, r);', '''const decaying=Math.pow(r,-(l+2)),rising=Math.pow(r/rss,l-1);
        const a=((l+1)*decaying+l*rising*rssPower[l])/divisor[l];
        const b=(decaying-rising*rssPower[l])/divisor[l];''')
    rep('  const DISC_FS = `', (root/'work/stellar_weather.js').read_text(encoding='utf8')+'\n  const DISC_FS = `')
    rep('uniform vec4 uCellPhase,uTimeTex;', 'uniform sampler3D uPlasmaVolume[8];uniform vec4 uVolumeMin[8],uVolumeSpan[8],uVolumeShape[8],uEjecta[8],uEjectaCenter[8],uEjectaAxis[8];uniform vec2 uEjectaShape[8];uniform sampler2D uStrands,uStrandPlasma,uSurfaceState;uniform vec4 uThermal[8];\nuniform vec4 uCellPhase,uTimeTex;')
    rep('float convT(vec3 x,float fp){', '''vec3 surfaceState(vec3 x){vec3 d=normalize(x);return texture(uSurfaceState,vec2(fract(atan(d.z,d.x)/(2.0*PI)),asin(clamp(d.y,-1.0,1.0))/PI+.5)).rgb;}
float convT(vec3 x,float fp){
 vec3 thermal=surfaceState(x);
 x+=normalize(x)*((thermal.g-.5)*uG*1.5);''')
    rep(' return v;}\n// ---------- photosphere', ' return v*(.65+.7*thermal.r);}\n// ---------- photosphere')
    rep('float mottling=(macroN.r-.43)*mix(.34,1.15,hot)+(macroN.b-.43)*.12;', '''vec3 thermal=surfaceState(nd);
  float mottling=(thermal.r-.5)*mix(.42,.14,hot)+(thermal.b-.5)*.18;
  mottling+=(macroN.r-.43)*mix(.08,.18,hot);''')
    start=viewer.index('vec4 rope(vec3 P)')
    end=viewer.index('float tone(float l)',start)
    viewer=viewer[:start]+(root/'work/plasma_volume.glsl').read_text(encoding='utf8')+viewer[end:]
    rep('vec4 rp=((uOff&1)!=0||!ropeRay)?vec4(0.0):rope(Pm);','vec4 rp=vec4(0.0);')
    rep(' col+=em;col*=exp2(uExp);', '''
 vec4 strands=(uOff&1)!=0?vec4(0.0):integratePlasmaVolume(ray,tP>=0.0?tP:1e6);
 if(F==1){vec3 pc=mix(vec3(1.0,.20,.025),vec3(.68,.80,1.0),smoothstep(6500.0,18000.0,uTeff));em+=uPlasma*pc*(strands.x*1.4+strands.y*2.2+strands.z*.65)*60.0;}
 else if(F==2){col*=exp(-strands.x*12.0);em+=vec3(1.0,.12,.07)*strands.x*110.0;}
 else if(F==3){em+=vec3(1.0,.66,.20)*(strands.z*.8+strands.y)*60.0;}
 else {em+=vec3(1.0,.42,.18)*(strands.x+strands.z*.6+strands.y)*60.0;}
 col+=em;col*=exp2(uExp);''')
    rep('e=euv(cn.x,cn.y)*.16+vec3(1.0,.75,.3)*rp.y*.25;', 'e=euv(cn.x,cn.y)*.08+vec3(1.0,.63,.18)*(rp.z*.8+rp.y*.25);')
    rep('ch*.18+rp.x*.25','ch*.18+rp.x*.25+rp.z*.4')
    # Stable slot identities are owned by the state model. No top-flux resort.
    start=viewer.index('      { const ageAtFrame=r=>')
    end=viewer.index('      root.__starStats = stats;',start)
    viewer=viewer[:start]+'''      const rotationAxis=V3(0,1,0);
      const bodyCamera=U.uCam.value.clone().applyAxisAngle(rotationAxis,rot);
      const bodyForward=fwd.clone().applyAxisAngle(rotationAxis,rot);
      const origin=[bodyCamera.x,bodyCamera.y,bodyCamera.z];
      const weatherStates=weather.advance(renderTime,ropeSamples,180,{
        origin,forward:[bodyForward.x,bodyForward.y,bodyForward.z],halfFov:Math.atan(tanH*Math.max(1,o.aspect))});
      ropeSamples.length=0;
      for(let i=0;i<plasmaVolumes.length;i++){
        const version=weather.slotVersions[i];
        if(!version||uploadVersions[i]===version)continue;
        if(plasmaVolumes[i]===emptyPlasma)plasmaVolumes[i]=makePlasmaTexture(weather.volumeSlice(i),128);
        else{plasmaVolumes[i].image.data=weather.volumeSlice(i);plasmaVolumes[i].needsUpdate=true;}
        uploadVersions[i]=version;
      }
      strandTex.needsUpdate=true;strandPlasmaTex.needsUpdate=true;surfaceTex.needsUpdate=true;
      const outflows=weather.visibleEjecta(origin);
      for(let i=0;i<8;i++){
        const e=outflows[i];
        U.uEjecta.value[i].set(e?.heightR||0,e?.widthR||0,e?.density||0,e?.ageS||0);
        if(e){U.uEjectaCenter.value[i].set(...e.direction,0);U.uEjectaAxis.value[i].set(...e.axis,e.id);
          U.uEjectaShape.value[i].set(e.aspect,e.skew);}
      }
      U.uRopeN.value=8;stats.erupting=outflows.length;stats.outflows=outflows;
      weatherStates.forEach((s,i)=>{
        if(!s){U.uThermal.value[i].set(0,0,0,0);U.uRope.value[i].set(1,0,0,0);U.uRopeA.value[i].set(0,1,0,-1);return;}
        const erupt=s.eruptAge>=0;
        const box=weather.bounds[i];
        if(box){U.uVolumeMin.value[i].set(...box.lo,0);U.uVolumeSpan.value[i].set(...box.span,0);}
        U.uVolumeShape.value[i].set(s.size,s.height,s.shear,0);
        U.uRope.value[i].set(...s.direction,s.size*(1+(erupt?s.eruptAge/3600:0)));
        U.uRopeA.value[i].set(...s.axis,erupt?Math.min(.999,s.eruptAge/14400):-1);
        U.uThermal.value[i].set(s.temperatureMK,s.mass,s.ageS,s.footHeating);
      });
      stats.weatherRegions=weatherStates.filter(Boolean);stats.weatherModel='field-volume-transport-v3';
      stats.volumeBuildPending=weather.volumeBuildPending;
''' + viewer[end:]
    rep('    const volMat = new T.RawShaderMaterial', '''    let weather=null;
    function makePlasmaTexture(data,edge){
      const tex=new T.Data3DTexture(data,edge,edge,edge);
      tex.format=T.RGBAFormat;tex.type=T.UnsignedByteType;
      tex.minFilter=tex.magFilter=T.LinearFilter;tex.unpackAlignment=1;tex.needsUpdate=true;
      return tex;
    }
    const emptyPlasma=makePlasmaTexture(new Uint8Array(4),1);
    const plasmaVolumes=Array(8).fill(emptyPlasma),uploadVersions=new Uint32Array(8);
    U.uPlasmaVolume={value:plasmaVolumes};
    U.uVolumeMin={value:Array.from({length:8},()=>V4(0,0,0,0))};
    U.uVolumeSpan={value:Array.from({length:8},()=>V4(1,1,1,0))};
    U.uVolumeShape={value:Array.from({length:8},()=>V4(0,0,0,0))};
    U.uEjecta={value:Array.from({length:8},()=>V4(0,0,0,0))};
    U.uEjectaCenter={value:Array.from({length:8},()=>V4(0,0,0,0))};
    U.uEjectaAxis={value:Array.from({length:8},()=>V4(0,0,0,0))};
    U.uEjectaShape={value:Array.from({length:8},()=>new T.Vector2(1,0))};
    const strandTex=new T.DataTexture(new Float32Array(204*8*4),204,8,T.RGBAFormat,T.FloatType);
    strandTex.minFilter=strandTex.magFilter=T.NearestFilter;strandTex.needsUpdate=true;
    const strandPlasmaTex=new T.DataTexture(new Float32Array(204*8*4),204,8,T.RGBAFormat,T.FloatType);
    strandPlasmaTex.minFilter=strandPlasmaTex.magFilter=T.NearestFilter;strandPlasmaTex.needsUpdate=true;
    U.uStrandPlasma={value:strandPlasmaTex};
    const surfaceTex=new T.DataTexture(new Float32Array(64*32*4),64,32,T.RGBAFormat,T.FloatType);
    surfaceTex.minFilter=surfaceTex.magFilter=T.LinearFilter;surfaceTex.wrapS=T.RepeatWrapping;surfaceTex.needsUpdate=true;
    U.uStrands={value:strandTex};U.uSurfaceState={value:surfaceTex};
    U.uThermal={value:Array.from({length:8},()=>V4(0,0,0,0))};
    const volMat = new T.RawShaderMaterial''')
    rep('      const epoch=++workerEpoch; pausedAdvance=false;', '''      const epoch=++workerEpoch; pausedAdvance=false;
      weather?.dispose();
      for(const tex of plasmaVolumes)if(tex!==emptyPlasma)tex.dispose();
      plasmaVolumes.fill(emptyPlasma);uploadVersions.fill(0);
      weather=createStellarWeather(st);strandTex.image.data=weather.points;strandPlasmaTex.image.data=weather.plasma;surfaceTex.image.data=weather.heat;''')
    rep('    let weather=null;', '''    let weather=null;
    const FIELD_STEP_S=1800;
    let ropeSamples=[],magneticReadyS=0,workerRequestedS=0;
    let renderedAtS=0,frozenAtS=null,pausedTargetS=null;''')
    rep('pausedAdvance=false;\n      weather?.dispose();', '''pausedAdvance=false;ropeSamples=[];magneticReadyS=0;workerRequestedS=0;
      renderedAtS=0;frozenAtS=null;pausedTargetS=null;
      weather?.dispose();''')
    rep('stats.messageAtSim = simTime; stats.mapAtSim=', '''if(Number.isFinite(m.simT)){
          magneticReadyS=Math.max(magneticReadyS,m.simT);
          for(const sample of m.fieldSamples||[])ropeSamples.push(...sample);
          for(const r of ropes)ropeSamples.push(r.manual&&r.state==='erupt'
            ? {...r,manualReleaseS:r.releaseS} : r);
          if(magneticReadyS>=simTime)pausedAdvance=false;
        }
        stats.messageAtSim = simTime; stats.mapAtSim=''')
    rep('(simTime-corBlendStart)/corBlendDuration));\n          const old=', '((m.simT??simTime)-corBlendStart)/corBlendDuration));\n          const old=')
    rep('corBlendStart=simTime;U.uCorBlend.value=0;', 'corBlendStart=m.simT??simTime;U.uCorBlend.value=0;')
    rep('if((m.backlogS||0)<60&&workerAccum<60)pausedAdvance=false;', 'if(magneticReadyS>=simTime)pausedAdvance=false;')
    start=viewer.index('      if (worker && !pending && (timeScale>0||pausedAdvance)')
    end=viewer.index('      const cl = Math.cos(o.latitudeRad)',start)
    viewer=viewer[:start]+'''      const targetFieldS=Math.ceil(simTime/FIELD_STEP_S)*FIELD_STEP_S;
      const messageInterval=targetFieldS-magneticReadyS>2*FIELD_STEP_S?24:80;
      if(worker&&!pending&&(timeScale>0||pausedAdvance)&&magneticReadyS<targetFieldS&&now-lastWorkerSend>messageInterval){
        const step=Math.max(0,targetFieldS-workerRequestedS);
        workerRequestedS+=step;
        pending=true;lastWorkerSend=now;workerAccum=0;
        worker.postMessage({type:'step',dt:step});
      }
      // The region solver consumes all queued field samples before advancing.
      if(timeScale>0){frozenAtS=null;pausedTargetS=null;}
      else if(pausedTargetS===null&&frozenAtS===null)frozenAtS=renderedAtS;
      const renderTime=frozenAtS??Math.min(simTime,magneticReadyS);
      renderedAtS=renderTime;
      if(timeScale===0&&pausedTargetS!==null&&renderTime>=pausedTargetS){
        frozenAtS=renderTime;pausedTargetS=null;
      }
''' + viewer[end:]
    start=viewer.index('      // the map frame rotates with the mean rotation')
    end=viewer.index('      const weatherStates=weather.advance',start)
    viewer=viewer[:start]+viewer[start:end].replace('simTime','renderTime')+viewer[end:]
    rep('const lag=(stats.backlogDays||0)+workerAccum/86400;', 'const lag=Math.max(0,simTime-magneticReadyS)/86400;')
    rep('backlogS:Math.max(0,(stats.backlogDays||0)*86400+workerAccum),',
        'weatherSimTimeS:renderedAtS,backlogS:Math.max(0,simTime-magneticReadyS),')
    rep('pausedAdvance=pausedAdvance||n>0;}, reset:',
        'pausedAdvance=pausedAdvance||n>0;if(n>0){frozenAtS=null;pausedTargetS=simTime;}}, reset:')
    rep('advance: seconds=>{const v=Number(seconds),n=Number.isFinite(v)?Math.max(0,v):0;simTime+=n;',
        'advance: (seconds,fromDisplayed=false)=>{const v=Number(seconds),n=Number.isFinite(v)?Math.max(0,v):0;if(fromDisplayed&&n>0&&pausedTargetS===null)simTime=renderedAtS;simTime+=n;')
    rep('reset:()=>{simTime=0;workerAccum=0;pausedAdvance=false;key=null;}',
        'reset:()=>{simTime=0;renderedAtS=0;workerAccum=0;pausedAdvance=false;key=null;}')
    rep('uniforms, get simTime() { return simTime; } };',
        'uniforms, get displayedTime() { return renderedAtS; }, get simTime() { return simTime; } };')
    rep("body:'star',state:'live',simTimeS:starView.simTime,scale:",
        "body:'star',state:'live',simTimeS:starView.displayedTime,requestedSimTimeS:starView.simTime,scale:")
    rep("if(starMode&&starView)starView.advance(+v||3600);",
        "if(starMode&&starView)starView.advance(+v||3600,planetAtmo.timeScale===0);")
    rep('busy=false,ropes=[],eruptions=0,pfReady=false,baseT=null;',
        'busy=false,ropes=[],eruptions=0,pfReady=false,baseT=null,nextRegionId=0,fieldSampleS=null;\nconst FIELD_STEP_S=1800,FIELD_FIT_S=6*3600;')
    rep('e._rope=1;const sep=', 'e._rope=++nextRegionId;const sep=')
    rep('const ev={t:sft.t,lat,lon,flux:1e22,lead:1};', 'const ev={t:sft.t,lat,lon,flux:1e22,lead:1,_rope:++nextRegionId};')
    rep(' return {c,ax,sep:r.sep,h:r.h,state:r.state,', ''' const halfLon=r.sep*.5*Math.cos(tilt)/Math.max(Math.cos(q.lat),.2),halfLat=r.sep*.5*Math.sin(tilt);
 const footpoints=[dirOf(q.lat-halfLat,q.lon+halfLon),dirOf(q.lat+halfLat,q.lon-halfLon)];
 const s2=Math.sin(q.lat)**2;
 const driftRadS=2*Math.PI/(P.periodD*DAY)*(P.differential??.2)*(.3-.6*s2-.4*s2*s2);
 return {id:r.ev._rope,birthS:r.t0-baseT,geometrySampleS:sft.t-baseT,fieldSampleS:r.fieldSampleS??null,
  magneticFieldAtS:fieldSampleS,releaseS:r.manualReleaseS??null,fluxWb:r.ev.flux*1e-8,leadPolarity:r.ev.lead,footpoints,driftRadS,c,ax,sep:r.sep,h:r.h,state:r.state,''')
    rep('r.n=decayIndex(q.lat,q.lon,r.h);', 'r.n=decayIndex(q.lat,q.lon,r.h);r.fieldSampleS=now-baseT;')
    rep('if(loops){lastLoops=Date.now();pf.fit(sft.B);pfReady=true;const L=', 'if(loops&&ropes.length){const L=')
    rep('baseT=sft.t;pf=StarSimMag.createPFSS(24,2.5);post(true);return;', 'baseT=sft.t;pf=StarSimMag.createPFSS(24,2.5);fitField();updateRopes(self.P);post(true);return;')
    start=viewer.index(" if(m.type==='step'&&sft){acc+=m.dt;")
    end=viewer.index('const map=new Float32Array(sft.B);const msg=',start)
    viewer=viewer[:start]+''' if(m.type==='step'&&sft){
  acc+=m.dt;
  const t0=Date.now(),samples=[];
  let fit=false;
  while(acc+1e-7>=FIELD_STEP_S&&(!samples.length||Date.now()-t0<45)){
   sft.step(FIELD_STEP_S);acc=Math.max(0,acc-FIELD_STEP_S);
   fit=(sft.t-baseT)%FIELD_FIT_S===0;
   if(fit)fitField();
   updateRopes(self.P);samples.push(ropeMsg(self.P));
   if(fit)break;
  }
  if(!samples.length){self.postMessage({type:'idle',backlogS:acc});return;}
  post(fit,samples);
 }};
function fitField(){pf.fit(sft.B);pfReady=true;fieldSampleS=sft.t-baseT;}
function post(loops,fieldSamples=[]){''' + viewer[end:]
    rep('backlogS:acc,ropes:ropeMsg(self.P),eruptions}', 'backlogS:acc,ropes:ropeMsg(self.P),fieldSamples,eruptions}')
    corona_start=viewer.index(' if(loops&&ropes.length){const L=')
    corona_end=viewer.index(' self.postMessage(msg,tr);',corona_start)
    corona_body=viewer[corona_start:corona_end].split('{const L=',1)[1].split('  msg.cor=cd;',1)[0]
    corona_body=corona_body.replace('self.P','p')
    viewer=viewer[:corona_start]+''' if(loops&&ropes.length){
  msg.coronaField={g:pf.g,h:pf.h,t:sft.t,simT:msg.simT,
    events:sft.events.filter(e=>sft.t-e.t>=0&&sft.t-e.t<=2*DAY)};
 }
'''+viewer[corona_end:]
    rep(' self.postMessage(msg,tr);}})();', ''' self.postMessage(msg,tr);}
let coronaPF=null;
function renderCorona(m){
 const {field,p,map}=m;
 coronaPF??=StarSimMag.createPFSS(24,2.5);
 const pf=coronaPF,sft={B:map,R100:p.radiusM*100,t:field.t,events:field.events};
 for(let l=0;l<=pf.lmax;l++){pf.g[l].set(field.g[l]);pf.h[l].set(field.h[l]);}
 const L='''+corona_body.replace('arPos(e,p)','arPos(e,p,sft.t)')+'''
 self.postMessage({type:'corona',cor:cd,simT:field.simT},[cd.buffer]);
}
})();''')
    rep('function arPos(e,P){','function arPos(e,P,now=sft.t){')
    rep('(om-om0)*(sft.t-e.t)', '(om-om0)*(now-e.t)')
    rep(" if(m.type==='init'){const p=m.p;", " if(m.type==='render-corona'){renderCorona(m);return;}\n if(m.type==='init'){const p=m.p;")
    rep('    function start(st) {', '''    let coronaWorker=null,coronaParams=null,coronaFields=[],coronaPending=false,coronaResult=null;
    let coronaAppliedS=-1,coronaSampleS=0;
    function resetCorona(){
      coronaWorker?.terminate();coronaWorker=null;
      coronaFields=[];coronaResult=null;coronaPending=false;coronaAppliedS=-1;coronaSampleS=0;
    }
    function updateCorona(time,wanted){
      if(!wanted||!coronaParams)return;
      if(coronaResult&&coronaResult.simT<=time){
        const {cor,simT}=coronaResult;
        const alpha=Math.max(0,Math.min(1,(time-corBlendStart)/corBlendDuration));
        const old=corPrev.image.data,target=corTex.image.data;
        if(U.uCorReady.value<.5)corPrev.image.data=cor;
        else if(alpha===1)corPrev.image.data=target;
        else for(let i=0;i<old.length;i++)old[i]=Math.round(old[i]+(target[i]-old[i])*alpha);
        corPrev.needsUpdate=true;corTex.image.data=cor;corTex.needsUpdate=true;
        corBlendStart=time;coronaAppliedS=simT;coronaSampleS=simT;U.uCorReady.value=1;
        coronaResult=null;
      }
      if(coronaPending||coronaResult)return;
      const frame=coronaFields.findLast(item=>item.field.simT<=time&&item.field.simT>coronaAppliedS);
      if(!frame)return;
      if(!coronaWorker){
        const epoch=workerEpoch,url=URL.createObjectURL(new Blob([workerSource()],{type:'text/javascript'}));
        try {coronaWorker=new Worker(url);} finally {URL.revokeObjectURL(url);}
        coronaWorker.onmessage=({data})=>{
          if(epoch!==workerEpoch)return;
          coronaPending=false;coronaResult=data;
        };
        coronaWorker.onerror=e=>{
          if(epoch!==workerEpoch)return;
          coronaPending=false;coronaFields=[];coronaWorker.terminate();coronaWorker=null;
          root.__starSimErr=String(e.message||e);
        };
      }
      coronaPending=true;
      coronaWorker.postMessage({type:'render-corona',p:coronaParams,...frame});
    }
    function start(st) {
      resetCorona();coronaParams=null;''')
    rep("      worker.postMessage({ type: 'init', p });","      coronaParams=p;worker.postMessage({ type: 'init', p });")
    start=viewer.index('        if (m.cor) {')
    end=viewer.index('        {\n          // Determine a surface-area',start)
    viewer=viewer[:start]+'''        if(m.coronaField){
          coronaFields.push({field:m.coronaField,map:m.map});
          if(coronaFields.length>2)coronaFields.shift();
        }
'''+viewer[end:]
    rep('      U.uCorBlend.value=Math.max(0,Math.min(1,(renderTime-corBlendStart)', '''      updateCorona(renderTime,filt>=2||o.eclipse);
      U.uCorBlend.value=Math.max(0,Math.min(1,(renderTime-corBlendStart)''')
    rep('U.uCorElapsed.value=Math.max(0,renderTime-corBlendStart);',
        'U.uCorElapsed.value=Math.max(0,renderTime-coronaSampleS);')
    rep('vec4 c=mix(texture(uCorPrev,uvw),texture(uCor,uvw),uCorBlend);',
        'vec4 c=uCorReady>.5?mix(texture(uCorPrev,uvw),texture(uCor,uvw),uCorBlend):vec4(0.0);')
    rep('if(h1>0.0&&(F!=1||uOccult>.5||(uPlasma>.001&&(uRopeN>0||uCorReady>.5||uWind>.001))))',
        'if(h1>0.0&&(F!=1||uOccult>.5||(uPlasma>.001&&uWind>.001)))')
    rep('vec2 cn=(uOff&2)!=0?vec2(0.0):corona(Pm);',
        'vec2 cn=((uOff&2)!=0||F==2||(F==1&&uOccult<.5))?vec2(0.0):corona(Pm);')
    map_start=viewer.index('        mapTex.image.data.set(m.map);')
    map_end=viewer.index('        if(m.coronaField){',map_start)
    map_upload=viewer[map_start:map_end].replace(' stats.backlogDays = (m.backlogS||0) / 86400;', '')
    viewer=viewer[:map_start]+'''        stats.backlogDays=(m.backlogS||0)/86400;
'''+viewer[map_end:]
    spot_start=viewer.index('        {\n          // Determine a surface-area')
    spot_end=viewer.index('        const priorAges=',spot_start)
    spot_upload=viewer[spot_start:spot_end]
    spot_upload=spot_upload.replace(
        'const q=j*NL+i; b8[q]=Math.min(255,Math.round(Math.abs(mp[q])*scale/1500*255));\n            const B=b8[q]*1500/255,',
        '''const q=j*NL+i,offset=q*4,field=Math.abs(mp[q]);
            const west=mp[j*NL+(i+NL-1)%NL],east=mp[j*NL+(i+1)%NL];
            const south=mp[Math.max(0,j-1)*NL+i],north=mp[Math.min(NB-1,j+1)*NL+i];
            const gradient=.5*(Math.abs(east-west)+Math.abs(north-south));
            b8[offset]=Math.min(255,Math.round(field*scale/1500*255));
            b8[offset+1]=Math.min(255,Math.round(Math.log1p(field*.5)*62.02));
            b8[offset+2]=Math.min(255,Math.round(Math.log1p(gradient*.1)*94.17));
            const B=b8[offset]*1500/255,''')
    assert 'offset+2' in spot_upload
    rep('new T.DataTexture(new Uint8Array(NL * NB), NL, NB, T.RedFormat, T.UnsignedByteType); map8.',
        'new T.DataTexture(new Uint8Array(NL * NB * 4), NL, NB, T.RGBAFormat, T.UnsignedByteType); map8.')
    viewer=viewer[:spot_start]+viewer[spot_end:]
    rep('    function start(st) {', '''    const magneticMaps=[];
    function updateMagneticMap(st,time){
      const available=magneticMaps.findLastIndex(message=>message.simT<=time);
      if(available<0)return;
      const m=magneticMaps[available];
      magneticMaps.splice(0,available+1);
      stats.mapAtSim=m.simT;
'''+map_upload+spot_upload+'''    }
    function start(st) {
      magneticMaps.length=0;''')
    rep('          magneticReadyS=Math.max(magneticReadyS,m.simT);', '''          magneticReadyS=Math.max(magneticReadyS,m.simT);
          magneticMaps.push(m);
          if(magneticMaps.length>2)magneticMaps.shift();''')
    rep('stats.messageAtSim = simTime; stats.mapAtSim=Number.isFinite(m.simT)?m.simT:null;',
        'stats.messageAtSim = simTime;')
    rep('      renderedAtS=renderTime;', '      renderedAtS=renderTime;\n      updateMagneticMap(st,renderTime);')
    rep("best.state='erupt';best.tE=sft.t;best.manual=true;", "best.state='erupt';best.tE=sft.t;best.manual=true;best.manualReleaseS=Math.max(0,m.atS??sft.t-baseT);")
    rep("if(r.state!=='build')continue;const q=arPos", "if(r.state!=='build'||r.t0-baseT>(m.atS??Infinity))continue;const q=arPos")
    rep('const score=1-Math.abs(d-.1);if(score>bd)', 'const score=(r.ev._rope===m.regionId?10:0)+1-Math.abs(d-.1);if(score>bd)')
    rep('const ev={t:sft.t,lat,lon,flux:1e22,lead:1,_rope:++nextRegionId};best={ev,sep:.16,h:.1,state:\'build\',t0:sft.t,',
        'const birth=baseT+Math.min(sft.t-baseT,Math.max(0,m.atS??sft.t-baseT));const ev={t:birth,lat,lon,flux:1e22,lead:1,_rope:++nextRegionId};best={ev,sep:.16,h:.1,state:\'build\',t0:birth,')
    rep('function triggerFlare() {', 'function triggerFlare(regionId=null) {')
    rep("if (worker) worker.postMessage({ type: 'erupt', dir: [d.x, d.y, d.z] });", '''if(worker){
        const visible=stats.weatherRegions||[];
        const target=visible.filter(r=>r.eruptAge<0).reduce((best,r)=>{
          const score=Math.abs(d.dot(V3(...r.direction))-.1);
          return score<(best?.score??Infinity)?{id:r.id,score}:best;
        },null);
        worker.postMessage({type:'erupt',atS:renderedAtS,regionId:regionId??target?.id,dir:[d.x,d.y,d.z]});
      }''')
    rep('if(e.flux<1e21||now-e.t>8*DAY||e._rope)', 'if(e.flux<Math.max(8e19,2e20*Math.min(1,Math.sqrt(P.activity)))||now-e.t>8*DAY||e._rope)')
    # Renderer energy reservoir now owns natural loss-of-confinement events;
    # worker keeps field decay index and explicit developer/manual events.
    rep("if(r.n>1.5&&a>(.3+.9*StarSimMagHash(r.ev.flux-r.ev.t))){", "if(false){ // Natural eruptions are integrated by the atmosphere energy reservoir.\n")
    rep('magneticMapAgeS:Number.isFinite(stats.mapAtSim)', """weatherModel:stats.weatherModel,atmosphereRegions:(stats.weatherRegions||[]).map(r=>({...r,
            direction:r.direction.slice(),axis:r.axis.slice(),footpoints:r.footpoints?.map(p=>p.slice())??null,
            ejecta:r.ejecta?{...r.ejecta,direction:r.ejecta.direction.slice(),axis:r.ejecta.axis.slice()}:null})),
          outflows:(stats.outflows||[]).map(e=>({...e,direction:e.direction.slice(),axis:e.axis.slice()})),
          magneticMapAgeS:Number.isFinite(stats.mapAtSim)""")
    return viewer
