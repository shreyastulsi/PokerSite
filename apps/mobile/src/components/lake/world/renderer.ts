import type { ExpoWebGLRenderingContext as GL } from 'expo-gl';
import { roomModel, stride } from './models';
import { scenePixel, sceneVertex } from './shaders';

function shader(gl: GL, type: number, source: string) {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh) ?? 'Shader failed');
  return sh;
}

// One transparent layer per table. Render only when the layout or seating
// changes. A camera move composites the existing layers on the UI thread.
export function renderer(gl: GL, dark: boolean) {
  const program = gl.createProgram()!;
  for (const s of [shader(gl, gl.VERTEX_SHADER, sceneVertex), shader(gl, gl.FRAGMENT_SHADER, scenePixel)]) {
    gl.attachShader(program, s);
    gl.deleteShader(s);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program) ?? 'Link failed');
  const vertices = gl.createBuffer()!,
    indices = gl.createBuffer()!;
  const at = (name: string) => gl.getUniformLocation(program, name);
  gl.useProgram(program);
  gl.uniform2f(at('origin'), 0, 0);
  gl.uniform1f(at('night'), dark ? 1 : 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
  for (const [i, name] of ['position', 'normal', 'paint'].entries()) {
    const a = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, i === 2 ? 4 : 3, gl.FLOAT, false, stride * 4, i * 12);
  }
  const camera = at('camera'),
    lens = at('lens'),
    center = at('center');
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0, 0, 0, 0);
  return {
    draw(id: string, seats: number, occupied: number, angle: number) {
      const mesh = roomModel(seats, occupied, id);
      const w = gl.drawingBufferWidth,
        h = gl.drawingBufferHeight;
      gl.viewport(0, 0, w, h);
      gl.uniform4f(camera, 0, 0, 12, 0.51);
      gl.uniform4f(lens, angle, (12 * w) / 4.35, w, h);
      gl.uniform1f(center, h * 0.45);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.drawElements(gl.TRIANGLES, mesh.indices.length, gl.UNSIGNED_SHORT, 0);
      gl.endFrameEXP();
    },
    dispose() {
      gl.deleteBuffer(vertices);
      gl.deleteBuffer(indices);
      gl.deleteProgram(program);
    },
  };
}
