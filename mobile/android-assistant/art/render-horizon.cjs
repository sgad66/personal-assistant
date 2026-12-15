// Run with node mobile/android-assistant/art/render-horizon.cjs to regenerate both resources.
// Schwarzschild thin-disk ray tracing in units GM/c². Integrate once per impact
// parameter; the disk intersections in a ray's orbital plane are separated by pi.
const { PNG } = require('pngjs')
const fs = require('node:fs')
const path = require('node:path')
const root = process.argv[2] || path.resolve(__dirname, '../app/src/main/res/drawable-nodpi')
fs.mkdirSync(root, { recursive: true })
const { abs, max, min, PI, sin, cos, atan2, sqrt, floor, exp, log, pow } = Math
const tau = 2 * PI, critical = sqrt(27), tilt = 0.152, extent = 15.5
const clamp = t => max(0, min(1, t))
const smooth = t => clamp(t) ** 2 * (3 - 2 * clamp(t))
const blend = (a, b, t) => a + (b - a) * t
let seed = 65467
const rand = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296)
const noise = Float32Array.from({ length: 512 * 512 }, rand)
function n(x, y) {
  const a = floor(x), b = floor(y), u = smooth(x - a), v = smooth(y - b)
  const i = (b & 511) << 9, j = ((b + 1) & 511) << 9, l = a & 511, r = (a + 1) & 511
  return blend(blend(noise[i+l], noise[i+r], u), blend(noise[j+l], noise[j+r], u), v)
}
const step = PI / 320, count = 1024, impactScale = 400
const table = new Float32Array(20 * impactScale * count)
for (let i = 1; i < 20 * impactScale; i++) {
  const impact = i / impactScale
  let u = 0, v = 1 / impact
  for (let k = 0; k < count; k++) {
    table[i * count + k] = u
    v += 0.5 * step * (3 * u * u - u)
    u += step * v
    if (u < 0 || u > 0.5) break
    v += 0.5 * step * (3 * u * u - u)
  }
}
function radius(b, theta) {
  const a = b * impactScale, h = theta / step
  const i = floor(a) * count + floor(h)
  if (!table[i] || !table[i+1] || !table[i+count] || !table[i+count+1]) return Infinity
  return 1 / blend(blend(table[i], table[i+1], h%1),
    blend(table[i+count], table[i+count+1], h%1), a%1)
}
function trace(x, y, time) {
  const b = sqrt(x*x+y*y)
  const edge = smooth((extent-abs(x))/4.4) * smooth((extent*0.625-abs(y))/2.6)
  if (b < 1 || edge === 0) return [0,0,0]
  const theta = atan2(sin(tilt), -cos(tilt) * y/b)
  let red=0, green=0, blue=0, fog=0
  for (let j=2;j>=0;j--) {
    if (j && b<critical-0.02) continue
    const phi=theta+j*PI
    const r=radius(b,phi)
    if (!(r>5.65 && r<54)) continue
    const a = atan2(-cos(phi)/cos(tilt), sin(phi)*x/b)
    // Different angular speeds for the hot inner and cool outer material.
    const radial = log(r/6), sweep = 1.7 * radial
    const f = a + sweep
    const s=sin(f), c=cos(f)
    const warp = 0.095*(n(radial*7+2*s, 4*c+2*s)-0.5) + 0.015*(n(radial*57+2*c, 14*s)-0.5)
    const z=radial+warp
    let t
    if (time === null) {
      t = .34*n(z*15+2*s, c*4) + .26*n(z*39+4*c, s*9)
        +.19*n(z*100+7*s, 18*c+8*s)+.13*n(z*244+12*c, 38*s)+.08*n(z*650+15*s, 36*c)
    } else {
      const m = f - time, k = f - time*2
      t = .48*n(z*48+3*cos(m), sin(m)*9) + .32*n(z*95+3*sin(m), cos(m)*15)
        + .20*n(z*137+3*cos(k), sin(k)*17)
    }
    const inner=smooth((r-5.68)/.83), outer=exp(-1.88*radial)*smooth((54-r)/22)
    const doppler=sqrt(1-3/r)/(1 + x*cos(tilt)/pow(r,1.5))
    const intensity=inner*outer*pow(doppler,2.65)*(j===0?1:j===1?.93:.6)
    const light = intensity*exp((t-.5)*5.6)
    const temp = clamp(.69 - radial*.54 + (doppler-.94)*.87 + (t-.5)*.92)
    const absorb = 1-.9*inner*clamp(2.8*outer)
    red = red*absorb + light * (1.87-.48*temp)
    green = green*absorb + light * (.33+.80*temp)
    blue = blue*absorb + light * (.078+.77*temp*temp)
    fog += outer*inner*pow(doppler,2.0)
  }
  const d=abs(b-critical), side=1-.6*x/b
  const photon=side*(.78*exp(-d*44)+.19*exp(-d*6)+.03*exp(-d*1.6))
  const shine = time===null ? .80 : .54
  return [red*shine+photon*1.75+fog*.04,green*shine+photon*1.42+fog*.019,blue*shine+photon+fog*.01].map(v=>v*edge)
}
function gauss(src,w,h,r) {
  let a = src, b=new Float32Array(src.length)
  for (let i=0;i<3;i++) for (const [n,m,s,v] of [[w,h,1,w],[h,w,w,1]]) {
    for (let j=0;j<m;j++) {
      let acc=0, first=j*v
      for(let k=0;k<r;k++) acc+=a[first+k*s]
      for(let k=0;k<n;k++) {
        if(k+r<n) acc+=a[first+(k+r)*s]
        if(k>r) acc-=a[first+(k-r-1)*s]
        b[first+k*s]=acc/(2*r+1)
      }
    }
    a=b; b=new Float32Array(src.length)
  }
  return a
}
function render(name,w,h,frames) {
  const cols=frames===1?1:4
  const png=new PNG({width:w*cols,height:h*frames/cols, colorType:6})
  for(let frame=0;frame<frames;frame++) {
    const rgb=new Float32Array(w*h*3), luminance=new Float32Array(w*h)
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
      const i=y*w+x
      const [R,G,B]=trace(((x+.5)/w-.5)*extent*2, (.5-(y+.5)/h)*extent*1.25, frames===1?null:tau*frame/frames)
      rgb[3*i]=R; rgb[3*i+1]=G; rgb[3*i+2]=B
      luminance[i]=min(2.6,(R+G)*.5)
    }
    const blooms = [.004,.019,.06].map(f=>gauss(luminance,w,h,Math.max(1,Math.round(w*f))))
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
      const i=y*w+x
      const bloom=blooms[0][i]*.24 + blooms[1][i]*.21 + blooms[2][i]*.16
      const out=4*((floor(frame/cols)*h+y)*png.width+(frame%cols)*w+x)
      const nx=((x+.5)/w-.5)*2, ny=((y+.5)/h-.5)*2
      const oval=smooth((1-sqrt(nx*nx/.94+ny*ny/.92))/.26)
      const vignette=oval*smooth(min(x,w-x-1)/(w*.08))*smooth(min(y,h-y-1)/(h*.10))
      const wx=nx*extent, wy=ny*extent*0.625, b=sqrt(wx*wx+wy*wy)
      const toned=[0,1,2].map(c=>{
        const flux=rgb[3*i+c]+bloom*[1.04,.5,.24][c]
        return vignette*pow(1-exp(-flux*1.98),.80)
      })
      const peak=max(toned[0],toned[1],toned[2])
      const emitA=clamp(pow(peak,.76)*1.16,0,1)*vignette
      let darkA=0
      if (frames===1) {
        const core=smooth((critical*1.01-b)/.20)
        // Subtle dark gravitational lensing veil immediately around the photon ring
        // keeps the incandescent accretion disk crisp even over bright white apps.
        const veil=smooth((critical*1.58-b)/(critical*.66))*.74*vignette
        darkA=max(core,veil)
      }
      const alpha=clamp(max(darkA,emitA),0,1)
      if (alpha>1e-4) {
        const coreBlend=frames===1?smooth((critical*.96-b)/.18):0
        const bg=[.008,.012,.030].map(v=>v*(1-coreBlend))
        for(let c=0;c<3;c++) {
          const pm=clamp(bg[c]*darkA*(1-emitA)+toned[c],0,alpha)
          png.data[out+c]=Math.round(255*clamp(pm/alpha,0,1))
        }
        png.data[out+3]=Math.round(255*alpha)
      } else {
        png.data[out]=0; png.data[out+1]=0; png.data[out+2]=0; png.data[out+3]=0
      }
    }
  }
  const file=path.join(root, name+'.png')
  fs.writeFileSync(file, PNG.sync.write(png, {colorType:6}))
  console.log(name,fs.statSync(file).size)
}
render('horizon', 1536, 960, 1)
render('plasma', 352, 220, 16)
