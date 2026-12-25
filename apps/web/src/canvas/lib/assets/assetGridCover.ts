import { getOssImageResizeUrl, getOssVideoPosterUrl } from '@canvas/lib/api/oss';

/** 网格封面长边；卡片约 200px，640 兼顾普通屏与 2x。 */
export const ASSET_GRID_COVER_LONG_EDGE = 640;

export type AssetGridCoverKind = 'image' | 'video-poster' | 'audio' | 'empty';

export type AssetGridCoverSource = {
  kind: AssetGridCoverKind;
  /** 网格应加载的 URL；empty 为 null。音频为原始 oss_url（波形需要整段文件）。 */
  src: string | null;
};

/**
 * 网格封面地址：图片走 OSS 缩放，视频走截帧，音频用原始文件画波形。
 * 详情 / 下载仍应使用原始 oss_url。
 */
export function assetGridCoverSource(
  fileType: string | null | undefined,
  ossUrl: string | null | undefined,
  sourceSize?: { width: number; height: number },
): AssetGridCoverSource {
  const url = ossUrl?.trim() ?? '';
  if (!url) {
    return { kind: 'empty', src: null };
  }

  if (fileType === 'image') {
    return {
      kind: 'image',
      src: getOssImageResizeUrl(url, ASSET_GRID_COVER_LONG_EDGE, sourceSize),
    };
  }

  if (fileType === 'video') {
    return {
      kind: 'video-poster',
      src: getOssVideoPosterUrl(url, ASSET_GRID_COVER_LONG_EDGE),
    };
  }

  if (fileType === 'audio') {
    return { kind: 'audio', src: url };
  }

  return { kind: 'empty', src: null };
}
