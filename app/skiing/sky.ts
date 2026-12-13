import * as T from 'three'
import { PIPE_LIP, type Mountain } from './mountain'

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
  uniform float warmth;
  uniform float side;
  uniform float squall;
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
  sun: T.Vector3,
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
      squall,
      sunDirection: { value: sun },
      warmth: { value: sunlight.warmth },
      side: { value: sunlight.side },
    },
    vertexShader: `
      varying vec3 p;
      varying vec3 norm;
      void main() {
        p=position;
        norm=normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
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
        gl_FragColor=vec4(col,1.);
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
  const material = new T.ShaderMaterial({
    uniforms: {
      grain: { value: grain },
      time: { value: 0 },
      sunDirection: { value: sun },
      squall,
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
        float r=distance(v,sunDirection);
        sky+=vec3(1.,.79,.53)*(.125/(.29+r*3.)+.27*exp(-r*9.)+.42*exp(-r*32.));
        sky=mix(sky,vec3(1.,.998,.95),1.-smoothstep(.029,.033,r));
        vec3 overcast=mix(mistColor(),vec3(.50,.63,.78)+.23*cloud,smoothstep(.01,.26,v.y));
        sky=mix(sky,overcast+.084*exp(-r*5.),squall);
        gl_FragColor=vec4(mix(mistColor(),sky,smoothstep(-.22,.045,v.y)),1.);
      }`,
  })
  const sky = new T.Mesh(new T.SphereGeometry(1600, 48, 32), material)
  // Draw the opaque foreground first. Depth testing then skips expensive
  // cloud and granite shading on pixels covered by snow or trees.
  vista.renderOrder = 2
  const ridges = new T.Group()
  ridges.renderOrder = 1
  const front = range(0, grain, mountain, squall, sun)
  const back = range(1, grain, mountain, squall, sun)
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
  return { vista, follow, squall, time: material.uniforms.time }
}

// One material covers all the snow. The lateral coordinate follows the
// piste, so the ribs and blade overlaps follow its bends. The older ski
// tracks take separate, crossing lines through the settled snow.
export function snowMaterial(grain: T.Texture) {
  const material = new T.MeshLambertMaterial({ vertexColors: true })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.grain = { value: grain }
    shader.vertexShader =
      'attribute vec4 snowpack; varying vec4 cover; varying vec3 snowUV;\n' +
      shader.vertexShader.replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\nsnowUV=vec3(uv, color.g); cover=snowpack;',
      )
    shader.fragmentShader =
      `
      uniform sampler2D grain;
      varying vec4 cover;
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
        // Painted edges make both lips readable from the flat bottom.
        float rim=abs(abs(cover.z)-${PIPE_LIP.toFixed(1)});
        float dye=(1.-smoothstep(.075,.18+fwidth(cover.z),rim))*smoothstep(.55,.79,cover.w);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.12,.42,.75),dye*(.55+.32*coarse));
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
