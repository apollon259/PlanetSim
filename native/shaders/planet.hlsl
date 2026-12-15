// Metres throughout. Infinite reverse-Z projection and camera-relative vertices.
cbuffer Frame : register(b0) {
    float4 rightF,upF,forwardF,lightF; // right.w, up.w = perspective scales
    float4 settings; // radius, near clip, map mode, view height in pixels
    float4 viewInfo; // seed phase, time, viewport width, altitude
    float4 eyeNormal,eyeEast,eyeHorizontal,mapAnchor,camPhase[9],padding;
};
cbuffer Batch : register(b1){uint firstInstance;float3 reserved;};
struct Tile {float4 centre,axisU,axisV,relative;float4 phase[9];float4 cubeDelta,cubeU,cubeV;};
StructuredBuffer<Tile> tiles:register(t0);
Texture2D<float4> terrain:register(t1);
Texture2D<float4> geology:register(t2);
Texture3D<float4> stones:register(t3);
struct Formation {float4 centre,low,axisU,axisV;};
StructuredBuffer<Formation> forms:register(t4);
StructuredBuffer<uint2> sectors:register(t5);
StructuredBuffer<uint> sectorIDs:register(t6);
SamplerState globe:register(s0);
SamplerState periodic:register(s1);
static const float periods[9]={2097152,262144,32768,4096,512,64,8,1,.125};
static const float amps[9]={2500,830,154,29,4,.62,.082,.011,.0015};
static const float PI=3.14159265359;
float longitude(float y,float x){
    float a=abs(x),b=abs(y),v=min(a,b)/max(max(a,b),1e-20);
    bool shifted=v>.41421356237;float t=shifted?(v-1)/(v+1):v,z=t*t;
    float p=t*(1+z*(-1./3+z*(1./5+z*(-1./7+z*(1./9+z*(-1./11+z*(1./13+z*(-1./15+z/17))))))));
    if(shifted)p+=PI*.25;if(b>a)p=PI*.5-p;if(x<0)p=PI-p;return y<0?-p:p;
}
float2 uvOf(float3 n){return float2(longitude(n.z,n.x)/(2*PI)+.5,(longitude(n.y,length(n.xz))/PI+.5)*(576./577.)+.5/577.);}
float profile(float s,float d,float4 info,bool volcano){
    if(volcano)return pow(max(0,1-s/1.65),2.6)*(1-.83*exp(-s*s/.015));
    float rim=exp(-pow(abs((s-.96)/.105),2));
    return .28*rim-.57*(1-smoothstep(.48,1.,s))+.19*exp(-s*s/.042)*info.y+
           .075*exp(-max(0,s-1)*5)*(1-smoothstep(1.,1.8,d));
}
void formations(float3 n,float3 groundOffset,float2 uv,bool local,bool shading,inout float4 t,inout float4 g,inout float3 grad){
    uint2 sector=min(uint2(47,23),(uint2)(saturate(float2(uv.x,(uv.y*577-.5)/576))*float2(48,24)));
    uint2 span=sectors[sector.y*48+sector.x];
    float incision=0;float3 valleyGrad=0;
    [loop]for(uint j=0;j<span.y;j++){
        Formation f=forms[sectorIDs[span.x+j]];
        float3 w=local?((eyeNormal.xyz-f.centre.xyz)+(padding.yzw-f.low.xyz)+groundOffset/settings.x):(n-f.centre.xyz)-f.low.xyz;
        w/=f.centre.w;
        if(f.axisV.w>=4){
            float x=dot(w,f.axisU.xyz),y=dot(w,f.axisV.xyz),width=f.axisU.w;
            if(abs(x)>1+3.5*width||abs(y)>3.8*width)continue;
            float v=max(0,1-x*x),bend=.45*width*v*v*sin(3*x+f.axisV.w*6);
            float2 q=float2(max(0,abs(x)-1)*sign(x),y-bend)/width;
            float shape=exp(-dot(q,q)*.83),depth=f.low.w*shape;
            if(incision<depth){
                incision=depth;valleyGrad=(q.x*f.axisU.xyz+q.y*f.axisV.xyz)*(1.66*depth/(width*f.centre.w*settings.x));}
            g.w=max(g.w,shape);continue;
        }
        float ds=dot(w,w);if(ds>=3.24)continue;
        float d=sqrt(ds),x=dot(w,f.axisU.xyz),y=dot(w,f.axisV.xyz),phase=f.axisV.w*4;
        float s=d*(1+.044*sin(x*5.2+y*2.7+phase)+.022*sin(y*11-x*3+phase));
        bool volcanic=f.axisV.w>=2;float4 info=float4(0,f.centre.w*settings.x>34000,0,0);
        float relief=f.low.w*(volcanic?1:f.axisU.w);
        t.x+=relief*profile(s,d,info,volcanic);
        if(volcanic)t.z=max(t.z,f.axisU.w*(1-smoothstep(0,1.65,s))*(.84+.11*sin(x*6+y*3)));
        else{
            float rays=.5+.5*sin(9*x+5*y+phase)*sin(11*y-3*x);
            float contrast=.24*(1-smoothstep(.6,.95,s))+.40*exp(-pow(abs((s-.96)/.105),2))+
                            (.11+.13*rays)*(1-smoothstep(1.,1.7,d))*smoothstep(.78,1.,d);
            g.z=max(g.z,f.axisU.w*contrast);
        }
        if(shading&&d>.0001){
            float slope=relief*(profile(s+.004,d+.004,info,volcanic)-profile(s-.004,d-.004,info,volcanic))/(.008*f.centre.w*settings.x);
            grad+=w*(slope/d);
        }
    }
    t.x-=incision;grad+=valleyGrad;
}
float4 stone(uint tile,int k,float3 offset){
    return stones.SampleLevel(periodic,tiles[tile].phase[k].xyz+offset/periods[k]+.5/64.,0);
}
// Hardware linear texture filtering quantizes weights. Evaluate geometric samples
// explicitly, since a weight error in a kilometre-scale relief can exceed a metre.
float4 landSample(int2 b,float2 w){
    b+=(int2)floor(w);w=frac(w);
    int x0=(b.x+2304)%1152,x1=(x0+1)%1152,y0=clamp(b.y,0,576),y1=clamp(b.y+1,0,576);
    float4 ref=float4(padding.x,0,0,0);
    precise float4 outValue=lerp(lerp(terrain.Load(int3(x0,y0,0))-ref,terrain.Load(int3(x1,y0,0))-ref,w.x),
                lerp(terrain.Load(int3(x0,y1,0))-ref,terrain.Load(int3(x1,y1,0))-ref,w.x),w.y);
    return outValue;
}
float scalarAt(float3 coord){
    float3 p=coord*64;
    int3 b=(int3)floor(p);float3 f=frac(p);
    float4 a,bv;
    [unroll]for(int j=0;j<4;j++){
        int3 q=b+int3(0,j&1,j>>1);
        a[j]=stones.Load(int4(q&63,0)).x;bv[j]=stones.Load(int4((q+int3(1,0,0))&63,0)).x;
    }
    float4 vals=lerp(a,bv,f.x);
    return lerp(lerp(vals.x,vals.y,f.y),lerp(vals.z,vals.w,f.y),f.z);
}
float clast(float3 coord,float cellSize,float4 t,out float3 gradient){
    float3 q=frac(coord)*256;uint3 id=(uint3)floor(q)&255;
    uint h=(id.x*73856093u)^(id.y*19349663u)^(id.z*83492791u);h^=h>>16;h*=0x7feb352du;h^=h>>15;
    float3 d=frac(q)-.38-.24*float3(h&255,(h>>8)&255,(h>>16)&255)/255.;
    float size=.18+.17*(h>>24)/255.;float3 a=abs(d)*float3(1.1,.9,1);
    float diag=.66*dot(abs(d),float3(1,1,1));float raw=max(max(a.x,a.y),max(a.z,diag)),r=raw/size;
    float abundance=(.16+.84*saturate(t.y+t.z))*(1-.82*t.w);
    float3 plane=raw==diag?.66*sign(d):raw==a.x?float3(1.1*sign(d.x),0,0):raw==a.y?float3(0,.9*sign(d.y),0):float3(0,0,sign(d.z));
    float v=saturate((r-.38)/.62);gradient=-.16*abundance*6*v*(1-v)*plane/(.62*size);
    return cellSize*.16*abundance*(1-smoothstep(.38,1.,r));
}
struct Vertex {float4 pos:SV_POSITION;float3 direction:NORMAL;float3 offset:TEXCOORD0;float3 eye:TEXCOORD1;nointerpolation uint tile:TEXCOORD2;};
Vertex landVS(float2 uv:POSITION,uint instance:SV_InstanceID){
    Vertex o;uint ti=firstInstance+instance;
    float3 mid=tiles[ti].centre.xyz,delta=uv.x*tiles[ti].axisU.xyz+uv.y*tiles[ti].axisV.xyz;
    float e=2*dot(mid,delta)+dot(delta,delta),l=sqrt(max(.05,1+e));
    float3 dif=delta/l-mid*(e/(l*(1+l)));
    float3 n=mid+dif,offset=dif*settings.x;
    float3 groundOffset=tiles[ti].relative.xyz+offset;
    bool local=dot(groundOffset,groundOffset)<100000000.;
    float4 t;
    if(local){
        // Rebase the raw cube BEFORE normalization. Both faces use the same
        // origin at a cube edge, even where an incident tile is coarser.
        precise float3 dq=tiles[ti].cubeDelta.xyz+uv.x*tiles[ti].cubeU.xyz+uv.y*tiles[ti].cubeV.xyz;
        precise float e2=2*dot(eyeNormal.xyz,dq)+dot(dq,dq),ll=sqrt(1+e2);
        precise float3 position=(dq/ll-eyeNormal.xyz*(e2/(ll*(ll+1))))*settings.x;
        groundOffset=position;
        n=eyeNormal.xyz+position/settings.x;
        float3 d=groundOffset/settings.x;
        float dx=dot(d,eyeHorizontal.xyz),dz=dot(d,eyeEast.xyz),c=eyeEast.w,s=eyeHorizontal.w;
        float horiz=length(float2(c+dx,dz));
        float dh=(2*c*dx+dx*dx+dz*dz)/max(1e-20,horiz+c);
        float latDiff=longitude(c*d.y-s*dh,1+c*dh+s*d.y);
        float lonDiff=longitude(dz,c+dx);
        t=landSample((int2)mapAnchor.xy,mapAnchor.zw+float2(lonDiff*(1152/(2*PI)),latDiff*(576/PI)));
    }else{
        float2 pixels=uvOf(n)*float2(1152,577)-.5;
        t=landSample((int2)floor(pixels),frac(pixels));
    }
    float4 geom=0;float3 unused=0;formations(n,groundOffset,uvOf(n),local,false,t,geom,unused);
    precise float h=t.x;
    [unroll]for(int k=0;k<9;k++){
        float3 coord=local?camPhase[k].xyz+groundOffset/periods[k]:tiles[ti].phase[k].xyz+offset/periods[k];
        float v=scalarAt(coord);
        h+=amps[k]*((.30+.24*t.z)*v+t.y*(.65-abs(v))*1.6)*(1-.65*t.w)-camPhase[k].w;
    }
    [unroll]for(int band=4;band<=5;band++){
        float3 phase=local?camPhase[band].xyz+groundOffset/periods[band]:tiles[ti].phase[band].xyz+offset/periods[band];
        h+=clast(phase,periods[band]/256,t,unused);
    }
    h-=viewInfo.x;
    float3 relative=groundOffset*(1+eyeNormal.w/settings.x)+n*h-eyeNormal.xyz*viewInfo.w;
    float z=dot(relative,forwardF.xyz);
    o.pos=float4(dot(relative,rightF.xyz)*rightF.w,dot(relative,upF.xyz)*upF.w,settings.y,z);
    o.direction=n;o.offset=offset;o.eye=relative;o.tile=ti;return o;
}
float3 landPS(Vertex i):SV_Target{
    float3 n=normalize(i.direction),view=-normalize(i.eye);float2 uv=uvOf(n);
    float4 t=terrain.SampleLevel(globe,uv,0),g=geology.SampleLevel(globe,uv,0);
    float3 east=normalize(float3(-n.z,0,n.x)+float3(0,0,1e-10)),north=cross(east,n);
    float hx=terrain.SampleLevel(globe,uv+float2(1./1152,0),0).x-terrain.SampleLevel(globe,uv-float2(1./1152,0),0).x;
    float hy=terrain.SampleLevel(globe,uv+float2(0,1./577),0).x-terrain.SampleLevel(globe,uv-float2(0,1./577),0).x;
    float3 grad=east*hx/(settings.x*.0109083*max(.015,length(n.xz)))+north*hy/(settings.x*.0109083);
    formations(n,0,uv,false,true,t,g,grad);
    float footprint=max(.00001,length(i.eye)*2/(upF.w*settings.w));
    float pigment=0,weights=0,coarse=0;
    [unroll]for(int k=0;k<9;k++){
        float weight=1-smoothstep(.018,.13,footprint/periods[k]);
        if(weight>.0001){
            float4 s=stone(i.tile,k,i.offset);
            float strength=amps[k]/periods[k]*(.30+.24*t.z-1.6*t.y*(s.x*rsqrt(.012+s.x*s.x)))*(1-.65*t.w);
            grad+=s.yzw*(strength*weight);
            float band=weight*(.25+.75*smoothstep(.0008,.015,footprint/periods[k]));
            pigment+=s.x*band;weights+=band;
            if(k<3)coarse+=s.x*weight*(.6-.15*k);
        }
    }
    float exposed=0;
    [unroll]for(int band=4;band<=5;band++)if(footprint<periods[band]/1024){
        float3 steep;float size=periods[band]/256;float z=clast(tiles[i.tile].phase[band].xyz+i.offset/periods[band],size,t,steep);
        float filter=1-smoothstep(.03,.25,footprint/size);grad+=steep*filter;exposed+=z/size*filter;
    }
    float3 normal=normalize(n-(grad-n*dot(n,grad)));
    float grains=pigment/max(.15,weights);
    float3 basalt=float3(.237,.249,.252),felsic=float3(.655,.591,.514);
    float3 rock=lerp(basalt,felsic,smoothstep(.29,.75,g.x+.035*coarse+.018*grains));
    rock=lerp(rock,float3(.50,.455,.417),saturate(t.y*1.3));
    rock=lerp(rock,float3(.60,.515,.409),t.w*.64);
    rock=lerp(rock,float3(.215,.219,.225),t.z);
    rock=lerp(rock,float3(.279,.265,.255),smoothstep(.08,.23,g.z)*.28);
    rock=lerp(rock,float3(.747,.704,.631),smoothstep(.235,.63,g.z)*.56);
    rock=lerp(rock,rock*float3(1.14,1.10,1.04),saturate(exposed*8));
    rock=lerp(rock,rock*float3(1.11,.98,.89),viewInfo.y*t.w);
    rock*=clamp(1+.061*coarse+.14*grains,.82,1.16);
    if(footprint<.001){
        // Crystal grains and fine fracture contrast at sub-centimetre footprints.
        float3 grainUV=tiles[i.tile].phase[8].xyz+i.offset/periods[8];
        float a=stones.SampleLevel(periodic,grainUV*8+.5/64.,0).x;
        float b=stones.SampleLevel(periodic,grainUV*64+.5/64.,0).x;
        rock*=1+(.22*a+.12*b)*(1-smoothstep(.0001,.001,footprint));
    }
    if(forwardF.w>.5){
        // Vorläufiges Eismaterial, bis eine spätere Phase eigene Eisprozesse liefert.
        float3 ice=float3(.70,.74,.78);
        ice=lerp(ice,float3(.86,.88,.90),smoothstep(.235,.63,g.z)*.6);
        ice=lerp(ice,float3(.56,.53,.49),t.w*.5);
        rock=ice*clamp(1+.061*coarse+.14*grains,.85,1.12);
    }
    if(settings.z==1){float h=saturate((t.x+3900)/9000);rock=lerp(lerp(float3(.14,.28,.34),float3(.58,.65,.53),smoothstep(.05,.55,h)),float3(.94,.77,.50),smoothstep(.5,.91,h));}
    if(settings.z==2){rock=lerp(float3(.23,.27,.32),float3(.93,.43,.27),t.y);rock=lerp(rock,float3(.22,.69,.70),g.y*.95);rock=lerp(rock,float3(.97,.67,.29),t.z*.72);}
    if(settings.z==3){rock=lerp(float3(.26,.26,.25),float3(.31,.67,.75),g.w);rock=lerp(rock,float3(.90,.73,.45),t.w*.83);}
    float diffuse=dot(normal,lightF.xyz);
    float irradiance=.046+.95*max(0,diffuse);
    return saturate(rock*sqrt(irradiance)*1.12);
}
struct Sky {float4 pos:SV_POSITION;float2 uv:TEXCOORD;};
Sky skyVS(uint id:SV_VertexID){Sky o;o.uv=float2((id<<1)&2,id&2);o.pos=float4(o.uv*float2(2,-2)+float2(-1,1),0,1);return o;}
float hash21(float2 p){float3 p3=frac(float3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return frac((p3.x+p3.y)*p3.z);}
float3 skyPS(Sky i):SV_Target{
    float2 p=i.pos.xy,cell=floor(p/12),c=frac(p/12)*12;float rnd=hash21(cell);
    float2 s=2+8*float2(hash21(cell+13.2),hash21(cell+34.8));
    float stars=step(.957,rnd)*exp(-dot(c-s,c-s)*1.8)*(.15+.45*hash21(cell+5));
    float halo=saturate(1-length((i.uv-float2(.38,.47))*1.5));
    return float3(.018,.024,.030)+float3(.021,.025,.030)*halo+stars*float3(.83,.88,1.);
}
