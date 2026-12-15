// Shape erosion and scattering adapted from Meteoros, cloudRayMarch.comp,
  // commit 63d1e22a05ea9cc01d95a8d32a0bd48e90eb2368 (MIT, see Meteoros-LICENSE.txt).
  uniform int uCloudStyle;
  bool meteorosShape(){return uCloudStyle==1||uCloudStyle==2;}
  bool meteorosLight(){return uCloudStyle==1||uCloudStyle==3;}
  float meteorosPhase(float mu,float anisotropy){
    return max(hg(mu,anisotropy),.42*hg(mu,.91));
  }
  float meteorosTransmittance(float tau,float mu){
    return mix(exp(-tau),max(exp(-tau),.7*exp(-tau*.25)),.5-.5*mu);
  }
  float meteorosErosion(float density,vec3 detail,float height){
    float fbm=dot(detail,vec3(.625,.25,.125));
    float threshold=.36*mix(fbm,1.-fbm,clamp(height*2.,0.,1.));
    return clamp((density-threshold)/(1.-threshold),0.,1.);
  }

  uniform highp sampler3D uMass0,uMass1,uFlow0,uFlow1;
  uniform highp sampler2D uColumn0,uColumn1,uTerr;
  uniform vec4 uModel,uCond,uBodyClock,uBankClock;
  uniform float uWindInv,uUseTerr;

  // The first and last texture rows are single geographical pole values.
  vec2 cloudUV(vec2 uv){
    float h=uWSize.y, y=uv.y*h;
    return vec2(uv.x,(1.0+y+min(0.0,y-.5)+max(0.0,y-h+.5))/(h+2.0));
  }
  vec4 atlas(vec3 point,float period){
    return textureLod(uVolume,point/period,0.0);
  }
  vec3 parcelOffset(float epoch){
    return fract(epoch*vec3(.381966,.754878,.56984)+uSeed)*513.0;
  }
  // CDF of a weighted sum of two independent uniform ranks. This avoids
  // collapsing patchy cover into a sheet halfway between generations.
  vec4 blendRanks(vec4 a,vec4 b,float weight){
    if(weight<=0.0)return a;
    if(weight>=1.0)return b;
    vec4 v=mix(a,b,weight);
    float lo=min(weight,1.0-weight),hi=1.0-lo;
    if(lo<.001)return v;
    vec4 tail=min(v,1.0-v);
    vec4 lower=mix(tail*tail/(2.0*hi*lo),(tail-.5*lo)/hi,step(lo,tail));
    return mix(lower,1.0-lower,step(.5,v));
  }
  struct Parcel {vec3 older;vec3 younger;float weight;};
  Parcel parcels(vec3 position,vec3 velocity,vec4 clock){
    Parcel pair;
    pair.older=position-velocity*(clock.z+clock.w)+parcelOffset(mod(clock.x+4095.0,4096.0));
    pair.younger=position-velocity*clock.z+parcelOffset(clock.x);
    pair.weight=smoothstep(0.0,1.0,clock.y);
    return pair;
  }
  vec4 ranks(Parcel pair,vec3 warp,float period){
    return blendRanks(atlas(pair.older+warp,period),atlas(pair.younger+warp,period),pair.weight);
  }
  // Symmetric edge integration preserves the supplied area fraction for
  // uniform ranks, including sparse cover and overcast columns.
  float occupancy(float rank,float cover,float softness){
    if(cover<=0.0)return 0.0;
    if(cover>=1.0)return 1.0;
    float edge=max(.00001,min(softness,.99*min(cover,1.0-cover)));
    return smoothstep(1.0-cover-edge,1.0-cover+edge,rank);
  }
  float pixelCone=0.0;
  struct Cloud {float beta;float ice;float height;float depth;};
  Cloud sampleCloud(vec3 p){
    Cloud cloud=Cloud(0.0,0.0,0.0,0.0);
#ifdef CLOUD_LAB
    if(labFixture>.5){
      vec3 q=p-labCenter;
      vec3 d=vec3(dot(q,labUp)/1.6,dot(q,labEast)/8.,dot(q,cross(labEast,labUp))/2.);
      return Cloud(90.*(1.-smoothstep(.75,1.,length(d))),0.,.5,3.);
    }
#endif
    float altitude=length(p)-uRadius;
    if(altitude<uShell.x||altitude>uShell.y)return cloud;
    vec3 up=normalize(p);
    vec2 raw=wuv(up),uv=cloudUV(raw);
    vec4 col=mix(textureLod(uColumn0,uv,0.0),textureLod(uColumn1,uv,0.0),uBlend);
    float z=altitude-col.r;
    if(uUseTerr>.5){
      float dh=clamp(textureLod(uTerr,raw,0.0).r-col.r,-1.5,1.5);
      float cap=smoothstep(0.0,1.0,min(raw.y,1.0-raw.y)*uWSize.y);
      z-=dh*exp(-max(z,0.0)/2.5)*cap;
    }
    if(z< -2.25||z>uModel.x+2.25)return cloud;
    vec3 tc=vec3(uv,pow(clamp(z/uModel.x,0.0,1.0),1.0/uModel.y));
    vec4 flow=mix(textureLod(uFlow0,tc,0.0),textureLod(uFlow1,tc,0.0),uBlend);
    float span=max(.16,(flow.a-flow.b)*uModel.x);
    float h=z-flow.b*uModel.x;
    vec3 east=vec3(-up.z,0.0,up.x)/max(.00001,length(up.xz));
    vec2 wind=(flow.xy*255.0-128.0)*uWindInv;
    vec3 velocity=east*wind.x+cross(east,up)*wind.y;
    vec3 surface=up*uRadius+uSeed*83.0;
    // The lower troposphere transports the footprint of the whole column.
    // Differential wind tilts it over a local overturn time, not a parcel epoch.
    vec3 ref=vec3(uv,pow(clamp(.15*uCond.z/uModel.x,.001,.95),1.0/uModel.y));
    vec2 drift=(mix(textureLod(uFlow0,ref,0.0).xy,textureLod(uFlow1,ref,0.0).xy,uBlend)*255.0-128.0)*uWindInv;
    vec3 carrier=east*drift.x+cross(east,up)*drift.y;
    float footprint=pixelCone*distance(p,uCamera);
    float bankResolved=1.0-smoothstep(4.0,45.0,footprint);
    float bodyResolved=1.0-smoothstep(.5,8.0,footprint);
    Parcel banks=parcels(surface,carrier,uBankClock);
    // Independent synoptic and local scales in km. Fixed spatial periods
    // prevent local thickness or wind changes from sliding entire noise tiles.
    vec4 bank=ranks(banks,up*(z*.35),311.0);
    float lift=uCloudStyle==4?0.:(bank.r-.5)*min(1.6,span*.45)*bankResolved;
    float base=flow.b*uModel.x;
    vec3 warp=(bank.gba-.5)*8.0;
    // Diagnose the cell at one level inside its weather layer. A common
    // reference wind and a horizontal footprint keep the crown attached
    // to its base even when the upper-level wind shears.
    vec3 middle=vec3(uv,pow(clamp((base+.45*span)/uModel.x,0.0,1.0),1.0/uModel.y));
    float conv=mix(textureLod(uMass0,middle,0.0).a,textureLod(uMass1,middle,0.0).a,uBlend);
    float activity=clamp(conv+.23*col.b+.32*col.a,0.0,1.0);
    float localH=h-lift,relief=0.0;
    if(uCloudStyle!=4 && activity>.001 && flow.a>flow.b){
      Parcel roots=parcels(surface,carrier,uBodyClock);
      float core=ranks(roots,warp+up*.2*base,29.0).b;
      relief=(2.0*core-1.0)*min(span*.65,1.45)*activity*bodyResolved;
    }
    float localDepth=span+relief;
    float within=clamp(localH/localDepth,0.0,1.0);
    // Inverse vertical deformation. The derivative redistributes the same
    // column mass over the locally taller or shorter plume.
    z-=lift+relief*smoothstep(0.0,1.0,within);
    if(z<0.0||z>=uModel.x)return cloud;
    tc.z=pow(z/uModel.x,1.0/uModel.y);
    vec4 wet=mix(textureLod(uMass0,tc,0.0),textureLod(uMass1,tc,0.0),uBlend);
    float liquid=wet.r*uModel.z*uCond.x*col.g, ice=wet.g*uModel.w*uCond.y;
    float extinction=liquid+ice;
    float mass=extinction*(1.0-relief/localDepth*6.0*within*(1.0-within));
    if(mass<=.00001)return cloud;
    float cover=clamp(wet.b,.001,1.0);
    cloud.height=within;cloud.depth=localDepth;cloud.ice=ice/extinction;
    if(uCloudStyle==4){cloud.beta=.055*mass;return cloud;}
    float plume=clamp(wet.a,0.0,1.0);
    float bankCover=mix(sqrt(cover),1.0,.16);
    float localCover=cover/bankCover;
    float bankMask=mix(bankCover,occupancy(bank.r,bankCover,.085),bankResolved);
    if(bankMask<=0.0)return cloud;
    Parcel bodies=parcels(surface-(velocity-carrier)*(.09*clamp(h,-2.0,5.0)),carrier,uBodyClock);
    float curl=cloud.height*cloud.height;
    float cumulus=clamp(plume+.6*col.b+.4*col.a,0.0,1.0);
    float cirrus=cloud.ice*(1.0-plume)*smoothstep(.18,.57,z/max(uCond.z,.1));
    float deck=.5,lobe=.5;
    if((1.0-cirrus)*(1.0-cumulus)>.0001)
      deck=ranks(bodies,warp+up*z*.85,72.0).r;
    if((1.0-cirrus)*cumulus>.0001){
      vec3 summit=up*(localH*(.94+.72*curl))-velocity*.014*localH;
      lobe=ranks(bodies,warp+summit,29.0).b;
      // Open-cell convection puts condensate around the cell perimeter.
      // Rotate between core and rim with an independent rank; a direct
      // interpolation of a rank and its inverse becomes constant at 50%.
      float open=clamp(col.a,0.0,1.0);
      if(open>0.0){
        float bridge=ranks(bodies,warp+summit+vec3(12.1,3.2,7.8),29.0).b;
        lobe=open<.5?blendRanks(vec4(lobe),vec4(bridge),open*2.0).r
                     :blendRanks(vec4(bridge),vec4(1.0-lobe),open*2.0-1.0).r;
      }
    }
    float rank=blendRanks(vec4(deck),vec4(lobe),cumulus).r;
    if(cirrus>.0001){
      vec3 shear=velocity*(.21*h);
      vec3 axis=velocity/max(4.0,length(velocity));
      vec3 w=warp+up*z*2.0-shear;
      float filament=ranks(bodies,w,53.0).a;
      float streak=ranks(bodies,w-axis*4.0,53.0).a;
      float iceRank=blendRanks(vec4(filament),vec4(streak),.26).r;
      rank=blendRanks(vec4(rank),vec4(iceRank),cirrus).r;
    }
    float densityMask=occupancy(rank,localCover,.11);
    float interior=clamp((rank+localCover-1.0)/localCover,0.0,1.0);
    float profileWeight=mix(.52,1.48,interior);
    vec4 detail=ranks(bodies,warp+up*z*.63,3.7);
    float textureWeight=mix(.90,1.10,detail.g);
    if(meteorosShape()){
      // Build the silhouette from connected billows. The short-scale grain
      // only erodes their fringe and fades before the pixel can alias it.
      float resolvedBillow=1.0-smoothstep(.35,2.4,footprint);
      float resolvedGrain=1.0-smoothstep(.08,.65,footprint);
      vec3 billowWarp=warp+up*(localH*.76)-velocity*(.025*localH);
      float billow=ranks(bodies,billowWarp,13.4).r;
      float edge=4.0*densityMask*(1.0-densityMask);
      float offset=(billow-.5)*.24*resolvedBillow*edge;
      float rim=occupancy(rank+offset,localCover,.14);
      float carved=meteorosErosion(rim,detail.gba,cloud.height);
      densityMask=mix(rim,carved,.32*resolvedGrain*edge);
      textureWeight=1.0;
    }
    float localBeta=mass/cover*densityMask*profileWeight*textureWeight;
    // Unresolved patches share a pixel. Average transmitted light over the
    // cloudy and clear fractions across one representative vertical chord.
    float path=max(.15,span);
    float absorbed=1.0-exp(-mass/cover*path);
    float area=bankMask*localCover;
    if(bankResolved<1.0){
      // Organise subpixel cover into broad banks carried by the same wind.
      // Their width (hundreds of km) remains visible when individual cells vanish.
      vec3 bend=(ranks(banks,vec3(0.0),2400.0).rgb-.5)*125.0;
      float broad=ranks(banks,bend,1380.0).r;
      float contrast=(broad*2.0-1.0)*(1.0-bankResolved)
                     *(1.0-smoothstep(70.0,230.0,footprint));
      area+=contrast*min(area,1.0-area)*.88;
    }
    float coarseBeta=-log(max(.00001,1.0-area*absorbed))/path;
    coarseBeta=mix(coarseBeta,mass,smoothstep(.995,1.0,area));
    cloud.beta=mix(coarseBeta,bankMask*localBeta,bodyResolved);
    return cloud;
  }

  vec3 cloudLight(vec3 p,Cloud cloud,float mu){
#ifdef CLOUD_LAB
    if(labOpacity>.5)return vec3(1.);
#endif
    float visibility=sunVis(p);
    float ds=clamp(cloud.depth*.07,.06,.6),start=0.0,tau=0.0;
    // The direct beam is almost gone at optical depth 14, but ambient and
    // multiple scattering still depend on the rest of the solar path.
    // Keep the same integration extent across adjacent density values.
    for(int i=0;i<5;i++){
      if(float(i)>=uLightSteps||visibility<.001)break;
      float t=start+.5*ds;
      tau+=sampleCloud(p+uSun*t).beta*ds;
      start+=ds;ds*=2.7;
    }
    vec3 beam=uSunEv*uStar*atmTrans(p)*visibility;
    float forward=mix(.76,.83,cloud.ice);
    if(meteorosLight()){
      float phase=meteorosPhase(mu,forward);
      float direct=phase*meteorosTransmittance(tau,mu);
      float fill=.70*hg(mu,.28)*exp(-.10*tau)+.085*exp(-.025*tau);
      float ambient=mix(.26,.82,cloud.height)*exp(-.030*tau);
      return mix(uColLow,uColHigh,cloud.ice)*(beam*(direct+fill)+skyIrr(p)*ambient);
    }
    float single=(.85*hg(mu,forward)+.15*hg(mu,-.22))*exp(-tau);
    float multiple=.55*hg(mu,.35)*exp(-.32*tau)+.26*hg(mu,.12)*exp(-.11*tau);
    float ambient=mix(.20,.74,cloud.height)*exp(-.045*tau);
    vec3 skylight=skyIrr(p)*ambient+beam*(.035+.035*cloud.height)*exp(-.075*tau);
    return mix(uColLow,uColHigh,cloud.ice)*(beam*(single+multiple)+skylight);
  }
  void cloudSeg(vec3 rd,float a,float b,float mu,float phR,float phM,inout vec3 tr,inout vec3 li){
    b=min(b,rayLimit);if(b<=a)return;
    // Signed chord coordinate measured from the point nearest the planet's
    // centre. Moving along a ray leaves its interior sample lattice in place.
    vec3 normal=cross(uCamera,rd),closest=cross(rd,normal);
    float impact=length(normal),outer=uRadius+uShell.y,inner=uRadius+uShell.x;
    float outerArm=sqrt(max(0.0,(outer-impact)*(outer+impact)));
    float innerArm=sqrt(max(0.0,(inner-impact)*(inner+impact)));
    float sideLength=impact<inner?(outer-inner)*(outer+inner)/(outerArm+innerArm):outerArm;
    float coarse=max(.06,sideLength/uCloudSteps);
    float origin=dot(uCamera,rd);
    // At tangency the shell entry is far away and poorly conditioned.
    // Use the closest point there, and the inner boundary on each crossing.
    float startArm=(origin+.5*(a+b)>0.0?1.0:-1.0)*innerArm;
    vec3 entry=closest+rd*startArm;
    // Work in kilometres from this local origin so grid rounding also works
    // for sub-kilometre cells on a planet thousands of kilometres across.
    float first=(origin+a)-startArm,last=first+(b-a),at=first;
    // Carry the previous boundary sample. Both ends of each interval
    // contribute to the optical integral with one new evaluation per step.
    Cloud priorCloud=Cloud(0.,0.,0.,0.);
    vec3 priorE=vec3(0.0),priorS=vec3(0.0);
    float trialLimit=1.e9;
#ifdef CLOUD_REFINED
    bool refine=true;
#else
    bool refine=meteorosLight();
#endif
    for(int i=0;i<=384;i++){
      if(at>=last||max(tr.r,max(tr.g,tr.b))<.004)break;
      // A grazing ray can stay in air for hundreds of kilometres. Its shell
      // chord is a poor measure of the size of a nearby cloud along the ray.
      float travelled=at-first;
      float footprint=pixelCone*max(0.0,a+travelled);
      float detailStep=.12+.016*travelled+max(0.0,footprint-.1)*.4;
      float stride=min(coarse,detailStep)*uCloudStepScale;
      // Reserve the last quarter of the budget for the remaining distance.
      // This also covers unusually large planetary atmospheres.
      if(i>288)stride=max(stride,(last-at)/float(385-i));
      if(refine && i<=288)stride=min(stride,trialLimit);
      float end=i==0?first:(i==384?last:min(last,at+stride));
      vec3 p=entry+rd*end,e,s;
      Cloud cloud=sampleCloud(p);
      float ds=end-at;
      if(refine && i>0 && i<288 && ds>.026 && abs(cloud.beta-priorCloud.beta)*ds>.055){
        trialLimit=.5*ds;
        continue;
      }
      trialLimit=i==0?1.e9:max(.032,2.*ds);
      airProps(p,phR,phM,e,s);
      vec3 lightPoint=p;
      Cloud material=cloud;
      if(refine && i>0){
        float beta=.5*(priorCloud.beta+cloud.beta);
        float tau=beta*ds;
        float fraction=tau<.001?.5:-log(.5+.5*exp(-tau))/tau;
        float wanted=fraction*beta;
        float root=sqrt(max(0.,priorCloud.beta*priorCloud.beta+2.*(cloud.beta-priorCloud.beta)*wanted));
        float f=tau<.00001?.5:clamp(2.*wanted/max(.0000001,priorCloud.beta+root),0.,1.);
        material=Cloud(beta,mix(priorCloud.ice,cloud.ice,f),mix(priorCloud.height,cloud.height,f),max(.16,mix(priorCloud.depth,cloud.depth,f)));
        lightPoint=p-rd*((1.-f)*ds);
      }
      vec3 scattered=material.beta>.00001 && (!refine||i>0)?material.beta*cloudLight(lightPoint,material,mu):vec3(0.);
      if(refine){
        if(i>0)stepMedium(.5*(priorE+e)+vec3(material.beta),.5*(priorS+s)+scattered,ds,tr,li);
      }else{
        s+=scattered;e+=vec3(cloud.beta);
        if(i>0){
          stepMedium(mix(priorE,e,.25),mix(priorS,s,.25),.5*ds,tr,li);
          stepMedium(mix(priorE,e,.75),mix(priorS,s,.75),.5*ds,tr,li);
        }
      }
      priorCloud=cloud;
      priorE=e;priorS=s;at=end;
    }
  }
  float groundShadow(vec3 p){
    if(uCloudOn<.5||sunVis(p)<.01)return 1.0;
    vec2 top=sphere(p,uSun,uRadius+uShell.y);
    if(top.y<=0.0)return 1.0;
    vec2 base=sphere(p,uSun,uRadius+uShell.x);
    float from=(length(p)<uRadius+uShell.x&&base.y>0.0)?base.y:0.0;
    float ds=max(0.0,top.y-from)/8.0,tau=0.0;
    for(int i=0;i<8;i++){
      tau+=sampleCloud(p+uSun*(from+(float(i)+.5)*ds)).beta*ds;
      if(tau>7.0)break;
    }
    return mix(.14,1.0,exp(-tau));
  }