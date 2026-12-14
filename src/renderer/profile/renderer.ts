import type { Appearance } from './appearance'
import { Mesh, stride, type MorphPose, type Point } from './mesh'
import { streamAge } from './morph'
import vertex from './shape.vert?raw'
import fragment from './material.frag?raw'

export interface Frame {
  time: number
  growth: number
  pose?: MorphPose
  selected: number
  reveal: number
  burst: number
  pointer: [number, number]
  rotation: number[]
  scale: [number, number]
  appearance: Appearance
  cut: number
  bands: number
}
export interface Renderer {
  upload(mesh: Mesh): void
  draw(frame: Frame, pick?: [number, number]): number
  dispose(): void
}

// Both renderers use the same dynamic surface for playback, slicing and picking.
function geometry(mesh: Mesh) {
  const vertices = new Float32Array(mesh.vertices)
  let growth = mesh.rows.length, cut = 0
  let previous: MorphPose | undefined
  return {
    vertices,
    update(frame: Frame) {
      const pose = frame.pose
      if (mesh.morph && pose) {
        if (previous && previous.flow === pose.flow && previous.nucleus === pose.nucleus &&
          previous.anatomy === pose.anatomy && previous.timeline === pose.timeline) return 0
        const end = mesh.morph(pose, vertices, previous)
        previous = pose
        return end
      }
      if (!mesh.terrain || (growth === frame.growth && cut === frame.cut)) return 0
      mesh.terrain.update(frame.growth, vertices, frame.cut)
      growth = frame.growth
      cut = frame.cut
      return vertices.length
    }
  }
}

export function rotate(yaw: number, pitch: number) {
  const c = Math.cos(yaw), s = Math.sin(yaw), a = Math.cos(pitch), b = Math.sin(pitch)
  return [c, b*s, -a*s, 0, a, b, s, -b*c, a*c]
}
export function project([x,y,z]: Point, frame: Frame) {
  const m = frame.rotation
  return [(1 + frame.scale[0] * (x*m[0] + z*m[6])) / 2,
    (1 - frame.scale[1] * (x*m[1] + y*m[4] + z*m[7])) / 2]
}

function link(gl: WebGL2RenderingContext) {
  const program = gl.createProgram()!
  for (const [kind, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(kind)!
    gl.shaderSource(shader, code)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader) ?? 'Shader')
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program) ?? 'Link')
  gl.useProgram(program)
  return program
}

