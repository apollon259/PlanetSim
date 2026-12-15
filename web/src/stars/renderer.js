/* StarSim renderer (replaces starview v1-v3). Everything shown comes from simulation results:
 *  - interior: StarModel (stellar structure equations), used for the glow when the camera dives below the photosphere
 *  - photosphere: limb darkening of the grey atmosphere, Planck colour of the brightness temperature, spots and faculae where the
 *    simulated surface field (StarSimMag SFT map) is strong
 *  - corona: closed field lines of the PFSS model filled with RTV plasma, rendered as optically thin emitting tubes in 3-D
 *    (EUV composite 171/193/211 like SDO/AIA, white light by Thomson scattering in an eclipse, H-alpha for the chromosphere)
 * The magnetic simulation runs in a worker (source in the script tag #starsimMagSrc). */
(function (root) {
  'use strict';
  const NEW_VS_SRC =
    'in vec3 position;out vec2 uv;void main(){uv=position.xy*.5+.5;gl_Position=vec4(position.xy,0.0,1.0);}';
  const NL = 256,
    NB = 128,
    NXY = 192,
    NZ = 24,
    COLS = 4;
  /*{{src/stars/weather.js}}*/

  const DISC_FS = `precision highp float;precision highp sampler3D;
in vec2 uv;out vec4 o;
uniform sampler3D uSurfaceNoise;uniform vec3 uCam,uF,uRt,uU,uSurfaceLimb,uWindAxis;uniform vec2 uDwarfClouds,uGravityDarkening;uniform float uSurfaceConvection,uSurfaceMagnetism,uWindConfinement,uMolecularOpacity;uniform float uTan,uAsp,uPix,uTime,uRot,uH,uG,uTeff,uFilter,uExp,uGT,uSeed,uContrast,uOccult,uSpotPen,uSpotUmb,uCentralT,uCorReady,uPlasma,uWind,uWindCrossing,uWindPhase;
uniform sampler3D uPlasmaVolume[8];uniform vec4 uVolumeMin[8],uVolumeSpan[8],uVolumeShape[8],uEjecta[8],uEjectaCenter[8],uEjectaAxis[8];uniform vec2 uEjectaShape[8];uniform sampler2D uStrands,uStrandPlasma,uSurfaceState;uniform vec4 uThermal[8];
uniform vec4 uCellPhase,uTimeTex;uniform vec3 uMacroDrift;
uniform sampler3D uNoise,uCor,uCorPrev;uniform float uCorBlend,uCorPhase,uCorElapsed;uniform sampler2D uMap;
uniform vec4 uRope[8],uRopeA[8],uRopeLife[8];uniform int uRopeN;uniform float uDbg,uHDROutput;uniform int uOff;
const float PI=3.14159265;
vec3 rotY(vec3 p,float a){float c=cos(a),s=sin(a);return vec3(c*p.x-s*p.z,p.y,s*p.x+c*p.z);}
vec3 planck3(float T){vec3 l=vec3(610.0,550.0,465.0)*1e-9;vec3 x=1.4388e-2/(l*T);return 1.0/(pow(l/5.5e-7,vec3(5.0))*(exp(min(x,vec3(80.0)))-1.0));}
vec3 bbColor(float T){vec3 c=planck3(T)/planck3(6504.0);return c/max(dot(c,vec3(.2126,.7152,.0722)),1e-9);}
// ---------- magnetic map (surface field of the flux-transport simulation, star frame) ----------
vec3 magneticSurfaceMap(vec3 d){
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
}
// ---------- convection: Worley cells of two feature sets in 3-D star space, several scales, birth and decay over the lifetime ----------
float hsh(float x){return fract(sin(x*78.233)*43758.5453);}
float cellLayer(vec3 q,float ph,float which){float k=mod(floor(ph),4096.0);vec3 o=vec3(hsh(k+which*7.1),hsh(k+3.3+which),hsh(k+5.9-which))*7.0;
 vec4 t=texture(uNoise,q+o);vec2 f=which<.5?t.rg:t.ba;float hot=1.0-smoothstep(.08,.78,f.x*1.25),lane=1.0-smoothstep(0.0,.11,f.y*1.25);return .62*hot-.58*lane-.05;}
float cells(vec3 x,float scale,float ph,float seed){vec3 q=x/(scale*10.0)+seed;
 q+=(vec3(texture(uNoise,q*.083+.13).r,texture(uNoise,q*.083+.47).g,texture(uNoise,q*.083+.81).b)-.45)*.55;
 float a=fract(ph),wa=1.0-abs(2.0*a-1.0);
 return cellLayer(q,ph,0.0)*wa+cellLayer(q,ph+.5,1.0)*(1.0-wa);}
// temperature fluctuation of the convection at a point (granulation + mesogranulation + supergranulation), faded where unresolved
vec3 surfaceState(vec3 x){vec3 d=normalize(x);return texture(uSurfaceState,vec2(fract(atan(d.z,d.x)/(2.0*PI)),asin(clamp(d.y,-1.0,1.0))/PI+.5)).rgb;}
float convT(vec3 x,float fp){
 vec3 thermal=surfaceState(x);
 x+=normalize(x)*((thermal.g-.5)*uG*1.5);
 float g=uG;float a1=1.0-smoothstep(.3*g,.9*g,fp),a2=1.0-smoothstep(1.5*g,4.5*g,fp),a3=1.0-smoothstep(9.0*g,27.0*g,fp);
 float v=0.0;if(a1>0.0){v+=a1*cells(x,g,uCellPhase.x,uSeed);float a0=1.0-smoothstep(.1*g,.3*g,fp);if(a0>0.0)v+=.22*a0*cells(x,g*.3,uCellPhase.y,uSeed+1.7);}if(a2>0.0)v+=.15*a2*cells(x,5.0*g,uCellPhase.z,uSeed+3.1);if(a3>0.0)v+=.05*a3*cells(x,30.0*g,uCellPhase.w,uSeed+7.7);
 return v*(.65+.7*thermal.r);}
// ---------- photosphere: radiative transfer through the convecting gas (grey atmosphere + fluctuations, opacity ~ density T^5) ----------
float thetaGray(float dH){return pow(.75*(exp(dH)+.6667),.25);}
vec2 photo(vec3 x,vec3 dir,float tStart){
 vec3 n=normalize(x);float mu=max(dot(-dir,n),.08);
 vec3 ns=rotY(n,-uRot);vec3 spotWarp=texture(uNoise,ns*2.1+vec3(uSeed*.07)).rgb-.5;float B=mapB(normalize(ns+spotWarp*.012));
 float um=smoothstep(uSpotUmb*.85,uSpotUmb*1.05,B),pe=smoothstep(uSpotPen*.85,uSpotPen*1.05,B)*(1.0-um);
 // penumbra: convection elongated along the field, radial direction from the gradient of the simulated field
 vec3 e1=cross(vec3(0,1,0),ns);e1=length(e1)>.0001?normalize(e1):vec3(1,0,0);vec3 e2=cross(ns,e1);float e=.003;
 float gx=mapB(normalize(ns+e1*e))-mapB(normalize(ns-e1*e)),gy=mapB(normalize(ns+e2*e))-mapB(normalize(ns-e2*e));
 vec3 rdir=length(vec2(gx,gy))>1e-4?normalize(-(gx*e1+gy*e2)):e1;rdir=rotY(rdir,uRot);
 float kf=mix(1.0,.08,um)*mix(1.0,.45,pe),W=-log(kf);
 float ds=.42*uH/max(mu,.12),tau=0.0,I=0.0,lastS=0.0,t=tStart;
 for(int k=0;k<32;k++){
  vec3 p=x;float dH=(1.0-length(p))/uH;
  float tg=thetaGray(dH-W),fp=uPix*t,dth=0.0;
  if(um<.98&&(uOff&8)==0){vec3 ps=rotY(p,-uRot);float c0=convT(ps,fp);
   if(pe>.001){vec3 rs=rotY(rdir,-uRot);vec3 q=ps+rs*dot(ps,rs)*(-.75);vec3 ac=normalize(cross(normalize(ps),rs));q+=ac*dot(ps,ac)*1.5;c0=mix(c0,convT(q,fp)*1.15,pe);}
   dth=.17*clamp(uContrast/.15,0.02,1.4)*c0*(dH<W?exp((dH-W)/.8):exp(-(dH-W)/6.0))*(1.0-um)*tg;}
  float th=tg*(1.0-mix(.16,.30,smoothstep(3000.0,5800.0,uTeff))*um-.07*pe)+dth,kap=exp(dH-W)/uH*pow(max((tg+dth)/tg,.4),5.0),dtau=kap*ds,S=pow(th,4.0);
  I+=S*exp(-tau)*(1.0-exp(-dtau));tau+=dtau;lastS=S;
  if(tau>7.0||dH>14.0)break;
  x+=dir*ds;t+=ds;
 }
 I+=lastS*exp(-tau);
  // Low-contrast, body-fixed brightness variations are a visual approximation.
  vec3 nd=rotY(n,-uRot);float hot=smoothstep(6200.0,18000.0,uTeff);
  vec3 warp=texture(uNoise,nd*.43+vec3(uSeed*.09)).rgb-.5;
  vec3 macroDrift=uMacroDrift*.12*hot;
  vec3 macroP=(nd+warp*.16)*mix(1.8,.85,hot)+vec3(uSeed*.13)+macroDrift;
  vec4 macroN=texture(uNoise,macroP);
  vec3 thermal=surfaceState(nd);
  float mottling=(thermal.r-.5)*mix(.42,.14,hot)+(thermal.b-.5)*.18;
  mottling+=(macroN.r-.43)*mix(.08,.18,hot);
  if(hot>.001){vec3 p2=(nd-warp*.10)*2.3+vec3(uSeed*.31)+macroDrift.yzx*.55; mottling+=hot*(texture(uNoise,p2).b-.43)*.38;}
  float facula=smoothstep(18.0,120.0,B)*(1.0-smoothstep(90.0,230.0,B))*.045;
  return vec2((I/1.25)*max(.5,1.0+mottling+facula),B);
}
// ---------- corona: density and temperature grid filled by the simulated loops (star frame), hydrostatic background ----------
vec2 corona(vec3 p){float r=length(p),h=r-1.0;if(h<0.0||h>.6)return vec2(0.0);vec3 d=rotY(p/r,-uRot);
 float lat=asin(clamp(d.y,-1.0,1.0)),lon=atan(d.z,d.x);vec3 uvw=vec3(fract(lon/(2.0*PI)),lat/PI+.5,sqrt(h/.6));
 vec4 c=uCorReady>.5?mix(texture(uCorPrev,uvw),texture(uCor,uvw),uCorBlend):vec4(0.0);
 if(c.r>.001){
  float ageH=c.b*48.0+uCorElapsed/3600.0,lifeH=max(1.0,c.a*48.0);
  float growth=smoothstep(0.0,max(1.0,lifeH*.24),ageH);
  float rise=1.0-smoothstep(growth*.58,growth*.58+.025,h);
  float fade=1.0-smoothstep(lifeH*.7,lifeH,ageH);
  c.r*=rise*fade;
 }
 float n=c.r*c.r*6.0+exp(-h/.07)*.25;float T=c.r>.002?c.g*4.0:1.3;return vec2(n,T);}
float resp(float lt,float c,float w){return exp(-pow((lt-c)/w,2.0));}
vec3 euv(float n,float T){float lt=log(max(T,.1)*1e6)/2.302585;return (vec3(1.0,.78,.25)*resp(lt,5.95,.13)+vec3(.85,.55,.30)*resp(lt,6.2,.13)+vec3(.65,.35,.85)*resp(lt,6.35,.12))*n*n;}
// chromosphere: thin layer at ~1e4 K with spicules (radial jets rooted in the supergranular network)
float chromo(vec3 p){float r=length(p),h=r-1.0;if(h<0.0||h>.016)return 0.0;vec3 d=rotY(p/r,-uRot);
 vec4 t=texture(uNoise,d*(1.0/(uG*12.0*2.2))+vec3(uSeed));float net=1.0-smoothstep(0.0,.12,t.g*1.25);
 vec4 t2=texture(uNoise,d*(1.0/(uG*12.0*.35))+vec3(.3,uTimeTex.x,.7));float jet=pow(1.0-smoothstep(.0,.35,t2.r*1.25),2.0);
 float top=.003+.009*jet*(.4+.6*net);return exp(-h/.0012)*.6+jet*(1.0-smoothstep(top*.7,top,h))*(.3+.7*net)*1.4;}
// prominences / flux ropes and their eruptions (cool dense plasma with threads; erupting: rope rises and expands, front runs ahead)
{{src/stars/plasma.glsl}}
// Display palette: intentionally enhanced for legibility, not a spectral measurement.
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
float tone(float l){return 1.0-exp(-l);}
void main(){
 vec2 px=(uv*2.0-1.0)*vec2(uAsp,1.0)*uTan;vec3 ray=normalize(uF+uRt*px.x+uU*px.y);
 float cr=length(uCam);
 if(cr<1.0-30.0*uH){ // deep inside: the photon mean free path is far below a metre; the probe sees the glow of the plasma around it
  float x=cr;float Tin=uCentralT*exp(-2.2*x-1.4*x*x*x*x)*(1.0-pow(x,30.0)); float Tsub=uTeff*pow(1.0+(1.0-x)/(2.0*uH),.9); float T=max(Tin,Tsub);
  vec3 interior=bbColor(T)*.85;
  o=vec4(uHDROutput>.5?interior:pow(min(interior,vec3(1.0)),vec3(1.0/2.2)),1.0);return;}
 // segments: outer shell r = 1.6, photosphere top r = 1 + 6H
 float shell=1.6;for(int j=0;j<8;j++){if(j>=uRopeN)break;float er=max(uRopeA[j].w,0.0);shell=max(shell,1.0+uRope[j].w*(.6*(1.0+12.0*er*er*er)+.5));}shell=min(shell,6.0);float b=dot(uCam,ray);float c1=dot(uCam,uCam)-shell*shell,h1=b*b-c1;
 float rt=abs(uFilter-1.0)<.1?1.0:1.0+6.0*uH,c2=(cr-rt)*(cr+rt),h2=b*b-c2;
 float surfaceCoverage=clamp(.5+h2/max(fwidth(h2),1e-8),0.0,1.0);
 float tP=-1.0;if(h2>0.0){float t=-b-sqrt(h2);if(t>0.0)tP=t;else if(cr<rt)tP=0.0;}
 vec3 col=vec3(0.0),em=vec3(0.0);float tr=1.0;
 int F=int(uFilter+.5);
 if(h1>0.0&&(F!=1||uOccult>.5||(uPlasma>.001&&uWind>.001))){float t0=max(-b-sqrt(h1),0.0),t1=-b+sqrt(h1);if(tP>=0.0)t1=tP;
  bool ropeRay=false;for(int i=0;i<8;i++){if(i>=uRopeN)break;vec4 A=uRope[i];float e=max(uRopeA[i].w,0.0),s=A.w;vec3 C=rotY(A.xyz,uRot)*(1.0+s*.6*(1.0+12.0*e*e*e)*.6);float br=s*(1.2+2.0*e)+s*.6*(1.0+12.0*e*e*e)+s*.6*(1.0+5.0*e)+s*.3;vec3 oc=uCam-C;float bb=dot(oc,ray),cc=dot(oc,oc)-br*br;if(bb*bb-cc>0.0)ropeRay=true;}
  float t=t0;
  for(int k=0;k<96;k++){if(t>=t1)break;vec3 P=uCam+ray*t;float h=length(P)-1.0;
   float dt=clamp(.12*max(h,.0005),.0004,h>.6?.1:.03);if(ropeRay)dt=min(dt,max(.008,h*.035));dt=max(dt,(t1-t)/float(96-k));dt=min(dt,t1-t);vec3 Pm=uCam+ray*(t+.5*dt);
   vec2 cn=((uOff&2)!=0||F==2||((F==0||F==1)&&uOccult<.5))?vec2(0.0):corona(Pm);float ch=((uOff&4)!=0||F==1)?0.0:chromo(Pm);vec4 rp=vec4(0.0);
   vec3 e=vec3(0.0);float a=0.0;
   if(F==3){e=euv(cn.x,cn.y)*.08+vec3(1.0,.63,.18)*(rp.z*.8+rp.y*.25);a=(rp.x*40.0+ch*20.0);}
   else if(F==2){e=vec3(1.0,.12,.07)*(ch*1.6+rp.x*2.5+rp.y);a=rp.x*25.0;}
   else if(F==1){vec3 plasmaColor=mix(vec3(1.0,.43,.20),vec3(.68,.80,1.0),smoothstep(6500.0,18000.0,uTeff));e=vec3(.72,.80,1.0)*cn.x*.018*step(.5,uOccult)+uPlasma*plasmaColor*(rp.x*1.4+rp.y*2.2);
    float wh=length(Pm)-1.0;
    if(uWind>.001&&wh>0.0&&wh<.35){
     vec3 wd=rotY(normalize(Pm),-uRot);
     float cloud=texture(uNoise,wd*4.0+vec3(uSeed*.1,uSeed*.1,uSeed*.1+wh*2.0-uWindPhase)).r;
     float wind=uWind*exp(-wh/.14)*(1.0-smoothstep(.18,.35,wh))*smoothstep(.28,.68,1.0-cloud);
     e+=uPlasma*vec3(.62,.76,1.0)*wind*.002;
    }}
   else{
    float fr=tP>=0.0?.25:1.0;
    e=vec3(1.0,.14,.015)*ch*.19*fr;
    if(uOccult>.5)e+=euv(cn.x,cn.y)*.032;
    a=0.0;
   }
   em+=tr*e*dt*60.0;tr*=exp(-a*dt*60.0);t+=dt;}
 }
 if(tP>=0.0&&uDbg>.5){vec3 x=uCam+ray*tP;float v=convT(rotY(x,-uRot),uPix*tP);o=vec4(vec3(.5+v),1.0);return;}
 float tSurface=tP>=0.0?tP:(surfaceCoverage>0.0?-b:-1.0);
 if(tSurface>=0.0){
  vec3 x=normalize(uCam+ray*tSurface)*rt;
  vec3 bodyDir=rotY(normalize(x),-uRot),field=localSurfaceField(bodyDir);
  vec2 ph=F>=2?photo(x,ray,tSurface):vec2(0.0);
  vec2 network=(F==0||F==2)?chromosphericNetwork(bodyDir,field):vec2(0.0);
  float I=ph.x;vec3 vis=vec3(0.0);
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
  }
  if(F==3)vis=vec3(.9,.6,.25)*(.02+.04*smoothstep(10.0,200.0,ph.y));
  else if(F==2)vis=vec3(1.0,.16,.09)*(.19*(.4+.6*I)+network.x*.83)+vec3(1.0,.41,.22)*network.y*1.23;
  col=vis*tr*surfaceCoverage*(1.0-step(.5,uOccult));}

 vec4 strands=(uOff&1)!=0?vec4(0.0):integratePlasmaVolume(ray,tP>=0.0?tP:1e6);
 if(F==1){vec3 pc=mix(vec3(1.0,.20,.025),vec3(.68,.80,1.0),smoothstep(6500.0,18000.0,uTeff));float line=(strands.x*1.4+strands.y*2.2+strands.z*.65)*126.0;
  pc=mix(pc,mix(vec3(1.0,.60,.30),vec3(.76,.88,1.0),smoothstep(6500.0,18000.0,uTeff)),.60*smoothstep(.8,6.0,line));
  em+=uPlasma*pc*(line/(1.0+.35*line));}
 else if(F==2){col*=exp(-strands.x*12.0);em+=vec3(1.0,.12,.07)*strands.x*110.0;}
 else if(F==3){em+=vec3(1.0,.66,.20)*(strands.z*.8+strands.y)*60.0;}
 else {em+=vec3(1.0,.42,.18)*(strands.x+strands.z*.6+strands.y)*60.0;}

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
 col=max(vec3(0.0),col+em)*exp2(uExp);
 if(uHDROutput>.5){o=vec4(col,1.0);return;}
 float l=dot(col,vec3(.2126,.7152,.0722));col*=tone(l)/max(l,1e-6);
 o=vec4(pow(min(col,vec3(1.0)),vec3(1.0/2.2)),1.0);
}`;
  // loops: camera-facing ribbons around each traced field line, optically thin emission (additive)
  const LOOP_VS = `
attribute vec3 aC;attribute vec3 aT;attribute float aSide;attribute vec3 aPar;   // centre, tangent, side, (T, n, footB)
uniform vec3 uCam,uF,uRt,uU;uniform float uTanHalf,uAspect,uRot,uPix;uniform vec4 uFl[4];
varying float vS;varying vec3 vW;varying vec3 vPar;varying float vH;varying float vFl;
vec3 rotY(vec3 p,float a){float c=cos(a),s=sin(a);return vec3(c*p.x-s*p.z,p.y,s*p.x+c*p.z);}
void main(){
 vec3 C=rotY(aC,uRot),Tg=normalize(rotY(aT,uRot));vec3 v=C-uCam;float dist=length(v);
 vec3 side=normalize(cross(Tg,v/dist));float hw=max(.0035,dist*uPix*1.3);
 vec3 W=C+side*aSide*hw;vec3 q=W-uCam;
 float x=dot(q,uRt),y=dot(q,uU),z=dot(q,uF);
 gl_Position=vec4(x/(uTanHalf*uAspect),y/uTanHalf,.5*z,z);
 vS=aSide;vW=W;vPar=aPar;vH=length(aC)-1.0;
 vec3 cd=normalize(C);vFl=0.0;for(int i=0;i<4;i++){float a=acos(clamp(dot(cd,uFl[i].xyz),-1.0,1.0));vFl+=uFl[i].w*exp(-a*a/(.0025));}}`;
  const LOOP_FS = `
precision highp float;uniform vec3 uCam;uniform float uFilter,uGain,uOccult,uExposure;varying float vS;varying vec3 vW;varying vec3 vPar;varying float vH;varying float vFl;
float resp(float lt,float c,float w){return exp(-pow((lt-c)/w,2.0));}
void main(){
 // occlusion by the star: does the ray from the camera to this point hit the photosphere first?
 vec3 d=vW-uCam;float L=length(d);d/=L;float b=dot(uCam,d),c=dot(uCam,uCam)-1.0,h=b*b-c;bool onDisc=h>0.0&&-b-sqrt(h)>0.0;if(h>0.0){float t=-b-sqrt(h);if(t>0.0&&t<L)discard;}
 if(uFilter>2.5&&onDisc)discard;
 float T=vPar.x*(1.0+vFl*.6),n=vPar.y*(1.0+vFl*.8),lt=log(T)/2.302585;
 float Hs=.072*T/1e6;float ne=n*exp(-max(vH,0.0)/Hs);                      // hydrostatic stratification along the loop (scale height 50 Mm per MK)
 float prof=exp(-vS*vS*3.0),em=(ne/3e8)*(ne/3e8)*prof;
 vec3 col;
 if(uFilter>1.5){col=vec3(1.0,.78,.25)*resp(lt,5.95,.13)+vec3(.85,.55,.30)*resp(lt,6.2,.13)+vec3(.65,.35,.85)*resp(lt,6.35,.12);col*=em;}  // EUV 171/193/211 composite
 else if(uFilter<.5){col=vec3(.9,.92,1.0)*(ne/3e8)*prof*.05*uOccult;}                                                                  // white light: Thomson scattering, only seen when the disc is occulted
 else if(uFilter<1.5){col=vec3(0.0);}                                                                                                  // H-alpha: hot loops do not emit
 else {col=(vec3(1.0,.78,.25)*resp(lt,5.95,.13)+vec3(.85,.55,.30)*resp(lt,6.2,.13)+vec3(.65,.35,.85)*resp(lt,6.35,.12))*em*.35;}         // composite
 gl_FragColor=vec4(col*uGain*uExposure,1.0);
}`;
  function workerSource() {
    const el = typeof document !== 'undefined' && document.getElementById('starsimMagSrc');
    if (!el) return null;
    return (
      el.textContent +
      `
;(function(){let sft=null,pf=null,acc=0,lastLoops=0,busy=false,ropes=[],eruptions=0,pfReady=false,baseT=null,nextRegionId=0,fieldSampleS=null;
const FIELD_STEP_S=1800,FIELD_FIT_S=6*3600;
const DAY=86400;
function StarSimMagHash(x){let z=Math.sin(x*.0000001+12.9898)*43758.5453;return z-Math.floor(z);}
// active regions from the emergence list; their longitude drifts with the differential rotation of their latitude
function arPos(e,P,now=sft.t){const s2=Math.sin(e.lat)**2,omEq=2*Math.PI/(P.periodD*DAY),dOm=omEq*(P.differential??.2),om=omEq-dOm*(.6*s2+.4*s2*s2),om0=omEq-dOm*.3;return {lat:e.lat,lon:e.lon+(om-om0)*(now-e.t)};}
function dirOf(lat,lon){return [Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon)];}
// decay index n = -dlnBh/dlnh of the overlying (potential) field above the polarity inversion line
function decayIndex(lat,lon,h){const o=[0,0,0],th=Math.PI/2-lat;pf.field(1+h,th,lon,o);const b1=Math.hypot(o[1],o[2]);pf.field(1+h*1.15,th,lon,o);const b2=Math.hypot(o[1],o[2]);return -Math.log(Math.max(b2,1e-9)/Math.max(b1,1e-9))/Math.log(1.15);}
function updateRopes(P){
 // ropes: one per strong region, the sheared field builds up with the age of the region (height grows), eruption when n > 1.5
 const now=sft.t;
 for(const e of sft.events){if(e.flux<Math.max(8e19,2e20*Math.min(1,Math.sqrt(P.activity)))||now-e.t>8*DAY||e._rope)continue;e._rope=++nextRegionId;const sep=.16*Math.pow(e.flux/1e22,.3);ropes.push({ev:e,sep,state:'build',t0:e.t,tE:-1,v:(400+900*StarSimMagHash(e.flux+e.t))/(P.radiusM/1000),seed:StarSimMagHash(e.flux-e.t)*6.28});}
 for(const r of ropes){const a=(now-r.t0)/(DAY*Math.pow(1e22/r.ev.flux,.3));r.h=r.sep*(.22+.55*Math.min(a,1.6));
  if(r.state==='build'&&pfReady){const q=arPos(r.ev,P);r.n=decayIndex(q.lat,q.lon,r.h);r.fieldSampleS=now-baseT;if(false){ // Natural eruptions are integrated by the atmosphere energy reservoir.
r.state='erupt';r.tE=now;eruptions++;}}}
 ropes=ropes.filter(r=>!(r.state==='erupt'&&now-r.tE>1.2*DAY)&&now-r.t0<8*DAY);}
function ropeMsg(P){return ropes.map(r=>{const q=arPos(r.ev,P),c=dirOf(q.lat,q.lon),hemi=q.lat>=0?1:-1,tilt=.55*Math.sin(Math.abs(q.lat))*hemi;
 // polarity axis (leading -> following spot) in the local east/north frame, tilted by Joy's law
 const east=[-Math.sin(q.lon),0,Math.cos(q.lon)],north=[-Math.sin(q.lat)*Math.cos(q.lon),Math.cos(q.lat),-Math.sin(q.lat)*Math.sin(q.lon)];
 const ax=[0,1,2].map(k=>-Math.cos(tilt)*east[k]+Math.sin(tilt)*north[k]);
 const halfLon=r.sep*.5*Math.cos(tilt)/Math.max(Math.cos(q.lat),.2),halfLat=r.sep*.5*Math.sin(tilt);
 const footpoints=[dirOf(q.lat-halfLat,q.lon+halfLon),dirOf(q.lat+halfLat,q.lon-halfLon)];
 const s2=Math.sin(q.lat)**2;
 const driftRadS=2*Math.PI/(P.periodD*DAY)*(P.differential??.2)*(.3-.6*s2-.4*s2*s2);
 return {id:r.ev._rope,birthS:r.t0-baseT,geometrySampleS:sft.t-baseT,fieldSampleS:r.fieldSampleS??null,
  magneticFieldAtS:fieldSampleS,releaseS:r.manualReleaseS??null,fluxWb:r.ev.flux*1e-8,leadPolarity:r.ev.lead,footpoints,driftRadS,c,ax,sep:r.sep,h:r.h,state:r.state,age:r.tE>=0?sft.t-r.tE:-1,manual:!!r.manual,buildAge:Math.max(0,sft.t-r.t0),buildDuration:DAY*Math.pow(1e22/r.ev.flux,.3),v:r.v,seed:r.seed,n:r.n||0,flux:r.ev.flux};});}
self.onmessage=e=>{const m=e.data;
 if(m.type==='render-corona'){renderCorona(m);return;}
 if(m.type==='init'){const p=m.p;sft=StarSimMag.createSFT(p);sft.R100=p.radiusM*100;
  // initial state: polar field of the current cycle phase (dipole-like, concentrated to the poles), then ~80 days of emergence and transport
  const B=sft.B,NL=StarSimMag.NL,NB=StarSimMag.NB;for(let j=0;j<NB;j++){const la=-Math.PI/2+(j+.5)*Math.PI/NB,v=(p.polarG||8)*Math.sign(la)*Math.pow(Math.abs(Math.sin(la)),7);for(let i=0;i<NL;i++)B[j*NL+i]=v;}
  self.P=p; for(let k=0;k<45;k++){sft.step(4*86400);if(k===7)post(false);}
  baseT=sft.t;pf=StarSimMag.createPFSS(24,2.5);fitField();updateRopes(self.P);post(true);return;}
 if(m.type==='erupt'&&sft){let best=null,bd=-2;for(const r of ropes){if(r.state!=='build'||r.t0-baseT>(m.atS??Infinity))continue;const q=arPos(r.ev,self.P),c=dirOf(q.lat,q.lon),d=c[0]*m.dir[0]+c[1]*m.dir[1]+c[2]*m.dir[2];const score=(r.ev._rope===m.regionId?10:0)+1-Math.abs(d-.1);if(score>bd){bd=score;best=r;}}if(!best){
    // Explicit developer test: create a temporary source at the visible limb
    // when there is no mature flux rope to trigger naturally.
    const d=m.dir,lat=Math.asin(Math.max(-1,Math.min(1,d[1]))),lon=Math.atan2(d[2],d[0])+1.15;
    const birth=baseT+Math.min(sft.t-baseT,Math.max(0,m.atS??sft.t-baseT));const ev={t:birth,lat,lon,flux:1e22,lead:1,_rope:++nextRegionId};best={ev,sep:.16,h:.1,state:'build',t0:birth,tE:-1,v:0,seed:StarSimMagHash(sft.t)*6.28};ropes.push(best);
   }
   best.state='erupt';best.tE=sft.t;best.manual=true;best.manualReleaseS=Math.max(0,m.atS??sft.t-baseT);eruptions++;post(false);return;}
 if(m.type==='step'&&sft){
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
function post(loops,fieldSamples=[]){const map=new Float32Array(sft.B);const msg={type:'map',map,t:sft.t,stats:sft.stats(),simT:baseT===null?null:Math.max(0,sft.t-baseT),backlogS:acc,ropes:ropeMsg(self.P),fieldSamples,eruptions};const tr=[map.buffer];
 if(loops&&ropes.length){
  msg.coronaField={g:pf.g,h:pf.h,t:sft.t,simT:msg.simT,
    events:sft.events.filter(e=>sft.t-e.t>=0&&sft.t-e.t<=2*DAY)};
 }
 self.postMessage(msg,tr);}
let coronaPF=null;
function renderCorona(m){
 const {field,p,map}=m;
 coronaPF??=StarSimMag.createPFSS(24,2.5);
 const pf=coronaPF,sft={B:map,R100:p.radiusM*100,t:field.t,events:field.events};
 for(let l=0;l<=pf.lmax;l++){pf.g[l].set(field.g[l]);pf.h[l].set(field.h[l]);}
 const L=StarSimMag.traceLoops(sft,pf,{count:Math.round(100+200*(1-Math.exp(-Math.max(0,p.activity||0)))),minB:8,seed:p.seed>>>0});
  const CL=256,CB=128,CR=48,W=new Float32Array(CL*CB*CR),WT=new Float32Array(CL*CB*CR),WA=new Float32Array(CL*CB*CR),WL=new Float32Array(CL*CB*CR);
  for(const lp of L.loops){const pts=lp.pts;
   const foot=pts[0],fr=Math.hypot(...foot);let region=null,best=.94;
   for(const e of sft.events){const age=sft.t-e.t;if(age<0||age>2*DAY)continue;const q=arPos(e,p,sft.t),d=dirOf(q.lat,q.lon),dot=(foot[0]*d[0]+foot[1]*d[1]+foot[2]*d[2])/fr;if(dot>best){best=dot;region=e;}}
   if(!region)continue;
   const lifeH=Math.max(8,Math.min(48,12+12*Math.log10(1+region.flux/1e21)));
   const ageH=Math.max(0,(sft.t-region.t)/3600);
   if(ageH>=lifeH)continue;for(let k=0;k<pts.length-1;k++)for(let q=0;q<4;q++){const f=q/4,x=pts[k][0]+(pts[k+1][0]-pts[k][0])*f,y=pts[k][1]+(pts[k+1][1]-pts[k][1])*f,z=pts[k][2]+(pts[k+1][2]-pts[k][2])*f;
   const r=Math.hypot(x,y,z),h=r-1;if(h<0||h>.6)continue;const Hs=.072*lp.T/1e6,ne=lp.n/3e8*Math.exp(-h/Hs),la=Math.asin(y/r),lo=Math.atan2(z,x);
   const fi=((lo/(2*Math.PI)+1)%1)*CL-.5,fj=(la/Math.PI+.5)*CB-.5,fk=Math.sqrt(h/.6)*(CR-1),i0=Math.round(fi),j0=Math.round(fj),k0=Math.round(fk);
   for(let dk=-1;dk<=1;dk++)for(let dj=-1;dj<=1;dj++)for(let di=-1;di<=1;di++){const ii=((i0+di)%CL+CL)%CL,jj=j0+dj,kk=k0+dk;if(jj<0||jj>=CB||kk<0||kk>=CR)continue;
    const dx=i0+di-fi,dy=j0+dj-fj,dz=k0+dk-fk,w=Math.exp(-(dx*dx+dy*dy+dz*dz)/1.28),qq=(kk*CB+jj)*CL+ii;W[qq]+=w*ne;WT[qq]+=w*ne*lp.T;WA[qq]+=w*ne*ageH;WL[qq]+=w*ne*lifeH;}}}
  let mx=0;for(let q=0;q<W.length;q++)mx=Math.max(mx,W[q]);const cd=new Uint8Array(CL*CB*CR*4);
  for(let q=0;q<W.length;q++){const v=Math.sqrt(W[q]/(mx*.25+1e-12));cd[q*4]=Math.min(255,Math.round(v*255));cd[q*4+1]=W[q]>0?Math.min(255,Math.round(WT[q]/W[q]/4e6*255)):0;cd[q*4+2]=W[q]>0?Math.min(255,Math.round(WA[q]/W[q]/48*255)):0;cd[q*4+3]=W[q]>0?Math.min(255,Math.round(WL[q]/W[q]/48*255)):0;}

 self.postMessage({type:'corona',cor:cd,simT:field.simT},[cd.buffer]);
}
})();`
    );
  }
  // ---- 3D convection (atlas of 24 slices, 4x6 tiles of 192x192) ----
  function makeConvection(T, renderer) {
    const W = NXY * COLS,
      H = NXY * (NZ / COLS),
      scene = new T.Scene(),
      cam = new T.Camera(),
      mesh = new T.Mesh(new T.PlaneGeometry(2, 2));
    mesh.frustumCulled = false;
    scene.add(mesh);
    const HD = `uniform sampler2D tA,tB;uniform float dt,ra,kap,nu,seed;uniform int layer;
ivec3 me(){ivec2 f=ivec2(gl_FragCoord.xy);ivec2 t=f/${NXY};return ivec3(f.x%${NXY},f.y%${NXY},t.y*${COLS}+t.x);}
vec4 F(sampler2D s,ivec3 i){i.x=(i.x+${NXY})%${NXY};i.y=(i.y+${NXY})%${NXY};i.z=clamp(i.z,0,${NZ - 1});return texelFetch(s,ivec2(i.x+(i.z%${COLS})*${NXY},i.y+(i.z/${COLS})*${NXY}),0);}
float hh(vec3 p){return fract(sin(dot(p,vec3(12.9898,78.233,37.719))+seed)*43758.5453);}
`;
    const Z = NZ - 1;
    const mk = (body) =>
      new T.ShaderMaterial({
        uniforms: {
          tA: { value: null },
          tB: { value: null },
          dt: { value: 0.08 },
          ra: { value: 3 },
          kap: { value: 0.002 },
          nu: { value: 0.004 },
          seed: { value: 0 },
          layer: { value: 0 },
        },
        vertexShader: 'void main(){gl_Position=vec4(position.xy,0.0,1.0);}',
        fragmentShader: HD + 'void main(){' + body + '}',
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });
    const mAdv = mk(
      `ivec3 i=me();vec4 s=F(tA,i);vec3 x=vec3(i)+.5-dt*s.xyz;x.z=clamp(x.z,.5,${Z}.5);vec3 f=x-.5;ivec3 b=ivec3(floor(f));vec3 w=f-vec3(b);vec4 r=vec4(0);for(int k=0;k<8;k++){ivec3 d=ivec3(k&1,(k>>1)&1,(k>>2)&1);vec3 ww=mix(1.0-w,w,vec3(d));r+=ww.x*ww.y*ww.z*F(tA,b+d);}gl_FragColor=r;`,
    );
    const mFor = mk(
      `ivec3 i=me();vec4 s=F(tA,i);vec4 lap=F(tA,i+ivec3(1,0,0))+F(tA,i-ivec3(1,0,0))+F(tA,i+ivec3(0,1,0))+F(tA,i-ivec3(0,1,0))+F(tA,i+ivec3(0,0,1))+F(tA,i-ivec3(0,0,1))-6.0*s;float Tt=s.w;vec3 v=s.xyz+dt*(nu*lap.xyz);v.z+=dt*ra*(Tt-(1.0-(float(i.z)+.5)/${NZ}.0));Tt+=dt*kap*lap.w;if(i.z==0)Tt=1.0;if(i.z==${Z})Tt=0.0;if(i.z==0||i.z==${Z})v.z=0.0;Tt+=dt*.5*(hh(vec3(i))-.5)*float(i.z==1);gl_FragColor=vec4(v,Tt);`,
    );
    const mDiv = mk(
      `ivec3 i=me();float d=.5*(F(tA,i+ivec3(1,0,0)).x-F(tA,i-ivec3(1,0,0)).x+F(tA,i+ivec3(0,1,0)).y-F(tA,i-ivec3(0,1,0)).y+(i.z<${Z}?F(tA,i+ivec3(0,0,1)).z:0.0)-(i.z>0?F(tA,i-ivec3(0,0,1)).z:0.0));gl_FragColor=vec4(F(tB,i).x,d,0.0,1.0);`,
    );
    const mJac = mk(
      `ivec3 i=me();float p=F(tB,i).x,d=F(tB,i).y;float zp=i.z<${Z}?F(tB,i+ivec3(0,0,1)).x:p,zm=i.z>0?F(tB,i-ivec3(0,0,1)).x:p;float s=F(tB,i+ivec3(1,0,0)).x+F(tB,i-ivec3(1,0,0)).x+F(tB,i+ivec3(0,1,0)).x+F(tB,i-ivec3(0,1,0)).x+zp+zm;gl_FragColor=vec4((s-d)/6.0,d,0.0,1.0);`,
    );
    const mPrj = mk(
      `ivec3 i=me();vec4 s=F(tA,i);float zp=i.z<${Z}?F(tB,i+ivec3(0,0,1)).x:F(tB,i).x,zm=i.z>0?F(tB,i-ivec3(0,0,1)).x:F(tB,i).x;vec3 g=.5*vec3(F(tB,i+ivec3(1,0,0)).x-F(tB,i-ivec3(1,0,0)).x,F(tB,i+ivec3(0,1,0)).x-F(tB,i-ivec3(0,1,0)).x,zp-zm);s.xyz-=g;if(i.z==0||i.z==${Z})s.z=0.0;gl_FragColor=s;`,
    );
    const mCopy = mk('gl_FragColor=texelFetch(tA,ivec2(gl_FragCoord.xy),0);');
    const mMean = mk(
      `int z=int(gl_FragCoord.x);float s=0.0;for(int y=0;y<32;y++)for(int x=0;x<32;x++)s+=texelFetch(tA,ivec2(x*6+3+(z%${COLS})*${NXY},y*6+3+(z/${COLS})*${NXY}),0).w;gl_FragColor=vec4(s/1024.0,0.0,0.0,1.0);`,
    );
    const rtMean = new T.WebGLRenderTarget(NZ, 1, {
        type: T.FloatType,
        format: T.RGBAFormat,
        minFilter: T.NearestFilter,
        magFilter: T.NearestFilter,
        depthBuffer: false,
        stencilBuffer: false,
      }),
      meanBuf = new Float32Array(NZ * 4),
      means = new Array(NZ).fill(0).map((_, z) => 1 - (z + 0.5) / NZ);
    // slice copy into a real 3D texture (temperature, vertical velocity) for hardware trilinear sampling in the renderer
    const mTo3 = mk(
      `ivec2 f=ivec2(gl_FragCoord.xy);vec4 s=texelFetch(tA,ivec2(f.x+(layer%${COLS})*${NXY},f.y+(layer/${COLS})*${NXY}),0);gl_FragColor=vec4(s.w,s.z,0.0,1.0);`,
    );
    const rt = () =>
      new T.WebGLRenderTarget(W, H, {
        type: T.FloatType,
        format: T.RGBAFormat,
        minFilter: T.NearestFilter,
        magFilter: T.NearestFilter,
        depthBuffer: false,
        stencilBuffer: false,
        generateMipmaps: false,
      });
    const vol = new T.WebGL3DRenderTarget(NXY, NXY, NZ, {
      type: T.HalfFloatType,
      format: T.RGBAFormat,
      depthBuffer: false,
    });
    Object.assign(vol.texture, {
      type: T.HalfFloatType,
      format: T.RGBAFormat,
      minFilter: T.LinearFilter,
      magFilter: T.LinearFilter,
      wrapS: T.RepeatWrapping,
      wrapT: T.RepeatWrapping,
      wrapR: T.ClampToEdgeWrapping,
      generateMipmaps: false,
    });
    let S = [rt(), rt()],
      Pr = [rt(), rt()],
      seeded = null,
      warm = 0,
      acc = 0,
      stepNo = 0;
    const WARM = 450;
    const pass = (m, dst, a, b, layer) => {
      mesh.material = m;
      m.uniforms.tA.value = a;
      m.uniforms.tB.value = b || a;
      renderer.setRenderTarget(dst, layer || 0);
      renderer.render(scene, cam);
    };
    function seed(sd) {
      let x = sd >>> 0 || 1;
      const rnd = () => {
        x = (x + 0x6d2b79f5) >>> 0;
        let t = Math.imul(x ^ (x >>> 15), 1 | x);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const d = new Float32Array(W * H * 4);
      for (let z = 0; z < NZ; z++)
        for (let y = 0; y < NXY; y++)
          for (let xx = 0; xx < NXY; xx++) {
            const i = ((y + Math.floor(z / COLS) * NXY) * W + xx + (z % COLS) * NXY) * 4;
            d[i + 3] = Math.max(0, Math.min(1, 1 - (z + 0.5) / NZ + (rnd() - 0.5) * 0.15));
          }
      const dt = new T.DataTexture(d, W, H, T.RGBAFormat, T.FloatType);
      dt.minFilter = dt.magFilter = T.NearestFilter;
      dt.needsUpdate = true;
      const z0 = new T.DataTexture(new Float32Array(W * H * 4), W, H, T.RGBAFormat, T.FloatType);
      z0.needsUpdate = true;
      pass(mCopy, S[0], dt);
      pass(mCopy, Pr[0], z0);
      dt.dispose();
      z0.dispose();
      seeded = sd;
      warm = 0;
      acc = 0;
    }
    function step() {
      stepNo++;
      pass(mAdv, S[1], S[0].texture);
      mFor.uniforms.seed.value = stepNo * 0.13;
      pass(mFor, S[0], S[1].texture);
      pass(mDiv, Pr[1], S[0].texture, Pr[0].texture);
      [Pr[0], Pr[1]] = [Pr[1], Pr[0]];
      for (let k = 0; k < 24; k++) {
        pass(mJac, Pr[1], Pr[0].texture);
        [Pr[0], Pr[1]] = [Pr[1], Pr[0]];
      }
      pass(mPrj, S[1], S[0].texture, Pr[0].texture);
      [S[0], S[1]] = [S[1], S[0]];
    }
    function toVolume() {
      for (let z = 0; z < NZ; z++) {
        mTo3.uniforms.layer.value = z;
        pass(mTo3, vol, S[0].texture, null, z);
      }
    }
    return {
      get ready() {
        return warm >= WARM;
      },
      get steps() {
        return stepNo;
      },
      volume: () => vol.texture,
      means() {
        pass(mMean, rtMean, S[0].texture);
        renderer.readRenderTargetPixels(rtMean, 0, 0, NZ, 1, meanBuf);
        for (let z = 0; z < NZ; z++) {
          const v = meanBuf[z * 4];
          if (isFinite(v)) means[z] = v;
        }
        return means;
      },
      debug() {
        const b = new Float32Array(W * H * 4);
        renderer.readRenderTargetPixels(S[0], 0, 0, W, H, b);
        let mn = 9,
          mx = -9,
          vm = 0,
          nan = 0;
        for (let i = 0; i < W * H; i++) {
          const t = b[i * 4 + 3];
          if (t !== t) {
            nan++;
            continue;
          }
          mn = Math.min(mn, t);
          mx = Math.max(mx, t);
          vm = Math.max(vm, Math.abs(b[i * 4 + 2]));
        }
        return { mn, mx, vm, nan, warm, stepNo };
      },
      advance(sd, want) {
        let n = 0;
        if (seeded !== sd) seed(sd);
        if (warm < WARM) {
          n = 30;
          warm += n;
        } else {
          acc += want;
          n = Math.floor(acc);
          acc -= n;
          n = Math.min(n, 4);
        }
        for (let k = 0; k < n; k++) step();
        if (n > 0) toVolume();
        return n;
      },
    };
  }
  let NOISE3 = null;
  function makeNoise(T) {
    if (NOISE3) return NOISE3;

    const N = 64,
      C = 10,
      cs = N / C,
      d = new Uint8Array(N * N * N * 4);
    let sd = 0x9e3779b9;
    const rnd = () => {
      sd ^= sd << 13;
      sd >>>= 0;
      sd ^= sd >>> 17;
      sd ^= sd << 5;
      sd >>>= 0;
      return sd / 4294967296;
    };
    for (let set = 0; set < 2; set++) {
      const P = new Float32Array(C * C * C * 3);
      for (let k = 0; k < P.length; k++) P[k] = rnd();
      for (let z = 0; z < N; z++)
        for (let y = 0; y < N; y++)
          for (let x = 0; x < N; x++) {
            const fx = (x + 0.5) / cs,
              fy = (y + 0.5) / cs,
              fz = (z + 0.5) / cs,
              ix = Math.floor(fx),
              iy = Math.floor(fy),
              iz = Math.floor(fz);
            let d1 = 9,
              d2 = 9;
            for (let dz = -1; dz <= 1; dz++)
              for (let dy = -1; dy <= 1; dy++)
                for (let dx = -1; dx <= 1; dx++) {
                  const cx = ix + dx,
                    cy = iy + dy,
                    cz = iz + dz,
                    o = ((((cz + C) % C) * C + ((cy + C) % C)) * C + ((cx + C) % C)) * 3;
                  const px = cx + 0.15 + 0.7 * P[o] - fx,
                    py = cy + 0.15 + 0.7 * P[o + 1] - fy,
                    pz = cz + 0.15 + 0.7 * P[o + 2] - fz,
                    dd = px * px + py * py + pz * pz;
                  if (dd < d1) {
                    d2 = d1;
                    d1 = dd;
                  } else if (dd < d2) d2 = dd;
                }
            const f1 = Math.sqrt(d1),
              f2 = Math.sqrt(d2),
              i = ((z * N + y) * N + x) * 4 + set * 2;
            d[i] = Math.min(255, Math.round((f1 / 1.25) * 255));
            d[i + 1] = Math.min(255, Math.round(((f2 - f1) / 1.25) * 255));
          }
    }

    const t = new T.Data3DTexture(d, N, N, N);
    t.format = T.RGBAFormat;
    t.type = T.UnsignedByteType;
    t.minFilter = t.magFilter = T.LinearFilter;
    t.wrapS = t.wrapT = t.wrapR = T.RepeatWrapping;
    t.unpackAlignment = 1;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return (NOISE3 = t);
  }
  function createView(T, renderer) {
    const scene = new T.Scene(),
      cam = new T.Camera(),
      V3 = (x, y, z) => new T.Vector3(x, y, z);
    const mapTex = new T.DataTexture(new Float32Array(NL * NB), NL, NB, T.RedFormat, T.FloatType);
    mapTex.minFilter = mapTex.magFilter = T.NearestFilter;
    mapTex.needsUpdate = true;
    const openTex = new T.DataTexture(new Float32Array(64 * 32), 64, 32, T.RedFormat, T.FloatType);
    openTex.minFilter = openTex.magFilter = T.NearestFilter;
    openTex.needsUpdate = true;
    const uniforms = {
      uCamDir: { value: V3(1, 0, 0) },
      uForward: { value: V3(-1, 0, 0) },
      uRight: { value: V3(0, 0, -1) },
      uUp: { value: V3(0, 1, 0) },
      uTanHalf: { value: 0.4 },
      uAspect: { value: 1 },
      uRadiusKm: { value: 696000 },
      uAltitudeKm: { value: 1e6 },
      uExposure: { value: 1 },
      uTeff: { value: 5772 },
      uRot: { value: 0 },
      uFilter: { value: 3 },
      uOccult: { value: 0 },
      uMapReady: { value: 0 },
      uBu: { value: 185 },
      uBp: { value: 100 },
      uHasEnv: { value: 1 },
      uVol: { value: null },
      uConv: { value: 1 },
      uTMean: { value: new Array(24).fill(0.5) },
      uBoxOn: { value: 0 },
      uBoxKm: { value: 6000 },
      uBoxP0: { value: V3(1, 0, 0) },
      uBoxE1: { value: V3(0, 0, 1) },
      uBoxE2: { value: V3(0, 1, 0) },
      uARn: { value: 0 },
      uARc: { value: Array.from({ length: 4 }, () => new T.Vector4(1, 0, 0, 0.03)) },
      uARt: { value: Array.from({ length: 4 }, () => new T.Vector4(0, 1, 0, -1)) },
      uARs: { value: Array.from({ length: 4 }, () => new T.Vector4(1, 0.5, 1, 0)) },
      uMap: { value: mapTex },
      uOpen: { value: openTex },
      uOpenReady: { value: 0 },
      uTprof: { value: new Array(64).fill(5772) },
    };
    const disc = new T.Mesh(
      new T.PlaneGeometry(2, 2),
      new T.ShaderMaterial({
        uniforms,
        vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}',
        fragmentShader: DISC_FS,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    disc.frustumCulled = false;
    scene.add(disc);
    const lu = {
      uCam: { value: V3(3, 0, 0) },
      uF: { value: V3(-1, 0, 0) },
      uRt: { value: V3(0, 0, -1) },
      uU: { value: V3(0, 1, 0) },
      uTanHalf: { value: 0.4 },
      uAspect: { value: 1 },
      uRot: { value: 0 },
      uPix: { value: 0.001 },
      uFilter: { value: 3 },
      uGain: { value: 1 },
      uOccult: { value: 0 },
      uExposure: { value: 1 },
      uFl: { value: Array.from({ length: 4 }, () => new T.Vector4(0, 1, 0, 0)) },
    };
    const loopMat = new T.ShaderMaterial({
      uniforms: lu,
      vertexShader: LOOP_VS,
      fragmentShader: LOOP_FS,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: T.AdditiveBlending,
      toneMapped: false,
      side: T.DoubleSide,
    });
    let loopMesh = null;
    // ---- volumetric star: one ray march through photosphere, chromosphere and corona (all from the simulation data) ----
    const map8 = new T.DataTexture(new Uint8Array(NL * NB * 4), NL, NB, T.RGBAFormat, T.UnsignedByteType);
    map8.minFilter = map8.magFilter = T.LinearFilter;
    map8.wrapS = T.RepeatWrapping;
    map8.wrapT = T.ClampToEdgeWrapping;
    map8.unpackAlignment = 1;
    map8.needsUpdate = true;
    const corTex = new T.Data3DTexture(new Uint8Array(256 * 128 * 48 * 4), 256, 128, 48);
    corTex.format = T.RGBAFormat;
    corTex.type = T.UnsignedByteType;
    corTex.minFilter = corTex.magFilter = T.LinearFilter;
    corTex.wrapS = T.RepeatWrapping;
    corTex.wrapT = corTex.wrapR = T.ClampToEdgeWrapping;
    corTex.unpackAlignment = 1;
    corTex.needsUpdate = true;
    const corPrev = new T.Data3DTexture(new Uint8Array(256 * 128 * 48 * 4), 256, 128, 48);
    corPrev.format = T.RGBAFormat;
    corPrev.type = T.UnsignedByteType;
    corPrev.minFilter = corPrev.magFilter = T.LinearFilter;
    corPrev.wrapS = T.RepeatWrapping;
    corPrev.wrapT = corPrev.wrapR = T.ClampToEdgeWrapping;
    corPrev.unpackAlignment = 1;
    corPrev.needsUpdate = true;
    let corBlendStart = 0;
    const corBlendDuration = 12 * 3600;
    const V4 = (a, b, c, d) => new T.Vector4(a, b, c, d);
    const U = {
      uSurfaceLimb: { value: V3(0.4, 0.6, 0.75) },
      uSurfaceConvection: { value: 1 },
      uSurfaceMagnetism: { value: 0 },
      uWindAxis: { value: V3(0, 1, 0) },
      uWindConfinement: { value: 0 },
      uMolecularOpacity: { value: 1 },
      uSurfaceNoise: { value: null },
      uDwarfClouds: { value: new T.Vector2(0, 0) },
      uGravityDarkening: { value: new T.Vector2(0, 0) },
      uCam: { value: V3(3, 0, 0) },
      uF: { value: V3(-1, 0, 0) },
      uRt: { value: V3(0, 0, -1) },
      uU: { value: V3(0, 1, 0) },
      uTan: { value: 0.4 },
      uAsp: { value: 1 },
      uPix: { value: 0.001 },
      uContrast: { value: 0.15 },
      uOccult: { value: 0 },
      uSpotPen: { value: 80 },
      uSpotUmb: { value: 180 },
      uCentralT: { value: 1.57e7 },
      uPlasma: { value: 1 },
      uWind: { value: 0 },
      uWindCrossing: { value: 3600 },
      uWindPhase: { value: 0 },
      uTime: { value: 0 },
      uRot: { value: 0 },
      uH: { value: 1.9e-4 },
      uG: { value: 1.4e-3 },
      uTeff: { value: 5772 },
      uFilter: { value: 0 },
      uExp: { value: 0 },
      uGT: { value: 600 },
      uSeed: { value: 0.37 },
      uDbg: { value: 0 },
      uOff: { value: 0 },
      uCorReady: { value: 0 },
      uCellPhase: { value: V4(0, 0, 0, 0) },
      uTimeTex: { value: V4(0, 0, 0, 0) },
      uMacroDrift: { value: V3(0, 0, 0) },
      uNoise: { value: null },
      uCor: { value: corTex },
      uCorPrev: { value: corPrev },
      uCorBlend: { value: 0 },
      uCorPhase: { value: 0 },
      uCorElapsed: { value: 0 },
      uMap: { value: map8 },
      uRope: { value: Array.from({ length: 8 }, () => V4(1, 0, 0, 0.03)) },
      uRopeA: { value: Array.from({ length: 8 }, () => V4(0, 1, 0, -1)) },
      uRopeLife: { value: Array.from({ length: 8 }, () => V4(0, 1, 0, 0)) },
      uRopeN: { value: 0 },
    };
    let weather = null;
    const FIELD_STEP_S = 1800;
    let ropeSamples = [],
      magneticReadyS = 0,
      workerRequestedS = 0;
    let renderedAtS = 0,
      frozenAtS = null,
      pausedTargetS = null;
    function makePlasmaTexture(data, edge) {
      const tex = new T.Data3DTexture(data, edge, edge, edge);
      tex.format = T.RGBAFormat;
      tex.type = T.UnsignedByteType;
      tex.minFilter = tex.magFilter = T.LinearFilter;
      tex.unpackAlignment = 1;
      tex.needsUpdate = true;
      return tex;
    }
    const emptyPlasma = makePlasmaTexture(new Uint8Array(4), 1);
    const plasmaVolumes = Array(8).fill(emptyPlasma),
      uploadVersions = new Uint32Array(8);
    U.uPlasmaVolume = { value: plasmaVolumes };
    U.uVolumeMin = { value: Array.from({ length: 8 }, () => V4(0, 0, 0, 0)) };
    U.uVolumeSpan = { value: Array.from({ length: 8 }, () => V4(1, 1, 1, 0)) };
    U.uVolumeShape = { value: Array.from({ length: 8 }, () => V4(0, 0, 0, 0)) };
    U.uEjecta = { value: Array.from({ length: 8 }, () => V4(0, 0, 0, 0)) };
    U.uEjectaCenter = { value: Array.from({ length: 8 }, () => V4(0, 0, 0, 0)) };
    U.uEjectaAxis = { value: Array.from({ length: 8 }, () => V4(0, 0, 0, 0)) };
    U.uEjectaShape = { value: Array.from({ length: 8 }, () => new T.Vector2(1, 0)) };
    const strandTex = new T.DataTexture(new Float32Array(204 * 8 * 4), 204, 8, T.RGBAFormat, T.FloatType);
    strandTex.minFilter = strandTex.magFilter = T.NearestFilter;
    strandTex.needsUpdate = true;
    const strandPlasmaTex = new T.DataTexture(
      new Float32Array(204 * 8 * 4),
      204,
      8,
      T.RGBAFormat,
      T.FloatType,
    );
    strandPlasmaTex.minFilter = strandPlasmaTex.magFilter = T.NearestFilter;
    strandPlasmaTex.needsUpdate = true;
    U.uStrandPlasma = { value: strandPlasmaTex };
    const surfaceTex = new T.DataTexture(new Float32Array(64 * 32 * 4), 64, 32, T.RGBAFormat, T.FloatType);
    surfaceTex.minFilter = surfaceTex.magFilter = T.LinearFilter;
    surfaceTex.wrapS = T.RepeatWrapping;
    surfaceTex.needsUpdate = true;
    U.uStrands = { value: strandTex };
    U.uSurfaceState = { value: surfaceTex };
    U.uThermal = { value: Array.from({ length: 8 }, () => V4(0, 0, 0, 0)) };
    const volMat = new T.RawShaderMaterial({
      glslVersion: T.GLSL3,
      uniforms: U,
      vertexShader: NEW_VS_SRC,
      fragmentShader: DISC_FS,
      depthTest: false,
      depthWrite: false,
    });
    const supportsHDR = renderer.extensions.has('EXT_color_buffer_float');
    U.uHDROutput = { value: 0 };
    let lowRT = null,
      glareHorizontal = null,
      glareVertical = null;
    const screenPass = {
      vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}',
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    };
    const glareMat = new T.ShaderMaterial({
      ...screenPass,
      uniforms: {
        tex: { value: null },
        axis: { value: new T.Vector2() },
        extract: { value: 0 },
      },
      fragmentShader: `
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
      }`,
    });
    const blitMat = new T.ShaderMaterial({
      ...screenPass,
      uniforms: {
        tex: { value: null },
        glare: { value: null },
        hdr: { value: 0 },
        glareStrength: { value: 0 },
      },
      fragmentShader: `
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
      }`,
    });
    const makeStarTarget = (w, h) =>
      new T.WebGLRenderTarget(w, h, {
        type: supportsHDR ? T.HalfFloatType : T.UnsignedByteType,
        minFilter: T.LinearFilter,
        magFilter: T.LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
      });
    const bscene = new T.Scene(),
      bquad = new T.Mesh(new T.PlaneGeometry(2, 2), blitMat);
    bquad.frustumCulled = false;
    bscene.add(bquad);
    const vscene = new T.Scene(),
      vquad = new T.Mesh(new T.PlaneGeometry(2, 2), volMat);
    vquad.frustumCulled = false;
    vscene.add(vquad);
    root.__starU = uniforms;
    root.__starVU = U;
    const lagNotice = document.createElement('div');
    lagNotice.id = 'starWeatherLag';
    lagNotice.style.cssText =
      'display:none;position:absolute;top:12px;right:12px;z-index:4;padding:7px 10px;border:1px solid #8a6a35;border-radius:5px;background:#191710dd;color:#f7d99d;font:11px system-ui;pointer-events:none';
    document.getElementById('stage').appendChild(lagNotice);
    const eventNotice = document.createElement('div');
    eventNotice.id = 'starEventNotice';
    eventNotice.style.cssText =
      'display:none;position:absolute;top:42px;right:12px;z-index:4;padding:7px 10px;border:1px solid #b87341;border-radius:5px;background:#23150ddd;color:#ffd2a9;font:11px system-ui;pointer-events:none';
    document.getElementById('stage').appendChild(eventNotice);
    let ropes = [],
      conv = null,
      convFailed = false,
      boxAnchor = null,
      meanCount = 0,
      meansDone = false,
      worker = null,
      key = null,
      simTime = 0,
      lastWall = performance.now(),
      timeScale = 1,
      workerAccum = 0,
      lastWorkerSend = 0,
      pausedAdvance = false,
      workerEpoch = 0,
      stats = { spots: 0, loops: 0, cyclePhase: 0 },
      model = null,
      pending = false;
    function buildLoops(L) {
      if (loopMesh) {
        scene.remove(loopMesh);
        loopMesh.geometry.dispose();
        loopMesh = null;
      }
      const nL = L.S.length - 1;
      let nv = 0;
      for (let i = 0; i < nL; i++) nv += (L.S[i + 1] - L.S[i]) * 2;
      const C = new Float32Array(nv * 3),
        Tg = new Float32Array(nv * 3),
        Sd = new Float32Array(nv),
        Pa = new Float32Array(nv * 3),
        idx = [];
      let v = 0;
      for (let i = 0; i < nL; i++) {
        const a = L.S[i],
          b = L.S[i + 1],
          start = v;
        for (let k = a; k < b; k++) {
          const kp = Math.max(a, k - 1),
            kn = Math.min(b - 1, k + 1);
          for (let s = 0; s < 2; s++) {
            for (let j = 0; j < 3; j++) {
              C[v * 3 + j] = L.P[k * 3 + j];
              Tg[v * 3 + j] = L.P[kn * 3 + j] - L.P[kp * 3 + j];
              Pa[v * 3 + j] = L.Q[k * 3 + j];
            }
            Sd[v] = s ? 1 : -1;
            v++;
          }
          if (k < b - 1) {
            const q = start + (k - a) * 2;
            idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
          }
        }
      }
      const g = new T.BufferGeometry();
      g.setAttribute('aC', new T.BufferAttribute(C, 3));
      g.setAttribute('aT', new T.BufferAttribute(Tg, 3));
      g.setAttribute('aSide', new T.BufferAttribute(Sd, 1));
      g.setAttribute('aPar', new T.BufferAttribute(Pa, 3));
      g.setAttribute('position', new T.BufferAttribute(C, 3));
      g.setIndex(idx);
      loopMesh = new T.Mesh(g, loopMat);
      loopMesh.frustumCulled = false;
      scene.add(loopMesh);
      stats.loops = nL;
      stats.openLines = L.open;
    }
    let coronaWorker = null,
      coronaParams = null,
      coronaFields = [],
      coronaPending = false,
      coronaResult = null;
    let coronaAppliedS = -1,
      coronaSampleS = 0;
    function resetCorona() {
      coronaWorker?.terminate();
      coronaWorker = null;
      coronaFields = [];
      coronaResult = null;
      coronaPending = false;
      coronaAppliedS = -1;
      coronaSampleS = 0;
    }
    function updateCorona(time, wanted) {
      if (!wanted || !coronaParams) return;
      if (coronaResult && coronaResult.simT <= time) {
        const { cor, simT } = coronaResult;
        const alpha = Math.max(0, Math.min(1, (time - corBlendStart) / corBlendDuration));
        const old = corPrev.image.data,
          target = corTex.image.data;
        if (U.uCorReady.value < 0.5) corPrev.image.data = cor;
        else if (alpha === 1) corPrev.image.data = target;
        else for (let i = 0; i < old.length; i++) old[i] = Math.round(old[i] + (target[i] - old[i]) * alpha);
        corPrev.needsUpdate = true;
        corTex.image.data = cor;
        corTex.needsUpdate = true;
        corBlendStart = time;
        coronaAppliedS = simT;
        coronaSampleS = simT;
        U.uCorReady.value = 1;
        coronaResult = null;
      }
      if (coronaPending || coronaResult) return;
      const frame = coronaFields.findLast(
        (item) => item.field.simT <= time && item.field.simT > coronaAppliedS,
      );
      if (!frame) return;
      if (!coronaWorker) {
        const epoch = workerEpoch,
          url = URL.createObjectURL(new Blob([workerSource()], { type: 'text/javascript' }));
        try {
          coronaWorker = new Worker(url);
        } finally {
          URL.revokeObjectURL(url);
        }
        coronaWorker.onmessage = ({ data }) => {
          if (epoch !== workerEpoch) return;
          coronaPending = false;
          coronaResult = data;
        };
        coronaWorker.onerror = (e) => {
          if (epoch !== workerEpoch) return;
          coronaPending = false;
          coronaFields = [];
          coronaWorker.terminate();
          coronaWorker = null;
          root.__starSimErr = String(e.message || e);
        };
      }
      coronaPending = true;
      coronaWorker.postMessage({ type: 'render-corona', p: coronaParams, ...frame });
    }
    const magneticMaps = [];
    function updateMagneticMap(st, time) {
      const available = magneticMaps.findLastIndex((message) => message.simT <= time);
      if (available < 0) return;
      const m = magneticMaps[available];
      magneticMaps.splice(0, available + 1);
      stats.mapAtSim = m.simT;
      mapTex.image.data.set(m.map);
      mapTex.needsUpdate = true;
      uniforms.uMapReady.value = 1;
      stats.cyclePhase = m.stats.phase;
      stats.polarN = m.stats.polarN;
      stats.meanAbsB = m.stats.meanAbsB;
      stats.simDays = m.t / 86400;
      {
        // Determine a surface-area weighted percentile of the signed field.
        // The coarse SFT field is not a resolved sunspot field; scale its
        // contrast so the model's activity-dependent coverage stays bounded.
        if (!(st.activity.spotFraction > 0)) {
          map8.image.data.fill(0);
          map8.needsUpdate = true;
          stats.spotMapCoverage = 0;
          stats.spotModelCoverage = st.activity.spotFraction;
        } else {
          const mp = m.map,
            b8 = map8.image.data,
            bins = new Float64Array(512);
          let maxB = 0;
          for (let q = 0; q < mp.length; q++) maxB = Math.max(maxB, Math.abs(mp[q]));
          const denom = Math.max(maxB, 1e-9);
          let total = 0;
          for (let j = 0; j < NB; j++) {
            const w = Math.cos(-Math.PI / 2 + ((j + 0.5) * Math.PI) / NB);
            for (let i = 0; i < NL; i++) {
              const v = Math.abs(mp[j * NL + i]);
              bins[Math.min(511, Math.floor((v / denom) * 511))] += w;
              total += w;
            }
          }
          const quant = (f) => {
            let n = 0;
            for (let i = 511; i >= 0; i--) {
              n += bins[i];
              if (n >= total * f) return ((i + 0.5) / 511) * denom;
            }
            return 0;
          };
          const cover = Math.max(0.0002, Math.min(0.25, st.activity.spotFraction || 0.0002));
          const scale = 1500 / Math.max(quant(0.0001), 100),
            pen = quant(cover) * scale,
            umb = quant(cover * 0.55) * scale;
          U.uSpotPen.value = Math.max(35, Math.min(1250, pen));
          U.uSpotUmb.value = Math.max(U.uSpotPen.value + 10, Math.min(1450, umb));
          let covered = 0;
          const smooth = (lo, hi, x) => {
            const t = Math.max(0, Math.min(1, (x - lo) / (hi - lo)));
            return t * t * (3 - 2 * t);
          };
          for (let j = 0; j < NB; j++) {
            const weight = Math.cos(-Math.PI / 2 + ((j + 0.5) * Math.PI) / NB);
            for (let i = 0; i < NL; i++) {
              const q = j * NL + i,
                offset = q * 4,
                field = Math.abs(mp[q]);
              const west = mp[j * NL + ((i + NL - 1) % NL)],
                east = mp[j * NL + ((i + 1) % NL)];
              const south = mp[Math.max(0, j - 1) * NL + i],
                north = mp[Math.min(NB - 1, j + 1) * NL + i];
              const gradient = 0.5 * (Math.abs(east - west) + Math.abs(north - south));
              b8[offset] = Math.min(255, Math.round(((field * scale) / 1500) * 255));
              b8[offset + 1] = Math.min(255, Math.round(Math.log1p(field * 0.5) * 62.02));
              b8[offset + 2] = Math.min(255, Math.round(Math.log1p(gradient * 0.1) * 94.17));
              const B = (b8[offset] * 1500) / 255,
                um = smooth(U.uSpotUmb.value * 0.85, U.uSpotUmb.value * 1.05, B),
                pe = smooth(U.uSpotPen.value * 0.85, U.uSpotPen.value * 1.05, B);
              covered += weight * (um + pe * (1 - um));
            }
          }
          stats.spotMapCoverage = covered / total;
          stats.spotModelCoverage = st.activity.spotFraction;
          map8.needsUpdate = true;
        }
      }
    }
    function start(st) {
      magneticMaps.length = 0;
      resetCorona();
      coronaParams = null;
      const epoch = ++workerEpoch;
      pausedAdvance = false;
      ropeSamples = [];
      magneticReadyS = 0;
      workerRequestedS = 0;
      renderedAtS = 0;
      frozenAtS = null;
      pausedTargetS = null;
      weather?.dispose();
      for (const tex of plasmaVolumes) if (tex !== emptyPlasma) tex.dispose();
      plasmaVolumes.fill(emptyPlasma);
      uploadVersions.fill(0);
      weather = createStellarWeather(st);
      strandTex.image.data = weather.points;
      strandPlasmaTex.image.data = weather.plasma;
      surfaceTex.image.data = weather.heat;
      if (worker) {
        worker.terminate();
        worker = null;
      }
      pending = false;
      workerAccum = 0;
      lastWorkerSend = 0;
      simTime = 0;
      ropes = [];
      stats.erupting = 0;
      stats.backlogDays = 0;
      stats.spotMapCoverage = null;
      stats.spotModelCoverage = st.activity.spotFraction;
      stats.mapAtSim = null;
      map8.image.data.fill(0);
      map8.needsUpdate = true;
      corTex.image.data.fill(0);
      corTex.needsUpdate = true;
      corPrev.image.data.fill(0);
      corPrev.needsUpdate = true;
      corBlendStart = 0;
      U.uCorBlend.value = 0;
      U.uCorReady.value = 0;
      uniforms.uMapReady.value = 0;
      if (loopMesh) {
        scene.remove(loopMesh);
        loopMesh = null;
      }
      const src = workerSource();
      if (!src) {
        root.__starSimErr = 'no worker source';
        return;
      }
      const a = st.activity,
        lx = Math.max(a.xrayToBol || 1e-9, 1e-9),
        act =
          a.hasConvectiveEnvelope && !st.brownDwarf ? Math.min(12, Math.max(0.08, Math.sqrt(lx / 6e-7))) : 0;
      const p = {
        radiusM: st.radiusM,
        periodD: st.rotation.periodD,
        differential: st.rotation.differential,
        activity: act,
        cycleYears: a.cycleYears || null,
        seed: st.seed,
        polarG: a.hasConvectiveEnvelope ? 8 * Math.min(3, Math.sqrt(act)) : a.fossilField ? 300 : 1,
        cycleStart: 0.28 + 0.15 * ((st.seed % 97) / 97),
        merid: 11 * Math.min(1, st.radiusM / 6.957e8),
        eta: 2.5e8 * Math.pow(st.radiusM / 6.957e8, 1),
      };
      try {
        const workerUrl = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
        try {
          worker = new Worker(workerUrl);
        } finally {
          URL.revokeObjectURL(workerUrl);
        }
      } catch (e) {
        root.__starSimErr = String(e);
        return;
      }
      worker.onmessage = (e) => {
        if (epoch !== workerEpoch) return;
        const m = e.data;
        pending = false;
        if (m.type === 'idle') {
          stats.backlogDays = (m.backlogS || 0) / 86400;
          if (magneticReadyS >= simTime) pausedAdvance = false;
          return;
        }
        stats.backlogDays = (m.backlogS || 0) / 86400;
        if (m.coronaField) {
          coronaFields.push({ field: m.coronaField, map: m.map });
          if (coronaFields.length > 2) coronaFields.shift();
        }
        const priorAges = new Map(
          ropes
            .filter((r) => r.state === 'erupt')
            .map((r) => [r.seed, r.age + Math.max(0, simTime - (stats.messageAtSim ?? simTime))]),
        );
        ropes = (m.ropes || []).map((r) => {
          if (r.state !== 'erupt') return r;
          const lag = !r.manual && Number.isFinite(m.simT) ? Math.max(0, simTime - m.simT) : 0;
          return { ...r, age: Math.max(r.age + lag, priorAges.get(r.seed) || 0) };
        });
        if (Number.isFinite(m.simT)) {
          magneticReadyS = Math.max(magneticReadyS, m.simT);
          magneticMaps.push(m);
          if (magneticMaps.length > 2) magneticMaps.shift();
          for (const sample of m.fieldSamples || []) ropeSamples.push(...sample);
          for (const r of ropes)
            ropeSamples.push(r.manual && r.state === 'erupt' ? { ...r, manualReleaseS: r.releaseS } : r);
          if (magneticReadyS >= simTime) pausedAdvance = false;
        }
        stats.messageAtSim = simTime;
        stats.ropes = ropes.length;
        stats.eruptions = m.eruptions;
        stats.erupting = ropes.filter((r) => r.state === 'erupt' && r.age < 3 * 3600).length;
      };
      worker.onerror = (e) => {
        if (epoch === workerEpoch) root.__starSimErr = String(e.message || e);
      };
      coronaParams = p;
      worker.postMessage({ type: 'init', p });
      // Interior display uses the profile's radial approximation; the optional 1D solver is not run synchronously here.
    }
    function render(rend, o) {
      const st = o.star,
        now = performance.now(),
        dtw = Math.max(0, (now - lastWall) / 1000);
      lastWall = now;
      const k = st.seed + '|' + st.massSun + '|' + st.ageGyr + '|' + st.metallicityFeH;
      const changed = k !== key;
      if (changed) {
        key = k;
        start(st);
      }
      const dts = changed ? 0 : dtw * timeScale;
      simTime += dts;
      if (Number.isFinite(o.timeScale)) timeScale = Math.max(0, o.timeScale);
      workerAccum += Math.max(0, dts);
      const targetFieldS = Math.ceil(simTime / FIELD_STEP_S) * FIELD_STEP_S;
      const messageInterval = targetFieldS - magneticReadyS > 2 * FIELD_STEP_S ? 24 : 80;
      if (
        worker &&
        !pending &&
        (timeScale > 0 || pausedAdvance) &&
        magneticReadyS < targetFieldS &&
        now - lastWorkerSend > messageInterval
      ) {
        const step = Math.max(0, targetFieldS - workerRequestedS);
        workerRequestedS += step;
        pending = true;
        lastWorkerSend = now;
        workerAccum = 0;
        worker.postMessage({ type: 'step', dt: step });
      }
      // The region solver consumes all queued field samples before advancing.
      if (timeScale > 0) {
        frozenAtS = null;
        pausedTargetS = null;
      } else if (pausedTargetS === null && frozenAtS === null) frozenAtS = renderedAtS;
      const renderTime = frozenAtS ?? Math.min(simTime, magneticReadyS);
      renderedAtS = renderTime;
      updateMagneticMap(st, renderTime);
      if (timeScale === 0 && pausedTargetS !== null && renderTime >= pausedTargetS) {
        frozenAtS = renderTime;
        pausedTargetS = null;
      }
      const cl = Math.cos(o.latitudeRad),
        sl = Math.sin(o.latitudeRad),
        co = Math.cos(o.longitudeRad),
        so = Math.sin(o.longitudeRad);
      const dir = V3(cl * co, sl, cl * so),
        north = V3(-sl * co, cl, -sl * so),
        east = V3(-so, 0, co);
      const travel = north
        .multiplyScalar(Math.cos(o.headingRad))
        .add(east.multiplyScalar(Math.sin(o.headingRad)));
      const fwd = dir
          .clone()
          .multiplyScalar(-Math.cos(o.tiltRad))
          .addScaledVector(travel, Math.sin(o.tiltRad))
          .normalize(),
        up = dir
          .clone()
          .multiplyScalar(Math.sin(o.tiltRad))
          .addScaledVector(travel, Math.cos(o.tiltRad))
          .normalize(),
        right = new T.Vector3().crossVectors(fwd, up).normalize();
      uniforms.uCamDir.value.copy(dir);
      uniforms.uForward.value.copy(fwd);
      uniforms.uRight.value.copy(right);
      uniforms.uUp.value.copy(up);
      const Rkm = st.radiusM / 1000,
        tanH = Math.tan(((o.fovDeg || 48) * Math.PI) / 360);
      uniforms.uRadiusKm.value = Rkm;
      uniforms.uAltitudeKm.value = o.altitudeM / 1000;
      uniforms.uAspect.value = o.aspect;
      uniforms.uTanHalf.value = tanH;
      uniforms.uTeff.value = st.teffK;
      uniforms.uExposure.value = (o.exposure || 0.8) * 1.1;
      uniforms.uHasEnv.value = st.activity.hasConvectiveEnvelope ? 1 : 0;
      const filt = o.filter === 'visible' ? 0 : o.filter === 'halpha' ? 1 : o.filter === 'euv' ? 2 : 3;
      uniforms.uFilter.value = filt;
      uniforms.uOccult.value = o.eclipse ? 1 : 0;
      // the map frame rotates with the mean rotation of the star
      const omegaEq = (2 * Math.PI) / (st.rotation.periodD * 86400),
        omega0 = omegaEq * (1 - 0.3 * st.rotation.differential);
      const rot = (omega0 * renderTime) % (2 * Math.PI);
      uniforms.uRot.value = rot;
      // loop pass camera (star radii)
      const camR = (Rkm + o.altitudeM / 1000) / Rkm;
      lu.uCam.value.copy(dir).multiplyScalar(camR);
      lu.uF.value.copy(fwd);
      lu.uRt.value.copy(right);
      lu.uU.value.copy(up);
      lu.uTanHalf.value = tanH;
      lu.uAspect.value = o.aspect;
      lu.uRot.value = rot;
      lu.uPix.value = (2 * tanH) / Math.max(300, rend.domElement.clientHeight || 800);
      lu.uFilter.value = filt;
      lu.uOccult.value = uniforms.uOccult.value;
      lu.uExposure.value = uniforms.uExposure.value;
      lu.uGain.value = 0.55;
      // ---- volume shader uniforms (star radii) ----
      U.uCam.value.copy(dir).multiplyScalar(camR);
      U.uF.value.copy(fwd);
      U.uRt.value.copy(right);
      U.uU.value.copy(up);
      U.uTan.value = tanH;
      U.uAsp.value = o.aspect;
      U.uPix.value = (2 * tanH) / Math.max(300, rend.domElement.clientHeight || 800);
      updateCorona(renderTime, o.filter === 'euv' || o.eclipse);
      U.uCorBlend.value = Math.max(0, Math.min(1, (renderTime - corBlendStart) / corBlendDuration));
      U.uCorPhase.value = (renderTime / (6 * 3600)) % 1;
      U.uCorElapsed.value = Math.max(0, renderTime - coronaSampleS);
      U.uTime.value = renderTime;
      U.uRot.value = rot;
      U.uH.value = Math.max(1e-6, st.photosphere.pressureScaleHeightM / st.radiusM);
      U.uG.value = st.photosphere.granuleSizeM / st.radiusM;
      U.uSurfaceLimb.value.set(...st.photosphere.limbDarkening);
      U.uSurfaceConvection.value = st.brownDwarf ? 0 : st.activity.hasConvectiveEnvelope ? 1 : 0.1;
      const centrifugalFraction = Math.min(0.48, (st.rotation.criticalPeriodD / st.rotation.periodD) ** 2);
      U.uGravityDarkening.value.set(centrifugalFraction, st.activity.hasConvectiveEnvelope ? 0.08 : 0.19);
      U.uSurfaceMagnetism.value = Math.min(1, Math.sqrt(st.activity.spotFraction / 0.12));
      U.uMolecularOpacity.value = Math.max(0.35, Math.min(1.6, 10 ** (st.metallicityFeH * 0.45)));
      const dwarfPatchiness = st.brownDwarf
        ? Math.max(0.04, Math.exp(-(((st.teffK - 1350) / 465) ** 2))) *
          (0.56 + 0.44 * StarPhysics.hash(st.seed, 151))
        : 0;
      U.uDwarfClouds.value.set(
        dwarfPatchiness,
        (renderTime / (st.rotation.periodD * 86400 * 2.8)) % (2 * Math.PI),
      );
      const fossilTilt = 0.18 + 0.86 * StarPhysics.hash(st.seed, 153),
        fossilLon = 2 * Math.PI * StarPhysics.hash(st.seed, 157);
      U.uWindAxis.value.set(
        Math.sin(fossilTilt) * Math.cos(fossilLon),
        Math.cos(fossilTilt),
        Math.sin(fossilTilt) * Math.sin(fossilLon),
      );
      const equatorialFieldT = 0.5 * st.activity.dipoleFieldT;
      const confinement =
        (1e7 * (equatorialFieldT * st.radiusM) ** 2) /
        Math.max(1, st.wind.massLossKgS * st.wind.terminalVelocityMs);
      U.uWindConfinement.value = st.activity.fossilField ? Math.min(1, Math.log10(1 + confinement) / 3) : 0;
      U.uTeff.value = st.teffK;
      U.uCentralT.value = st.structure.centralTemperatureK;
      U.uContrast.value = st.photosphere.granuleContrast;
      U.uOccult.value = o.eclipse ? 1 : 0;
      U.uPlasma.value = o.plasma ?? 1;
      U.uWind.value = Math.max(
        0,
        Math.min(1, Math.log10(1 + Math.max(0, st.wind.massLossSunPerYr || 0) / 1e-9) / 3),
      );
      U.uWindCrossing.value = Math.max(60, st.radiusM / Math.max(1, st.wind.terminalVelocityMs || 1));
      U.uWindPhase.value = ((renderTime / U.uWindCrossing.value) * 0.4) % 1;
      U.uGT.value = Math.max(60, st.photosphere.granuleLifetimeS);
      U.uSeed.value = ((Math.imul((st.seed >>> 0) ^ 0x9e3779b9, 0x85ebca6b) >>> 0) / 4294967296) * 16;
      {
        const gt = U.uGT.value,
          cross = Math.max(3600, U.uWindCrossing.value * 8),
          tau = 2 * Math.PI;
        U.uCellPhase.value.set(
          (renderTime / gt) % 4096,
          (renderTime / (gt * 0.4)) % 4096,
          (renderTime / (gt * 8)) % 4096,
          (renderTime / (gt * 60)) % 4096,
        );
        U.uTimeTex.value.set(
          (renderTime / 900) % 1,
          (renderTime / 7200) % 1,
          (renderTime / 12000) % 1,
          (renderTime / 42000) % tau,
        );
        U.uMacroDrift.value.set(
          Math.sin(((renderTime / cross) * 0.37) % tau),
          Math.sin(((renderTime / cross) * 0.23 + 1.7) % tau),
          Math.cos(((renderTime / cross) * 0.29 + 0.8) % tau),
        );
      }
      U.uFilter.value = o.filter === 'visible' ? 1 : o.filter === 'halpha' ? 2 : o.filter === 'euv' ? 3 : 0;
      U.uExp.value = Math.log2((o.exposure || 0.8) / 0.8);
      U.uNoise.value = makeNoise(T);
      if (!U.uSurfaceNoise.value) {
        const source = U.uNoise.value.image,
          edge = source.width;
        const data = source.data.slice(),
          field = new Float32Array(edge ** 3);
        let seed = 0x341d7cc5;
        const random = () => {
          seed ^= seed << 13;
          seed ^= seed >>> 17;
          seed ^= seed << 5;
          return (seed >>> 0) / 4294967296;
        };
        // A periodic band of waves in oblique directions has no cell
        // boundaries. Integer wave vectors keep the 3-D mipmap seamless.
        const modes = new Set(),
          tau = (2 * Math.PI) / edge;
        for (let n = 0; n < 30;) {
          const k = Array.from({ length: 3 }, () => Math.floor(random() * 15) - 7);
          const frequency = Math.hypot(...k);
          const key = (k.find((x) => x !== 0) < 0 ? k.map((x) => -x) : k).join(',');
          if (frequency < 3.5 || frequency > 8.5 || modes.has(key) || k.filter((x) => x !== 0).length < 2)
            continue;
          modes.add(key);
          n++;
          const phase = random() * 2 * Math.PI,
            weight = 0.7 + 0.6 * random();
          const sinX = Float64Array.from(
            { length: edge },
            (_, i) => weight * Math.sin(tau * k[0] * (i + 0.5) + phase),
          );
          const cosX = Float64Array.from(
            { length: edge },
            (_, i) => weight * Math.cos(tau * k[0] * (i + 0.5) + phase),
          );
          for (let z = 0; z < edge; z++)
            for (let y = 0; y < edge; y++) {
              const angle = tau * (k[1] * (y + 0.5) + k[2] * (z + 0.5)),
                s = Math.sin(angle),
                c = Math.cos(angle);
              const offset = (z * edge + y) * edge;
              for (let x = 0; x < edge; x++) field[offset + x] += sinX[x] * c + cosX[x] * s;
            }
        }
        for (let i = 0; i < field.length; i++)
          data[4 * i + 3] = Math.round(127.5 + 124 * Math.tanh(field[i] * 0.2));
        const tex = new T.Data3DTexture(data, edge, edge, edge);
        tex.format = T.RGBAFormat;
        tex.type = T.UnsignedByteType;
        tex.unpackAlignment = 1;
        tex.wrapS = tex.wrapT = tex.wrapR = T.RepeatWrapping;
        tex.magFilter = T.LinearFilter;
        tex.generateMipmaps = true;
        tex.minFilter = T.LinearMipmapLinearFilter;
        tex.needsUpdate = true;
        U.uSurfaceNoise.value = tex;
      }
      const rotationAxis = V3(0, 1, 0);
      const bodyCamera = U.uCam.value.clone().applyAxisAngle(rotationAxis, rot);
      const bodyForward = fwd.clone().applyAxisAngle(rotationAxis, rot);
      const origin = [bodyCamera.x, bodyCamera.y, bodyCamera.z];
      const weatherStates = weather.advance(renderTime, ropeSamples, 180, {
        origin,
        forward: [bodyForward.x, bodyForward.y, bodyForward.z],
        halfFov: Math.atan(tanH * Math.max(1, o.aspect)),
      });
      ropeSamples.length = 0;
      for (let i = 0; i < plasmaVolumes.length; i++) {
        const version = weather.slotVersions[i];
        if (!version || uploadVersions[i] === version) continue;
        if (plasmaVolumes[i] === emptyPlasma)
          plasmaVolumes[i] = makePlasmaTexture(weather.volumeSlice(i), 128);
        else {
          plasmaVolumes[i].image.data = weather.volumeSlice(i);
          plasmaVolumes[i].needsUpdate = true;
        }
        uploadVersions[i] = version;
      }
      strandTex.needsUpdate = true;
      strandPlasmaTex.needsUpdate = true;
      surfaceTex.needsUpdate = true;
      const outflows = weather.visibleEjecta(origin);
      for (let i = 0; i < 8; i++) {
        const e = outflows[i];
        U.uEjecta.value[i].set(e?.heightR || 0, e?.widthR || 0, e?.density || 0, e?.ageS || 0);
        if (e) {
          U.uEjectaCenter.value[i].set(...e.direction, 0);
          U.uEjectaAxis.value[i].set(...e.axis, e.id);
          U.uEjectaShape.value[i].set(e.aspect, e.skew);
        }
      }
      U.uRopeN.value = 8;
      stats.erupting = outflows.length;
      stats.outflows = outflows;
      weatherStates.forEach((s, i) => {
        if (!s) {
          U.uThermal.value[i].set(0, 0, 0, 0);
          U.uRope.value[i].set(1, 0, 0, 0);
          U.uRopeA.value[i].set(0, 1, 0, -1);
          return;
        }
        const erupt = s.eruptAge >= 0;
        const box = weather.bounds[i];
        if (box) {
          U.uVolumeMin.value[i].set(...box.lo, 0);
          U.uVolumeSpan.value[i].set(...box.span, 0);
        }
        U.uVolumeShape.value[i].set(s.size, s.height, s.shear, 0);
        U.uRope.value[i].set(...s.direction, s.size * (1 + (erupt ? s.eruptAge / 3600 : 0)));
        U.uRopeA.value[i].set(...s.axis, erupt ? Math.min(0.999, s.eruptAge / 14400) : -1);
        U.uThermal.value[i].set(s.temperatureMK, s.mass, s.ageS, s.footHeating);
      });
      stats.weatherRegions = weatherStates.filter(Boolean);
      stats.weatherModel = 'field-volume-transport-v3';
      stats.volumeBuildPending = weather.volumeBuildPending;
      root.__starStats = stats;
      {
        const lag = Math.max(0, simTime - magneticReadyS) / 86400;
        lagNotice.style.display = lag > 0.25 ? 'block' : 'none';
        if (lag > 0.25) lagNotice.textContent = 'Sternwetter rechnet nach: ' + lag.toFixed(1) + ' Tage';
      }
      eventNotice.style.display = stats.erupting > 0 ? 'block' : 'none';
      if (stats.erupting > 0) eventNotice.textContent = 'Plasmaauswurf aktiv';
      {
        const old2 = rend.getRenderTarget(),
          tone2 = rend.toneMapping;
        // the volume is ray-marched at reduced resolution and upscaled with linear filtering (about 3x fewer shader invocations)
        const sz = rend.getDrawingBufferSize(new T.Vector2()),
          sc = root.__starScale || (o.detail === 'eco' ? 0.45 : o.detail === 'high' ? 0.85 : 0.65),
          w = Math.max(64, Math.round(sz.x * sc)),
          h = Math.max(64, Math.round(sz.y * sc));
        if (!lowRT || lowRT.width !== w || lowRT.height !== h) {
          lowRT?.dispose();
          glareHorizontal?.dispose();
          glareVertical?.dispose();
          lowRT = makeStarTarget(w, h);
          blitMat.uniforms.tex.value = lowRT.texture;
          if (supportsHDR) {
            const glareW = Math.max(24, Math.round(sz.x * 0.2)),
              glareH = Math.max(24, Math.round(sz.y * 0.2));
            glareHorizontal = makeStarTarget(glareW, glareH);
            glareVertical = makeStarTarget(glareW, glareH);
            blitMat.uniforms.glare.value = glareVertical.texture;
          }
        }
        U.uPix.value = (2 * tanH) / h;
        const hdr = supportsHDR && U.uDbg.value < 0.5;
        const glareEnabled = hdr && (filt === 0 || filt === 3) && !o.eclipse;
        U.uHDROutput.value = hdr ? 1 : 0;
        blitMat.uniforms.hdr.value = U.uHDROutput.value;
        blitMat.uniforms.glareStrength.value = glareEnabled ? (filt === 3 ? 0.63 : 0.31) : 0;
        try {
          rend.toneMapping = T.NoToneMapping;
          rend.setRenderTarget(lowRT);
          rend.render(vscene, cam);
          if (glareEnabled) {
            const gu = glareMat.uniforms;
            gu.tex.value = lowRT.texture;
            gu.axis.value.set(1.28 / glareHorizontal.width, 0);
            gu.extract.value = 1;
            bquad.material = glareMat;
            rend.setRenderTarget(glareHorizontal);
            rend.render(bscene, cam);
            gu.tex.value = glareHorizontal.texture;
            gu.axis.value.set(0, 1.28 / glareVertical.height);
            gu.extract.value = 0;
            rend.setRenderTarget(glareVertical);
            rend.render(bscene, cam);
          }
          bquad.material = blitMat;
          rend.setRenderTarget(null);
          rend.render(bscene, cam);
        } finally {
          bquad.material = blitMat;
          rend.setRenderTarget(old2);
          rend.toneMapping = tone2;
        }
      }
      return;
      if (loopMesh) loopMesh.visible = camR > 1;
      // local convection box: one box under the camera (star frame), only when close enough for granules to be resolved
      const gKm = st.photosphere.granuleSizeM / 1000,
        boxKm = 6 * gKm,
        close = o.altitudeM / 1000 < 40 * boxKm;
      uniforms.uBoxKm.value = boxKm;
      uniforms.uConv.value = st.activity.hasConvectiveEnvelope
        ? Math.min(1.4, Math.max(0.35, st.photosphere.granuleContrast / 0.15))
        : 0.18;
      if (close && !convFailed) {
        try {
          if (!conv) conv = makeConvection(T, rend);
          const nad = new T.Vector3().copy(dir).applyAxisAngle(new T.Vector3(0, 1, 0), rot); // camera nadir in the star frame
          if (!boxAnchor || nad.angleTo(boxAnchor) * Rkm > 0.3 * boxKm) {
            boxAnchor = nad.clone();
            const e1 = new T.Vector3(0, 1, 0).cross(boxAnchor);
            if (e1.lengthSq() < 1e-8) e1.set(1, 0, 0);
            e1.normalize();
            const e2 = new T.Vector3().crossVectors(boxAnchor, e1).normalize();
            uniforms.uBoxP0.value.copy(boxAnchor);
            uniforms.uBoxE1.value.copy(e1);
            uniforms.uBoxE2.value.copy(e2);
          }
          const unit = Math.max(60, st.photosphere.granuleLifetimeS) / 12,
            want = dts / unit / 0.08;
          const nst = conv.advance(st.seed >>> 0, Math.min(want, 3));
          if (conv.ready && ((nst > 0 && ++meanCount % 20 === 0) || !meansDone)) {
            uniforms.uTMean.value = conv.means();
            meansDone = true;
          }
          uniforms.uVol.value = conv.volume();
          uniforms.uBoxOn.value = conv.ready ? 1 : 0;
          root.__starConv = conv;
        } catch (e) {
          convFailed = true;
          uniforms.uBoxOn.value = 0;
          root.__starConvErr = String((e && e.stack) || e);
        }
      } else uniforms.uBoxOn.value = 0;
      root.__starStats = stats;
      {
        const ry = new T.Vector3(0, 1, 0),
          list = ropes
            .map((r) => {
              const c = new T.Vector3(...r.c).applyAxisAngle(ry, -rot);
              return { r, c, score: (r.state === 'erupt' ? 10 : 0) + c.dot(dir) };
            })
            .sort((a, b) => b.score - a.score)
            .slice(0, 4);
        uniforms.uARn.value = list.length;
        list.forEach((q, i) => {
          const ax = new T.Vector3(...q.r.ax).applyAxisAngle(ry, -rot),
            dur = 3 * 3600;
          const e = q.r.state === 'erupt' ? Math.min(0.999, q.r.age / dur) : -1;
          uniforms.uARc.value[i].set(q.c.x, q.c.y, q.c.z, q.r.sep);
          uniforms.uARt.value[i].set(ax.x, ax.y, ax.z, e);
          uniforms.uARs.value[i].set(Math.min(2, 0.6 + q.r.flux / 1e22), q.r.h / q.r.sep, 1, q.r.seed);
          if (i < 4) lu.uFl.value[i].set(q.c.x, q.c.y, q.c.z, e >= 0 && e < 0.35 ? (1 - e / 0.35) * 8 : 0);
        });
        for (let i = list.length; i < 4; i++) lu.uFl.value[i].set(0, 1, 0, 0);
      }
      const old = rend.getRenderTarget(),
        tone = rend.toneMapping,
        ac = rend.autoClear;
      try {
        rend.setRenderTarget(null);
        rend.toneMapping = T.NoToneMapping;
        rend.render(scene, cam);
      } finally {
        rend.setRenderTarget(old);
        rend.toneMapping = tone;
        rend.autoClear = ac;
      }
    }
    function triggerFlare(regionId = null) {
      // trigger: the flux rope nearest to the line of sight erupts (it still needs a rope that has built up)
      const d = uniforms.uCamDir.value.clone().applyAxisAngle(new T.Vector3(0, 1, 0), uniforms.uRot.value);
      if (worker) {
        const visible = stats.weatherRegions || [];
        const target = visible
          .filter((r) => r.eruptAge < 0)
          .reduce((best, r) => {
            const score = Math.abs(d.dot(V3(...r.direction)) - 0.1);
            return score < (best?.score ?? Infinity) ? { id: r.id, score } : best;
          }, null);
        worker.postMessage({
          type: 'erupt',
          atS: renderedAtS,
          regionId: regionId ?? target?.id,
          dir: [d.x, d.y, d.z],
        });
      }
    }
    return {
      render,
      triggerFlare,
      advance: (seconds, fromDisplayed = false) => {
        const v = Number(seconds),
          n = Number.isFinite(v) ? Math.max(0, v) : 0;
        if (fromDisplayed && n > 0 && pausedTargetS === null) simTime = renderedAtS;
        simTime += n;
        workerAccum += n;
        pausedAdvance = pausedAdvance || n > 0;
        if (n > 0) {
          frozenAtS = null;
          pausedTargetS = simTime;
        }
      },
      reset: () => {
        simTime = 0;
        renderedAtS = 0;
        workerAccum = 0;
        pausedAdvance = false;
        key = null;
      },
      stats: () => ({ ...stats, simTimeS: simTime }),
      snapshot: () => ({
        simTimeS: simTime,
        spotModelCoverage: stats.spotModelCoverage ?? null,
        spotMapCoverage: stats.spotMapCoverage ?? null,
        weatherModel: stats.weatherModel,
        atmosphereRegions: (stats.weatherRegions || []).map((r) => ({
          ...r,
          direction: r.direction.slice(),
          axis: r.axis.slice(),
          footpoints: r.footpoints?.map((p) => p.slice()) ?? null,
          ejecta: r.ejecta
            ? { ...r.ejecta, direction: r.ejecta.direction.slice(), axis: r.ejecta.axis.slice() }
            : null,
        })),
        outflows: (stats.outflows || []).map((e) => ({
          ...e,
          direction: e.direction.slice(),
          axis: e.axis.slice(),
        })),
        magneticMapAgeS: Number.isFinite(stats.mapAtSim) ? Math.max(0, simTime - stats.mapAtSim) : null,
        weatherSimTimeS: renderedAtS,
        backlogS: Math.max(0, simTime - magneticReadyS),
        regions: ropes.map((r) => ({
          direction: r.c.slice(),
          axis: r.ax.slice(),
          separation: r.sep,
          state: r.state,
          ageS: r.state === 'erupt' ? r.age + Math.max(0, simTime - (stats.messageAtSim ?? simTime)) : null,
          fluxMx: r.flux ?? null,
          manual: !!r.manual,
        })),
      }),
      isCurrent: (st) => key === st.seed + '|' + st.massSun + '|' + st.ageGyr + '|' + st.metallicityFeH,
      uniforms,
      get displayedTime() {
        return renderedAtS;
      },
      get simTime() {
        return simTime;
      },
    };
  }
  root.StarSimView = { version: 4, createView };
})(typeof globalThis !== 'undefined' ? globalThis : this);
