// Draws the moat with WebGL. The lines that follow the shore are an old map maker's way to show water,
// and here they move. Anything that falls in pushes them aside.

const MAX = 28; // ripples at the same time

const VERTEX = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D field; uniform vec2 size; uniform vec2 cells; uniform float cell; uniform float scale; uniform float width;
uniform float time; uniform float fill; uniform float turn; uniform vec2 middle; uniform vec4 ripples[${MAX}];
uniform vec3 shallow; uniform vec3 deep; uniform vec3 land; uniform vec3 ground; uniform vec3 line;
out vec4 color;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float wall(vec2 q) { vec2 c = q - middle; float s = sin(turn), k = cos(turn); q = middle + vec2(k * c.x + s * c.y, -s * c.x + k * c.y);
  return texture(field, (q / cell + .5) / cells).r; }
float stroke(float d, float w, float px) { return 1. - smoothstep(w - px, w + px, abs(d)); }

void main() {
  vec2 q = vec2(gl_FragCoord.x, size.y * scale - gl_FragCoord.y) / scale;
  float px = .75 / scale, d = wall(q), e = width - d;

  float push = 0., glow = 0.;
  for (int i = 0; i < ${MAX}; i++) {
    vec4 r = ripples[i]; float age = time - r.z; if (r.w <= 0. || age < 0. || age > 3.2) continue;
    float far = distance(q, r.xy) - age * 62., ring = exp(-far * far / (60. + age * 420.)) * exp(-age * 1.25) * r.w;
    push += ring * cos(far * .22) * 9.; glow += ring * smoothstep(9., 0., abs(far));
  }

  float shore = min(d, e), level = (1. - fill) * width * .56;
  float s = shore - level + (noise(q * .018 + time * .16) - .5) * 9. + (noise(q * .05 - time * .22) - .5) * 4. + push;
  float wet = smoothstep(-px, px, shore) * smoothstep(-px, px, shore - level + (noise(q * .03 + time * .2) - .5) * 7. * step(.001, 1. - fill));

  // Deep in the middle, with the wall's shadow on it
  vec3 water = mix(shallow, deep, smoothstep(0., width * .5, shore) * .85);
  float shade = smoothstep(width * .16, -width * .05, wall(q - vec2(.10, .16) * width)) * step(0., d);
  water = mix(water, deep * .86, shade * .55);

  // Lines that leave the shore, spread out and fade
  float drift = fract(time * .085), lines = 0.;
  for (int k = 0; k < 7; k++) {
    float n = float(k) + drift, at = width * (.028 * n + .0085 * n * n), fade = smoothstep(0., .8, n) * pow(1. - n / 7., 1.25);
    float gaps = smoothstep(.22, .5, noise(q * .022 + float(k) * 7.3 + time * .05) + .42 - n * .045);
    lines += stroke(s - at, .55 + .75 * (1. - n / 7.), px * 1.3) * fade * gaps;
  }
  water = mix(water, vec3(1.), clamp(lines * .95 + glow * .8, 0., 1.));
  water = mix(water, vec3(1.), stroke(s - 1.5, 1.7, 1.2) * .95);

  // An empty moat shows the contours of its bed
  vec3 bed = mix(ground, line, .13 + .25 * stroke(mod(shore, width * .1) - width * .05, .5, px * 1.4));
  vec3 outer = mix(ground, line, .55 * (stroke(e + width * .07, .45, px) + stroke(e + width * .17, .4, px) * .6 + stroke(e + width * .31, .35, px) * .35));

  vec3 c = d < 0. ? land : e < 0. ? outer : bed;
  c = mix(c, water, wet);
  c = mix(c, line, stroke(d, 1.1, px) + stroke(e, .7, px) * .7);
  c = mix(c, line, (stroke(d + width * .075, .45, px) * .55 + stroke(d + width * .12, .4, px) * .3) * step(d, 0.));
  color = vec4(c, 1.);
}`;

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

export const COLORS = { shallow: "#cfeaf6", deep: "#86c5e2", land: "#ffffff", ground: "#f4f8fa", line: "#24536b" };

export class Water {
  constructor(canvas, colors = {}) {
    const gl = (this.gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "low-power" }));
    this.canvas = canvas;
    if (!gl) return;
    const program = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, text);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(program, s);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(program, "p");
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    this.at = new Proxy({}, { get: (known, name) => (known[name] ??= gl.getUniformLocation(program, name)) });
    for (const [k, v] of Object.entries({ ...COLORS, ...colors })) gl.uniform3fv(this.at[k], rgb(v));
    this.texture = gl.createTexture();
    this.drops = new Float32Array(MAX * 4);
    this.next = 0;
    this.fill = 1;
    this.turn = 0;
  }

  /** @param field what grid() gave, and the width of the moat in the same units */
  shape(field, width, w, h, middle = [0, 0]) {
    const { gl } = this;
    if (!gl) return;
    const scale = Math.min(window.devicePixelRatio || 1, Math.sqrt(2.6e6 / (w * h)), 2);
    this.canvas.width = Math.round(w * scale);
    this.canvas.height = Math.round(h * scale);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, field.w, field.h, 0, gl.RED, gl.FLOAT, field.data);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.uniform2f(this.at.size, w, h);
    gl.uniform2f(this.at.cells, field.w, field.h);
    gl.uniform1f(this.at.cell, field.size);
    gl.uniform1f(this.at.scale, scale);
    gl.uniform1f(this.at.width, width);
    gl.uniform2fv(this.at.middle, middle);
  }

  /** Something falls in at x, y. */
  drop(x, y, time, strength = 1) {
    this.drops?.set([x, y, time, strength], 4 * this.next);
    this.next = (this.next + 1) % MAX;
  }

  draw(time) {
    const { gl } = this;
    if (!gl) return;
    gl.uniform1f(this.at.time, time);
    gl.uniform1f(this.at.fill, this.fill);
    gl.uniform1f(this.at.turn, this.turn);
    gl.uniform4fv(this.at["ripples[0]"], this.drops);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  free() {
    this.gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
