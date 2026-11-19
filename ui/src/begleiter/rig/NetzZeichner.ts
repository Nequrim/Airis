// Zeichnet die Figur als verformtes Netz mit WebGL2: Skinning im Vertex-Shader (bis zu 4 Knochen je Ecke), Textur mit
// Mipmaps und vormultipliziertem Alpha (glatte Kanten in jeder Größe), Erscheinen/Glitch im Fragment-Shader.
import { EBENEN, KNOCHEN, netzAusAlpha, netzGewichte, type Affin, type Ebene, type NetzProfil } from './netz';
import type { Punkt } from './rigTeile';

const VS = `#version 300 es
in vec2 aPos; in vec4 aKn; in vec4 aGew;
uniform mat3 uK[${KNOCHEN.length}];
uniform vec2 uLog; uniform vec4 uProj;
// Blickrichtung: x um die Körpermitte gestreckt (1 = wie im Bild, −1 = gespiegelt, dazwischen = beim Umdrehen)
uniform vec2 uSpiegel;
out vec2 vUv; out vec2 vRuhe;
void main() {
  vec2 p = vec2(0.0);
  for (int i = 0; i < 4; i++) p += aGew[i] * (uK[int(aKn[i] + 0.5)] * vec3(aPos, 1.0)).xy;
  p.x = uSpiegel.x + (p.x - uSpiegel.x) * uSpiegel.y;
  vUv = aPos / uLog; vRuhe = aPos;
  gl_Position = vec4(p.x * uProj.x + uProj.z, p.y * uProj.y + uProj.w, 0.0, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
in vec2 vUv; in vec2 vRuhe;
uniform sampler2D uT; uniform float uAlpha, uWisch, uVersatz, uHue; uniform vec2 uLog;
out vec4 farbe;
vec3 drehe(vec3 c, float a) {
  vec3 y = mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312) * c;
  float h = atan(y.z, y.y) + a, l = length(y.yz);
  return mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703) * vec3(y.x, l * cos(h), l * sin(h));
}
void main() {
  if (vRuhe.y > uWisch) discard;
  vec4 c = texture(uT, vUv);
  if (uVersatz > 0.0) {
    vec2 d = vec2(uVersatz / uLog.x, 0.0);
    vec4 r = texture(uT, vUv - d), b = texture(uT, vUv + d);
    c = vec4(max(c.r, r.r), c.g, max(c.b, b.b), max(c.a, max(r.a, b.a)));
  }
  if (uHue != 0.0 && c.a > 0.0) c.rgb = clamp(drehe(c.rgb / c.a, uHue), 0.0, 1.0) * c.a;
  farbe = c * uAlpha;
}`;

interface EbeneGL { vao: WebGLVertexArrayObject; tex: WebGLTexture; anzahl: number; typ: number }

export interface NetzBild {
  /** Knochen-Weltmatrizen in Bildeinheiten */
  matrizen: Affin[];
  /** Pixelgröße der Leinwand und Abbildung Bildeinheit → Pixel: px = (x + ox) · skala */
  b: number; h: number; skala: number; ox: number; oy: number;
  alpha: number;
  /** nur Bildzeilen oberhalb davon (Bildeinheiten, Ruhelage) zeigen – Scanline-Wisch beim Erscheinen */
  wisch: number;
  versatz: number;
  farbDrehung: number;
  /** Spiegelachse (Bildeinheiten) und Faktor (1 … −1) */
  spiegel?: [number, number];
}

function pfad(ctx: CanvasRenderingContext2D, p: Punkt[], k: number) {
  ctx.beginPath(); ctx.moveTo(p[0][0] * k, p[0][1] * k);
  for (let i = 1; i < p.length; i++) ctx.lineTo(p[i][0] * k, p[i][1] * k);
  ctx.closePath();
}

/** Ebenen aus dem Bild schneiden (in voller Bildauflösung, Ränder 1 px weich). */
export function ebenenSchneiden(bild: HTMLImageElement, np: NetzProfil, logB: number, logH: number): Record<Ebene, HTMLCanvasElement> {
  const W = bild.naturalWidth, H = bild.naturalHeight, k = W / logB;
  const neu = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; const ctx = c.getContext('2d')!; ctx.drawImage(bild, 0, 0, W, H); return { c, ctx }; };
  const weich = `blur(${(0.7 * k).toFixed(2)}px)`;

  const koerper = neu();
  koerper.ctx.globalCompositeOperation = 'destination-out';
  koerper.ctx.filter = weich;
  // Arm unterhalb der Schulter und Schweif außerhalb der Wurzel herausnehmen (sie haben eigene Ebenen)
  koerper.ctx.save(); koerper.ctx.beginPath(); koerper.ctx.rect(0, np.arm.behalten * k, W, H); koerper.ctx.clip();
  pfad(koerper.ctx, np.arm.umriss, k); koerper.ctx.fill(); koerper.ctx.restore();
  koerper.ctx.save(); koerper.ctx.beginPath(); koerper.ctx.rect(np.schweif.behaltenX * k, 0, W, H); koerper.ctx.clip();
  pfad(koerper.ctx, np.schweif.umriss, k); koerper.ctx.fill(); koerper.ctx.restore();

  const nur = (umriss: Punkt[]) => {
    const e = neu();
    e.ctx.globalCompositeOperation = 'destination-in';
    e.ctx.filter = weich;
    pfad(e.ctx, umriss, k); e.ctx.fill();
    return e.c;
  };
  void logH;
  return { koerper: koerper.c, arm: nur(np.arm.umriss), schweif: nur(np.schweif.umriss) };
}

