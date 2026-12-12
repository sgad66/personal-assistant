// Render the desktop on its own small layer, behind the existing 2D text and disk.
export const BLACK_HOLE_LENS_SCRIPT = `
  function createLens(bounds, patch, dpr, spin) {
    if (!patch) return null;
    var layer = document.createElement('canvas');
    var radius = bounds.radius;
    var size = radius * 2;
    layer.width = layer.height = Math.round(size * dpr);
    layer.style.cssText = 'position:absolute;left:' + (bounds.x - radius) + 'px;top:' +
      (bounds.y - radius) + 'px;width:' + size + 'px;height:' + size + 'px';
    var gl = layer.getContext('webgl2', { antialias: false, depth: false });
    if (!gl) return null;
    var program = gl.createProgram();
    function attach(type, source) {
      var shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    attach(gl.VERTEX_SHADER, \`#version 300 es
      out vec2 offset;
      void main() {
        vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
        gl_Position = vec4(p, 0.0, 1.0);
        offset = vec2(p.x, -p.y);
      }\`);
    attach(gl.FRAGMENT_SHADER, \`#version 300 es
      precision highp float;
      in vec2 offset;
      uniform sampler2D desktop;
      uniform vec4 patchUV;
      uniform float pull;
      uniform float twist;
      out vec4 color;
      void main() {
        float r = length(offset);
        // Map the apparent radius back to the source plane. The deflection
        // falls as 1/r near the shadow and gently goes to zero at the crop.
        float falloff = max(0.0, 1.0 - r);
        float angle = -twist * falloff * falloff;
        float c = cos(angle), s = sin(angle);
        vec2 warped = mat2(c, s, -s, c) * offset;
        warped *= 1.0 - pull * pull * (1.0 - smoothstep(0.28, 1.0, r)) / max(0.014, r * r);
        vec2 uv = patchUV.xy + warped * patchUV.zw;
        vec2 edge = min(uv, 1.0 - uv);
        float alpha = smoothstep(0.0, 0.07, pull) * smoothstep(0.0, 0.23, falloff)
                    * smoothstep(0.0, 0.045, min(edge.x, edge.y));
        color = vec4(texture(desktop, uv).rgb * alpha, alpha);
      }\`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    gl.uniform4f(gl.getUniformLocation(program, 'patchUV'),
      (bounds.x - patch.x) / patch.width, (bounds.y - patch.y) / patch.height,
      radius / patch.width, radius / patch.height);
    var pull = gl.getUniformLocation(program, 'pull');
    var twist = gl.getUniformLocation(program, 'twist');
    var readyAt = null;
    var image = new Image();
    image.onload = function () {
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      document.body.insertBefore(layer, canvas);
      readyAt = performance.now();
    };
    image.src = patch.dataUrl;
    return function (now, strength, rotation) {
      if (readyAt === null) return;
      var fade = clamp01((now - readyAt) / 180);
      gl.uniform1f(pull, strength * fade);
      gl.uniform1f(twist, spin * rotation * fade);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
  }
`
