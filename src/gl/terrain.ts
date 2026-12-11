import type { Terrain } from '../app/engine.ts';

/**
 * Raw WebGL: a heightfield mesh plus one point sprite per trend. No libraries.
 * Orbit with drag or arrow keys; slow auto-rotation only when motion is allowed.
 */
const VS = `
attribute vec3 p; attribute float h;
uniform mat4 m; varying float vh;
void main(){ vh = h; gl_Position = m * vec4(p, 1.0); }`;
const FS = `
precision mediump float;
varying float vh; uniform vec3 lo; uniform vec3 hi;
void main(){ gl_FragColor = vec4(mix(lo, hi, clamp(vh, 0.0, 1.0)), 1.0); }`;
const PVS = `
attribute vec3 p; attribute vec3 c;
uniform mat4 m; uniform float size; varying vec3 vc;
void main(){ vc = c; gl_Position = m * vec4(p, 1.0); gl_PointSize = size; }`;
const PFS = `
precision mediump float;
varying vec3 vc;
void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d); if (r > 0.5) discard; gl_FragColor = vec4(vc, 1.0) * (r > 0.38 ? 0.55 : 1.0); }`;

function compile(gl: WebGLRenderingContext, vs: string, fs: string) {
  const prog = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  return prog;
}

const rgb = (css: string): [number, number, number] => {
  const c = document.createElement('canvas').getContext('2d')!;
  c.fillStyle = css;
  const v = c.fillStyle;
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(v);
  return m ? [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255] : [1, 1, 1];
};
const cssVar = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

function persp(fov: number, aspect: number, near: number, far: number): number[] {
  const f = 1 / Math.tan(fov / 2);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
}
const mul = (a: number[], b: number[]) => {
  const o = new Array(16).fill(0);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k];
  return o;
};

export interface Scene {
  dispose(): void;
  /** Project a point to CSS pixels, for hit-testing labels. */
  screen(i: number): { x: number; y: number };
  setAuto(on: boolean): void;
  nudge(dyaw: number, dpitch: number): void;
}

