/* GasPlanetSim 3 visualisation. Volumetric clouds read from the live 3-D weather simulation.
 * The 1-bar radius is a pressure reference, never a rendered solid surface.
 *  - Cloud mass and its height come from the simulated grid (three condensate species, up/down-draught).
 *  - Structure below the grid scale comes from a 3-D noise field that is carried by the simulated zonal wind (two-phase flow noise)
 *    and wound up inside vortices (swirl displacement baked by the simulation); it is tied to the weather, not placed at random.
 *  - Colour: fresh condensate in upwelling is bright; aged cloud in subsiding belts takes the chromophore colours of the family;
 *    great anticyclones take the storm colour, ice-giant anticyclones are dark clearings with bright companion clouds.
 *  - Performance: rendered at reduced resolution (quality preset) and upscaled; ray steps are bounded per quality preset. */
(function (root) {
  'use strict';
  const T = root.THREE,
    vertexShader = 'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}';
  const fragmentShader = `
    precision highp float;precision highp sampler3D;
    varying vec2 vUv;
    uniform sampler2D uVolumeAtlas,uProbeColor,uProbeDepth,uFlow,uStorms;uniform sampler3D uGrid;
    uniform vec3 uCamDir,uForward,uRight,uUp,uSun,uBase,uBelt,uZone,uMist,uHighCloud,uOchre,uStormColour,uCool,uSpecK;
    uniform float uRadiusKm,uAltitudeKm,uScaleKm,uAspect,uTanHalf,uSeed,uOpacity,uHaze,uStorm,uProbeEnabled,uProbeFar,uFamily,uIce,uHot;
    uniform float uZBot,uZTop,uTropo,uUmax,uT1,uT2,uW1,uRadiusM,uReady,uPixAngle,uFast,uTopCloudH,uCloudTop0,uBandStrength;
    uniform int uSteps;
    // inspector debug layer: model field on a sphere at the field's own height (scale heights), colour scale as in the legend
    uniform sampler2D uDbg;uniform float uDbgMode,uDbgCmap,uDbgH,uDbgArrow,uHide;
    vec3 ramp(float t,vec3 a,vec3 b,vec3 c){t=clamp(t,0.0,1.0);return t<.5?mix(a,b,t*2.0):mix(b,c,t*2.0-1.0);}
    vec3 dbgColour(float t){
      vec3 c=uDbgCmap<.5?ramp(t,vec3(.271,0.,.333),vec3(.129,.569,.549),vec3(.992,.906,.145))
        :uDbgCmap<1.5?ramp(t,vec3(.122,.220,.722),vec3(.941),vec3(.780,.122,.078))
        :uDbgCmap<2.5?ramp(t,vec3(.961,.929,.839),vec3(.302,.678,.439),vec3(.102,.239,.741))
        :ramp(t,vec3(.078,.278,.851),vec3(.969),vec3(.859,.102,.078));
      return c;}
    // wind arrows exactly as on the rocky planets: segment distance, open V head, dark core with a white rim
    uniform float uDbgVmax;
    float segD(vec2 p,vec2 a,vec2 b){vec2 pa=p-a,ba=b-a;float h=clamp(dot(pa,ba)/max(1e-6,dot(ba,ba)),0.0,1.0);return length(pa-ba*h);}
    vec2 hitSphere(vec3 ray,float shellHeight){
      float radial=uRadiusKm+uAltitudeKm;
      float b=radial*dot(uCamDir,ray);
      float c=(uAltitudeKm-shellHeight)*(2.0*uRadiusKm+uAltitudeKm+shellHeight);
      float d=b*b-c;
      if(d<0.0)return vec2(-1.0);
      float q=sqrt(max(0.0,d));return vec2(-b-q,-b+q);
    }
    float volumeNoise(vec3 p){
      vec3 cell=fract(p)*64.0;
      float z0=floor(cell.z),z1=mod(z0+1.0,64.0),blend=fract(cell.z);
      vec2 xy=(cell.xy+vec2(1.5))/528.0;
      vec2 a=(vec2(mod(z0,8.0),floor(z0/8.0))*66.0)/528.0+xy;
      vec2 b=(vec2(mod(z1,8.0),floor(z1/8.0))*66.0)/528.0+xy;
      return mix(texture2D(uVolumeAtlas,a).r,texture2D(uVolumeAtlas,b).r,blend);
    }
    vec3 sph(float lat,float lon){float c=cos(lat);return vec3(c*cos(lon),sin(lat),c*sin(lon));}
    // zonal shear stretches structure east-west: cylinder coordinates around the spin axis with the circumference shrunk by s
    vec3 shr(float lat,float lon,float s){float c=cos(lat)*s;return vec3(c*cos(lon),lat,c*sin(lon));}
    vec4 grid(float lat,float lon,float h){
      float kz=(h-uZBot)/(uZTop-uZBot);
      if(kz<0.0||kz>1.0)return vec4(0.0,0.0,0.0,.5);
      return texture(uGrid,vec3(fract(lon/6.28318530718+.5),lat/3.14159265359+.5,(kz*23.0+.5)/24.0));
    }
    void main(){
      vec2 pixel=(vUv*2.0-1.0)*vec2(uAspect,1.0)*uTanHalf;
      vec3 ray=normalize(uForward+uRight*pixel.x+uUp*pixel.y);
      float radius=uRadiusKm,scale=max(1.0,uScaleKm);
      vec3 origin=uCamDir*(radius+uAltitudeKm);
      vec3 background=vec3(.008,.014,.023);
      float probeDepth=texture2D(uProbeDepth,vUv).r;
      bool probeVisible=uProbeEnabled>.5&&probeDepth<.99999;
      vec3 probeColor=texture2D(uProbeColor,vUv).rgb;
      float probeDistance=(pow(uProbeFar+1.0,probeDepth)-1.0)/max(.05,dot(ray,uForward));
      float topH=max(uZTop+2.0,11.0);
      vec2 outer=hitSphere(ray,topH*scale);
      if(outer.y<=0.0){gl_FragColor=vec4(probeVisible?probeColor:background,1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        return;}
      float start=max(0.0,outer.x),finish=outer.y;
      if(probeVisible&&probeDistance<=start){gl_FragColor=vec4(probeColor,1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        return;}
      float deepH=min(uZBot,-6.0);
      vec2 deepShell=hitSphere(ray,deepH*scale);
      if(deepShell.x>0.0)finish=min(finish,deepShell.x);
      finish=max(start,finish);
      bool probeAhead=probeVisible&&probeDistance<finish;
      if(probeAhead)finish=probeDistance;
      if(uHide>.5)finish=start;
      float optical=1.0,cursor=start;
      vec3 sum=vec3(0.0);
      float jitter=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
      float W2=1.0-uW1;
      for(int i=0;i<512;i++){
        if(i>=uSteps||cursor>=finish)break;
        vec3 entryPoint=origin+ray*cursor;
        float entryHeight=(length(entryPoint)-radius)/scale;
        // fine steps inside the simulated cloud shell, coarse steps in the haze above it
        float inShell=step(uZBot-1.0,entryHeight)*step(entryHeight,uZTop+.5);
        float localStep=scale*mix(.35+.06*max(0.0,entryHeight-uZTop),.22,inShell);
        float footprint=max(scale*.20,cursor*.0015*uTanHalf);
        localStep=max(localStep,min(scale*.7,footprint));
        float segment=min(finish-cursor,max(localStep,(finish-cursor)/float(uSteps-i)));
        float distance=cursor+segment*(.3+.4*jitter);
        cursor+=segment;
        vec3 point=origin+ray*distance;
        float lengthPoint=length(point),h=(lengthPoint-radius)/scale;
        vec3 direction=point/lengthPoint;
        float lat=asin(clamp(direction.y,-1.0,1.0)),lon=atan(direction.z,direction.x);
        vec2 uv=vec2(lon/6.28318530718+.5,.5-lat/3.14159265359);
        vec4 F=texture2D(uFlow,uv),St=texture2D(uStorms,uv);
        // simulation drives the clouds: swirl inside vortices, flow with the simulated wind of this latitude and height
        vec2 sw=F.ba;float latS=lat+sw.y,lonS=lon+sw.x,cl=max(.05,cos(lat));
        float wind=F.r*(h>uTropo?max(0.0,1.0-(h-uTropo)/3.0):1.0);
        vec3 q=sph(latS,lonS-wind*uT1/(uRadiusM*cl))*(radius+h*scale)/(scale*64.0);
        // volumetric cloud banks (GasPlanetSim 2.5 renderer): warped turbulence, towers, cloud tops, sun-side shadow
        vec3 warp=vec3(volumeNoise(q/18.0),volumeNoise(q/18.0+17.3),volumeNoise(q/18.0+31.7))-.5;
        // octave of ~9 scale heights fades out before it gets smaller than a few pixels (no grain seen from orbit)
        float broad=mix(.5,volumeNoise(q/9.0+warp*.11+vec3(uSeed)),1.0-smoothstep(scale*2.5,scale*7.0,distance*uPixAngle));
        if(uFast>.5){vec3 q2=sph(latS,lonS-wind*uT2/(uRadiusM*cl))*(radius+h*scale)/(scale*64.0);broad=broad*uW1+volumeNoise(q2/9.0+warp*.11+vec3(uSeed))*W2;}
        float detailFilter=1.0-smoothstep(scale*.65,scale*2.8,segment);
        float fineFilter=1.0-smoothstep(scale*.15,scale*.76,segment);
        float detail=mix(.5,volumeNoise(q/1.4+warp*.3+vec3(12.7,uSeed,4.1)),detailFilter);
        float fine=mix(.5,volumeNoise(q/.38+vec3(3.2)),fineFilter);
        // simulated cloudiness of the top cloud layer at its physical height, and the belt/zone signal of the jets
        vec4 Gt=grid(latS,lonS,uTopCloudH);float simTop=clamp(Gt.r*Gt.r*.6/.3,0.0,1.0)*uReady+(1.0-uReady)*.5;
        float macro=clamp(.5+(simTop-.45)*.8+(volumeNoise(q/36.0+vec3(5.1,uSeed,2.3))-.5)*.45+(Gt.a-.5)*.35,0.0,1.0);
        // belts where the simulated air sinks; turbulence frays the edges (festoons, wavy boundaries)
        float band=smoothstep(.25,-.35,F.g+(macro-.5)*1.1+(broad-.5)*.55+(detail-.5)*.15);
        float vortex=St.r*uStorm,stormRing=St.a*uStorm;
        float shape=macro*.48+broad*.40+detail*.12;
        float tower=smoothstep(.53,.76,shape)*(.4+uStorm)+smoothstep(.55,.9,Gt.a)*.6;
        float top=uCloudTop0+(macro-.5)*3.5+(broad-.5)*2.5+tower*3.8;
        float relief=h-top;
        float coverage=smoothstep(.32,.65,shape);
        float envelope=1.0-smoothstep(-1.4,.9,relief+(detail-.5)*.8+(fine-.5)*.22);
        float cloud=coverage*envelope*uOpacity*.85;
        // deeper simulated layers (e.g. NH4SH, H2O) as banks below the top deck; no rendered solid sphere
        vec4 G=grid(latS,lonS,h);cloud+=(G.g*G.g+G.b*G.b)*.6*uOpacity*1.2*smoothstep(.3,.6,shape);
        cloud+=uOpacity*.32*(1.0-smoothstep(uZBot-1.5,uZBot+1.5,h));
        float wisp=smoothstep(.57,.77,broad*.65+detail*.35)*exp(-pow((h-top-2.0)/.85,2.0))*uStorm*uOpacity*.09;
        cloud+=wisp;
        float mist=uHaze*(.024*exp(-clamp(h,-8.0,14.0)/1.8)+.1*uHaze*smoothstep(uTropo-2.0,uTropo+.5,h)*exp(-max(0.0,h-uTropo)/1.6))*(1.0-smoothstep(topH-4.0,topH,h));
        float pigment=smoothstep(.30,.72,macro*.6+broad*.4);
        vec3 beltColour=mix(uBelt,uOchre,pigment);
        vec3 colour=mix(uBase,mix(uZone,beltColour,band),uBandStrength);
        float highCloud=smoothstep(.45,1.65,tower)*(1.0-smoothstep(.0,2.0,-relief));
        float openings=(1.0-smoothstep(.34,.56,shape))*smoothstep(.25,.7,band);
        float polar=smoothstep(.8,1.35,abs(lat));
        colour=mix(colour,uCool,clamp(openings*(.24+.2*uIce)+polar*.12*uIce,0.0,.7));
        // storms: white ovals .. red great spot (gas giants), dark spots with bright companions (ice giants), cyclones, plumes
        float red=St.b,cy=St.g*uStorm;
        colour=mix(colour,uHighCloud,vortex*(1.0-uIce)*(1.0-red)*.6);
        colour=mix(colour,mix(uStormColour,uOchre,.25),red*(1.0-uIce)*.85);
        colour=mix(colour,uStormColour,vortex*uIce*.8);
        colour=mix(colour,mix(uBelt,uOchre,.4),cy*.5);
        colour=mix(colour,uHighCloud,clamp(highCloud*.72+stormRing*.3,0.0,.85));
        if(uFamily>1.5&&uFamily<2.5)colour=mix(colour,uMist,polar*.24);
        float sunBroad=volumeNoise((q+uSun*.035)/9.0+warp*.11+vec3(uSeed));
        float sunTop=top+(sunBroad-broad)*9.0;
        float shadow=exp(-max(0.0,sunTop-h)*coverage*.65);
        float day=smoothstep(-.18,.4,dot(direction,uSun));
        float lit=(.045+day*(.24+.76*shadow))*mix(.85,1.08,detail);
        colour=mix(colour,uMist,clamp(mist/(cloud+mist+.001),0.0,.8));
        float extinction=(cloud+mist)*segment/scale;
        float alpha=1.0-exp(-min(8.0,extinction));
        sum+=optical*alpha*colour*lit;
        optical*=1.0-alpha;
        if(optical<.008)break;
      }
      if(probeAhead)sum+=optical*probeColor;
      else sum+=optical*(probeVisible?probeColor:background);
      if(uDbgMode>.5){
        // the field is drawn where the ray meets the sphere at the field's height; nothing is drawn behind the probe
        vec2 hs=hitSphere(ray,uDbgH*scale);float tt=hs.x>0.0?hs.x:hs.y;
        vec3 pd=normalize(origin+ray*max(tt,0.0));float la=asin(clamp(pd.y,-1.0,1.0)),lo=atan(pd.z,pd.x);
        vec2 g=vec2(fract(lo/6.28318530718+.5),la/3.14159265359+.5);
        // 15-degree graticule, one pixel wide at any distance
        vec2 deg=vec2(lo,la)*57.29577951;vec2 fw=max(fwidth(deg),vec2(1e-4));vec2 gd=abs(fract(deg/15.0+.5)-.5)*15.0/fw;
        float grat=1.0-smoothstep(.5,1.5,min(gd.x,gd.y));
        // wind arrows in roughly square cells, 64 columns at the equator, fewer towards the poles (as on the rocky planets)
        float rows=32.0,ar=floor(g.y*rows),latc=((ar+.5)/rows-.5)*3.14159265359,nx=max(4.0,floor(64.0*cos(latc))),ci=floor(g.x*nx);
        vec2 cuv=vec2((ci+.5)/nx,(ar+.5)/rows),lc=vec2(g.x*nx-ci-.5,g.y*rows-ar-.5);vec4 Dc=texture2D(uDbg,cuv);float afw=max(fwidth(lc.y),1e-4)*1.2;
        if(tt>0.0&&!(probeVisible&&probeDistance<tt)){
          vec4 D=texture2D(uDbg,g);
          vec3 dc=uDbgMode>1.5?D.rgb:dbgColour(D.r);dc=pow(dc,vec3(2.2));
          float shade=.75+.25*smoothstep(-.25,.35,dot(pd,uSun));
          // clouds hidden: a dark sphere at the field's height, so that a sparse field (storms) still shows the planet
          vec3 o=mix(uHide>.5?vec3(.03,.035,.045)*shade:sum,dc*shade,.9*D.a);
          o=mix(o,vec3(.85),.35*grat);
          if(uDbgArrow>.5){float sp=length(Dc.gb);if(sp>.3&&Dc.a>.5){vec2 dir=Dc.gb/sp,nr=vec2(-dir.y,dir.x);float ln=mix(.22,.46,clamp(sp/max(1.0,uDbgVmax),0.0,1.0));vec2 tip=dir*ln,tail=-dir*ln;
            float d=min(segD(lc,tail,tip),min(segD(lc,tip,tip-dir*.13+nr*.08),segD(lc,tip,tip-dir*.13-nr*.08)));
            o=mix(o,vec3(1.0),1.0-smoothstep(.07,.07+afw,d));o=mix(o,vec3(.0012),1.0-smoothstep(.03,.03+afw,d));}}
          sum=o;}}
      gl_FragColor=vec4(clamp(sum,0.0,1.0),1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `;
  const blitFragment = `precision highp float;varying vec2 vUv;uniform sampler2D uSrc;void main(){gl_FragColor=texture2D(uSrc,vUv);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
  function volumeTexture(seed) {
    const side = 64,
      tile = 66,
      size = tile * 8,
      voxels = new Uint8Array(side * side * side),
      data = new Uint8Array(size * size * 4);
    let state = (seed ^ 0x51633e2d) >>> 0;
    for (let i = 0; i < voxels.length; i++) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      voxels[i] = state >>> 24;
    }
    for (let z = 0; z < side; z++)
      for (let y = -1; y <= side; y++)
        for (let x = -1; x <= side; x++) {
          const source = (z * side + ((y + side) % side)) * side + ((x + side) % side);
          const target = ((Math.floor(z / 8) * tile + y + 1) * size + (z % 8) * tile + x + 1) * 4;
          data[target] = data[target + 1] = data[target + 2] = voxels[source];
          data[target + 3] = 255;
        }
    const texture = new T.DataTexture(data, size, size, T.RGBAFormat, T.UnsignedByteType);
    texture.magFilter = T.LinearFilter;
    texture.minFilter = T.LinearFilter;
    texture.wrapS = T.ClampToEdgeWrapping;
    texture.wrapT = T.ClampToEdgeWrapping;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    return texture;
  }
  function map2D() {
    const t = new T.DataTexture(
      new Uint8Array(1024 * 512 * 4).fill(128),
      1024,
      512,
      T.RGBAFormat,
      T.UnsignedByteType,
    );
    t.wrapS = T.RepeatWrapping;
    t.wrapT = T.ClampToEdgeWrapping;
    t.magFilter = T.LinearFilter;
    t.minFilter = T.LinearFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  }
  function workerSource() {
    return GasPhysics3Factory.toString() + '\n' + GasSim3WorkerMain.toString() + '\nGasSim3WorkerMain();';
  }
  function createView() {
    const uniforms = {
      uVolumeAtlas: { value: null },
      uProbeColor: { value: null },
      uProbeDepth: { value: null },
      uProbeEnabled: { value: 0 },
      uProbeFar: { value: 1000 },
      uGrid: { value: null },
      uFlow: { value: null },
      uStorms: { value: null },
      uCamDir: { value: new T.Vector3(1, 0, 0) },
      uForward: { value: new T.Vector3(-1, 0, 0) },
      uRight: { value: new T.Vector3(0, 0, -1) },
      uUp: { value: new T.Vector3(0, 1, 0) },
      uSun: { value: new T.Vector3(1, 0.2, 1).normalize() },
      uFamily: { value: 0 },
      uHighCloud: { value: new T.Vector3() },
      uOchre: { value: new T.Vector3() },
      uStormColour: { value: new T.Vector3() },
      uCool: { value: new T.Vector3() },
      uBase: { value: new T.Vector3() },
      uBelt: { value: new T.Vector3() },
      uZone: { value: new T.Vector3() },
      uMist: { value: new T.Vector3() },
      uSpecK: { value: new T.Vector3(6, 5, 4) },
      uRadiusKm: { value: 71492 },
      uAltitudeKm: { value: 100000 },
      uScaleKm: { value: 27 },
      uAspect: { value: 1 },
      uTanHalf: { value: Math.tan((24 * Math.PI) / 180) },
      uSeed: { value: 0 },
      uOpacity: { value: 1 },
      uHaze: { value: 0.4 },
      uStorm: { value: 0.5 },
      uSteps: { value: 16 },
      uIce: { value: 0 },
      uHot: { value: 0 },
      uPixAngle: { value: 0.001 },
      uFast: { value: 0 },
      uTopCloudH: { value: 0 },
      uCloudTop0: { value: -0.6 },
      uBandStrength: { value: 0.7 },
      uZBot: { value: -4 },
      uZTop: { value: 3 },
      uTropo: { value: 1 },
      uUmax: { value: 100 },
      uT1: { value: 0 },
      uT2: { value: 0 },
      uW1: { value: 1 },
      uRadiusM: { value: 7e7 },
      uReady: { value: 0 },
      uDbg: { value: null },
      uDbgMode: { value: 0 },
      uDbgCmap: { value: 0 },
      uDbgH: { value: 0 },
      uDbgArrow: { value: 0 },
      uDbgVmax: { value: 1 },
      uHide: { value: 0 },
    };
    const scene = new T.Scene(),
      camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1),
      geometry = new T.PlaneGeometry(2, 2),
      material = new T.ShaderMaterial({
        uniforms,
        vertexShader,
        fragmentShader,
        depthTest: false,
        depthWrite: false,
      });
    const quad = new T.Mesh(geometry, material);
    quad.frustumCulled = false;
    scene.add(quad);
    // reduced-resolution cloud target, upscaled in a second pass
    const lowTarget = new T.WebGLRenderTarget(1, 1, {
      minFilter: T.LinearFilter,
      magFilter: T.LinearFilter,
      format: T.RGBAFormat,
      depthBuffer: false,
    });
    const blitMat = new T.ShaderMaterial({
        uniforms: { uSrc: { value: lowTarget.texture } },
        vertexShader,
        fragmentShader: blitFragment,
        depthTest: false,
        depthWrite: false,
      }),
      blitScene = new T.Scene(),
      blitQuad = new T.Mesh(geometry, blitMat);
    blitQuad.frustumCulled = false;
    blitScene.add(blitQuad);
    // engineering probe (unchanged): an opaque mesh at a fixed planetary coordinate inside the clouds
    const probeScene = new T.Scene(),
      probeCamera = new T.PerspectiveCamera(48, 1, 0.05, 300000),
      probeGroup = new T.Group();
    probeScene.add(probeGroup);
    const probeGeometries = [],
      probeMaterials = [];
    function part(g, color, x = 0, y = 0, z = 0) {
      const mat = new T.MeshBasicMaterial({ color, side: T.DoubleSide });
      const mesh = new T.Mesh(g, mat);
      mesh.position.set(x, y, z);
      probeGroup.add(mesh);
      probeGeometries.push(g);
      probeMaterials.push(mat);
      return mesh;
    }
    part(new T.CylinderGeometry(2.8, 2.8, 0.16, 8), 0x597b86);
    part(new T.CylinderGeometry(0.38, 0.75, 1.5, 8), 0xc2a57e, 0, 1.0, 0);
    part(new T.CylinderGeometry(0.78, 0.78, 0.16, 8), 0xbed1cb, 0, 1.85, 0);
    for (let i = 0; i < 6; i++) {
      const angle = (i * Math.PI) / 3,
        x = Math.cos(angle) * 2.1,
        z = Math.sin(angle) * 2.1;
      part(new T.CylinderGeometry(0.19, 0.27, 1.05, 6), i % 2 ? 0xc2a57e : 0x9dc1c1, x, 0.65, z);
    }
    const target = new T.WebGLRenderTarget(1, 1, {
      minFilter: T.NearestFilter,
      magFilter: T.NearestFilter,
      format: T.RGBAFormat,
      depthBuffer: true,
    });
    target.depthTexture = new T.DepthTexture(1, 1, T.UnsignedIntType);
    target.depthTexture.format = T.DepthFormat;
    uniforms.uProbeColor.value = target.texture;
    uniforms.uProbeDepth.value = target.depthTexture;
    const pixelSize = new T.Vector2(),
      anchorDir = new T.Vector3(
        Math.cos(0.24) * Math.cos(0.35),
        Math.sin(0.24),
        Math.cos(0.24) * Math.sin(0.35),
      );
    // simulation state
    const gridTex = new T.Data3DTexture(new Uint8Array(128 * 64 * 24 * 4).fill(0), 128, 64, 24);
    gridTex.format = T.RGBAFormat;
    gridTex.type = T.UnsignedByteType;
    gridTex.minFilter = gridTex.magFilter = T.LinearFilter;
    gridTex.wrapS = T.RepeatWrapping;
    gridTex.wrapT = gridTex.wrapR = T.ClampToEdgeWrapping;
    gridTex.generateMipmaps = false;
    gridTex.unpackAlignment = 1;
    gridTex.needsUpdate = true;
    const flowTex = new T.DataTexture(new Float32Array(1024 * 512 * 4), 1024, 512, T.RGBAFormat, T.FloatType),
      stormTex = map2D();
    flowTex.wrapS = T.RepeatWrapping;
    flowTex.wrapT = T.ClampToEdgeWrapping;
    flowTex.magFilter = flowTex.minFilter = T.LinearFilter;
    flowTex.generateMipmaps = false;
    flowTex.needsUpdate = true;
    uniforms.uGrid.value = gridTex;
    uniforms.uFlow.value = flowTex;
    uniforms.uStorms.value = stormTex;
    // ---- inspector debug layers: the worker sends the raw field (SI units), the view scales it to 0..1 for the colour scale
    const dbgTex = new T.DataTexture(new Float32Array(128 * 64 * 4), 128, 64, T.RGBAFormat, T.FloatType);
    dbgTex.wrapS = T.RepeatWrapping;
    dbgTex.wrapT = T.ClampToEdgeWrapping;
    dbgTex.magFilter = dbgTex.minFilter = T.LinearFilter;
    dbgTex.generateMipmaps = false;
    dbgTex.needsUpdate = true;
    uniforms.uDbg.value = dbgTex;
    const DBG = { layer: null, level: 0.5, hide: false, compare: false, A: null, last: null, info: null };
    const pct = (a, q) => {
      if (!a.length) return 0;
      const s = Float32Array.from(a).sort();
      return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))];
    };
    function dbgApply(f) {
      if (!f || f.layer !== DBG.layer) return;
      DBG.last = f;
      if (f.missing) {
        DBG.info = { layer: f.layer, missing: true };
        uniforms.uDbgMode.value = 0;
        return;
      }
      const M = f.W * f.H,
        d = dbgTex.image.data;
      let val = f.val,
        cmp = false;
      if (DBG.compare && DBG.A && DBG.A.layer === f.layer && DBG.A.k === f.k && !f.rgb) {
        val = new Float32Array(M);
        for (let c = 0; c < M; c++) val[c] = f.val[c] - DBG.A.val[c];
        cmp = true;
      }
      // condensate: cloud-free cells are transparent; a level without any condensate says so instead of showing an empty scale
      let any = false;
      if (f.log && !cmp)
        for (let c = 0; c < M; c++)
          if (val[c] > 1e-6) {
            any = true;
            break;
          }
      const tr = (v) => (f.log && !cmp ? Math.log1p(Math.max(0, v)) : v),
        ok = [];
      for (let c = 0; c < M; c++) if (val[c] === val[c]) ok.push(tr(val[c]));
      let lo, hi;
      if (cmp || f.sym) {
        const m = Math.max(1e-12, pct(ok.map(Math.abs), 0.99));
        lo = -m;
        hi = m;
      } else if (f.lo != null && !cmp) {
        lo = f.log ? tr(f.lo) : f.lo;
        hi = f.log ? tr(f.hi) : f.hi;
      } else {
        lo = pct(ok, 0.01);
        hi = pct(ok, 0.99);
        if (f.log) lo = Math.min(lo, 0);
      }
      if (!(hi - lo > 1e-12 * Math.max(1, Math.abs(hi)))) hi = lo + Math.max(1e-6, Math.abs(lo) * 1e-3);
      let vmax = 1e-9;
      if (f.u) for (let c = 0; c < M; c++) vmax = Math.max(vmax, Math.hypot(f.u[c], f.v[c]));
      for (let c = 0; c < M; c++) {
        const o = c * 4,
          v = val[c];
        if (f.rgb) {
          d[o] = f.rgb[c * 3];
          d[o + 1] = f.rgb[c * 3 + 1];
          d[o + 2] = f.rgb[c * 3 + 2];
          d[o + 3] = f.mode === 3 ? (f.val[c] > 0 ? 1 : 0) : 1;
        } else {
          d[o] = v === v ? (tr(v) - lo) / (hi - lo) : 0;
          d[o + 1] = f.u ? f.u[c] : 0;
          d[o + 2] = f.u ? f.v[c] : 0;
          d[o + 3] = v === v && !(f.log && !cmp && !(v > 0)) ? 1 : 0;
        }
      }
      dbgTex.needsUpdate = true;
      uniforms.uDbgMode.value = f.rgb ? 2 : 1;
      uniforms.uDbgCmap.value = cmp ? 3 : f.cmap;
      uniforms.uDbgArrow.value = f.u && !cmp ? 1 : 0;
      uniforms.uDbgVmax.value = vmax;
      const H = activePlanet ? activePlanet.profile.scaleHeightM : 1,
        lev = f.zKm != null && /^(wind|u|w|vort|c\d|rh\d)$/.test(f.layer);
      uniforms.uDbgH.value =
        f.sphereH != null
          ? f.sphereH
          : lev
            ? (f.zKm * 1000) / H
            : f.layer === 'ctop'
              ? isFinite(hi)
                ? ((f.log ? Math.expm1(hi) : hi) * 1000) / H
                : uniforms.uTopCloudH.value
              : uniforms.uTopCloudH.value;
      const inv = (v) => (f.log && !cmp ? Math.expm1(v) : v);
      DBG.info = {
        layer: f.layer,
        unit: cmp ? f.unit + ' · Differenz zu A' : f.unit,
        lo: +inv(lo).toPrecision(4),
        hi: +inv(hi).toPrecision(4),
        mid: +inv((lo + hi) / 2).toPrecision(4),
        log: !!f.log && !cmp,
        cmap: cmp ? 3 : f.cmap,
        mode: f.mode,
        compare: cmp,
        level: lev
          ? { k: f.k, zKm: +f.zKm.toFixed(1), pBar: +f.pBar.toPrecision(3), T: Math.round(f.T) }
          : null,
        empty: f.log && !cmp && !any,
      };
    }

    // ---- planetary magnetic field layers (PlanetMagnetism) on the gas planet overlay ----
    function magGasField(id, lvl) {
      const p = activePlanet && activePlanet.profile;
      if (!p || typeof PlanetMagnetism === 'undefined') return { layer: id, missing: true };
      const m = PlanetMagnetism.derive({
        seed: p.seed,
        kind: p.kind || 'gasGiant',
        radiusM: p.radiusM,
        massKg: p.massKg,
        rotationHours: p.rotationHours,
        coreRadiusFraction: p.coreRadiusFraction,
        temperature1BarK: p.temperature1BarK,
        bodyAgeMa: p.bodyAgeMa,
        orbitAU: p.orbitAU,
      });
      const W = 128,
        H = 64,
        N = W * H,
        val = new Float32Array(N),
        u = new Float32Array(N),
        v = new Float32Array(N),
        R = p.radiusM,
        alt = lvl * lvl * 2 * R,
        raw = new Array(N);
      let mx = 0;
      for (let j = 0; j < H; j++) {
        const lat = ((j + 0.5) / H - 0.5) * Math.PI;
        for (let i = 0; i < W; i++) {
          const lon = ((i + 0.5) / W - 0.5) * 2 * Math.PI,
            f = PlanetMagnetism.fieldAt(m, lat, lon, alt, window.__magEpochKyr || 0);
          raw[j * W + i] = f;
          if (f.total > mx) mx = f.total;
        }
      }
      const ang = id === 'magInc' || id === 'magDec',
        k = mx > 3e-6 || ang ? 1e6 : 1e9,
        unit = ang ? '°' : mx > 3e-6 ? 'µT' : 'nT';
      for (let c = 0; c < N; c++) {
        const f = raw[c];
        val[c] =
          id === 'magB'
            ? f.total * k
            : id === 'magBr'
              ? f.radial * k
              : id === 'magInc'
                ? (f.inclination * 180) / Math.PI
                : id === 'magDec'
                  ? (f.declination * 180) / Math.PI
                  : f.horizontal * k;
        if (id === 'magH') {
          u[c] = f.east * k;
          v[c] = f.north * k;
        }
      }
      const o = {
        layer: id,
        W,
        H,
        val,
        k: 'mag',
        mode: id === 'magH' ? 3 : 1,
        cmap: id === 'magBr' ? 1 : ang ? 3 : 0,
        unit,
        sym: id === 'magBr',
        sphereH: Math.max(0, alt) / (activePlanet.profile.scaleHeightM || 1),
      };
      if (ang) {
        o.lo = -90;
        o.hi = 90;
      }
      if (id === 'magH') {
        o.u = u;
        o.v = v;
      }
      return o;
    }
    function dbgRequest() {
      if (DBG.layer && /^mag/.test(DBG.layer)) {
        dbgApply(magGasField(DBG.layer, DBG.level));
        return;
      }
      if (worker) worker.postMessage({ cmd: 'debug', layer: DBG.layer, level: DBG.level });
    }
    function setToneMapped(on) {
      if (material.toneMapped !== on) {
        material.toneMapped = on;
        material.needsUpdate = true;
        blitMat.toneMapped = on;
        blitMat.needsUpdate = true;
      }
    }
    function setDebug(o) {
      o = o || {};
      let ask = false;
      if ('layer' in o) {
        DBG.layer = o.layer || null;
        DBG.info = null;
        ask = true;
        if (!DBG.layer) {
          uniforms.uDbgMode.value = 0;
          DBG.last = null;
        }
      }
      if ('level' in o) {
        DBG.level = Math.max(0, Math.min(1, +o.level || 0));
        ask = true;
      }
      if ('hideClouds' in o) DBG.hide = !!o.hideClouds;
      if (o.snapshotA && DBG.last && !DBG.last.missing && !DBG.last.rgb)
        DBG.A = { layer: DBG.last.layer, k: DBG.last.k, val: Float32Array.from(DBG.last.val), simT: simTime };
      if ('compare' in o) {
        DBG.compare = !!o.compare && !!DBG.A;
        if (DBG.last) dbgApply(DBG.last);
      }
      uniforms.uHide.value = DBG.hide ? 1 : 0;
      setToneMapped(!DBG.layer);
      if (ask) dbgRequest();
      return debugState();
    }
    function debugState() {
      const L = (summary && summary.debugLayers) || [];
      return {
        layer: DBG.layer,
        level: DBG.level,
        hideClouds: DBG.hide,
        compare: DBG.compare,
        hasA: !!DBG.A,
        aLayer: DBG.A && DBG.A.layer,
        aK: DBG.A && DBG.A.k,
        aSimHours: DBG.A ? +(DBG.A.simT / 3600).toFixed(1) : null,
        info: DBG.info,
        layers: L,
        names: Object.fromEntries(L.map((l) => [l.id, l.name])),
        species: summary ? summary.clouds.map((c) => c.name) : [],
      };
    }
    let lastFrameAt = performance.now(),
      dynRes = 1,
      activePlanet = null,
      activeVolume = null,
      worker = null,
      summary = null,
      simTime = 0,
      lastWall = performance.now(),
      timeScale = 1,
      lastSync = 0,
      ready = 0,
      lastError = null,
      lastRenderMs = 0,
      gridUpdates = 0,
      lastGridAt = 0;
    function startSim(p) {
      if (worker) {
        worker.terminate();
        worker = null;
      }
      summary = null;
      ready = 0;
      simTime = 0;
      gridUpdates = 0;
      try {
        const url = URL.createObjectURL(new Blob([workerSource()], { type: 'text/javascript' }));
        worker = new Worker(url);
        URL.revokeObjectURL(url);
        worker.onmessage = ({ data }) => {
          if (data.error) {
            lastError = data.error;
            console.error('GasPlanetSim 3:', data.error);
            return;
          }
          if (data.summary) summary = data.summary;
          if (data.grid) {
            gridTex.image.data.set(data.grid);
            gridTex.needsUpdate = true;
            ready = 1;
            gridUpdates++;
            lastGridAt = performance.now();
          }
          if (data.flow) {
            flowTex.image.data.set(data.flow);
            flowTex.needsUpdate = true;
          }
          if (data.storm) {
            stormTex.image.data.set(data.storm);
            stormTex.needsUpdate = true;
          }
          if (data.debug) dbgApply(data.debug);
        };
        worker.onerror = (e) => {
          lastError = String(e.message || e);
          console.error('GasPlanetSim 3 worker:', lastError);
        };
        const prof = {};
        for (const k of Object.keys(p)) if (typeof p[k] !== 'object' || k === 'palette') prof[k] = p[k];
        worker.postMessage({ cmd: 'init', profile: prof });
        if (DBG.layer) dbgRequest();
      } catch (e) {
        lastError = String((e && e.message) || e);
        console.error('GasPlanetSim 3: no worker', e);
      }
    }
    function render(
      renderer,
      {
        planet,
        latitudeRad,
        longitudeRad,
        altitudeM,
        tiltRad,
        headingRad,
        sunAngle,
        aspect,
        fovDeg = 48,
        detail = 'balanced',
        probe = false,
        timeScale: ts,
      },
    ) {
      const p = planet.profile,
        atm = planet.atmosphere,
        cl = Math.cos(latitudeRad),
        sl = Math.sin(latitudeRad),
        co = Math.cos(longitudeRad),
        so = Math.sin(longitudeRad),
        began = performance.now();
      if (activePlanet !== planet) {
        if (activeVolume) activeVolume.dispose();
        activeVolume = volumeTexture(p.seed);
        uniforms.uVolumeAtlas.value = activeVolume;
        activePlanet = planet;
        DBG.A = null;
        DBG.compare = false;
        startSim(p);
      }
      // simulation clock (seconds); the worker follows it
      const now = performance.now(),
        dtw = Math.min(0.25, (now - lastWall) / 1000);
      lastWall = now;
      if (Number.isFinite(ts)) timeScale = Math.max(0, ts);
      simTime += dtw * timeScale;
      if (worker && now - lastSync > 100) {
        worker.postMessage({ cmd: 'time', t: simTime });
        lastSync = now;
      }
      const P = Math.max(6 * 3600, 4 * timeScale),
        t1 = simTime % P,
        t2 = (simTime + P / 2) % P;
      uniforms.uFast.value = timeScale > 600 ? 1 : 0;
      uniforms.uT1.value = t1;
      uniforms.uT2.value = t2;
      uniforms.uW1.value = 1 - Math.abs((2 * t1) / P - 1);
      const dir = new T.Vector3(cl * co, sl, cl * so),
        north = new T.Vector3(-sl * co, cl, -sl * so),
        east = new T.Vector3(-so, 0, co);
      const travel = north
        .multiplyScalar(Math.cos(headingRad))
        .add(east.multiplyScalar(Math.sin(headingRad)));
      const forward = dir
        .clone()
        .multiplyScalar(-Math.cos(tiltRad))
        .addScaledVector(travel, Math.sin(tiltRad))
        .normalize();
      const up = dir
        .clone()
        .multiplyScalar(Math.sin(tiltRad))
        .addScaledVector(travel, Math.cos(tiltRad))
        .normalize();
      const right = new T.Vector3().crossVectors(forward, up).normalize();
      window.__gasU = uniforms;
      uniforms.uCamDir.value.copy(dir);
      uniforms.uForward.value.copy(forward);
      uniforms.uRight.value.copy(right);
      uniforms.uUp.value.copy(up);
      uniforms.uSun.value.set(Math.cos(sunAngle), 0.32, Math.sin(sunAngle)).normalize();
      const H = p.scaleHeightM;
      uniforms.uRadiusKm.value = p.radiusM / 1000;
      uniforms.uAltitudeKm.value = altitudeM / 1000;
      uniforms.uScaleKm.value = H / 1000;
      uniforms.uRadiusM.value = p.radiusM;
      if (atm) {
        uniforms.uZBot.value = atm.shell.zBot / H;
        uniforms.uZTop.value = atm.shell.zTop / H;
        uniforms.uTropo.value = atm.shell.tropopauseM / H;
        uniforms.uUmax.value = Math.max(1, Math.abs(atm.jets.U) * 1.3);
        const k = atm.visible.map((c) => 6 * c.opt);
        uniforms.uSpecK.value.set(k[0] || 0, k[1] || 0, k[2] || 0);
        // the top cloud layer sits at its physical height: base from the saturation curve, deck about one scale height thick
        const c0 = atm.visible[0];
        uniforms.uTopCloudH.value = c0 ? c0.baseM / H + 0.8 : 0;
        uniforms.uCloudTop0.value = c0 ? c0.baseM / H + 0.3 : -0.6;
      }
      uniforms.uAspect.value = aspect;
      uniforms.uTanHalf.value = Math.tan((fovDeg * Math.PI) / 360);
      const colors = p.palette;
      for (const [uniform, index] of [
        ['uBase', 0],
        ['uBelt', 1],
        ['uZone', 2],
        ['uMist', 3],
        ['uHighCloud', 4],
        ['uOchre', 5],
        ['uStormColour', 6],
        ['uCool', 7],
      ])
        uniforms[uniform].value.set(...colors[index]);
      uniforms.uFamily.value = [
        'jupiter',
        'saturn',
        'uranus',
        'neptune',
        'warmNeptune',
        'hotJupiter',
      ].indexOf(p.type);
      uniforms.uIce.value = p.kind === 'iceGiant' ? 1 : 0;
      uniforms.uHot.value = p.temperature1BarK > 900 ? 1 : 0;
      uniforms.uSeed.value = (p.seed % 100000) * 0.00013;
      uniforms.uOpacity.value = p.cloudOpacity;
      uniforms.uHaze.value = p.haze;
      uniforms.uStorm.value = p.storminess;
      uniforms.uBandStrength.value = Math.max(
        0.08,
        Math.min(0.82, 0.25 + 0.82 * p.storminess - 0.3 * p.haze),
      );
      uniforms.uReady.value = ready;
      const q =
        detail === 'eco'
          ? { steps: 96, res: 0.6, target: 33 }
          : detail === 'high'
            ? { steps: 256, res: 1, target: 22 }
            : { steps: 160, res: 1, target: 25 };
      uniforms.uSteps.value = q.steps;
      {
        const fdt = now - lastFrameAt;
        lastFrameAt = now;
        if (fdt > 0 && fdt < 1000) {
          if (fdt > q.target * 1.25) dynRes = Math.max(0.3, dynRes * 0.9);
          else if (fdt < q.target * 0.8) dynRes = Math.min(1, dynRes * 1.04);
        }
      }
      q.res = Math.min(q.res, q.res * dynRes);
      uniforms.uProbeEnabled.value = probe ? 1 : 0;
      renderer.getDrawingBufferSize(pixelSize);
      uniforms.uPixAngle.value = (2 * Math.tan((fovDeg * Math.PI) / 360)) / Math.max(1, pixelSize.y * q.res);
      if (probe) {
        if (target.width !== pixelSize.x || target.height !== pixelSize.y)
          target.setSize(pixelSize.x, pixelSize.y);
        probeCamera.fov = fovDeg;
        probeCamera.aspect = aspect;
        probeCamera.far = Math.max(1000, (p.radiusM / 1000) * 3);
        probeCamera.updateProjectionMatrix();
        probeCamera.position.set(0, 0, 0);
        probeCamera.up.copy(up);
        probeCamera.lookAt(forward);
        probeCamera.updateMatrixWorld();
        probeGroup.position
          .copy(anchorDir)
          .multiplyScalar(p.radiusM / 1000 + (2 * p.scaleHeightM) / 1000)
          .sub(dir.clone().multiplyScalar(p.radiusM / 1000 + altitudeM / 1000));
        probeGroup.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), anchorDir);
        uniforms.uProbeFar.value = probeCamera.far;
        const clearColor = renderer.getClearColor(new T.Color()).clone(),
          clearAlpha = renderer.getClearAlpha();
        renderer.setRenderTarget(target);
        renderer.setClearColor(0x000000, 0);
        renderer.clear();
        renderer.render(probeScene, probeCamera);
        renderer.setRenderTarget(null);
        renderer.setClearColor(clearColor, clearAlpha);
      }
      if (q.res < 0.999) {
        const w = Math.max(1, Math.round(pixelSize.x * q.res)),
          h = Math.max(1, Math.round(pixelSize.y * q.res));
        if (lowTarget.width !== w || lowTarget.height !== h) lowTarget.setSize(w, h);
        // tone mapping and colour space belong to the final pass only
        const old = renderer.getRenderTarget();
        renderer.setRenderTarget(lowTarget);
        renderer.render(scene, camera);
        renderer.setRenderTarget(old);
        renderer.render(blitScene, camera);
      } else renderer.render(scene, camera);
      lastRenderMs = performance.now() - began;
    }
    function command(cmd, v) {
      if (cmd === 'advance') {
        simTime += Math.max(0, +v || 0);
        if (worker) worker.postMessage({ cmd: 'time', t: simTime });
      } else if (cmd === 'reset' && activePlanet) {
        startSim(activePlanet.profile);
      }
    }
    function timeState() {
      const rot = (activePlanet ? activePlanet.profile.rotationHours : 10) * 3600;
      return {
        state: ready ? (summary && summary.spinUp > 0 ? 'spinup' : 'live') : 'none',
        simTimeS: simTime,
        scale: timeScale,
        paused: timeScale === 0,
        dtS: summary ? summary.dtS : null,
        solarDayS: rot,
        locked: false,
        sunLon: (-2 * Math.PI * simTime) / rot,
        levels: 24,
        chunk: null,
      };
    }
    function safeRender(renderer, o) {
      try {
        render(renderer, o);
      } catch (e) {
        lastError = String((e && e.stack) || e);
        throw e;
      }
    }
    const api = Object.freeze({
      render: safeRender,
      command,
      timeState,
      summary: () => summary,
      setDebug,
      debugState,
      stats: () => ({
        version: 'GasPlanetSim 3',
        weatherBuildMs: summary ? summary.stepMs : 0,
        weatherPixels: 1024 * 512,
        volumeVoxels: 128 * 64 * 24,
        gridUpdates,
        lastGridAgeS: lastGridAt ? (performance.now() - lastGridAt) / 1000 : null,
        renderMs: lastRenderMs,
        dynamicResolution: dynRes,
        error: lastError,
      }),
      dispose: () => {
        if (worker) worker.terminate();
        if (activeVolume) activeVolume.dispose();
        gridTex.dispose();
        flowTex.dispose();
        dbgTex.dispose();
        stormTex.dispose();
        target.dispose();
        lowTarget.dispose();
        probeGeometries.forEach((g) => g.dispose());
        probeMaterials.forEach((m) => m.dispose());
        geometry.dispose();
        material.dispose();
        blitMat.dispose();
      },
    });
    root.__gasView3 = api;
    return api;
  }
  root.GasPlanetSim1View = Object.freeze({ createView });
})(typeof globalThis !== 'undefined' ? globalThis : this);