export function createRenderer(canvas: HTMLCanvasElement): Renderer {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, preserveDrawingBuffer: true })
  if (!gl) return wireframe(canvas)
  const program = link(gl)
  const attributes = gl.createBuffer(), elements = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, attributes)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, elements)
  gl.enable(gl.DEPTH_TEST)
  gl.disable(gl.DITHER)
  let offset = 0
  for (const [location, length] of [3,3,4,2].entries()) {
    gl.enableVertexAttribArray(location)
    gl.vertexAttribPointer(location, length, gl.FLOAT, false, stride * 4, offset * 4)
    offset += length
  }
  const uniforms = new Map<string, WebGLUniformLocation>()
  function at(key: string) {
    if (!uniforms.has(key)) uniforms.set(key, gl!.getUniformLocation(program, key)!)
    return uniforms.get(key)!
  }
  let length = 0, count = 0, firstGoal = -1
  let surface: ReturnType<typeof geometry>
  return {
    upload(mesh) {
      surface = geometry(mesh)
      gl.bufferData(gl.ARRAY_BUFFER, surface.vertices, gl.DYNAMIC_DRAW)
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(mesh.indices), gl.STATIC_DRAW)
      length = mesh.indices.length
      count = mesh.rows.length
      gl.uniform1f(at('count'), count)
      firstGoal = mesh.rows.findIndex(row => row.kind === '目标')
    },
    draw(frame, pick) {
      const { appearance } = frame
      const changed = surface.update(frame)
      if (changed) gl.bufferSubData(gl.ARRAY_BUFFER, 0, surface.vertices, 0, changed)
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniformMatrix3fv(at('rotation'), false, frame.rotation)
      gl.uniform2fv(at('scale'), frame.scale)
      gl.uniform1f(at('arranged'), frame.pose?.trace ?? 0)
      gl.uniform2fv(at('pointer'), frame.pointer)
      gl.uniform1f(at('time'), frame.time)
      gl.uniform1f(at('growth'), frame.growth)
      gl.uniform1f(at('goalLight'), firstGoal < 0 || !frame.pose ? 0 : streamAge(firstGoal, count, frame.pose.flow))
      gl.uniform1f(at('selected'), frame.selected)
      gl.uniform1f(at('reveal'), frame.reveal)
      gl.uniform1f(at('burst'), frame.burst)
      gl.uniform1f(at('light'), appearance.light / 100)
      gl.uniform1f(at('folds'), appearance.folds / 100)
      gl.uniform1f(at('bands'), frame.bands)
      gl.uniform1f(at('cut'), frame.cut)
      gl.uniform3fv(at('colors[0]'), appearance.colors.flatMap(color =>
        [1,3,5].map(i => parseInt(color.slice(i,i+2),16) / 255)))
      function draw(picking: boolean) {
        gl!.uniform1i(at('picking'), Number(picking))
        gl!.clear(gl!.COLOR_BUFFER_BIT | gl!.DEPTH_BUFFER_BIT)
        gl!.drawElements(gl!.TRIANGLES, length, gl!.UNSIGNED_INT, 0)
      }
      let id = -1
      if (pick) {
        // Encode the record index in RGB at the clicked pixel, then restore the artwork.
        const x = Math.floor(pick[0]*canvas.width), y = Math.floor((1-pick[1])*canvas.height)
        gl.enable(gl.SCISSOR_TEST)
        gl.scissor(x, y, 1, 1)
        draw(true)
        const pixel = new Uint8Array(4)
        gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
        gl.disable(gl.SCISSOR_TEST)
        id = pixel[3] ? pixel[0] + 256*pixel[1] + 65536*pixel[2] - 1 : -2
      }
      draw(false)
      return id
    },
    dispose() {
      gl.deleteBuffer(attributes)
      gl.deleteBuffer(elements)
      gl.deleteProgram(program)
      // Only release a detached canvas. React can re-run effects on a live one.
      queueMicrotask(() => {
        if (!canvas.isConnected) gl.getExtension('WEBGL_lose_context')?.loseContext()
      })
    }
  }
}

// Keep the same mesh and interactions on machines without hardware or software WebGL.
function wireframe(canvas: HTMLCanvasElement): Renderer {
  const ctx = canvas.getContext('2d')!
  let mesh: Mesh
  let surface: ReturnType<typeof geometry>
  return {
    upload(data) { mesh = data; surface = geometry(data) },
    draw(frame, pick) {
      const { width, height } = canvas
      ctx.clearRect(0, 0, width, height)
      let best = -2, distance = 225
      surface.update(frame)
      const a = surface.vertices
      ctx.globalAlpha = .48
      for (let i = 0; i < mesh.indices.length; i += 6) {
        const k = mesh.indices[i] * stride, t = mesh.indices[i + 2] * stride
        const id = a[k+6]
        if (mesh.terrain && id >= frame.growth) continue
        if (a[k] === a[t] && a[k+1] === a[t+1] && a[k+2] === a[t+2]) continue
        const [x,y] = project([a[k], a[k+1], a[k+2]], frame)
        const [tx,ty] = project([a[t], a[t+1], a[t+2]], frame)
        ctx.globalAlpha = frame.pose && id >= frame.growth ? .48 - .4 * frame.pose.trace : .48
        ctx.strokeStyle = frame.appearance.colors[a[k+7]]
        ctx.beginPath()
        ctx.moveTo(x*width,y*height)
        ctx.lineTo(tx*width,ty*height)
        ctx.stroke()
        if (pick && id >= -1) {
          const d = ((x-pick[0])*width)**2 + ((y-pick[1])*height)**2
          if (d < distance) { best = id; distance = d }
        }
      }
      return best
    },
    dispose() {}
  }
}