export function mount(canvas: HTMLCanvasElement, t: Terrain, auto: boolean): Scene | null {
  const gl = canvas.getContext('webgl', { antialias: true, powerPreference: 'low-power' });
  if (!gl) return null;
  const N = t.N;
  const verts = new Float32Array(N * N * 4);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const k = (j * N + i) * 4;
      verts.set([(i / (N - 1)) * 2 - 1, t.heights[j * N + i] * 0.9, (j / (N - 1)) * 2 - 1, Math.min(1, t.heights[j * N + i] / 1.1)], k);
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < N - 1; j++) {
    for (let i = 0; i < N - 1; i++) {
      const a = j * N + i;
      idx.push(a, a + 1, a, a + N); // grid lines: along x and along z
    }
  }
  const mesh = compile(gl, VS, FS);
  const pts = compile(gl, PVS, PFS);
  const vb = gl.createBuffer();
  const ib = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);

  const stageVar = { emerging: '--emerging', rising: '--rising', peaking: '--peaking', fading: '--fading', steady: '--steady' } as const;
  const sprite = new Float32Array(t.points.length * 6);
  const place = () => {
    t.points.forEach((p, i) => {
      const gi = Math.round(((p.x + 1) / 2) * (N - 1));
      const gj = Math.round(((p.z + 1) / 2) * (N - 1));
      const y = t.heights[gj * N + gi] * 0.9 + 0.04;
      sprite.set([p.x, y, p.z, ...rgb(cssVar(stageVar[p.stage]))], i * 6);
    });
  };
  place();
  const sb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, sb);
  gl.bufferData(gl.ARRAY_BUFFER, sprite, gl.DYNAMIC_DRAW);

  let yaw = 0.7;
  let pitch = 0.62;
  let dist = 3.1;
  let spin = auto;
  let raf = 0;
  let last = 0;
  let mvp: number[] = [];
  const view = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const rotY = [cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1];
    const rotX = [1, 0, 0, 0, 0, cp, sp, 0, 0, -sp, cp, 0, 0, 0, 0, 1];
    const trans = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -0.15, -dist, 1];
    mvp = mul(persp(0.9, w / h, 0.1, 20), mul(trans, mul(rotX, rotY)));
  };
  const frame = (now: number) => {
    if (spin && now - last > 16) yaw += 0.0025;
    last = now;
    view();
    gl.viewport(0, 0, canvas.width, canvas.height);
    const bg = rgb(cssVar('--surface'));
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);

    gl.useProgram(mesh);
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    const pl = gl.getAttribLocation(mesh, 'p');
    const hl = gl.getAttribLocation(mesh, 'h');
    gl.enableVertexAttribArray(pl);
    gl.enableVertexAttribArray(hl);
    gl.vertexAttribPointer(pl, 3, gl.FLOAT, false, 16, 0);
    gl.vertexAttribPointer(hl, 1, gl.FLOAT, false, 16, 12);
    gl.uniformMatrix4fv(gl.getUniformLocation(mesh, 'm'), false, mvp);
    gl.uniform3fv(gl.getUniformLocation(mesh, 'lo'), rgb(cssVar('--fade')));
    gl.uniform3fv(gl.getUniformLocation(mesh, 'hi'), rgb(cssVar('--text')));
    gl.drawElements(gl.LINES, idx.length, gl.UNSIGNED_SHORT, 0);

    gl.useProgram(pts);
    gl.bindBuffer(gl.ARRAY_BUFFER, sb);
    const ppl = gl.getAttribLocation(pts, 'p');
    const pcl = gl.getAttribLocation(pts, 'c');
    gl.enableVertexAttribArray(ppl);
    gl.enableVertexAttribArray(pcl);
    gl.vertexAttribPointer(ppl, 3, gl.FLOAT, false, 24, 0);
    gl.vertexAttribPointer(pcl, 3, gl.FLOAT, false, 24, 12);
    gl.uniformMatrix4fv(gl.getUniformLocation(pts, 'm'), false, mvp);
    gl.uniform1f(gl.getUniformLocation(pts, 'size'), 11 * Math.min(2, devicePixelRatio || 1));
    gl.drawArrays(gl.POINTS, 0, t.points.length);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  let drag: { x: number; y: number } | null = null;
  const down = (e: PointerEvent) => {
    drag = { x: e.clientX, y: e.clientY };
    spin = false;
    canvas.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    if (!drag) return;
    yaw += (e.clientX - drag.x) * 0.006;
    pitch = Math.max(0.15, Math.min(1.4, pitch + (e.clientY - drag.y) * 0.006));
    drag = { x: e.clientX, y: e.clientY };
  };
  const up = () => (drag = null);
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    dist = Math.max(1.8, Math.min(5, dist + e.deltaY * 0.002));
  };
  const onTheme = () => {
    place();
    gl.bindBuffer(gl.ARRAY_BUFFER, sb);
    gl.bufferData(gl.ARRAY_BUFFER, sprite, gl.DYNAMIC_DRAW);
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('wheel', wheel, { passive: false });
  addEventListener('swell-theme', onTheme);

  return {
    dispose() {
      cancelAnimationFrame(raf);
      removeEventListener('swell-theme', onTheme);
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('wheel', wheel);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
    screen(i) {
      const p = t.points[i];
      const gi = Math.round(((p.x + 1) / 2) * (N - 1));
      const gj = Math.round(((p.z + 1) / 2) * (N - 1));
      const v = [p.x, t.heights[gj * N + gi] * 0.9 + 0.04, p.z, 1];
      const o = [0, 0, 0, 0];
      for (let r = 0; r < 4; r++) o[r] = mvp[r] * v[0] + mvp[4 + r] * v[1] + mvp[8 + r] * v[2] + mvp[12 + r] * v[3];
      return { x: (o[0] / o[3] / 2 + 0.5) * canvas.clientWidth, y: (0.5 - o[1] / o[3] / 2) * canvas.clientHeight };
    },
    setAuto: (on) => (spin = on),
    nudge(dyaw, dpitch) {
      spin = false;
      yaw += dyaw;
      pitch = Math.max(0.15, Math.min(1.4, pitch + dpitch));
    },
  };
}
