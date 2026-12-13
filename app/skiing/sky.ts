import * as T from 'three'
import type { Mountain } from './mountain'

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
  vec3 mistColor(){return mix(vec3(.80,.881,.966),vec3(.914,.796,.827),warmth);}
  vec3 sunDirection(){return normalize(vec3(.263*side,.145-.052*warmth,-.84));}
`

// A concentric grid puts the highest density of ridges on the skyline.
// Sharpen successive octaves into arêtes and warp their spines into gullies.
function range(layer: number, grain: T.Texture, { noise, sunlight }: Mountain) {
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
      if (i < nx && j < nz) {
        const a = i + j * (nx + 1),
          b = a + nx + 1
        indices.push(a, a + 1, b, b, a + 1, b + 1)
      }
    }
  }
  geo.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  const material = new T.ShaderMaterial({
    uniforms: {
      grain: { value: grain },
      layer: { value: layer },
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
        col+=vec3(1.,.78,.51)*pow(max(0.,dot(normalize(p),sunDirection())),9.)*.17;
        gl_FragColor=vec4(col,1.);
      }`,
  })
  return new T.Mesh(geo, material)
}

export function horizon(grain: T.Texture, mountain: Mountain) {
  const vista = new T.Group()
  const material = new T.ShaderMaterial({
    uniforms: {
      grain: { value: grain },
      time: { value: 0 },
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
        float r=distance(v,sunDirection());
        sky+=vec3(1.,.79,.53)*(.125/(.29+r*3.)+.27*exp(-r*9.)+.42*exp(-r*32.));
        sky=mix(sky,vec3(1.,.998,.95),1.-smoothstep(.029,.033,r));
        gl_FragColor=vec4(mix(mistColor(),sky,smoothstep(-.22,.045,v.y)),1.);
      }`,
  })
  const sky = new T.Mesh(new T.SphereGeometry(1600, 48, 32), material)
  sky.renderOrder = -5
  vista.add(sky, range(1, grain, mountain), range(0, grain, mountain))
  return { vista, time: material.uniforms.time }
}

// Keep the engine's shadow sampling, with a continuous corduroy and granular
// powder surface across tile boundaries. Attenuate the ribs before aliasing.
export function snowMaterial(grain: T.Texture) {
  const material = new T.MeshLambertMaterial({ vertexColors: true })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.grain = { value: grain }
    shader.vertexShader =
      'varying vec3 snowUV;\n' +
      shader.vertexShader.replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\nsnowUV=vec3(uv, color.g);',
      )
    shader.fragmentShader =
      'uniform sampler2D grain; varying vec3 snowUV;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        vec2 p=snowUV.xy;
        float coarse=texture2D(grain,p*vec2(.041,.017)).r;
        float fine=texture2D(grain,p*.19).r;
        float crystals=texture2D(grain,p*.53).r;
        float groove=p.x*71.+sin(p.y*.76)*.25;
        float corduroy=cos(groove)*(1.-smoothstep(1.3,4.2,fwidth(groove)))*snowUV.z;
        float sparkle=smoothstep(.845,.985,crystals);
        float graininess=.905+coarse*.103+fine*.08+.033*corduroy+sparkle*.65;
        float wind=texture2D(grain,p*vec2(.004,.012)+coarse*.002).r;
        float ripples=texture2D(grain,p*vec2(.017,.059)+wind*.021).r;
        float powder=(1.-snowUV.z)*(.067*(ripples-.5)+.105*(wind-.5));
        diffuseColor.rgb=vec3(.95,.974,1.)*(graininess+powder);
        diffuseColor.rgb*=mix(vec3(1.),vec3(.38,.55,.74),vColor.b);
        if(vColor.r>.01){
          float stripe=texture2D(grain,vec2(p.x*.037,(p.x+p.y)*.13)).r;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.14,.123,.136)*(.35+stripe*1.32+wind*.45),vColor.r);
        }
      `,
      )
  }
  return material
}
