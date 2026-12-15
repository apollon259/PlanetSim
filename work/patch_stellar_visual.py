def apply_visual(viewer):
    def replace(a,b):
        nonlocal viewer
        assert viewer.count(a)==1,(a[:60],viewer.count(a))
        viewer=viewer.replace(a,b)
    replace('const gContrast = T < 6200 ? lerp(.07,.15,clamp((T-3000)/2800,0,1)) : T < 7500 ? lerp(0.15, 0.06, (T - 6200) / 1300) : T < 10000 ? lerp(0.06, 0.005, (T - 7500) / 2500) : 0.003;',
    '''// Approximate disk-centre continuum contrast across the convection
    // grid of Beeck et al. and the shallow A-star simulations of Steffen et al.
    const contrastGrid=[[2300,.015],[3300,.028],[3750,.046],[4400,.060],[4850,.078],
      [5350,.108],[5772,.150],[6700,.198],[7600,.137],[8000,.127],[8500,.079],[9300,.022],[10000,.005],[50000,.003]];
    let contrastIndex=0;
    while(contrastIndex<contrastGrid.length-2&&T>contrastGrid[contrastIndex+1][0])contrastIndex++;
    const [coldK,coldContrast]=contrastGrid[contrastIndex], [warmK,warmContrast]=contrastGrid[contrastIndex+1];
    const gContrast=lerp(coldContrast,warmContrast,clamp((T-coldK)/(warmK-coldK),0,1));''')
    replace('Prot = Math.max(Prot, critP * 1.05);', '''if (brownDwarf) Prot=lerp(2,10,hash(seed,4))/24;
    Prot = Math.max(Prot, critP * 1.05);''')
    replace("oStar: { name: 'O-Stern (O9V-artig)', massSun: 20,", "oStar: { name: 'O-Stern (O9V-artig)', massSun: 22,")
    replace("brownDwarf: { name: 'Brauner Zwerg (L-artig)',", "brownDwarf: { name: 'Brauner Zwerg (T-artig)',")
    replace('uniform vec3 uCam,uF,uRt,uU;uniform float uTan,uAsp,uPix,uTime,',
            'uniform sampler3D uSurfaceNoise;uniform vec3 uCam,uF,uRt,uU,uSurfaceLimb,uWindAxis;uniform vec2 uDwarfClouds,uGravityDarkening;uniform float uSurfaceConvection,uSurfaceMagnetism,uWindConfinement,uMolecularOpacity;uniform float uTan,uAsp,uPix,uTime,')
    replace('const U = { uCam:', '''const U = {
      uSurfaceLimb:{value:V3(.4,.6,.75)},uSurfaceConvection:{value:1},uSurfaceMagnetism:{value:0},
      uWindAxis:{value:V3(0,1,0)},uWindConfinement:{value:0},uMolecularOpacity:{value:1},uSurfaceNoise:{value:null},
      uDwarfClouds:{value:new T.Vector2(0,0)},uGravityDarkening:{value:new T.Vector2(0,0)},uCam:''')
    replace('U.uNoise.value = makeNoise(T);', '''U.uNoise.value = makeNoise(T);
      if(!U.uSurfaceNoise.value){
        const source=U.uNoise.value.image,edge=source.width;
        const data=source.data.slice(),field=new Float32Array(edge**3);
        let seed=0x341d7cc5;
        const random=()=>{
          seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;
          return (seed>>>0)/4294967296;
        };
        // A periodic band of waves in oblique directions has no cell
        // boundaries. Integer wave vectors keep the 3-D mipmap seamless.
        const modes=new Set(),tau=2*Math.PI/edge;
        for(let n=0;n<30;){
          const k=Array.from({length:3},()=>Math.floor(random()*15)-7);
          const frequency=Math.hypot(...k);
          const key=(k.find(x=>x!==0)<0?k.map(x=>-x):k).join(',');
          if(frequency<3.5||frequency>8.5||modes.has(key)||k.filter(x=>x!==0).length<2)continue;
          modes.add(key);n++;
          const phase=random()*2*Math.PI,weight=.7+.6*random();
          const sinX=Float64Array.from({length:edge},(_,i)=>weight*Math.sin(tau*k[0]*(i+.5)+phase));
          const cosX=Float64Array.from({length:edge},(_,i)=>weight*Math.cos(tau*k[0]*(i+.5)+phase));
          for(let z=0;z<edge;z++)for(let y=0;y<edge;y++){
            const angle=tau*(k[1]*(y+.5)+k[2]*(z+.5)),s=Math.sin(angle),c=Math.cos(angle);
            const offset=(z*edge+y)*edge;
            for(let x=0;x<edge;x++)field[offset+x]+=sinX[x]*c+cosX[x]*s;
          }
        }
        for(let i=0;i<field.length;i++)data[4*i+3]=Math.round(127.5+124*Math.tanh(field[i]*.20));
        const tex=new T.Data3DTexture(data,edge,edge,edge);
        tex.format=T.RGBAFormat;tex.type=T.UnsignedByteType;tex.unpackAlignment=1;
        tex.wrapS=tex.wrapT=tex.wrapR=T.RepeatWrapping;
        tex.magFilter=T.LinearFilter;
        tex.generateMipmaps=true;tex.minFilter=T.LinearMipmapLinearFilter;tex.needsUpdate=true;
        U.uSurfaceNoise.value=tex;
      }''')
    replace('U.uTeff.value = st.teffK; U.uCentralT.value', '''U.uSurfaceLimb.value.set(...st.photosphere.limbDarkening);
      U.uSurfaceConvection.value=st.brownDwarf ? 0 : (st.activity.hasConvectiveEnvelope ? 1 : .10);
      const centrifugalFraction=Math.min(.48,(st.rotation.criticalPeriodD/st.rotation.periodD)**2);
      U.uGravityDarkening.value.set(centrifugalFraction,st.activity.hasConvectiveEnvelope?.08:.19);
      U.uSurfaceMagnetism.value=Math.min(1,Math.sqrt(st.activity.spotFraction/.12));
      U.uMolecularOpacity.value=Math.max(.35,Math.min(1.6,10**(st.metallicityFeH*.45)));
      const dwarfPatchiness=st.brownDwarf?Math.max(.04,Math.exp(-(((st.teffK-1350)/465)**2)))*(.56+.44*StarPhysics.hash(st.seed,151)):0;
      U.uDwarfClouds.value.set(dwarfPatchiness,(renderTime/(st.rotation.periodD*86400*2.8))%(2*Math.PI));
      const fossilTilt=.18+.86*StarPhysics.hash(st.seed,153),fossilLon=2*Math.PI*StarPhysics.hash(st.seed,157);
      U.uWindAxis.value.set(Math.sin(fossilTilt)*Math.cos(fossilLon),Math.cos(fossilTilt),Math.sin(fossilTilt)*Math.sin(fossilLon));
      const equatorialFieldT=.5*st.activity.dipoleFieldT;
      const confinement=1e7*(equatorialFieldT*st.radiusM)**2/Math.max(1,st.wind.massLossKgS*st.wind.terminalVelocityMs);
      U.uWindConfinement.value=st.activity.fossilField?Math.min(1,Math.log10(1+confinement)/3):0;
      U.uTeff.value = st.teffK; U.uCentralT.value''')
    replace('float mapB(vec3 d){float lat=asin(clamp(d.y,-1.0,1.0)),lon=atan(d.z,d.x);return texture(uMap,vec2(fract(lon/(2.0*PI)),lat/PI+.5)).r*1500.0;}',
        '''vec3 magneticSurfaceMap(vec3 d){
 float lat=asin(clamp(d.y,-1.0,1.0)),lon=atan(d.z,d.x);
 return texture(uMap,vec2(fract(lon/(2.0*PI)),lat/PI+.5)).rgb;
}
float mapB(vec3 d){return magneticSurfaceMap(d).r*1500.0;}
vec3 localSurfaceField(vec3 d){
 vec3 warp=texture(uNoise,d*2.1+vec3(uSeed*.07)).rgb-.5;
 return magneticSurfaceMap(normalize(d+warp*.012));
}
vec3 surfaceState(vec3 x);
vec3 radiatingPlasma(vec3 d,float footprint,vec3 seed,float densityScale,vec3 thermal){
 // The same turbulent field follows the rotating star in every observing
 // band. Coarse flow deforms the finer spatial scales before they are sampled.
 float phase=uCellPhase.x*1.57079632679;
 vec3 p=d*densityScale+seed;
 vec3 flow=vec3(texture(uSurfaceNoise,p*.43+vec3(.14,.57,.71)).a,
                texture(uSurfaceNoise,p*.47+vec3(.72,.36,.93)).a,
                texture(uSurfaceNoise,p*.53+vec3(.46,.91,.26)).a)-.5;
 vec3 shift=sin(vec3(phase*2.0,phase,phase*4.0)+flow*5.6+vec3(0.0,2.0,.5));
 const mat3 rotation=mat3(0.0,-.8,-.6,.8,.36,-.48,.6,-.48,.64);
 vec3 oblique=rotation*p,diagonal=rotation*p.yzx;
 vec3 q=p+flow*(.16+.11*thermal.g)+shift*(.016+.025*thermal.g);
 float base=texture(uSurfaceNoise,q).a;
 float medium=texture(uSurfaceNoise,oblique*3.31+flow*.38+seed.zxy).a;
 float fine=texture(uSurfaceNoise,diagonal*7.41+flow*.38+shift*.15).a;
 float high=texture(uSurfaceNoise,oblique.zxy*16.7+flow*.40+shift.yzx*.22).a;
 float micro=texture(uSurfaceNoise,diagonal.yzx*38.1+flow*.48+shift*.27).a;
 float grains=texture(uSurfaceNoise,oblique*4.65+flow.zxy*.50+shift*.07).a;
 float grain=smoothstep(.33,.76,grains);
 vec3 detail=vec3(1.0)-smoothstep(vec3(.51),vec3(1.45),footprint*densityScale*vec3(59.3,133.6,304.8));
 float fronts=pow(max(0.0,1.0-abs(2.0*medium-1.0)),3.7);
 float streaks=pow(max(0.0,1.0-abs(2.0*fine-1.0)),4.0);
 float turbulence=(base-.5)*.25+(medium-.5)*.32+(grain-.43)*.30
   +(fine-.5)*.82*detail.x+(high-.5)*.66*detail.y+(micro-.5)*.61*detail.z;
 float heat=smoothstep(-.22,.33,turbulence);
 float filaments=fronts*.41+streaks*.59*detail.x;
 return vec3(heat,filaments,turbulence);
}
vec2 chromosphericNetwork(vec3 d,vec3 field){
 if(uSurfaceConvection<.2)return vec2(0.0);
 vec3 seed=vec3(uSeed*.17,uSeed*.29,uSeed*.37);
 vec3 flow=texture(uNoise,d*2.5+seed).rgb-.5;
 vec3 r=normalize(d+flow*.033);
 vec3 twist=texture(uNoise,r*7.1+seed.yxz).rgb-.5;
 vec3 p=normalize(r+twist*.009);
 vec3 surface=surfaceState(d);
 float footprint=length(fwidth(d));
 vec3 plasma=radiatingPlasma(d,footprint,seed,4.3,surface);
 float lane=texture(uSurfaceNoise,p*12.0+seed).g;
 float fibrils=1.0-smoothstep(.015,.13,lane);
 vec3 fine=texture(uSurfaceNoise,p*25.0+seed.yzx).rgb;
 float branch=1.0-smoothstep(.019,.12,fine.g);
 float knots=1.0-smoothstep(.14,.42,fine.r);
 float network=smoothstep(.20,.75,field.g);
 float concentrated=smoothstep(.21,.68,field.b);
 float plage=smoothstep(.47,.88,field.g)*(.22+.78*concentrated);
 float visibleFibrils=fibrils*(.32+.68*smoothstep(.17,.59,fine.b));
 float heating=.85+.30*surface.r;
 float background=.032+.54*pow(plasma.x,1.35)+.18*visibleFibrils*plasma.x+.12*branch*knots;
 float channels=visibleFibrils*(.32+.68*smoothstep(.20,.61,twist.r+.5));
 float plageFilaments=plage*(1.95*channels+.78*branch*knots)*(.32+.68*plasma.x);
 float brightKernels=pow(plage,.74)*pow(knots,1.22)*(.08+.92*plasma.x)
   +smoothstep(.58,.94,field.g)*smoothstep(.19,.68,field.b)*pow(plasma.x,2.9)*.57;
 return vec2((background*(.90+.24*network)+plageFilaments)*heating,brightKernels);
}''')
    replace(" : (a.fossilField ? .8 : .28 + .25 * StarPhysics.hash(st.seed, 137));", " : 0;")
    replace('act = a.hasConvectiveEnvelope ? Math.min(12,', 'act = a.hasConvectiveEnvelope&&!st.brownDwarf ? Math.min(12,')
    replace('float tone(float l){', '''// Display palette: intentionally enhanced for legibility, not a spectral measurement.
vec3 stellarTint(float t){
 if(t<3900.0)return mix(vec3(1.0,.13,.025),vec3(1.0,.32,.055),smoothstep(2400.0,3900.0,t));
 if(t<5300.0)return mix(vec3(1.0,.32,.055),vec3(1.0,.38,.06),smoothstep(3900.0,5300.0,t));
 if(t<6000.0)return mix(vec3(1.0,.38,.06),vec3(1.0,.60,.17),smoothstep(5300.0,6000.0,t));
 if(t<7500.0)return mix(vec3(1.0,.60,.17),vec3(1.0,.97,.89),smoothstep(6000.0,7500.0,t));
 if(t<10000.0)return mix(vec3(1.0,.97,.89),vec3(.82,.94,1.0),smoothstep(7500.0,10000.0,t));
 return mix(vec3(.82,.94,1.0),vec3(.30,.70,1.0),smoothstep(10000.0,35000.0,t));
}
vec3 stellarTint(){return stellarTint(uTeff);}
// Sample the same volume as the off-limb plasma, at its two roots.
vec3 activeSurface(vec3 d){
 vec3 activity=vec3(0.0);
 for(int i=0;i<8;i++){
  vec4 shape=uVolumeShape[i],thermal=uThermal[i];
  vec3 center=uRope[i].xyz;
  float front=dot(d,center);
  if(thermal.y<.001||shape.x<=0.0||front<.55)continue;
  vec3 axis=normalize(uRopeA[i].xyz),across=normalize(cross(center,axis));
  vec2 local=plasmaLateral(d,front,axis,across,shape.x);
  vec2 nearRoot=vec2(abs(local.x)-.5,local.y);
  vec2 distanceToPoles=nearRoot*vec2(1.3,1.75);
  float distance2=dot(distanceToPoles,distanceToPoles);
  float heating=thermal.y*(.45+.55*min(thermal.x,2.0));
  activity.y+=heating*exp(-distance2*4.2);
  activity.z=max(activity.z,exp(-distance2*40.0));
  vec2 xy=(local-uVolumeMin[i].xy)/uVolumeSpan[i].xy;
  if(any(lessThan(xy,vec2(0.0)))||any(greaterThan(xy,vec2(1.0))))continue;
  float z=clamp((.01-uVolumeMin[i].z)/uVolumeSpan[i].z,0.0,1.0);
  float root=samplePlasmaAtlas(i,vec3(xy,z)).r;
  activity.x+=heating*root;
 }
 return activity;
}
vec3 granuleHash(vec3 p){
 p=fract(p*vec3(.1031,.1030,.0973));
 p+=dot(p,p.yxz+33.33);
 return fract((p.xxy+p.yxx)*p.zyx);
}
vec2 evolvingGranules(vec3 d,float frequency,float footprint,vec3 thermal,float shallow){
 float coverage=frequency*footprint;
 float resolved=1.0-smoothstep(.22,.76,coverage);
 if(resolved<=0.0)return vec2(0.0);
 vec3 surface=rotY(d,.61);
 surface.yz=mat2(.8,.6,-.6,.8)*surface.yz;
 vec3 p=surface*frequency+vec3(17.0,29.0,37.0)*uSeed;
 float mainLod=max(0.0,log2(max(1.0,7.0*coverage)));
 vec3 tangle=textureLod(uSurfaceNoise,p*.17+.27,mainLod).rgb;
 p+=.47*(tangle-.5);
 vec3 node=floor(p+.5),local=p-node;
 float closest=10.0,second=10.0,nearestAge=0.0,nearestDistance=0.0;
 // Expanding upflows compete for area. Neighboring sources determine the
 // same boundary from both sides, including where three lanes meet.
 for(int z=-1;z<=1;z++)for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
  vec3 neighbor=vec3(float(x),float(y),float(z));
  vec3 delta=abs(local-neighbor);
  vec3 lower=max(vec3(0.0),delta-.29);
  if(dot(lower,lower)-.43>second)continue;
  vec3 id=node+neighbor;
  vec3 initial=granuleHash(id);
  float periods=initial.x<.22?.5:(initial.x>.78?2.0:1.0);
  float epoch=uCellPhase.x*periods+initial.y;
  float age=fract(epoch);
  float generation=mod(floor(epoch),128.0);
  vec3 generationOffset=vec3(1.7,2.9,4.1);
  vec3 parent=granuleHash(id+generation*generationOffset);
  vec3 child=granuleHash(id+mod(generation+1.0,128.0)*generationOffset);
  vec3 centre=neighbor+(.52+.04*initial.z)*(mix(parent,child,smoothstep(.55,1.0,age))-.5);
  vec3 direction=local-centre;
  float distance2=dot(direction,direction);
  float growth=smoothstep(0.0,.39,age)*(1.0-smoothstep(.59,1.0,age));
  float score=distance2-(.57*growth-.14);
  if(score<closest){
   second=closest;closest=score;nearestAge=age;nearestDistance=distance2;
  }else second=min(second,score);
 }
 float gap=max(0.0,second-closest);
 float laneWidth=mix(.19,.088,shallow)*(.72+.58*tangle.b);
 float downflow=1.0-smoothstep(.009,laneWidth*.73,gap);
 float cooling=smoothstep(.60,.94,nearestAge);
 float hotCore=1.0-smoothstep(.1,.64,nearestDistance);
 float detailLod=max(0.0,log2(max(1.0,23.0*coverage)));
 vec3 turbulence=textureLod(uSurfaceNoise,p*.43+tangle*.29+.12,detailLod).rgb;
 float eddies=(.52-turbulence.r)*.38+(turbulence.b-.48)*.19;
 float emission=(.12+.34*hotCore+eddies*(.64+.36*hotCore))*(1.0-.60*cooling)*(.82+.28*thermal.g);
 float brightRim=smoothstep(.026,.11,gap)*(1.0-smoothstep(.125,.29,gap));
 float brokenLanes=downflow*smoothstep(.23,.69,turbulence.r*.54+turbulence.b*.46);
 return vec2(emission+.15*shallow*brightRim+.17*(tangle.r-.5)-.21,brokenLanes-.12)*resolved;
}
vec3 dwarfThermalSurface(vec3 d,float mu,vec3 seed){
 // A visualised broadband thermal window through clearing condensate
 // clouds in the L/T transition. It follows the same time and rotation.
 float phase=uDwarfClouds.y;
 float flow=.14*sin(phase+d.y*8.0)+.11*sin(2.0*phase-d.y*15.0);
 vec3 parcel=rotY(d,flow);
 vec3 deformation=textureLod(uSurfaceNoise,parcel*.43+seed,1.0).rgb-.5;
 float groups=textureLod(uSurfaceNoise,parcel*vec3(.53,1.13,.53)+deformation*.52+seed,0.8).b;
 float streaks=textureLod(uSurfaceNoise,parcel*vec3(1.15,2.8,1.15)+deformation*.44+seed.yzx,.55).r;
 float knots=texture(uSurfaceNoise,parcel*33.0+deformation*.9+seed+phase*.013).a;
 float cloudOpacity=.25+uDwarfClouds.x*smoothstep(.20,.74,groups*.52+streaks*.29+knots*.19)*1.88;
 float window=exp(-cloudOpacity/max(.37,.60+.4*mu));
 return mix(vec3(.10,.029,.020),vec3(.89,.39,.20),window)*(.38+.62*sqrt(mu));
}
vec3 stellarSurface(vec3 pos,vec3 ray,vec3 magnetic){
 vec3 d=rotY(normalize(pos),-uRot),thermal=surfaceState(d);
 float hot=smoothstep(6500.0,22000.0,uTeff);
 float white=smoothstep(6450.0,8250.0,uTeff);
 float cool=1.0-smoothstep(3150.0,5150.0,uTeff);
 float shock=smoothstep(6100.0,6780.0,uTeff)*uSurfaceConvection;
 float hidden=1.0-smoothstep(4000.0,4900.0,uTeff);
 // A shallow ionization layer can sustain granulation even in stars
 // without the deep convective envelope used for the dynamo.
 float shallow=(1.0-uSurfaceConvection)*smoothstep(7000.0,7700.0,uTeff)*(1.0-smoothstep(8200.0,9700.0,uTeff));
 float cells=clamp(uSurfaceConvection+shallow*.91,0.0,1.0)*clamp(uContrast/.154,.035,1.36);
 float mu=max(dot(normalize(pos),-ray),0.0);
 float footprint=uPix*distance(pos,uCam)/sqrt(max(.13,mu));
 vec3 seed=vec3(uSeed*.17,uSeed*.29,uSeed*.37);
 if(uDwarfClouds.x>0.0)return dwarfThermalSurface(d,mu,seed);
 vec3 drift=vec3(sin(uTimeTex.w),cos(uTimeTex.w),sin(uTimeTex.w+1.7));
 vec3 flow=texture(uNoise,d*.86+seed+drift*.011).rgb-.5;
 vec3 activity=activeSurface(d);
 vec3 warped=normalize(d+flow*(.018+.037*shock));
 float groupScale=clamp(.0060/max(uG,.00008),2.8,8.6)*mix(.56,1.0,smoothstep(3450.0,4650.0,uTeff));
 vec3 radiance=radiatingPlasma(warped,footprint,seed,groupScale,thermal);
 vec3 turbulent=radiatingPlasma(d+flow*.006,footprint,seed.zxy+.12,groupScale*2.25,thermal);
 float granularScale=clamp(1.0/max(uG,1e-5),140.0,2300.0)*mix(1.0,.60,shallow);
 // Sub-pixel granules disappear into the evolving grouped emission. When
 // resolved, hot upflows and their cooling boundaries each have a lifetime.
 vec3 fineDirection=normalize(d+(flow-d*dot(flow,d))*.0015);
 vec2 granules=cells>.04?evolvingGranules(fineDirection,granularScale,footprint,thermal,shallow):vec2(0.0);
 float filament=texture(uNoise,warped*8.0+flow*1.1+seed).b;
 float darkNetwork=smoothstep(.24,.75,1.0-radiance.x)*uSurfaceConvection;
 float field=1500.0*magnetic.r;
 float spot=smoothstep(uSpotUmb*.89,uSpotUmb*1.07,field*(.94+.12*filament));
 // An advected belt of diffuse flux need not be a continuous umbra.
 // On faster, warmer convective stars retain the darkest cores at the poles.
 spot*=mix(1.0,.42+.58*activity.z,shock);
 float penumbra=smoothstep(uSpotPen*.77,uSpotPen*1.10,field*(.88+.26*filament))*(1.0-spot);
 float lane=pow(1.0-smoothstep(.017,.15,texture(uSurfaceNoise,warped*10.0+seed).g),1.6);
 float network=smoothstep(.35,.78,magnetic.g)*smoothstep(.15,.47,uSurfaceConvection);
 float faculae=network*(.14+.86*lane)*(.32+.68*magnetic.b);
 faculae*=mix(.024,.40,pow(1.0-mu,.79))*(1.0-.93*spot);
 float plage=activity.y*(.27+2.2*pow(radiance.x,2.1))*(.56+.28*uSurfaceMagnetism);
 float cellTexture=(.82-.24*hidden)*granules.x-(.47-.20*hidden)*granules.y;
 // The visible contrast falls away from disk centre. Between K0 and K5
 // the optical-depth source is less sensitive to viewing angle.
 float kLimb=smoothstep(4050.0,4650.0,uTeff)*(1.0-smoothstep(5250.0,5510.0,uTeff));
 float cellVisibility=mix(.67+.33*pow(mu,.6),.92,kLimb*.84);
 // Wind blanketing and shallow photospheric disturbances both vary the
 // emergent intensity on hot stars. Use the base of the same moving wind.
 vec3 windBase=warped*6.0+seed;
 float windPatch=texture(uNoise,windBase+vec3(0.0,0.0,-uWindPhase)).r;
 float heat=clamp(.69*radiance.x+.31*turbulent.x,0.0,1.0);
 float flowContrast=(mix(.68,.42,hot)+.17*shock-.15*hidden)*mix(.62,1.0,smoothstep(.01,.38,mu));
 float radiativePattern=(.5-windPatch)*uWind*.29 + (radiance.y-.30)*.21;
 float structure=mix(.56,1.13,max(hot,white*.73))+(heat-.46)*flowContrast;
 structure+=hot*radiativePattern+cells*cellVisibility*cellTexture;
 structure+=uSurfaceConvection*.30*(thermal.r-.5)+faculae+plage-(.11+.08*hidden)*darkNetwork;
 float body=max(.09,structure)*(1.0-mix(.75,.91,cool)*spot-(.26+.16*filament)*penumbra);
 // On the spherical photosphere approximate the latitude-dependent gravity
 // and normalize it to the spherical mean to retain the profile's colour.
 float localGravity=1.0-uGravityDarkening.x*(1.0-d.y*d.y);
 float temperatureRatio=pow(localGravity/(1.0-uGravityDarkening.x*2.0/3.0),uGravityDarkening.y);
 body*=pow(temperatureRatio,4.0);
 float colourTemperature=uTeff*temperatureRatio*mix(.91,1.10,heat);
 vec3 tint=stellarTint(colourTemperature);
 vec3 hue=mix(tint*mix(vec3(1.0,.38,.15),vec3(.84,.93,1.0),white),tint,smoothstep(.18,.68,body));
 float colourShoulder=smoothstep(.55,1.32,body)*mix(.63,.89,hot);
 hue=mix(hue,mix(vec3(1.0,.90,.66),vec3(.89,.97,1.0),hot),colourShoulder);
 // Approximate unresolved optical molecular bands rather than extending
 // the G-star emissivity curve into the coolest photospheres.
 float molecular=1.0-smoothstep(3200.0,4550.0,uTeff);
 float localCool=clamp(.35+.62*darkNetwork+.36*(1.0-turbulent.x)+.15*granules.y+.68*penumbra-.28*plage,0.0,1.4);
 float opacity=molecular*uMolecularOpacity*localCool;
 hue*=exp(-opacity*vec3(.74,.97,1.14));
 vec3 limb=1.0-uSurfaceLimb*(1.0-mu)*.78;
 vec3 rootTint=mix(vec3(1.0,.46,.085),vec3(.72,.86,1.0),hot);
 float bright=pow(max(0.0,(heat-.43)/.57),2.4)*(.44+.68*hot)*(1.0-spot);
 return hue*(body*2.13+bright)*limb + rootTint*activity.x*(.62+heat*.99);
}
float tone(float l){''')
    start=viewer.index('  if(F==1){vec3 surfaceDir=')
    end=viewer.index('  col=vis*tr',start)
    viewer=viewer[:start]+viewer[end:]
    replace('float rt=1.0+6.0*uH,c2=dot(uCam,uCam)-rt*rt,h2=b*b-c2;',
            '''float rt=abs(uFilter-1.0)<.1?1.0:1.0+6.0*uH,c2=(cr-rt)*(cr+rt),h2=b*b-c2;
 float surfaceCoverage=clamp(.5+h2/max(fwidth(h2),1e-8),0.0,1.0);''')
    replace(' if(tP>=0.0){vec3 x=uCam+ray*tP;vec2 ph=photo(x,ray,tP);',
            ''' float tSurface=tP>=0.0?tP:(surfaceCoverage>0.0?-b:-1.0);
 if(tSurface>=0.0){
  vec3 x=normalize(uCam+ray*tSurface)*rt;
  vec3 bodyDir=rotY(normalize(x),-uRot),field=localSurfaceField(bodyDir);
  vec2 ph=F>=2?photo(x,ray,tSurface):vec2(0.0);
  vec2 network=(F==0||F==2)?chromosphericNetwork(bodyDir,field):vec2(0.0);''')
    replace('  float I=ph.x,Tb=uTeff*pow(max(I,1e-5),.25);vec3 vis=bbColor(uTeff)*planck3(Tb)/planck3(uTeff);',
        '''  float I=ph.x;vec3 vis=vec3(0.0);
  if(F==0||F==1){
   vis=stellarSurface(x,ray,field);
   if(F==0&&uSurfaceConvection>.2){
    // Map the chromospheric signal to a 304-inspired false-colour scale.
    // Retain the visible photosphere's structure as a luminance layer.
    float photosphericLight=dot(vis,vec3(.2126,.7152,.0722));
    float lineLight=.13+.29*photosphericLight+3.8*network.x;
    vec3 lineTint=vec3(1.0,mix(.10,.19,smoothstep(3300.0,5950.0,uTeff)),.0014);
    vis=lineTint*lineLight+vec3(1.0,.77,.46)*network.y*5.4;
   }
  }''')
    replace('  else if(F==2)vis=vec3(1.0,.11,.07)*(.30*(.3+.7*I)*(1.0+1.4*smoothstep(15.0,150.0,ph.y)));',
        '  else if(F==2)vis=vec3(1.0,.16,.09)*(.19*(.4+.6*I)+network.x*.83)+vec3(1.0,.41,.22)*network.y*1.23;')
    replace('else{float fr=tP>=0.0?.25:1.0;e=(euv(cn.x,cn.y)*.12+vec3(1.0,.25,.30)*(ch*.18+rp.x*.25+rp.z*.4))*fr+vec3(1.0,.8,.5)*rp.y*.35;a=0.0;}',
        '''else{
    float fr=tP>=0.0?.25:1.0;
    e=vec3(1.0,.14,.015)*ch*.19*fr;
    if(uOccult>.5)e+=euv(cn.x,cn.y)*.032;
    a=0.0;
   }''')
    replace('vec2 cn=((uOff&2)!=0||F==2||(F==1&&uOccult<.5))?vec2(0.0):corona(Pm);',
        'vec2 cn=((uOff&2)!=0||F==2||((F==0||F==1)&&uOccult<.5))?vec2(0.0):corona(Pm);')
    replace('      updateCorona(renderTime,filt>=2||o.eclipse);',
        "      updateCorona(renderTime,o.filter==='euv'||o.eclipse);")
    replace('  col=vis*tr*(1.0-step(.5,uOccult));}',
            '  col=vis*tr*surfaceCoverage*(1.0-step(.5,uOccult));}')
    replace(' col+=em;col*=exp2(uExp);', '''
 // Integrate only the actual visible segment of the atmosphere. This remains
 // valid inside the shell, looking away from the centre and at the horizon.
 if((F==1||F==0)&&uOccult<.5){
  float windAmount=uWind*smoothstep(8000.0,28000.0,uTeff);
  float outerR=1.18+.32*windAmount,disc=b*b-(cr-outerR)*(cr+outerR);
  if(disc>0.0){
   float beginT=max(0.0,-b-sqrt(disc)),endT=-b+sqrt(disc);
   if(tP>=0.0)endT=min(endT,tP);
   vec3 column=vec3(0.0);float span=max(0.0,endT-beginT);
   for(int k=0;k<32;k++){
    float a=float(k)/32.0,z=float(k+1)/32.0;
    // Concentrate samples near an immersed observer without a camera cutoff.
    float lo=beginT+span*a*a,hi=beginT+span*z*z;
    vec3 p=uCam+ray*(lo+hi)*.5;float r=length(p),h=max(0.0,r-1.0);
    vec3 d=rotY(p/max(r,1e-8),-uRot);
    float wind=smoothstep(8000.0,28000.0,uTeff);
    vec3 seed=vec3(uSeed*.17,uSeed*.29,uSeed*.37);
    vec3 flow=texture(uNoise,d*.86+seed).rgb-.5;
    vec3 root=normalize(d+flow*h*.8);
    vec4 macro=texture(uSurfaceNoise,root*4.2+seed);
    vec4 filaments=texture(uSurfaceNoise,root*17.0+seed+vec3(0.0,uTimeTex.w*.035,0.0));
    float spine=pow(1.0-smoothstep(.022,.17,filaments.g),2.7);
    float height=.0011+.0061*macro.a*macro.a+.0025*spine;
    float magnetic=h<.019?smoothstep(.51,.87,magneticSurfaceMap(root).g):0.0;
    float chromosphere=exp(-h/height)*(.10+2.45*spine)*(.58+.82*filaments.a)*(1.0+magnetic*1.7)*uSurfaceConvection;
    float diffuse=exp(-h/(.016+.018*wind))*(.06+.22*macro.a*macro.a+wind*.32);
    vec3 tint=stellarTint();
    vec3 chroma=mix(tint*vec3(1.0,.49,.23),tint,wind);
    vec3 lowerGlow=chroma*chromosphere*3.7+tint*diffuse;
    if(F==0&&uSurfaceConvection>.2){
     float spread=exp(-h/(.016+.012*macro.a))*(.21+.55*macro.a+magnetic*.42);
     lowerGlow=vec3(1.0,.064,.004)*(chromosphere*6.5+1.9*diffuse+spread);
    }
    column+=lowerGlow*(hi-lo);
    if(windAmount>.001){
     // Stratified clumps are advected radially through a finite emissive wind.
     float travel=sqrt(max(h,.0001))*.83;
     vec3 lanes=root*6.0+seed;
     float knots=texture(uNoise,lanes+vec3(0.0,travel*2.8,travel*1.8-uWindPhase)).r;
     float filaments=texture(uNoise,lanes*.64+vec3(travel*.3,0.0,0.0)).b;
     float clumps=smoothstep(.22,.64,knots*.63+filaments*.37);
     float equatorial=exp(-pow(dot(d,uWindAxis)/(.11+h*.42),2.0));
     float trapped=uWindConfinement*equatorial*exp(-h/(.033+.14*uWindConfinement));
     float windDensity=windAmount*clumps*(exp(-h/.072)+1.8*trapped)*(1.0-smoothstep(.13,outerR-1.0,h))/(r*r);
     column+=vec3(.45,.72,1.0)*windDensity*.62*(hi-lo);
    }
   }
   em+=column*(.86+.40*uWind);
  }
 }
 col+=em;col*=exp2(uExp);''')
    replace('em+=uPlasma*pc*(strands.x*1.4+strands.y*2.2+strands.z*.65)*60.0;',
        '''float line=(strands.x*1.4+strands.y*2.2+strands.z*.65)*126.0;
  pc=mix(pc,mix(vec3(1.0,.60,.30),vec3(.76,.88,1.0),smoothstep(6500.0,18000.0,uTeff)),.60*smoothstep(.8,6.0,line));
  em+=uPlasma*pc*(line/(1.0+.35*line));''')
    viewer=apply_stellar_exposure(viewer)
    return viewer


