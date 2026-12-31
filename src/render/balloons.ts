// Draws the water balloons with WebGL. Blender rendered how each color catches the light on a perfect
// ball (art/render.py, skin-*); here that shading is wrapped onto every balloon's live shape from
// jelly.ts, so the shine and the glow slide and stretch as it squishes.

import { COLORS } from '../config';
import type { Item } from '../game/party';
import { POINTS, type Jelly } from './jelly';

/** The order of the pictures in the texture stack. */
export const SKINS = [...COLORS, 'rainbow', 'clear'] as const;
const SIZE = 256;
/** Twice as many corners as the shape has points, filled in with a curve so edges look round. */
const AROUND = POINTS * 2;
const RINGS = [0, 0.34, 0.6, 0.8, 0.93, 1];
const FLOATS = 7;
const PER = AROUND * RINGS.length;

const VERT = `#version 300 es
in vec2 at; in vec2 light; in vec3 info; // place in the tank, shading position, (skin, edge, glow)
uniform vec4 view; // scale x, y, then offset
out vec2 vLight; out float vEdge; out float vGlow; flat out float vSkin;
void main() {
  vLight = light; vSkin = info.x; vEdge = info.y; vGlow = info.z;
  gl_Position = vec4(at * view.xy + view.zw, 0.0, 1.0);
}`;
const FRAG = `#version 300 es
precision highp float; precision highp sampler2DArray;
in vec2 vLight; in float vEdge; in float vGlow; flat in float vSkin;
uniform sampler2DArray skins;
out vec4 color;
void main() {
  float len = length(vLight);
  vec2 p = vLight * min(1.0, 0.965 / max(len, 0.001));
  vec3 c = texture(skins, vec3(p * 0.5 + 0.5, vSkin)).rgb;
  c *= mix(0.8, 1.14, smoothstep(-0.9, 0.8, vLight.y)); // deeper color up top, light pooling at the bottom
  c *= 1.0 - 0.28 * smoothstep(0.86, 1.0, vEdge); // a thin seam between neighbors of the same color
  c += vGlow * 0.3;
  float a = vSkin > ${SKINS.indexOf('clear') - 0.5} ? mix(0.26, 0.8, smoothstep(0.55, 1.0, vEdge)) + 0.7 * smoothstep(0.9, 1.0, min(c.r, c.b)) * step(len, 0.75) * 0.4 : 1.0;
  a = min(a, 1.0) * (1.0 - smoothstep(0.985, 1.0, vEdge) * 0.6);
  color = vec4(c * a, a);
}`;

