"""Package the planet cloud renderer into the existing standalone viewer."""


def apply_planet_clouds(src, work):
    def replace(old, new):
        nonlocal src
        if src.count(old) != 1:
            raise ValueError(f"Unexpected cloud source at {old[:85]!r}")
        src = src.replace(old, new)

    def section(start, end, value):
        a = src.index(start)
        replace(src[a:src.index(end, a)], value)

    helpers = (work / "planet_cloud_weather.js").read_text(encoding="utf8")
    kernel = (work / "planet_clouds.glsl").read_text(encoding="utf8")
    replace(" function makeWeather(T,p,timeScale){", helpers + "\n function makeWeather(T,p,timeScale){")
    replace("vols:[v3(),v3()]", "cloudFrames:[null,null]")
    replace("this.vols.forEach(v=>v.dispose());",
            "for(const f of this.cloudFrames)if(f){f.mass.dispose();f.flow.dispose();f.column.dispose()}")
    section("   if(data.vol){", "    if(data.atm&&data.cvx)", """   if(data.cloud){const now=performance.now(),first=!entry.model;
    entry.volIdx^=1;entry.cloudFrames[entry.volIdx]=uploadCloudFrame(T,data,entry.cloudFrames[entry.volIdx]);
""")
    replace("const send=s=>{if(!s)return;const tr=[];",
            """const packCloudSnapshot=${packCloudSnapshot.toString()};
const send=s=>{if(!s)return;const tr=[];
 if(s.vol&&s.wind&&s.model){s.cloud=packCloudSnapshot(s);delete s.vol;tr.push(s.cloud.mass.buffer,s.cloud.flow.buffer,s.cloud.column.buffer)}""")
    # Account for the interval before a speed change at the old speed. Otherwise
    # a switch from pause to a day/second can consume a whole worker tick at 86400x.
    replace("if(c==='scale'){scale=+data.value||0;postClock();return}",
            """if(c==='scale'){
   const now=performance.now();
   if(M&&spinLeft===0){clock=Math.min(M.time,clock+(now-last)*.001*scale);last=now}
   scale=+data.value||0;postClock();return
  }""")
    replace("if(data.clock){entry.clock=data.clock.t;", "if(data.clock){if(data.clock.scale!==entry.clockScale)return;entry.clock=data.clock.t;")
    replace("const now=performance.now(),first=!entry.model;\n    entry.volIdx",
            """const now=performance.now(),first=!entry.model||data.model.timeS<entry.simCur;
    if(first&&entry.model){
     for(const f of entry.cloudFrames)if(f){f.mass.dispose();f.flow.dispose();f.column.dispose()}
     entry.cloudFrames=[null,null];entry.clockAt=null;
    }
    entry.volIdx""")
    replace("atan(d.z,d.x)/(2.0*PI)", "(dot(d.xz,d.xz)>1e-18?atan(d.z,d.x):0.0)/(2.0*PI)")
    section("  // ===== WolkenSim 6:", "  void airProps(", "")
    section("  vec3 cloudLight(", "  void main(){\n    gPhaseT", kernel + "\n")
    replace("uniform highp sampler2D uScene,uDepth,uLow,uHigh,uAir,uDiag,uMid,uPhys2;uniform float uBlend,uSimT;",
            "uniform highp sampler2D uDepth,uAir;uniform float uBlend;")
    section("vec3 gWP=vec3(1e9);", "  vec2 sphere(", "\n  const float PI=3.14159265359;float rayLimit;\n")
    replace("float b=dot(ro,rd),c=dot(ro,ro)-r*r,h=b*b-c;",
            "float b=dot(ro,rd),impact=length(cross(ro,rd)),h=(r-impact)*(r+impact);")
    replace("    gPhaseT=0.0;\n", "")
    section("  void main(){\n    vec2 uvJ=vUv;", "float depth=texture(uDepth,uvJ).r;", """  vec3 eyeRay(vec2 uv){
    vec4 view=uInvProjection*vec4(uv*2.0-1.0,1.0,1.0);
    return normalize(view.xyz);
  }
  void traceAtmosphere(vec2 uvJ,out vec4 radiance,out vec4 transmission){
    vec3 vr=eyeRay(uvJ),rd=normalize(mat3(uCameraMatrix)*vr);
    """)
    replace("cloudSeg(rd,a0,a1,cone,muS", "cloudSeg(rd,a0,a1,muS")
    replace("cloudSeg(rd,b0,b1,cone,muS", "cloudSeg(rd,b0,b1,muS")
    replace("groundShadow(pg,cone*length(pg-uCamera))", "groundShadow(pg)")
    replace("outRadiance=vec4(max(vec3(0.0),li),depth);outTransmission=vec4(tr*gtint,gmod);}", """radiance=vec4(max(vec3(0.0),li),depth);transmission=vec4(tr*gtint,gmod);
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
  }""")
    replace("const vd=volumeData();let volume=null;if(is3D){", """let volume=null;if(is3D){const vd=volumeData();
   // Calibrated ranks define the material in planet coordinates. The final
   // atmospheric pass filters radiance and transmission across a screen pixel.
   const d=vd.data, hist=Array.from({length:4},()=>new Uint32Array(256));
   for(let i=0;i<d.length;i+=4){
    const perlin=d[i],cell=d[i+1],fine=d[i+2],ridge=d[i+3];
    d[i+2]=Math.round(.63*cell+.27*perlin+.10*fine);
    d[i+3]=Math.round(.54*perlin+.31*(255-Math.abs(2*fine-255))+.15*ridge);
    for(let j=0;j<4;j++)hist[j][d[i+j]]++;
   }
   const ranks=hist.map(h=>{let sum=0;return Uint8Array.from(h,n=>{const q=(sum+n*.5)/(d.length/4);sum+=n;return Math.round(255*q)})});
   for(let i=0;i<d.length;i++)d[i]=ranks[i%4][d[i]];
   """)
    replace("volume.minFilter=T.LinearMipmapLinearFilter;volume.magFilter=T.LinearFilter;volume.generateMipmaps=true;",
            "volume.minFilter=volume.magFilter=T.LinearFilter;volume.generateMipmaps=false;")
    section("  // ---- W1: global fine", "  const terr0=", "")
    replace("if(w1Pair)w1Pair.forEach(t=>t.dispose());if(w1Mat)w1Mat.dispose();cdfTex.dispose();","")
    section("uLow:{value:null},uHigh:{value:null}", "uVolume:{value:volume}",
            """uAir:{value:null},uMass0:{value:null},uMass1:{value:null},uFlow0:{value:null},uFlow1:{value:null},
   uColumn0:{value:null},uColumn1:{value:null},uUseTerr:{value:0},uTerr:{value:null},
   uModel:{value:new T.Vector4()},uCond:{value:new T.Vector4()},uBlend:{value:1},uWindInv:{value:1},
   uBodyClock:{value:new T.Vector4()},uBankClock:{value:new T.Vector4()},""")
    section("uAtm0:{value:null}", "  const mkT=", "};\n")
    replace("uniform float uLod;", "")
    replace("uLod:{value:2.5},", "")
    replace("lod:'footprint-octaves+step-length'", "lod:'world-space density and pixel-ray integration'")
    section("   uniforms.uLow.value=weather.texture;", "   dbgUpdate(weather);", """   uniforms.uAir.value=weather.climate;
   const latest=weather.cloudFrames[weather.volIdx],prev=weather.cloudFrames[weather.volIdx^1]||latest;
   let shell=[0,0];
   if(latest&&weather.model){
    const m=weather.model,U=uniforms,b=weather.blend(),t=C.mix(weather.simPrev,weather.simCur,b);
    // Both snapshots use the same spherical grid and material coordinates.
    U.uMass0.value=prev.mass;U.uMass1.value=latest.mass;
    U.uFlow0.value=prev.flow;U.uFlow1.value=latest.flow;
    U.uColumn0.value=prev.column;U.uColumn1.value=latest.column;
    U.uModel.value.set(m.ztopKm,m.gam,m.lwcMax,m.iwcMax);
    U.uCond.value.set(m.kL,m.kI,m.zTropKm,0);U.uWindInv.value=1/m.windScale;
    U.uTerr.value=weather.terr||terr0;U.uUseTerr.value=weather.terr?1:0;
    U.uWSize.value.set(weather.data.w,weather.data.h);U.uBlend.value=b;
    setCloudClock(U.uBodyClock.value,t,5400);setCloudClock(U.uBankClock.value,t,21600);
    shell=[Math.min(prev.shell[0],latest.shell[0]),Math.max(prev.shell[1],latest.shell[1])];
    stats.fineField={source:'weather condensate',grid:[weather.data.w,weather.data.h,m.K],atlas:'64³ RGBA',simHours:+(t/3600).toFixed(3)};
   }else{stats.fineField=null}
""")
    replace("   const shell=weather.stats&&weather.stats.state==='ready'&&weather.stats.shellKm?weather.stats.shellKm:[0,0];\n", "")
    replace("shell[1]>shell[0]&&weather.model&&weather.atm[0]&&!DBG.hideClouds",
            "shell[1]>shell[0]&&latest&&!DBG.hideClouds")
    replace("const altKm=Math.hypot(position[0],position[1],position[2])/1000-p.radiusM/1000,farUp=altKm>60;const nB0=quality==='eco'||farUp?3:2;",
            "const nB0=quality==='eco'?2.5:quality==='high'?1.5:2;")
    replace("quality==='eco'?40:quality==='high'?128:(altKm>shell[1]*1.5+2?40:64)",
            "quality==='eco'?40:quality==='high'?112:64")
    replace("quality==='eco'?2:quality==='high'?5:2", "quality==='eco'?2:quality==='high'?5:3")
    replace("culling:'shell-intersection+terrain-depth+empty-space'", "culling:'weather-shell+terrain-depth+opaque-ray'")
    return src


