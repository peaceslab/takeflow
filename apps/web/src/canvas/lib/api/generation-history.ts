/**
 * 生成历史：模型生成过的图片、视频、音频
 */

import { $delete, $get } from "./fetch";
import type { Asset, AssetFileType } from "@canvas/types/asset";

export type GenerationHistoryPage = {
  data: Asset[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
  /** 当前画布范围内各类型的数量，不受类型筛选影响 */
  counts: { all: number; image: number; video: number; audio: number };
};

export async function getGenerationHistory(params: {
  fileType?: AssetFileType;
  projectId?: string;
  page?: number;
  limit?: number;
}): Promise<GenerationHistoryPage> {
  return $get("/generation-history", { params });
}

export async function deleteGenerationHistoryItem(assetId: string): Promise<void> {
  return $delete(`/assets/${assetId}`);
}
