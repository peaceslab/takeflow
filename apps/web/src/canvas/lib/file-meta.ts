import type { AssetFileType } from '@canvas/types/asset';

export const MAX_UPLOAD_FILE_SIZE = 50 * 1024 * 1024; // 50MB

export type MediaMetadata = {
  width?: number;
  height?: number;
  duration?: number;
};

const EXT_TO_ASSET_TYPE: Record<string, AssetFileType> = {
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  webp: 'image',
  bmp: 'image',
  heic: 'image',
  heif: 'image',
  avif: 'image',
  tif: 'image',
  tiff: 'image',
  mp4: 'video',
  mov: 'video',
  webm: 'video',
  mkv: 'video',
  avi: 'video',
  m4v: 'video',
  mp3: 'audio',
  wav: 'audio',
  aac: 'audio',
  m4a: 'audio',
  flac: 'audio',
  ogg: 'audio',
  wma: 'audio',
};

function resolveAssetFileTypeFromName(fileName: string): AssetFileType | null {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0 || dot === fileName.length - 1) return null;
  const ext = fileName.slice(dot + 1).toLowerCase();
  return EXT_TO_ASSET_TYPE[ext] ?? null;
}

/** 上传节点标题：去掉最后一个扩展名，`海报.final.png` → `海报.final`。 */
export function fileNameWithoutExtension(fileName: string): string {
  const trimmed = fileName.trim();
  const dot = trimmed.lastIndexOf('.');
  if (dot <= 0) return trimmed;
  const base = trimmed.slice(0, dot).trim();
  return base || trimmed;
}

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  heic: 'image/heic',
  heif: 'image/heif',
  avif: 'image/avif',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  m4v: 'video/x-m4v',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  aac: 'audio/aac',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  wma: 'audio/x-ms-wma',
};

function resolveExtension(fileName: string): string | null {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0 || dot === fileName.length - 1) return null;
  return fileName.slice(dot + 1).toLowerCase();
}

function shouldFallbackToExtension(mimeType: string): boolean {
  const mime = mimeType.trim().toLowerCase();
  return !mime || mime === 'application/octet-stream' || mime.startsWith('application/octet-stream;');
}

export function resolveAssetFileType(file: File): AssetFileType | null {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('audio/')) return 'audio';
  if (!shouldFallbackToExtension(file.type)) return null;
  return resolveAssetFileTypeFromName(file.name);
}

export function resolveUploadContentType(file: File): string {
  if (file.type && !shouldFallbackToExtension(file.type)) return file.type;
  const ext = resolveExtension(file.name);
  if (ext && EXT_TO_MIME[ext]) return EXT_TO_MIME[ext];
  if (file.type) return file.type;
  const fileType = resolveAssetFileTypeFromName(file.name);
  if (fileType === 'image') return 'image/png';
  if (fileType === 'video') return 'video/mp4';
  if (fileType === 'audio') return 'audio/mpeg';
  return 'application/octet-stream';
}

function getImageMetadata(file: File): Promise<MediaMetadata> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(objectUrl);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to load image'));
    };
    img.src = objectUrl;
  });
}

function getVideoMetadata(file: File): Promise<MediaMetadata> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) ? video.duration : undefined;
      const width = video.videoWidth > 0 ? video.videoWidth : undefined;
      const height = video.videoHeight > 0 ? video.videoHeight : undefined;
      resolve({ duration, width, height });
      URL.revokeObjectURL(objectUrl);
      video.src = '';
      video.load();
    };
    video.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to load video metadata'));
      video.src = '';
      video.load();
    };
    video.src = objectUrl;
  });
}

function getAudioMetadata(file: File): Promise<MediaMetadata> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const duration = Number.isFinite(audio.duration) ? audio.duration : undefined;
      resolve({ duration });
      URL.revokeObjectURL(objectUrl);
      audio.src = '';
      audio.load();
    };
    audio.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to load audio metadata'));
      audio.src = '';
      audio.load();
    };
    audio.src = objectUrl;
  });
}

export async function extractMediaMetadata(
  file: File,
  fileType: AssetFileType,
): Promise<MediaMetadata> {
  if (fileType === 'image') return getImageMetadata(file);
  if (fileType === 'video') return getVideoMetadata(file);
  return getAudioMetadata(file);
}