function alphaIn(c: HTMLCanvasElement, b: number, h: number): Uint8Array {
  const k = document.createElement('canvas'); k.width = b; k.height = h;
  const ctx = k.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(c, 0, 0, b, h);
  const d = ctx.getImageData(0, 0, b, h).data, a = new Uint8Array(b * h);
  for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
  return a;
}

export class NetzZeichner {
  private constructor(private gl: WebGL2RenderingContext, private prog: WebGLProgram, private ebenen: Record<Ebene, EbeneGL>,
    private ort: Record<string, WebGLUniformLocation | null>, private logB: number, private logH: number) {}

  /** null = kein WebGL2 (dann zeichnet RigFigur wie bisher auf dem Canvas) */
  static erstellen(leinwand: HTMLCanvasElement, bild: HTMLImageElement, np: NetzProfil, logB: number, logH: number): NetzZeichner | null {
    const gl = leinwand.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: true });
    if (!gl) return null;
    const shader = (typ: number, q: string) => {
      const s = gl.createShader(typ)!; gl.shaderSource(s, q); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'Shader');
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
    gl.bindAttribLocation(prog, 0, 'aPos'); gl.bindAttribLocation(prog, 1, 'aKn'); gl.bindAttribLocation(prog, 2, 'aGew');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'Programm');

    const bilder = ebenenSchneiden(bild, np, logB, logH);
    const ebenen = {} as Record<Ebene, EbeneGL>;
    for (const e of EBENEN) {
      const netz = netzAusAlpha(alphaIn(bilder[e], logB, logH), logB, logH, np.zelle);
      const { knochen, gewicht } = netzGewichte(e, netz.ecken, np);
      const vao = gl.createVertexArray()!; gl.bindVertexArray(vao);
      const puffer = (daten: Float32Array, ort: number, groesse: number) => {
        const p = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, p); gl.bufferData(gl.ARRAY_BUFFER, daten, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(ort); gl.vertexAttribPointer(ort, groesse, gl.FLOAT, false, 0, 0);
      };
      puffer(netz.ecken, 0, 2); puffer(knochen, 1, 4); puffer(gewicht, 2, 4);
      const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, netz.dreiecke, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      const tex = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bilder[e]);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      ebenen[e] = { vao, tex, anzahl: netz.dreiecke.length, typ: netz.dreiecke instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT };
    }
    const ort: Record<string, WebGLUniformLocation | null> = {};
    for (const n of ['uK', 'uLog', 'uProj', 'uT', 'uAlpha', 'uWisch', 'uVersatz', 'uHue', 'uSpiegel']) ort[n] = gl.getUniformLocation(prog, n);
    return new NetzZeichner(gl, prog, ebenen, ort, logB, logH);
  }

  /** Anzahl Ecken/Dreiecke (für Tests in der Vorschau) */
  groesse() { return Object.fromEntries(EBENEN.map((e) => [e, this.ebenen[e].anzahl / 3])); }

  zeichne(z: NetzBild) {
    const { gl } = this;
    const c = gl.canvas as HTMLCanvasElement;
    if (c.width !== z.b || c.height !== z.h) { c.width = z.b; c.height = z.h; }
    gl.viewport(0, 0, z.b, z.h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (z.alpha <= 0.001) return;
    gl.useProgram(this.prog);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const m = new Float32Array(KNOCHEN.length * 9);
    z.matrizen.forEach((a, i) => m.set([a[0], a[1], 0, a[2], a[3], 0, a[4], a[5], 1], i * 9));
    gl.uniformMatrix3fv(this.ort.uK, false, m);
    gl.uniform2f(this.ort.uLog, this.logB, this.logH);
    gl.uniform4f(this.ort.uProj, (2 * z.skala) / z.b, (-2 * z.skala) / z.h, (2 * z.ox * z.skala) / z.b - 1, 1 - (2 * z.oy * z.skala) / z.h);
    gl.uniform1i(this.ort.uT, 0);
    gl.uniform1f(this.ort.uAlpha, z.alpha); gl.uniform1f(this.ort.uWisch, z.wisch);
    gl.uniform1f(this.ort.uVersatz, z.versatz); gl.uniform1f(this.ort.uHue, z.farbDrehung);
    gl.uniform2f(this.ort.uSpiegel, z.spiegel?.[0] ?? 0, z.spiegel?.[1] ?? 1);
    gl.activeTexture(gl.TEXTURE0);
    for (const e of EBENEN) {
      const eb = this.ebenen[e];
      gl.bindTexture(gl.TEXTURE_2D, eb.tex);
      gl.bindVertexArray(eb.vao);
      gl.drawElements(gl.TRIANGLES, eb.anzahl, eb.typ, 0);
    }
    gl.bindVertexArray(null);
  }

  freigeben() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