def apply_weather_physics(src):
    def replace(old, new):
        nonlocal src
        if src.count(old) != 1:
            raise ValueError(f"Unexpected cloud source at {old[:85]!r}")
        src = src.replace(old, new)

    # Water-cloud distribution belongs to the live atmospheric physics worker.
    coast = src[src.index("let dE=99,dW=99;", src.index("function createWeatherModel(")):src.index("    sstA[i]=", src.index("function createWeatherModel("))]
    replace(coast, coast.replace("=99,", "=Infinity,").replace("dW=99;", "dW=Infinity;")
            .replace("===99", "===Infinity").replace("dE<99&&dW<99", "dE<Infinity&&dW<Infinity"))
    replace("qs*clamp(.75-.5*zk[k]/zTrop,.08,.8)", """qs*clamp((SP.id==='H2O'
      ?.38+.47*(sf.oc[i]?(1-.65*sf.ice[i]):sf.soil[i]):.75)-.5*zk[k]/zTrop,.08,.88)""")
    replace("  const capeA=new Float32Array(Nb)", """  // Land-water store in kg/m2. Soil type sets retention, rainfall
  // replenishes the store and the actual evaporated mass depletes it.
  const capacity=Float32Array.from(soil,v=>20+100*v);
  const storedWater=Float32Array.from(soil,(v,i)=>capacity[i]*v);
  const capeA=new Float32Array(Nb)""")
    replace("if(qtar>qt[j0]&&!oSfc)qt[j0]+=(qtar-qt[j0])*Math.min(.6,dt*1.3e-3*ch*evF*U/dzk[0])", """if(!oSfc){
       const landWater=SP.id==='H2O'&&o<=.5;
       const availability=landWater?storedWater[i]/capacity[i]:1;
       const target=landWater?qsS*(SP.land+(1-SP.land)*availability):qtar;
       const exchange=landWater?availability*(.15+.85*soil[i])*(1-.85*ice[i]):1;
       const airMass=Pr[j0]/(Rd*Tc[j0])*dzk[0];
       let dq=Math.max(0,target-qt[j0])*Math.min(.6,dt*1.3e-3*ch*evF*U/dzk[0])*exchange;
       if(landWater){dq=Math.min(dq,storedWater[i]/airMass);storedWater[i]=Math.max(0,storedWater[i]-dq*airMass)}
       qt[j0]+=dq
      }""")
    replace("     prec[i]+=rain;", """     prec[i]+=rain;
     if(SP.id==='H2O'&&o<=.5){
      const rainfall=Math.max(0,prec[i])*Pr[i]/(Rd*Tc[i]);
      storedWater[i]=Math.min(capacity[i],storedWater[i]+rainfall*clamp(1-ice[i]));
     }""")
    replace("const str=clamp(cape/(zk[kt]>zTrop*.45?900:110)*P.conv*xi);", """const lifting=clamp(wcol[i],-1,1);
      // Resolved ascent favours moist updrafts. Surface heating can
      // still trigger convection where the synoptic vertical wind is weak.
      const trigger=SP.id==='H2O'?clamp(.25+.55*lifting+.40*clamp((Ts0-Tc[i])/3)
        +.65*clamp((rh0-.55)/.4),.06,1.55):1;
      const variability=SP.id==='H2O'?Math.sqrt(xi):xi;
      const str=clamp(cape/(zk[kt]>zTrop*.45?900:110)*P.conv*variability*trigger);""")

    # Keep the plume's positive moisture tendency within the water actually
    # available in its source layer. Pressure weights are proportional to air mass.
    replace("if(!sbm){\n      for(let k=kb2;", """if(!sbm){
      let source=0,exported=0;
      for(let k=0;k<kb2;k++)source+=qt[k*Nb+i]*dsK[k]*.5;
      for(let k=kb2;""")
    replace("else if(!deep){qt[j]+=dq;moist+=dq*dzk[k]}", """else if(!deep){
         const entrained=Math.min(Math.max(0,dq)*dsK[k],Math.max(0,source-exported));
         qt[j]+=entrained/dsK[k];exported+=entrained
       }""")
    replace("if(moist>0){let bz=0;for(let k=0;k<kb2;k++)bz+=dzk[k];for(let k=0;k<kb2;k++){const j=k*Nb+i;qt[j]=Math.max(qt[j]*.5,qt[j]-moist/Math.max(1,bz))}}",
            "if(exported>0){const retain=1-.5*exported/source;for(let k=0;k<kb2;k++)qt[k*Nb+i]*=retain}")
    return src
