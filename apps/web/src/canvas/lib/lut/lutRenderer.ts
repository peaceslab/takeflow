import type { ColorGradeRenderParams } from "@canvas/lib/flow/colorGrade";
import {
  CURVE_TABLE_SIZE,
  buildCurveTable,
  hasColorCurves,
  type ColorCurves,
} from "@canvas/lib/flow/colorCurves";
import { buildHslUniform, hasColorHslAdjustments } from "@canvas/lib/flow/colorHsl";
import { buildWheelUniforms, hasColorWheels } from "@canvas/lib/flow/colorWheels";
import type { CubeLut } from "./parseCube";

export const LUT_VERTEX_SHADER = `#version 300 es
in vec2 a_position;
out vec2 v_uv;
void main() {
  v_uv = vec2(a_position.x * 0.5 + 0.5, 0.5 - a_position.y * 0.5);
  gl_Position = vec4(a_position, 0.0, 1.0);
}`;

export const LUT_FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler2D u_source;
uniform sampler3D u_lut;
uniform sampler2D u_curves;
uniform float u_size;
uniform vec3 u_domainMin;
uniform vec3 u_domainMax;
uniform float u_intensity;
uniform float u_exposure;
uniform float u_temperature;
uniform float u_contrast;
uniform float u_saturation;
uniform bool u_curvesEnabled;
uniform bool u_hslEnabled;
uniform vec3 u_hsl[8];
uniform bool u_wheelsEnabled;
uniform vec3 u_lift;
uniform vec3 u_gamma;
uniform vec3 u_gain;
in vec2 v_uv;
out vec4 outColor;
const float HSL_CENTERS[9] = float[9](0.0, 30.0, 60.0, 120.0, 180.0, 240.0, 270.0, 300.0, 360.0);
vec3 srgbToLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}
vec3 linearToSrgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
vec3 applyCurves(vec3 c) {
  vec3 coord = c * (255.0 / 256.0) + 0.5 / 256.0;
  vec3 master = vec3(
    texture(u_curves, vec2(coord.r, 0.5)).a,
    texture(u_curves, vec2(coord.g, 0.5)).a,
    texture(u_curves, vec2(coord.b, 0.5)).a
  );
  vec3 m = master * (255.0 / 256.0) + 0.5 / 256.0;
  return vec3(
    texture(u_curves, vec2(m.r, 0.5)).r,
    texture(u_curves, vec2(m.g, 0.5)).g,
    texture(u_curves, vec2(m.b, 0.5)).b
  );
}
vec3 rgbToHsv(vec3 c) {
  float maxC = max(c.r, max(c.g, c.b));
  float delta = maxC - min(c.r, min(c.g, c.b));
  float hue = 0.0;
  if (delta > 1e-6) {
    if (maxC == c.r) hue = mod((c.g - c.b) / delta, 6.0);
    else if (maxC == c.g) hue = (c.b - c.r) / delta + 2.0;
    else hue = (c.r - c.g) / delta + 4.0;
    hue *= 60.0;
  }
  return vec3(hue, maxC > 1e-6 ? delta / maxC : 0.0, maxC);
}
vec3 hsvToRgb(vec3 c) {
  vec3 k = mod(vec3(5.0, 3.0, 1.0) + c.x / 60.0, 6.0);
  return c.z - c.z * c.y * clamp(min(k, 4.0 - k), 0.0, 1.0);
}
vec3 applyHsl(vec3 c) {
  vec3 hsv = rgbToHsv(c);
  vec3 delta = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    float start = HSL_CENTERS[i];
    float end = HSL_CENTERS[i + 1];
    if (hsv.x >= start && hsv.x < end) {
      float next = (1.0 - cos(3.14159265 * (hsv.x - start) / (end - start))) * 0.5;
      delta = u_hsl[i] * (1.0 - next) + u_hsl[(i + 1) % 8] * next;
    }
  }
  delta *= smoothstep(0.02, 0.15, hsv.y);
  float hue = mod(hsv.x + delta.x / 100.0 * 30.0, 360.0);
  float saturation = clamp(hsv.y * (1.0 + delta.y / 100.0), 0.0, 1.0);
  vec3 rgb = hsvToRgb(vec3(hue, saturation, hsv.z));
  return linearToSrgb(srgbToLinear(rgb) * exp2(delta.z / 100.0));
}
vec3 applyWheels(vec3 c) {
  vec3 a = c + u_lift * (1.0 - c);
  return clamp(pow(clamp(a * u_gain, 0.0, 1.0), u_gamma), 0.0, 1.0);
}
void main() {
  vec4 src = texture(u_source, v_uv);
  float k = u_temperature / 100.0;
  vec3 whiteBalance = vec3(1.0 + 0.1 * k, 1.0, 1.0 - 0.1 * k);
  vec3 pre = linearToSrgb(srgbToLinear(src.rgb) * exp2(u_exposure) * whiteBalance);
  vec3 t = clamp((pre - u_domainMin) / (u_domainMax - u_domainMin), 0.0, 1.0);
  vec3 coord = t * ((u_size - 1.0) / u_size) + 0.5 / u_size;
  vec3 graded = texture(u_lut, coord).rgb;
  vec3 color = mix(pre, graded, u_intensity);
  color = (color - 0.5) * exp2(u_contrast / 100.0) + 0.5;
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(vec3(luma), color, 1.0 + u_saturation / 100.0);
  color = clamp(color, 0.0, 1.0);
  if (u_wheelsEnabled) color = applyWheels(color);
  if (u_curvesEnabled) color = applyCurves(color);
  if (u_hslEnabled) color = applyHsl(color);
  outColor = vec4(clamp(color, 0.0, 1.0), src.a);
}`;

export interface LutRenderer {
  readonly canvas: HTMLCanvasElement;
  setLut(lut: CubeLut): void;
  render(source: TexImageSource, width: number, height: number, grade: ColorGradeRenderParams): void;
  /** 同步查询 GPU 状态，会阻塞管线；只在导出前或视频首帧调用，不要逐帧调用。 */
  assertRendered(width: number, height: number): void;
  dispose(): void;
}

let webgl2Supported: boolean | undefined;

export function isWebGL2Supported(): boolean {
  if (webgl2Supported !== undefined) return webgl2Supported;
  if (typeof document === "undefined") return false;
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    webgl2Supported = Boolean(gl);
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    webgl2Supported = false;
  }
  return webgl2Supported;
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("COLOR_LUT_SHADER_FAILED");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`COLOR_LUT_SHADER_FAILED: ${log ?? ""}`);
  }
  return shader;
}

function link(gl: WebGL2RenderingContext): WebGLProgram {
  const vertex = compile(gl, gl.VERTEX_SHADER, LUT_VERTEX_SHADER);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, LUT_FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (!program) throw new Error("COLOR_LUT_SHADER_FAILED");
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`COLOR_LUT_SHADER_FAILED: ${gl.getProgramInfoLog(program) ?? ""}`);
  }
  return program;
}

export function createLutRenderer(
  canvas: HTMLCanvasElement = document.createElement("canvas"),
): LutRenderer {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: true,
  });
  if (!gl) throw new Error("COLOR_LUT_WEBGL2_UNSUPPORTED");

  const program = link(gl);
  const vao = gl.createVertexArray();
  const buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "a_position");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const sourceTexture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, sourceTexture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const lutTexture = gl.createTexture();
  const curvesTexture = gl.createTexture();
  const uploadCurves = (table: Float32Array) => {
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, curvesTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    // A 通道存的是亮度曲线，不是透明度，上传时不能被预乘。
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, CURVE_TABLE_SIZE, 1, 0, gl.RGBA, gl.FLOAT, table);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };
  uploadCurves(buildCurveTable(undefined));
  let appliedCurves: ColorCurves | undefined;
  let curvesEnabled = false;
  const uniforms = {
    source: gl.getUniformLocation(program, "u_source"),
    lut: gl.getUniformLocation(program, "u_lut"),
    size: gl.getUniformLocation(program, "u_size"),
    domainMin: gl.getUniformLocation(program, "u_domainMin"),
    domainMax: gl.getUniformLocation(program, "u_domainMax"),
    intensity: gl.getUniformLocation(program, "u_intensity"),
    exposure: gl.getUniformLocation(program, "u_exposure"),
    temperature: gl.getUniformLocation(program, "u_temperature"),
    contrast: gl.getUniformLocation(program, "u_contrast"),
    saturation: gl.getUniformLocation(program, "u_saturation"),
    curves: gl.getUniformLocation(program, "u_curves"),
    curvesEnabled: gl.getUniformLocation(program, "u_curvesEnabled"),
    hsl: gl.getUniformLocation(program, "u_hsl"),
    hslEnabled: gl.getUniformLocation(program, "u_hslEnabled"),
    wheelsEnabled: gl.getUniformLocation(program, "u_wheelsEnabled"),
    lift: gl.getUniformLocation(program, "u_lift"),
    gamma: gl.getUniformLocation(program, "u_gamma"),
    gain: gl.getUniformLocation(program, "u_gain"),
  };
  const maxViewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
  const maxEdge = Math.min(
    gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
    maxViewport[0],
    maxViewport[1],
  );
  let current: CubeLut | null = null;

  return {
    canvas,
    setLut(lut) {
      current = lut;
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_3D, lutTexture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage3D(
        gl.TEXTURE_3D,
        0,
        gl.RGB16F,
        lut.size,
        lut.size,
        lut.size,
        0,
        gl.RGB,
        gl.FLOAT,
        lut.data,
      );
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    },
    render(source, width, height, grade) {
      if (!current) throw new Error("COLOR_LUT_NOT_LOADED");
      if (gl.isContextLost()) throw new Error("COLOR_LUT_RENDER_FAILED");
      if (width > maxEdge || height > maxEdge) throw new Error("COLOR_LUT_IMAGE_TOO_LARGE");
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      gl.viewport(0, 0, width, height);
      gl.useProgram(program);
      gl.bindVertexArray(vao);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, sourceTexture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_3D, lutTexture);
      gl.uniform1i(uniforms.source, 0);
      gl.uniform1i(uniforms.lut, 1);
      gl.uniform1f(uniforms.size, current.size);
      gl.uniform3fv(uniforms.domainMin, current.domainMin);
      gl.uniform3fv(uniforms.domainMax, current.domainMax);
      gl.uniform1f(uniforms.intensity, grade.intensity);
      gl.uniform1f(uniforms.exposure, grade.adjustments.exposure);
      gl.uniform1f(uniforms.temperature, grade.adjustments.temperature);
      gl.uniform1f(uniforms.contrast, grade.adjustments.contrast);
      gl.uniform1f(uniforms.saturation, grade.adjustments.saturation);
      if (grade.curves !== appliedCurves) {
        appliedCurves = grade.curves;
        curvesEnabled = hasColorCurves(grade.curves);
        if (curvesEnabled) uploadCurves(buildCurveTable(grade.curves));
      }
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, curvesTexture);
      gl.uniform1i(uniforms.curves, 2);
      gl.uniform1i(uniforms.curvesEnabled, curvesEnabled ? 1 : 0);
      const hslEnabled = hasColorHslAdjustments(grade.hsl);
      gl.uniform1i(uniforms.hslEnabled, hslEnabled ? 1 : 0);
      if (hslEnabled) gl.uniform3fv(uniforms.hsl, buildHslUniform(grade.hsl));
      const wheelsEnabled = hasColorWheels(grade.wheels);
      gl.uniform1i(uniforms.wheelsEnabled, wheelsEnabled ? 1 : 0);
      if (wheelsEnabled) {
        const wheels = buildWheelUniforms(grade.wheels);
        gl.uniform3fv(uniforms.lift, wheels.lift);
        gl.uniform3fv(uniforms.gamma, wheels.gamma);
        gl.uniform3fv(uniforms.gain, wheels.gain);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    assertRendered(width: number, height: number): void {
      if (gl.isContextLost()) throw new Error("COLOR_LUT_RENDER_FAILED");
      if (gl.getError() !== gl.NO_ERROR) throw new Error("COLOR_LUT_RENDER_FAILED");
      // 浏览器在显存不足时会静默缩小 drawing buffer，导出的就不是原尺寸。
      if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height) {
        throw new Error("COLOR_LUT_IMAGE_TOO_LARGE");
      }
    },
    dispose() {
      gl.deleteTexture(sourceTexture);
      gl.deleteTexture(lutTexture);
      gl.deleteTexture(curvesTexture);
      gl.deleteBuffer(buffer);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
