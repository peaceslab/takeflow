import { IMAGE_RATIOS, type ImageRatio } from "@/lib/image-models";

export type MultiAngleState = {
  rotation: number;
  tilt: number;
  zoom: number;
  wideAngle: boolean;
};

export const MULTI_ANGLE_DEFAULTS: MultiAngleState = {
  rotation: -30,
  tilt: 0.5,
  zoom: 0,
  wideAngle: false,
};

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function clampMultiAngle(state: MultiAngleState): MultiAngleState {
  const rotation = Math.round(clamp(state.rotation, -90, 90));
  const tilt = Math.round(clamp(state.tilt, -1, 1) * 100) / 100;
  const zoom = Math.round(clamp(state.zoom, 0, 10) * 10) / 10;
  return { rotation, tilt, zoom, wideAngle: state.wideAngle };
}

export function tiltToDegrees(tilt: number): number {
  return Math.round(clamp(tilt, -1, 1) * 45);
}

export function formatZoom(zoom: number): string {
  const clamped = Math.round(clamp(zoom, 0, 10) * 10) / 10;
  return Number.isInteger(clamped) ? String(clamped) : clamped.toFixed(1);
}

export function dragMultiAngle(
  state: MultiAngleState,
  deltaX: number,
  deltaY: number,
): MultiAngleState {
  return clampMultiAngle({
    ...state,
    rotation: state.rotation - deltaX * 0.5,
    tilt: state.tilt - deltaY * 0.01,
  });
}

/** 方块朝向：水平与数值相反，俯仰为倾斜乘 45，缩放拉开方块。 */
export function multiAngleCubeTransform(state: MultiAngleState): string {
  const next = clampMultiAngle(state);
  const scale = 1 + next.zoom * 0.1;
  return `rotateX(${next.tilt * 45}deg) rotateY(${-next.rotation}deg) scale3d(${scale}, ${scale}, ${scale})`;
}

/** 方块正倾斜露出底面，对应从下往上看。 */
export function buildMultiAngleLabel(state: MultiAngleState): string {
  const next = clampMultiAngle(state);
  const horizontal =
    next.rotation === 0
      ? "正面视角"
      : next.rotation > 0
        ? `向右旋转 ${next.rotation} 度`
        : `向左旋转 ${Math.abs(next.rotation)} 度`;
  const degrees = tiltToDegrees(next.tilt);
  const pitch =
    degrees === 0 ? "水平视角" : degrees > 0 ? `仰视 ${degrees} 度` : `俯视 ${Math.abs(degrees)} 度`;
  const distance = next.zoom <= 0 ? "保持当前距离" : `向前靠近 ${formatZoom(next.zoom)}`;
  const lens = next.wideAngle ? "广角镜头" : "标准镜头";
  return `多角度：${horizontal}，${pitch}，${distance}，${lens}`;
}

/** 和普通图生图共用模型：只描述新视角，要求保持原图主体。 */
export function buildMultiAnglePrompt(state: MultiAngleState): string {
  return `基于参考图重新生成同一主体的新视角，保持主体、颜色、材质和画面风格一致，不要只做透视变形。${buildMultiAngleLabel(state)}。`;
}

function parseRatio(value: string): number {
  const [w, h] = value.split(":").map(Number);
  return w / h;
}

export function closestImageRatio(width: number, height: number): ImageRatio {
  const target = width / Math.max(1, height);
  let best: ImageRatio = IMAGE_RATIOS[0];
  let bestDiff = Infinity;
  for (const aspect of IMAGE_RATIOS) {
    const diff = Math.abs(parseRatio(aspect) - target);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = aspect;
    }
  }
  return best;
}
