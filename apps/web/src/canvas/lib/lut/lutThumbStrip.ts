import type { CubeLut } from "./parseCube";

/** 预设条卡片的位图尺寸。和卡片 CSS 比例一致，播放时不再放大。 */
export const LUT_THUMB_WIDTH = 160;
export const LUT_THUMB_HEIGHT = 90;
/** 一行排开，画完再一次性拷走，避免每张卡都把显卡管线堵住。 */
const LUT_THUMB_ATLAS_COLUMNS = 10;

const VERTEX_SHADER = `#version 300 es
in vec2 a_position;
out vec2 v_uv;
void main() {
  v_uv = vec2(a_position.x * 0.5 + 0.5, 0.5 - a_position.y * 0.5);
  gl_Position = vec4(a_position, 0.0, 1.0);
}`;

// 强度 100、基础调整为 0 时，和主预览着色器的 LUT 采样一致。
// 卡片不带曲线、色轮、HSL，那些只出现在节点预览里。
const FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler2D u_source;
uniform sampler3D u_lut;
uniform float u_size;
uniform vec3 u_domainMin;
uniform vec3 u_domainMax;
in vec2 v_uv;
out vec4 outColor;
vec3 srgbToLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}
vec3 linearToSrgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
void main() {
  vec4 src = texture(u_source, v_uv);
  vec3 pre = linearToSrgb(srgbToLinear(src.rgb));
  vec3 t = clamp((pre - u_domainMin) / (u_domainMax - u_domainMin), 0.0, 1.0);
  vec3 coord = t * ((u_size - 1.0) / u_size) + 0.5 / u_size;
  outColor = vec4(texture(u_lut, coord).rgb, src.a);
}`;

export interface LutThumbTile {
  id: string;
  tile: HTMLCanvasElement;
}

export interface LutThumbStrip {
  /** 这张 LUT 已经在显卡上时直接跳过，播放过程中不能反复上传。 */
  setLut(id: string, lut: CubeLut): void;
  hasLut(id: string): boolean;
  render(source: HTMLCanvasElement, tiles: readonly LutThumbTile[]): void;
  dispose(): void;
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

/**
 * 预设条专用的一个 WebGL 上下文。每张预设的 3D LUT 上传一次后留在显卡上，
 * 之后每帧只上传一张卡片大小的画面，再按已有 LUT 把整排画出来。
 */
export function createLutThumbStrip(
  canvas: HTMLCanvasElement = document.createElement("canvas"),
): LutThumbStrip {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: true,
  });
  if (!gl) throw new Error("COLOR_LUT_WEBGL2_UNSUPPORTED");
  canvas.width = LUT_THUMB_WIDTH * LUT_THUMB_ATLAS_COLUMNS;
  canvas.height = LUT_THUMB_HEIGHT;

  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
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

  const lutTextures = new Map<string, WebGLTexture>();
  const uploaded = new Map<string, CubeLut>();
  const sourceUniform = gl.getUniformLocation(program, "u_source");
  const lutUniform = gl.getUniformLocation(program, "u_lut");
  const sizeUniform = gl.getUniformLocation(program, "u_size");
  const domainMinUniform = gl.getUniformLocation(program, "u_domainMin");
  const domainMaxUniform = gl.getUniformLocation(program, "u_domainMax");

  const uploadLut = (id: string, lut: CubeLut) => {
    let texture = lutTextures.get(id);
    if (!texture) {
      const created = gl.createTexture();
      if (!created) return;
      texture = created;
      lutTextures.set(id, texture);
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, texture);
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
    uploaded.set(id, lut);
  };

  return {
    setLut(id, lut) {
      if (uploaded.get(id) === lut) return;
      uploadLut(id, lut);
    },
    hasLut(id) {
      return uploaded.has(id);
    },
    render(source, tiles) {
      if (gl.isContextLost() || tiles.length === 0) return;
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, sourceTexture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.uniform1i(sourceUniform, 0);
      gl.uniform1i(lutUniform, 1);

      for (let offset = 0; offset < tiles.length; offset += LUT_THUMB_ATLAS_COLUMNS) {
        const drawn: LutThumbTile[] = [];
        const end = Math.min(tiles.length, offset + LUT_THUMB_ATLAS_COLUMNS);
        for (let index = offset; index < end; index += 1) {
          const entry = tiles[index];
          const texture = lutTextures.get(entry.id);
          const lut = uploaded.get(entry.id);
          if (!texture || !lut) continue;
          gl.viewport(drawn.length * LUT_THUMB_WIDTH, 0, LUT_THUMB_WIDTH, LUT_THUMB_HEIGHT);
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_3D, texture);
          gl.uniform1f(sizeUniform, lut.size);
          gl.uniform3fv(domainMinUniform, lut.domainMin);
          gl.uniform3fv(domainMaxUniform, lut.domainMax);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          drawn.push(entry);
        }
        drawn.forEach((entry, index) => {
          if (entry.tile.width !== LUT_THUMB_WIDTH) entry.tile.width = LUT_THUMB_WIDTH;
          if (entry.tile.height !== LUT_THUMB_HEIGHT) entry.tile.height = LUT_THUMB_HEIGHT;
          entry.tile
            .getContext("2d")
            ?.drawImage(
              canvas,
              index * LUT_THUMB_WIDTH,
              0,
              LUT_THUMB_WIDTH,
              LUT_THUMB_HEIGHT,
              0,
              0,
              LUT_THUMB_WIDTH,
              LUT_THUMB_HEIGHT,
            );
        });
      }
    },
    dispose() {
      for (const texture of lutTextures.values()) gl.deleteTexture(texture);
      lutTextures.clear();
      uploaded.clear();
      gl.deleteTexture(sourceTexture);
      gl.deleteProgram(program);
      gl.deleteBuffer(buffer);
      gl.deleteVertexArray(vao);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
