import * as T from 'three'
import { BEAT, LANE_WIDTH, SWING } from './moguls'
import { GATE_WIDTH, PIPE_LIP, type Mountain } from './mountain'

export function noiseMap({ random }: Mountain) {
  const tex = new T.DataTexture(
    Uint8Array.from({ length: 256 * 256 }, (_, i) => random(i, 5) * 255),
    256,
    256,
    T.RedFormat,
  )
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.magFilter = T.LinearFilter
  tex.generateMipmaps = true
  tex.needsUpdate = true
  return tex
}

const atmosphere = `
  uniform sampler2D grain;
  float n(vec2 uv) { return texture2D(grain, uv/256.).r; }
  float turbulence(vec2 uv) {
    return .51*n(uv)+.26*n(uv*2.07)+.13*n(uv*4.03)+.07*n(uv*8.2)+.03*n(uv*16.1);
  }
  uniform float night;
  uniform float curtains;
  uniform float warmth;
  uniform float side;
  uniform float squall;
  uniform vec3 climate;
  vec3 mistColor(){
    return mix(mix(vec3(.80,.881,.966),vec3(.914,.796,.827),warmth),vec3(.758,.826,.898),squall);
  }
  uniform vec3 sunDirection;
`

// A concentric grid puts the highest density of ridges on the skyline.
// Sharpen successive octaves into arêtes and warp their spines into gullies.
function range(
  layer: number,
  grain: T.Texture,
  { noise, sunlight }: Mountain,
  squall: { value: number },
  climate: { value: T.Vector3 },
  sun: T.Vector3,
  night: { value: number },
) {
  const nx = layer ? 280 : 480,
    nz = layer ? 64 : 105
  const geo = new T.BufferGeometry()
  const points: number[] = [],
    indices: number[] = []
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const angle = (i / nx - 0.5) * 5.35
      const r = 245 + (480 * j) / nz + layer * 394
      const x = Math.sin(angle) * r,
        d = Math.cos(angle) * r
      const spine = 500 + 134 * (noise(angle * 4, layer) - 0.5) + layer * 394
      const across = (r - spine) / 238
      const peak = 184 + noise(angle * 5 + 1, layer + 5) * 107 + layer * 75
      let h = peak * (1 - Math.abs(across) * 0.94)
      let X = x + 25 * noise(x / 45, d / 73),
        D = d + 45 * noise(x / 88, d / 55)
      for (let scale = 160; scale >= 4; scale *= 0.5) {
        const v = noise(X / scale, D / scale)
        h += scale * (0.26 - Math.abs(v - 0.5)) * 0.98
        X += 0.16 * scale * (v - 0.5)
        D += 0.18 * scale * (noise(D / scale, X / scale) - 0.5)
      }
      points.push(x, h - 250 - layer * 7, -d)
    }
  }
  // Keep each meridian contiguous so a single draw range covers the
  // visible arc of the panorama as the skier turns.
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const a = i + j * (nx + 1),
        b = a + nx + 1
      indices.push(a, a + 1, b, b, a + 1, b + 1)
    }
  }
  geo.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  const material = new T.ShaderMaterial({
    uniforms: {
      grain: { value: grain },
      layer: { value: layer },
      night,
      squall,
      climate,
      sunDirection: { value: sun },
      warmth: { value: sunlight.warmth },
      side: { value: sunlight.side },
    },
    vertexShader: `
      varying vec3 p;
      varying vec3 norm;
      uniform vec3 climate;
      uniform float layer;
      void main() {
        p=position;
        if(climate.x>0.){
          // The eastern skyline rolls over broad, forested hills.
          float a=atan(p.x,-p.z);
          float base=max(0.,-p.y-22.);
          float ridge=-32.+37.*layer+25.*sin(8.2*a+layer)+10.*sin(18.*a-2.4*layer);
          p.y=mix(p.y,ridge+.12*p.y-.0036*base*base,climate.x);
        }
        norm=normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader:
      atmosphere +
      `
      varying vec3 p;
      varying vec3 norm;
      uniform float layer;
      void main(){
        vec3 v=normalize(norm);
        vec2 coord=vec2(p.x+.36*p.z,p.y+.28*p.z);
        vec2 warped=coord+vec2(6.,11.)*turbulence(coord*.072);
        float cuts=turbulence(warped*vec2(.435,.15));
        float strata=n(vec2(warped.x*.104,(warped.y+p.x*.18)*.48)+cuts*1.3);
        float rock=1.-smoothstep(.49,.65,v.y+.69*(cuts-.5)+.28*(strata-.5));
        float diffuse=dot(v,normalize(vec3(.85*side,.39-.12*warmth,-.23)))+.42*(cuts-.45);
        float light=smoothstep(-.13,.34,diffuse);
        vec3 shade=mix(vec3(.34,.52,.74),vec3(.21,.30,.44),rock);
        vec3 sun=mix(vec3(1.,.975,.91),vec3(.56,.53,.55),rock);
        shade*=mix(vec3(1.),vec3(1.09,.86,.91),warmth);
        sun*=mix(vec3(1.),vec3(1.,.74,.61),warmth);
        vec3 col=mix(shade,sun,light)*(.91+.17*cuts+.055*strata);
        float fog=1.-smoothstep(-96.,22.,p.y+52.*(cuts-.5));
        float haze=.1+.285*layer+.71*fog;
        col=mix(col,mistColor(),min(.99,haze));
        col+=vec3(1.,.78,.51)*pow(max(0.,dot(normalize(p),sunDirection)),9.)*.17;
        float veil=1.-smoothstep(-44.,75.,p.y+28.*(strata-.5));
        col=mix(col,mistColor()+.045*(cuts-.5),squall*(.81+.18*veil));
        if(climate.x>0.) {
          vec3 canopy=mix(vec3(.21,.32,.39),vec3(.49,.59,.68),.83*cuts+.17*strata);
          canopy=mix(canopy,vec3(.81,.88,.92),smoothstep(.63,.83,cuts)*.79);
          float haze=clamp(.29+.27*layer+.58*(1.-smoothstep(-152.,-5.,p.y)),.1,.99);
          col=mix(col,mix(canopy,mistColor(),haze),climate.x);
        }
        vec3 moonlit=col*vec3(.256,.347,.574)+vec3(.016,.027,.076);
        gl_FragColor=vec4(mix(col,moonlit,night),1.);
      }`,
  })
  const mesh = new T.Mesh(geo, material)
  function frame(center: number, half: number) {
    const from = Math.max(0, Math.floor(((center - half) / 5.35 + 0.5) * nx))
    const to = Math.min(nx, Math.ceil(((center + half) / 5.35 + 0.5) * nx))
    geo.setDrawRange(from * nz * 6, (to - from) * nz * 6)
  }
  return { mesh, frame }
}

export function horizon(grain: T.Texture, mountain: Mountain, sun: T.Vector3) {
  const vista = new T.Group()
  const squall = { value: 0 }
  const night = { value: 0 }
  const curtains = { value: 0 }
  const climate = { value: new T.Vector3() }
  const material = new T.ShaderMaterial({
    uniforms: {
      grain: { value: grain },
      time: { value: 0 },
      night,
      curtains,
      sunDirection: { value: sun },
      squall,
      climate,
      warmth: { value: mountain.sunlight.warmth },
      side: { value: mountain.sunlight.side },
    },
    side: T.BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 ray;
      void main(){
        ray=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:
      atmosphere +
      `
      uniform float time;
      varying vec3 ray;
      vec3 borealis(vec3 v) {
        float x=atan(v.x,-v.z);
        float h=v.y;
        vec3 sky=mix(vec3(.149,.259,.408),vec3(.015,.033,.123),smoothstep(-.13,.291,h));
        vec2 coord=vec2(x,asin(h))*143.;
        vec2 cell=floor(coord);
        float seed=n(cell+.5);
        vec2 center=.26+.48*vec2(n(cell+3.5),n(cell+7.5));
        float spark=1.-smoothstep(.042,.226,length(fract(coord)-center));
        sky+=step(.945,seed)*spark*(.69+.29*sin(2.*time+29.*seed));
        if (curtains>0.){
          for(int i=0; i<3;i++){
            float u=float(i);
            float phi=x+u*4.2+.031*time+.12*h;
            float a=phi+.094*sin(7.*phi+u+.17*time);
            float spine=.086+.066*u+.051*sin(4.9*a)+.034*cos(12.*phi+.39*time);
            float rise=h-spine;
            float band=smoothstep(-.041,.019,rise)*exp(-max(0.,rise)*(10.-2.*u));
            float rays=.24+.55*n(vec2(a*39.,time*.56+u*13.))+.233*n(vec2(a*286.,time*.37));
            vec3 color=mix(vec3(.119,.897,.598),vec3(.482,.214,.922),smoothstep(.001,.19,rise));
            sky+=color*band*rays*curtains*(.58+.38*sin(phi*4.+u+time*.41));
          }
        }
        return sky;
      }
      void main(){
        vec3 v=normalize(ray);
        vec3 blue=mix(vec3(.94,.94,.92),vec3(.15,.56,.884),smoothstep(-.12,.23,v.y));
        vec3 sky=mix(blue,vec3(.042,.294,.651),smoothstep(.075,.48,v.y));
        vec3 evening=mix(vec3(1.,.68,.48),vec3(.53,.53,.73),smoothstep(.015,.24,v.y));
        evening=mix(evening,vec3(.14,.26,.53),smoothstep(.14,.51,v.y));
        sky=mix(sky,evening,warmth);
        vec2 q=v.xz/max(.035,v.y+.047)*vec2(1.55,3.15)+vec2(.008*time,12.);
        float cloud=turbulence(q+.71*turbulence(q*1.67));
        sky=mix(sky,mix(vec3(1.,.985,.967),vec3(1.,.76,.64),warmth),smoothstep(.47,.79,cloud)*.78*smoothstep(.01,.14,v.y));
        sky=mix(sky,mix(vec3(.96,.95,.86),vec3(.10,.48,.76),smoothstep(-.04,.34,v.y)),.58*climate.y);
        float r=distance(v,sunDirection);
        sky+=vec3(1.,.79,.53)*(.125/(.29+r*3.)+.27*exp(-r*9.)+.42*exp(-r*32.));
        sky=mix(sky,vec3(1.,.998,.95),1.-smoothstep(.029,.033,r));
        vec3 overcast=mix(mistColor(),vec3(.50,.63,.78)+.23*cloud,smoothstep(.01,.26,v.y));
        sky=mix(sky,overcast+.084*exp(-r*5.),squall);
        sky=mix(mistColor(),sky,smoothstep(-.22,.045,v.y));
        if(night>0.)sky=mix(sky,borealis(v),night);
        gl_FragColor=vec4(sky,1.);
      }`,
  })
  const sky = new T.Mesh(new T.SphereGeometry(1600, 48, 32), material)
  // Draw the opaque foreground first. Depth testing then skips expensive
  // cloud and granite shading on pixels covered by snow or trees.
  vista.renderOrder = 2
  const ridges = new T.Group()
  ridges.renderOrder = 1
  const front = range(0, grain, mountain, squall, climate, sun, night)
  const back = range(1, grain, mountain, squall, climate, sun, night)
  ridges.add(front.mesh, back.mesh)
  vista.add(sky, ridges)
  function follow(camera: T.PerspectiveCamera, yaw: number) {
    vista.position.copy(camera.position)
    ridges.rotation.y = yaw
    const pitch = Math.abs(camera.rotation.x)
    const halfHeight = Math.tan((camera.fov * Math.PI) / 360)
    const depth = Math.cos(pitch) - halfHeight * Math.sin(pitch)
    const half = Math.atan2(halfHeight * camera.aspect, depth) + 0.11
    const center = yaw - camera.rotation.y
    front.frame(center, half)
    back.frame(center, half)
  }
  return {
    vista,
    follow,
    squall,
    climate,
    night,
    curtains,
    time: material.uniforms.time,
  }
}

// One material covers all the snow. The lateral coordinate follows the
// piste, so the ribs and blade overlaps follow its bends. The older ski
// tracks take separate, crossing lines through the settled snow.
export function snowMaterial(grain: T.Texture) {
  const material = new T.MeshLambertMaterial({ vertexColors: true })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.grain = { value: grain }
    shader.vertexShader =
      'attribute vec4 snowpack; attribute vec4 conditions; varying vec4 surface; attribute vec3 raceLine; varying vec3 line; varying vec4 cover; varying vec3 snowUV;\n' +
      shader.vertexShader.replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\nsnowUV=vec3(uv, color.g); cover=snowpack; surface=conditions; line=raceLine;',
      )
    shader.fragmentShader =
      `
      uniform sampler2D grain;
      varying vec4 cover;
      varying vec4 surface;
      varying vec3 line;
      varying vec3 snowUV;
      float sampleSnow(vec2 p){ return texture2D(grain,p/4096.).r; }
      // A dark trough with light displaced onto the bank. Filter before
      // repeating the shape so a narrow line never strobes in the distance.
      float rut(float x,float separation,float width){
        float px=fwidth(x);
        float delta=abs(abs(mod(x+.5*separation,separation)-.5*separation)-.164);
        float edge=width+.53*px;
        float trench=1.-smoothstep(.09*width,edge,delta);
        float bank=1.-smoothstep(.01*width,edge,abs(delta-width*1.12));
        return (.57*bank-trench)*(1.-smoothstep(.045,.19,px));
      }
      ` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        vec2 p=snowUV.xy;
        float groom=snowUV.z;
        float depth=cover.x;
        float worn=cover.y;
        float coarse=sampleSnow(p*vec2(168.,70.));
        float fine=sampleSnow(p*778.);
        float crystals=sampleSnow(p*2171.);
        float wind=sampleSnow(p*vec2(11.,21.)+coarse*1.8);
        float ripple=sampleSnow(p*vec2(42.,167.)+wind*24.);
        float pillows=sampleSnow(p*vec2(9.,8.)+wind*5.);
        float dust=smoothstep(.39,.76,wind*.43+pillows*.29+coarse*.28+depth);
        float hard=groom*(1.-.63*dust);

        float pass=cover.z/4.8;
        float groove=pass*402.12386;
        float vis=1.-smoothstep(1.45,3.7,fwidth(groove));
        float ribs=(sin(groove)*.151-.052*cos(groove*2.))*vis;
        float seam=fract(pass);
        float edge=(1.-smoothstep(.001,.034,seam))-.91*smoothstep(.978,.999,seam);
        float overlap=.79+.21*cos(floor(pass)*2.54);
        float cord=(ribs*overlap + edge*.215*(1.-smoothstep(.008,.09,fwidth(pass)))
          -.036*(1.-overlap)) * hard;

        float phase=p.y*.0015339808;
        float turn=p.x+4.8*sin(phase*75.)+1.43*sin(phase*19.)+3.3;
        float drift=p.x-3.1*sin(phase*109.+.8)+2.2*sin(phase*31.)-4.;
        float traverse=p.x+7.5*cos(phase*33.)-2.7*cos(phase*63.);
        float runs=rut(turn,16.,.091)*smoothstep(.08,.57,worn)
          +rut(drift,8.,.082)*smoothstep(.3,.8,worn)
          +rut(traverse,16.,.108)*smoothstep(.44,.92,worn);
        float cuts=runs*(.18+.15*depth)*(.52+.78*wind);
        float graininess=(.082*(fine-.5)+.114*(coarse-.5))*(1.-.55*hard);
        float spindrift=(.092*(wind-.5)+.09*(ripple-.5)+.104*(pillows-.5))*(1.-hard);
        // Sunlit wind ridges and their shaded lee faces travel past the
        // ski tips even on a completely untracked field of white.
        vec2 lipUV=p*vec2(12.,23.)+vec2(7.,11.)*pillows+vec2(0.,wind*4.);
        float driftLight=sampleSnow(lipUV);
        float driftShade=sampleSnow(lipUV+vec2(2.,6.));
        float relief=(smoothstep(.32,.8,driftLight)-smoothstep(.32,.8,driftShade))
          *(.11+.26*depth+.12*worn)*(1.-.74*hard);
        float chop=(smoothstep(.58,.87,ripple)-.15)*(.1+.13*worn)*(.2+.8*wind);
        float sparkle=smoothstep(.855,.992,crystals)*(.47+depth*.33);
        vec3 tint=mix(vec3(.90,.941,.998),vec3(.998,.99,.985),depth);
        diffuseColor.rgb=tint*(.998+1.26*graininess+spindrift+sparkle+cord+cuts);
        diffuseColor.rgb+=(relief-chop)*vec3(1.,.87,.66);
        // Polished plates catch the sun at grazing angles. Thin scuffs
        // cut across the older, dull white tracks on the frozen surface.
        if(surface.x+surface.y>0.) {
          vec3 eye=normalize(vViewPosition);
          vec3 reflected=reflect(-eye,normalize(vNormal));
          float sheen=pow(1.-clamp(dot(eye,normalize(vNormal)),0.,1.),2.);
          float sun=0.;
          #if NUM_DIR_LIGHTS > 0
            sun=pow(max(0.,dot(reflected,directionalLights[0].direction)),38.);
          #endif
          float glaze=smoothstep(.22,.84,surface.x+.21*(wind-.5));
          float striae=sampleSnow(vec2(692.*p.x+131.*p.y,17.*p.y));
          vec3 blue=mix(vec3(.38,.63,.82),vec3(.74,.88,1.),sheen);
          vec3 glass=blue*(.83+.17*coarse+.15*striae)+.61*sun+.14*sparkle+.32*cuts;
          glass+=.19*smoothstep(.73,.93,striae)+.11*(ripple-.5);
          diffuseColor.rgb=mix(diffuseColor.rgb,glass,.92*glaze);
          // In the summer snow, meltwater gathers into darker runnels
          // between warm granular ridges, with isolated wet highlights.
          float wet=surface.y;
          float water=smoothstep(.46,.79,.46*striae+.34*wind+.2*pillows);
          float grit=smoothstep(.62,.94,crystals)*(.2+.73*coarse);
          vec3 granular=vec3(1.035,.938,.786)*(.925+.28*(fine-.5)+.3*(ripple-.5)-grit*.37);
          granular=mix(granular,vec3(.37,.63,.67),water*.64);
          granular+=.38*cuts+.31*sun+.37*sheen*water+sparkle*.38;
          diffuseColor.rgb=mix(diffuseColor.rgb,granular,wet*.96);
        }
        if(surface.z>0.){
          float rib=sampleSnow(vec2((p.x+.56*p.y)*107.+17.*wind,p.y*6.));
          diffuseColor.rgb+=surface.z*((rib-.5)*.38+.13*relief-vec3(.15,.073,.017));
        }
        if(surface.w>0.) {
          float crown=smoothstep(.24,.89,surface.w);
          float cut=smoothstep(.0,.15,surface.w);
          float phase=cos(p.y*${(Math.PI / BEAT).toFixed(8)});
          float channel=abs(mod(cover.z-${SWING.toFixed(2)}*phase+2.,${LANE_WIDTH.toFixed(1)})-2.);
          float rut=1.-smoothstep(.22,.76+fwidth(channel)*.3,channel);
          vec3 polish=mix(vec3(.45,.676,.79),vec3(.19,.454,.59),abs(phase))*(.73+.36*coarse+.14*wind);
          diffuseColor.rgb=mix(diffuseColor.rgb,polish,.43*cut*rut);
          diffuseColor.rgb+=cut*mix(vec3(-.09,-.045,-.025),vec3(.22,.15,.075),crown);
          float turn=1.-smoothstep(.92,1.,1.-abs(phase));
          float brush=1.-smoothstep(.48,.56,channel);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.075,.346,.63),.17*brush*turn*cut);
        }
        // Faint arcs from previous skiers lead through each pair. The
        // short patch of course dye spans only the clear gate opening.
        if(line.z>0.){
          float dx=line.x;
          float turn=abs(dx+.5*(wind-.5));
          float cuts=rut(dx+.49*(wind-.5),128.,.082)+rut(dx-1.12+.25*wind,128.,.096);
          float wear=(1.-smoothstep(.4,2.9,turn))*(.025+.12*coarse);
          diffuseColor.rgb+=line.z*(.17*cuts-wear)*vec3(1.,.73,.38);
          float gate=1.-smoothstep(${(GATE_WIDTH / 2 - 0.2).toFixed(1)},${(GATE_WIDTH / 2).toFixed(1)},abs(dx));
          float stripe=smoothstep(1.08,1.59,abs(line.y)+.26*(coarse-.5));
          vec3 paint=line.y>0.?vec3(.89,.085,.03):vec3(.015,.26,.73);
          diffuseColor.rgb=mix(diffuseColor.rgb,paint,gate*stripe*(.46+.34*wind));
          float boundary=1.-smoothstep(.12,.38+fwidth(cover.z),abs(abs(cover.z)-21.5));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.06,.35,.77),line.z*boundary*(.44+.31*coarse));
        }
        // Painted edges make both lips readable from the flat bottom.
        float rim=abs(abs(cover.z)-${PIPE_LIP.toFixed(1)});
        float wall=smoothstep(.52,.94,cover.w);
        float dye=(1.-smoothstep(.018,.05+fwidth(cover.z),rim))*wall;
        float bottom=abs(abs(cover.z)-3.72);
        float track=1.-smoothstep(.038,.084+fwidth(cover.z),bottom);
        float mark=1.-smoothstep(.075,.21+fwidth(p.y),abs(mod(p.y,16.)-8.));
        dye=max(dye,wall*(.41*track+.76*mark*smoothstep(4.,5.8,abs(cover.z))));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.027,.262,.682),dye*(.63+.28*coarse));
        diffuseColor.rgb*=mix(vec3(1.),vec3(.38,.55,.74),vColor.b);
        if(vColor.r>.01&&cover.w<.1){
          float stripe=sampleSnow(vec2(p.x*152.,(p.x+p.y)*532.));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.14,.123,.136)*(.35+stripe*1.32+wind*.45),vColor.r);
        }
      `,
      )
  }
  return material
}
