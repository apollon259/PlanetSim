def add_cloud_lab(outer, viewer, work, rep):
    def edit(old,new):
        nonlocal viewer
        viewer=rep(viewer,old,new,'cloud lab '+old[:30])

    pos=viewer.index(' const FRAG=`',viewer.index('function volumeData()'))
    start=viewer.index(' function createView(T,renderer){',pos)
    shader=viewer[pos:start]
    def gl(old,new):
        nonlocal shader
        shader=rep(shader,old,new,'cloud lab shader '+old[:30])
    gl('  void airProps(','''uniform float uCloudStepScale;
#ifdef CLOUD_LAB
  uniform float labOpacity,labFixture;
  uniform vec3 labCenter,labUp,labEast;
#endif
  void airProps(''')
    gl('    float h=max(-1.0,length(p)-uRadius),rR=', '''#ifdef CLOUD_LAB
    if(labOpacity>.5){ext=vec3(0.);src=vec3(0.);return;}
#endif
    float h=max(-1.0,length(p)-uRadius),rR=''')
    gl('    float altitude=length(p)-uRadius;', '''#ifdef CLOUD_LAB
    if(labFixture>.5){
      vec3 q=p-labCenter;
      vec3 d=vec3(dot(q,labUp)/1.6,dot(q,labEast)/8.,dot(q,cross(labEast,labUp))/2.);
      return Cloud(90.*(1.-smoothstep(.75,1.,length(d))),0.,.5,3.);
    }
#endif
    float altitude=length(p)-uRadius;''')
    gl('    float visibility=sunVis(p);','''#ifdef CLOUD_LAB
    if(labOpacity>.5)return vec3(1.);
#endif
    float visibility=sunVis(p);''')
    gl('      float stride=min(coarse,detailStep);','      float stride=min(coarse,detailStep)*uCloudStepScale;')
    gl('    float gmod=1.0;', '''#ifdef CLOUD_LAB
    if(labOpacity>.5){radiance=vec4(1.-tr,depth);transmission=vec4(0.);return;}
#endif
    float gmod=1.0;''')
    viewer=viewer[:pos]+shader+viewer[start:]
    edit(' function createView(T,renderer){\n  const is3D',' function createView(T,renderer,lab=null){\n  const is3D')
    edit('  const material=is3D?new T.ShaderMaterial({glslVersion:T.GLSL3,depthTest:false,depthWrite:false,uniforms,','  uniforms.uCloudStepScale={value:1};uniforms.uCloudStyle={value:0};if(lab)Object.assign(uniforms,lab.uniforms);\n  const material=is3D?new T.ShaderMaterial({defines:lab?{CLOUD_LAB:1}:{},glslVersion:T.GLSL3,depthTest:false,depthWrite:false,uniforms,')
    edit(' function makeWeather(T,p,timeScale){',' function makeWeather(T,p,timeScale,expose=true){')
    edit('globalThis.__wxEntry=entry;entry.p=p;', 'if(expose)globalThis.__wxEntry=entry;entry.p=p;')
    edit('weather=makeWeather(T,p,timeScale);','weather=makeWeather(T,p,timeScale,!lab);')
    edit('  const is3D=renderer.capabilities.isWebGL2;','  let selectedCloudStyle=null,refinedEdges=false;const is3D=renderer.capabilities.isWebGL2;')
    edit('weather=weatherCache.get(key);','weather=lab?.borrowed||weatherCache.get(key);')
    edit('get hideClouds(){return DBG.hideClouds}', 'setCloudStyle:value=>{selectedCloudStyle=value},setCloudStepScale:value=>{uniforms.uCloudStepScale.value=value===.35?.35:1},setRefinedEdges:value=>{refinedEdges=!!value},get refinedEdges(){return refinedEdges},weatherFor:p=>current===p?weather:null,get hideClouds(){return DBG.hideClouds}')
    edit('   stats.steps=uniforms.uSteps.value;', '''   uniforms.uCloudStyle.value=lab?uniforms.uCloudStyle.value:(selectedCloudStyle??(p.liquid==='water'?1:0));
   const refine=lab?lab.refine():refinedEdges;
   if(Boolean(material.defines.CLOUD_REFINED)!==refine){
     if(refine)material.defines.CLOUD_REFINED=1;else delete material.defines.CLOUD_REFINED;
     material.needsUpdate=true;
   }
   if(lab?.uniforms.labFixture.value){uniforms.uShell.value.set(0,12);uniforms.uTop.value=Math.max(a.top,15);uniforms.uCloudOn.value=1;}
   stats.steps=uniforms.uSteps.value;''')
    edit('dynTick(nB0,quality);const sB=Math.max(nB0,Math.min(3,dyn.s))','if(!lab)dynTick(nB0,quality);const sB=lab?1:Math.max(nB0,Math.min(3,dyn.s),(refinedEdges||uniforms.uCloudStepScale.value<1||(selectedCloudStyle??(p.liquid===\'water\'?1:0))===1)?Math.sqrt(size.x*size.y/90000):0)')
    edit('stats.lightSteps=uniforms.uLightSteps.value;', 'stats.lightSteps=uniforms.uLightSteps.value;stats.refinedEdges=refine;stats.cloudStepScale=uniforms.uCloudStepScale.value;stats.cloudStyle=uniforms.uCloudStyle.value;')
    edit('    const dt=Math.min(.05,(now-lastTime)/1000);','    if(cloudLab.active){lastTime=now;cloudLab.tick(now);return;}\n    const dt=Math.min(.05,(now-lastTime)/1000);')
    edit('  rebuild(planet.profile);resize();const previewView=',(work/'cloud_lab.js').read_text(encoding='utf8')+'\n  rebuild(planet.profile);resize();const previewView=')
    outer=rep(outer,'PlanetSim Viewer</button><div','PlanetSim Viewer</button><button class="menu-item" id="viewCloudLab"><span class="menu-check" id="checkCloudLab"></span>Wolkenlabor</button><div','lab menu')
    outer=rep(outer,"this.mode=mode==='planetsim'?'planetsim':'forge';const planet=this.mode==='planetsim';","this.mode=mode==='cloudlab'||mode==='planetsim'?mode:'forge';const lab=this.mode==='cloudlab',planet=this.mode!=='forge';document.getElementById('viewMenu').classList.remove('open');const f=$('#planetSimViewer');const sync=()=>f.contentWindow.CloudLab?.setActive(this.mode==='cloudlab');if(f.contentWindow.CloudLab)sync();else f.addEventListener('load',sync,{once:true});$('#checkCloudLab').textContent=lab?'✓':'';","third viewport")
    outer=rep(outer,"$('#checkViewPlanetSim').textContent=planet?", "$('#checkViewPlanetSim').textContent=planet&&!lab?",'lab checkmark')
    outer=rep(outer,"$('#viewPlanetSim').onclick=", "$('#viewCloudLab').onclick=()=>ForgeViewerSwitch.set('cloudlab');$('#viewPlanetSim').onclick=",'lab action')
    return outer,viewer