def apply_stellar_exposure(viewer):
    def replace(before,after):
        nonlocal viewer
        assert viewer.count(before)==1,(before[:90],viewer.count(before))
        viewer=viewer.replace(before,after,1)

    replace('uniform int uRopeN;uniform float uDbg;',
            'uniform int uRopeN;uniform float uDbg,uHDROutput;')
    replace('o=vec4(pow(min(bbColor(T)*.85,vec3(1.0)),vec3(1.0/2.2)),1.0);return;',
            '''vec3 interior=bbColor(T)*.85;
  o=vec4(uHDROutput>.5?interior:pow(min(interior,vec3(1.0)),vec3(1.0/2.2)),1.0);return;''')
    replace('col+=em;col*=exp2(uExp);{float l=dot(col,vec3(.2126,.7152,.0722));col*=tone(l)/max(l,1e-6);}',
            '''col=max(vec3(0.0),col+em)*exp2(uExp);
 if(uHDROutput>.5){o=vec4(col,1.0);return;}
 float l=dot(col,vec3(.2126,.7152,.0722));col*=tone(l)/max(l,1e-6);''')
    replace('    let lowRT = null; const blitMat = new T.ShaderMaterial({ uniforms: { tex: { value: null } }, vertexShader: \'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}\', fragmentShader: \'uniform sampler2D tex;varying vec2 vUv;void main(){gl_FragColor=texture2D(tex,vUv);}\', depthTest: false, depthWrite: false, toneMapped: false });',
            '''    const supportsHDR=renderer.extensions.has('EXT_color_buffer_float');
    U.uHDROutput={value:0};
    let lowRT=null,glareHorizontal=null,glareVertical=null;
    const screenPass={
      vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}',
      depthTest:false,depthWrite:false,toneMapped:false
    };
    const glareMat=new T.ShaderMaterial({...screenPass,uniforms:{
      tex:{value:null},axis:{value:new T.Vector2()},extract:{value:0}
    },fragmentShader:`
      uniform sampler2D tex;uniform vec2 axis;uniform float extract;varying vec2 vUv;
      vec3 signal(vec2 offset){
        vec3 light=texture2D(tex,clamp(vUv+axis*offset.x,vec2(0.0),vec2(1.0))).rgb;
        float peak=max(light.r,max(light.g,light.b));
        return light*mix(1.0,smoothstep(.53,1.76,peak),extract);
      }
      void main(){
        vec3 light=signal(vec2(0.0))*.252;
        light+=(signal(vec2(1.33))+signal(vec2(-1.33)))*.233;
        light+=(signal(vec2(3.24))+signal(vec2(-3.24)))*.108;
        light+=(signal(vec2(5.08))+signal(vec2(-5.08)))*.033;
        gl_FragColor=vec4(light,1.0);
      }`});
    const blitMat=new T.ShaderMaterial({...screenPass,uniforms:{
      tex:{value:null},glare:{value:null},hdr:{value:0},glareStrength:{value:0}
    },fragmentShader:`
      uniform sampler2D tex,glare;uniform float hdr,glareStrength;varying vec2 vUv;
      void main(){
        vec3 light=texture2D(tex,vUv).rgb;
        if(hdr>.5){
          if(glareStrength>.0){
            vec3 blurred=texture2D(glare,vUv).rgb;
            float peak=max(light.r,max(light.g,light.b));
            // Preserve structure in the direct image and let the glare
            // spread into the dark sky from the actual emitting pixels.
            light+=blurred*glareStrength*mix(1.0,.18,smoothstep(.18,1.0,peak));
          }
          float l=dot(light,vec3(.2126,.7152,.0722));
          light*=((1.0-exp(-l))/max(l,1e-6));
          light=pow(clamp(light,0.0,1.0),vec3(1.0/2.2));
        }
        gl_FragColor=vec4(light,1.0);
      }`});
    const makeStarTarget=(w,h)=>new T.WebGLRenderTarget(w,h,{
      type:supportsHDR?T.HalfFloatType:T.UnsignedByteType,minFilter:T.LinearFilter,magFilter:T.LinearFilter,
      depthBuffer:false,stencilBuffer:false
    });''')
    start=viewer.index('        if (!lowRT || lowRT.width !== w || lowRT.height !== h)')
    end=viewer.index('      return;',start)
    viewer=viewer[:start]+'''        if(!lowRT||lowRT.width!==w||lowRT.height!==h){
          lowRT?.dispose();glareHorizontal?.dispose();glareVertical?.dispose();
          lowRT=makeStarTarget(w,h);blitMat.uniforms.tex.value=lowRT.texture;
          if(supportsHDR){
            const glareW=Math.max(24,Math.round(sz.x*.20)),glareH=Math.max(24,Math.round(sz.y*.20));
            glareHorizontal=makeStarTarget(glareW,glareH);
            glareVertical=makeStarTarget(glareW,glareH);
            blitMat.uniforms.glare.value=glareVertical.texture;
          }
        }
        U.uPix.value=2*tanH/h;
        const hdr=supportsHDR&&U.uDbg.value<.5;
        const glareEnabled=hdr&&(filt===0||filt===3)&&!o.eclipse;
        U.uHDROutput.value=hdr?1:0;blitMat.uniforms.hdr.value=U.uHDROutput.value;
        blitMat.uniforms.glareStrength.value=glareEnabled?(filt===3?.63:.31):0;
        try{
          rend.toneMapping=T.NoToneMapping;rend.setRenderTarget(lowRT);rend.render(vscene,cam);
          if(glareEnabled){
            const gu=glareMat.uniforms;
            gu.tex.value=lowRT.texture;gu.axis.value.set(1.28/glareHorizontal.width,0);gu.extract.value=1;
            bquad.material=glareMat;rend.setRenderTarget(glareHorizontal);rend.render(bscene,cam);
            gu.tex.value=glareHorizontal.texture;gu.axis.value.set(0,1.28/glareVertical.height);gu.extract.value=0;
            rend.setRenderTarget(glareVertical);rend.render(bscene,cam);
          }
          bquad.material=blitMat;rend.setRenderTarget(null);rend.render(bscene,cam);
        }finally{
          bquad.material=blitMat;rend.setRenderTarget(old2);rend.toneMapping=tone2;
        }
      }
'''+viewer[end:]
    return viewer