export class Balloons {
  private gl: WebGL2RenderingContext;
  private data = new Float32Array(0);
  private view!: WebGLUniformLocation;
  private indexed = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private pictures: CanvasImageSource[],
  ) {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true });
    if (!gl) throw new Error('WebGL 2 is not available');
    this.gl = gl;
    this.setup();
    // Phones can take the graphics chip away while the game is in the background.
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => this.setup());
  }

  private setup(): void {
    const { gl } = this;
    const p = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, text);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    gl.useProgram(p);
    this.view = gl.getUniformLocation(p, 'view')!;

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    this.indexed = 0;
    let offset = 0;
    for (const [name, n] of [['at', 2], ['light', 2], ['info', 3]] as const) {
      const loc = gl.getAttribLocation(p, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, n, gl.FLOAT, false, FLOATS * 4, offset * 4);
      offset += n;
    }

    gl.bindTexture(gl.TEXTURE_2D_ARRAY, gl.createTexture());
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 9, gl.RGBA8, SIZE, SIZE, this.pictures.length);
    const pad = document.createElement('canvas');
    pad.width = pad.height = SIZE;
    const g = pad.getContext('2d', { willReadFrequently: true })!;
    this.pictures.forEach((pic, i) => {
      g.clearRect(0, 0, SIZE, SIZE);
      g.drawImage(pic, 0, 0, SIZE, SIZE);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, SIZE, SIZE, 1, gl.RGBA, gl.UNSIGNED_BYTE, g.getImageData(0, 0, SIZE, SIZE));
    });
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** Makes room for this many balloons. */
  private reserve(count: number): void {
    if (count <= this.indexed) return;
    const n = Math.max(96, count + 32);
    const index = new Uint32Array(n * AROUND * (RINGS.length - 1) * 6);
    let at = 0;
    for (let b = 0; b < n; b++) {
      for (let ring = 0; ring < RINGS.length - 1; ring++) {
        for (let k = 0; k < AROUND; k++) {
          const a = b * PER + ring * AROUND + k;
          const c = b * PER + ring * AROUND + ((k + 1) % AROUND);
          index.set([a, a + AROUND, c + AROUND, a, c + AROUND, c], at);
          at += 6;
        }
      }
    }
    this.gl.bufferData(this.gl.ELEMENT_ARRAY_BUFFER, index, this.gl.STATIC_DRAW);
    this.data = new Float32Array(n * PER * FLOATS);
    this.indexed = n;
  }

  /** `scale` is canvas pixels per field unit, with the field's corner at (x, y) in canvas pixels. */
  draw(items: readonly Item[], jelly: Jelly, scale: number, x: number, y: number, look: (i: Item) => { size: number; glow: number; shift: number }): void {
    const { gl, canvas } = this;
    if (gl.isContextLost()) return;
    this.reserve(items.length);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!items.length) return;
    const { data } = this;
    let o = 0;
    for (const item of items) {
      const { out, speed } = jelly.skin(item);
      const { size, glow, shift } = look(item);
      const skin = SKINS.indexOf(item.color ?? (item.power === 'rainbow' ? 'rainbow' : 'clear'));
      const start = o;
      // Work out the rim first: where it is, and which way it faces.
      for (let k = 0; k < AROUND; k++) {
        const i = k >> 1;
        const at = (n: number) => out[(n + POINTS) % POINTS];
        const r = (k & 1 ? (9 * (at(i) + at(i + 1)) - at(i - 1) - at(i + 2)) / 16 : at(i)) * size;
        const slope = (k & 1 ? (at(i + 1) - at(i)) * 2 : at(i + 1) - at(i - 1)) * (POINTS / (4 * Math.PI)) * size;
        const c = COS[k];
        const s = SIN[k];
        // Facing = the outline turned a quarter turn.
        const tx = slope * c - r * s;
        const ty = slope * s + r * c;
        const len = Math.hypot(tx, ty) || 1;
        // Ripples: skin that's moving fast catches the light differently.
        const ripple = Math.max(-0.16, Math.min(0.16, speed[i] * 0.0011));
        for (let ring = 0; ring < RINGS.length; ring++) {
          const q = RINGS[ring];
          const j = start + (ring * AROUND + k) * FLOATS;
          const turn = q * q * q; // the middle keeps a round shine, the rim follows the outline
          const nx = c + (ty / len - c) * turn;
          const ny = s + (-tx / len - s) * turn;
          const tiltBy = q * (1 + ripple * Math.sin(q * 9));
          data[j] = item.x + shift + c * r * q;
          data[j + 1] = item.y + s * r * q;
          data[j + 2] = nx * tiltBy;
          data[j + 3] = ny * tiltBy;
          data[j + 4] = skin;
          data[j + 5] = q;
          data[j + 6] = glow;
        }
      }
      o += PER * FLOATS;
    }
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, o), gl.DYNAMIC_DRAW);
    gl.uniform4f(this.view, (2 * scale) / canvas.width, (-2 * scale) / canvas.height, (2 * x) / canvas.width - 1, 1 - (2 * y) / canvas.height);
    gl.drawElements(gl.TRIANGLES, items.length * AROUND * (RINGS.length - 1) * 6, gl.UNSIGNED_INT, 0);
  }
}

const COS = Float32Array.from({ length: AROUND }, (_, k) => Math.cos((k / AROUND) * Math.PI * 2));
const SIN = Float32Array.from({ length: AROUND }, (_, k) => Math.sin((k / AROUND) * Math.PI * 2));
