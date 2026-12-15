// Integrate a field-aligned 3-D plasma density, clipped against the photosphere.
// The coordinate transform follows spherical feet and the evolving magnetic
// expansion. There are no camera-facing sheets or luminous line primitives.
vec2 plasmaLateral(vec3 p,float front,vec3 axis,vec3 across,float size){
 return vec2(dot(p,axis),dot(p,across))/(front*size);
}
vec4 samplePlasmaAtlas(int region,vec3 uv){
 vec3 p=(uv*127.0+.5)/128.0;
 // WebGL requires constant sampler indices. Separate textures also keep
 // uploads local to the one region that changed.
 switch(region){
  case 0:return texture(uPlasmaVolume[0],p);
  case 1:return texture(uPlasmaVolume[1],p);
  case 2:return texture(uPlasmaVolume[2],p);
  case 3:return texture(uPlasmaVolume[3],p);
  case 4:return texture(uPlasmaVolume[4],p);
  case 5:return texture(uPlasmaVolume[5],p);
  case 6:return texture(uPlasmaVolume[6],p);
  default:return texture(uPlasmaVolume[7],p);
 }
}
vec3 integrateEjecta(int region,vec3 origin,vec3 ray,float endT){
 vec4 e=uEjecta[region];
 if(e.z<.000025)return vec3(0.0);
 vec3 radial=uEjectaCenter[region].xyz;
 vec4 orientation=uEjectaAxis[region];
 vec3 across=normalize(cross(radial,orientation.xyz));
 vec3 axis=cross(across,radial);
 vec3 center=radial*(1.0+e.x),relative=origin-center;
 vec2 shape=uEjectaShape[region];
 vec3 scale=e.y*vec3(shape.x,1.0,1.0);
 vec3 local=vec3(dot(relative,axis),dot(relative,across),dot(relative,radial))/scale;
 vec3 direction=vec3(dot(ray,axis),dot(ray,across),dot(ray,radial))/scale;
 vec3 envelope=vec3(1.42,1.12,1.48);
 vec3 ro=local/envelope,rd=direction/envelope;
 float a=dot(rd,rd),b=dot(ro,rd),disc=b*b-a*(dot(ro,ro)-1.0);
 if(disc<=0.0)return vec3(0.0);
 float enter=max(0.0,(-b-sqrt(disc))/a),leave=min(endT,(-b+sqrt(disc))/a);
 if(leave<=enter)return vec3(0.0);
 float ds=(leave-enter)/64.0,column=0.0,knots=0.0;
 float phase=orientation.w*.133,flow=e.w/4200.0;
 for(int k=0;k<64;k++){
  vec3 q=local+direction*(enter+(float(k)+.5)*ds);
  float edge=1.0-smoothstep(.66,1.0,length(q/envelope));
  float acrossFold=q.y-shape.y*q.x*.52-.16*sin(3.0*q.x+phase);
  vec3 coarse=texture(uNoise,vec3(q.x*.23,acrossFold*.76,q.z*.63-flow*.13)+vec3(phase,.37,.63)).rgb;
  float sag=.64*q.x*q.x+.28*acrossFold*acrossFold;
  float front=q.z+sag-.51-shape.y*q.x+(coarse.r-.5)*.38;
  // The two folds wrap a low-density interior. Their density varies both
  // along the expanding front and through its thickness.
  float roll=front+.29+.16*sin(4.4*acrossFold+2.0*q.x+phase);
  float crest=exp(-38.0*front*front);
  float inner=exp(-57.0*roll*roll)*smoothstep(.33,.68,coarse.g);
  vec3 fibres=texture(uNoise,vec3(q.x*.39+flow*.16,acrossFold*2.3,q.z*1.62)+vec3(.12,phase,.43)).rgb;
  float voids=smoothstep(.25,.67,coarse.b*.67+fibres.r*.33);
  float strands=.13+.87*smoothstep(.24,.72,fibres.r*.63+fibres.g*.37);
  float curtain=exp(-1.8*acrossFold*acrossFold);
  float trail=front+.58+.25*q.x;
  float tail=exp(-16.0*trail*trail-9.0*pow(acrossFold+.24*q.x,2.0))*smoothstep(.47,.77,coarse.r);
  float density=edge*voids*strands*(curtain*(2.8*crest+1.5*inner)+.95*tail);
  column+=density*ds/e.y;
  knots+=density*smoothstep(.48,.78,fibres.b)*ds/e.y;
 }
 float radiance=1.0-exp(-column*e.z*5.0);
 float condensation=1.0-exp(-knots*e.z*4.0);
 return vec3(.28*radiance,.028*radiance+.045*condensation,.10*radiance);
}
vec4 integratePlasmaVolume(vec3 ray,float endT){
 vec3 origin=rotY(uCam,-uRot),rd=rotY(ray,-uRot);
 float cool=0.0,hot=0.0,loops=0.0;
 for(int i=0;i<8;i++){
  vec3 released=integrateEjecta(i,origin,rd,endT);
  cool+=released.x;hot+=released.y;loops+=released.z;
  vec4 th=uThermal[i],shape=uVolumeShape[i];
  if(i>=uRopeN||th.y<.0001||shape.x<=0.0)continue;
  vec3 C=uRope[i].xyz,T=normalize(uRopeA[i].xyz),N=normalize(cross(C,T));
  float stretch=max(.012,shape.y),size=shape.x;
  float top=max(0.0,uVolumeMin[i].z+uVolumeSpan[i].z)*size*stretch;
  float lateral=size*length(max(abs(uVolumeMin[i].xy),abs(uVolumeMin[i].xy+uVolumeSpan[i].xy)));
  float bound=sqrt(lateral*lateral+top*top*.25)+size*.15;
  vec3 center=C*(1.0+top*.5),oc=origin-center;float b=dot(oc,rd),disc=b*b-dot(oc,oc)+bound*bound;
  if(disc<=0.0)continue;
  float enter=max(0.0,-b-sqrt(disc)),leave=min(endT,-b+sqrt(disc));
  // Clip to a conservative oriented box as well as the spherical bound.
  // This spends samples inside the actual plasma rather than empty space.
  vec3 rel=origin-C,ro=vec3(dot(rel,T),dot(rel,N),dot(rel,C));
  vec3 dr=vec3(dot(rd,T),dot(rd,N),dot(rd,C));
  vec3 inv=vec3(dr.x<0.0?-1.0:1.0,dr.y<0.0?-1.0:1.0,dr.z<0.0?-1.0:1.0)/max(abs(dr),vec3(1e-7));
  float shearExtent=abs(shape.z)*.18*size*(uVolumeMin[i].z+uVolumeSpan[i].z);
  vec3 boxLo=vec3(min(uVolumeMin[i].xy,vec2(0.0))*size-vec2(size*.03,shearExtent+size*.03),-lateral*lateral);
  vec3 boxHi=vec3(max(uVolumeMin[i].xy+uVolumeSpan[i].xy,vec2(0.0))*size+vec2(size*.03,shearExtent+size*.03),top+size*.03);
  vec3 ta=(boxLo-ro)*inv,tb=(boxHi-ro)*inv,tnear=min(ta,tb),tfar=max(ta,tb);
  enter=max(enter,max(tnear.x,max(tnear.y,tnear.z)));
  leave=min(leave,min(tfar.x,min(tfar.y,tfar.z)));
  if(leave<=enter)continue;
  float samples=clamp(ceil((leave-enter)/(size*.004)),48.0,512.0);
  float ds=(leave-enter)/samples,trans=1.0;
  for(int k=0;k<512;k++){
   if(float(k)>=samples)break;
   float t=enter+(float(k)+.5)*ds;vec3 P=origin+rd*t;
   float radial=length(P),front=dot(P,C);
   if(radial<1.0||front<=0.0)continue;
   vec3 local=vec3(plasmaLateral(P,front,T,N,size),(radial-1.0)/size/stretch);
   // Shear is zero at the photosphere, including during an eruption.
   local.y-=shape.z*.18*max(0.0,local.z);
   vec3 uv=(local-uVolumeMin[i].xyz)/uVolumeSpan[i].xyz;
   if(any(lessThan(uv,vec3(0.0)))||any(greaterThan(uv,vec3(1.0))))continue;
   vec4 field=samplePlasmaAtlas(i,uv);
   if(field.r<.002)continue;
   float along=field.g,lane=field.b;
   int channel=int(clamp(floor(lane*12.0),0.0,11.0))*17;
   float segment=clamp(along*16.0,0.0,16.0);
   int bin=int(floor(segment));
   vec2 thermal=mix(texelFetch(uStrandPlasma,ivec2(channel+bin,i),0).rg,
                    texelFetch(uStrandPlasma,ivec2(channel+min(bin+1,16),i),0).rg,fract(segment));
   // Advected 3-D detail breaks the volume into stretched fibres and knots.
   // Fine structure varies along the field; empty gaps remain transparent.
   float travel=th.z/(2200.0+1400.0*lane);
   vec3 flow=vec3(lane*8.0,local.y*10.0,along*.8-travel*.018);
   float n=texture(uNoise,flow*.7).r;
   float n2=texture(uNoise,flow*1.73+vec3(lane,0.0,travel*.006)).b;
   float fibres=pow(smoothstep(.22,.67,n*.55+n2*.45),1.6);
   float fine=.11+.89*smoothstep(.29,.71,n2);
   // A moving condensation illuminates patches across several adjacent fibres.
   float packet=texture(uNoise,vec3(lane*1.6,along*.85-travel*.039,local.y*.35+.17)).r;
   float density=pow(field.r,1.35)*(.006+fibres*fine*(1.05+6.0*smoothstep(.25,.69,packet)))*thermal.x;
   float optical=density*ds/size*7.0;
   float transmission=exp(-optical*.54);
   float emission=trans*(1.0-transmission);
   trans*=transmission;
   float cold=1.0-smoothstep(.12,.7,thermal.y);
   cool+=emission*cold*.26;loops+=emission*(1.0-cold)*.29;
   hot+=emission*max(0.0,thermal.y-2.0)*.016;
  }
 }
 return vec4(cool,hot,loops,0.0);
}
