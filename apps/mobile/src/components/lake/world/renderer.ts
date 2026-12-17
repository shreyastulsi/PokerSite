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
  const pass = at('pass');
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
      const drawRoom = () =>
        gl.drawElements(
          gl.TRIANGLES,
          mesh.solidEnd - mesh.groundIndices,
          gl.UNSIGNED_SHORT,
          mesh.groundIndices * Uint16Array.BYTES_PER_ELEMENT,
        );
      // Store a premultiplied reflection, then blend shadows over it. Only
      // the final opaque room pass should occlude the furniture.
      gl.uniform1f(pass, 0);
      drawRoom();
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1f(pass, 1);
      gl.drawElements(gl.TRIANGLES, mesh.groundIndices, gl.UNSIGNED_SHORT, 0);
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.uniform1f(pass, 2);
      drawRoom();
      // Blend the small contact shadows only where the felt is visible.
      if (mesh.indices.length > mesh.solidEnd) {
        gl.enable(gl.BLEND);
        gl.depthMask(false);
        gl.uniform1f(pass, 1);
        gl.drawElements(
          gl.TRIANGLES,
          mesh.indices.length - mesh.solidEnd,
          gl.UNSIGNED_SHORT,
          mesh.solidEnd * Uint16Array.BYTES_PER_ELEMENT,
        );
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }
      gl.endFrameEXP();
    },
    dispose() {
      gl.deleteBuffer(vertices);
      gl.deleteBuffer(indices);
      gl.deleteProgram(program);
    },
  };
}
