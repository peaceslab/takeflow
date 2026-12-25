import type { CubeLut } from "./parseCube";

/** 三线性插值对恒等映射是精确的，2³ 足够；不选预设时用它跑同一条着色器路径。 */
export const IDENTITY_LUT: CubeLut = {
  title: null,
  size: 2,
  domainMin: [0, 0, 0],
  domainMax: [1, 1, 1],
  data: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1]),
};
