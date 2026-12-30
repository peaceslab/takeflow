'use client';

import { useState, useEffect } from 'react';
import { readableS3Url } from '@canvas/lib/api/storage-backend';
import Image from 'next/image';
import { IconFile, IconImage, IconMusic, IconVideo } from '@/components/icons';
import { AudioWaveform } from '@canvas/components/flow/AudioWaveform';
import { assetGridCoverSource } from '@canvas/lib/assets/assetGridCover';

const DEFAULT_SIZES = '(max-width: 768px) 50vw, (max-width: 1280px) 25vw, 200px';

type AssetGridCoverProps = {
  ossUrl?: string | null;
  fileType?: string | null;
  alt: string;
  width?: number | null;
  height?: number | null;
  priority?: boolean;
  sizes?: string;
};

function FallbackIcon({ fileType }: { fileType?: string | null }) {
  const Icon =
    fileType === 'image'
      ? IconImage
      : fileType === 'video'
        ? IconVideo
        : fileType === 'audio'
          ? IconMusic
          : IconFile;
  return (
    <div className="absolute inset-0 flex items-center justify-center text-muted-foreground">
      <Icon className="h-10 w-10" />
    </div>
  );
}

function ImageGridCover({
  originalUrl,
  thumbUrl,
  alt,
  sizes,
  priority,
}: {
  originalUrl: string;
  thumbUrl: string;
  alt: string;
  sizes: string;
  priority: boolean;
}) {
  const [useOriginal, setUseOriginal] = useState(false);

  return (
    <Image
      src={useOriginal ? originalUrl : thumbUrl}
      alt={alt}
      fill
      sizes={sizes}
      unoptimized
      priority={priority}
      className="object-cover"
      onError={() => {
        if (!useOriginal) setUseOriginal(true);
      }}
    />
  );
}

function VideoGridCover({
  originalUrl,
  posterUrl,
  alt,
  sizes,
  priority,
}: {
  originalUrl: string;
  posterUrl: string;
  alt: string;
  sizes: string;
  priority: boolean;
}) {
  const [mode, setMode] = useState<'poster' | 'video' | 'icon'>('poster');

  if (mode === 'icon') {
    return <FallbackIcon fileType="video" />;
  }

  if (mode === 'video') {
    return (
      <video
        src={originalUrl}
        className="absolute inset-0 h-full w-full object-cover"
        controls={false}
        muted
        playsInline
        preload="metadata"
        onError={() => setMode('icon')}
      />
    );
  }

  return (
    <Image
      src={posterUrl}
      alt={alt}
      fill
      sizes={sizes}
      unoptimized
      priority={priority}
      className="object-cover"
      onError={() => setMode('video')}
    />
  );
}

export function AssetGridCover({
  ossUrl,
  fileType,
  alt,
  width,
  height,
  priority = false,
  sizes = DEFAULT_SIZES,
}: AssetGridCoverProps) {
  const sourceSize =
    width && height ? { width, height } : undefined;
  const source = ossUrl?.trim() ?? '';
  const [resolved, setResolved] = useState<{source: string; url: string}>();
  useEffect(() => {
    if (!/^https?:/.test(source)) return;
    let active = true;
    void readableS3Url(source).then(url => {
      if (active && url && url !== source) setResolved({source, url});
    }).catch(() => undefined);
    return () => { active = false; };
  }, [source]);
  const originalUrl = resolved?.source === source ? resolved.url : source;
  const cover = assetGridCoverSource(fileType, originalUrl, sourceSize);
  // Legacy private objects cannot accept image transformation query parameters.
  if (originalUrl !== source && cover.kind === 'image') cover.src = originalUrl;

  if (cover.kind === 'image' && cover.src && originalUrl) {
    return (
      <ImageGridCover
        key={`${originalUrl}|${cover.src}`}
        originalUrl={originalUrl}
        thumbUrl={cover.src}
        alt={alt}
        sizes={sizes}
        priority={priority}
      />
    );
  }

  if (cover.kind === 'video-poster' && cover.src && originalUrl) {
    return (
      <VideoGridCover
        key={`${originalUrl}|${cover.src}`}
        originalUrl={originalUrl}
        posterUrl={cover.src}
        alt={alt}
        sizes={sizes}
        priority={priority}
      />
    );
  }

  if (cover.kind === 'audio' && cover.src) {
    return (
      <div className="absolute inset-0 bg-linear-to-br from-purple-500/20 to-blue-500/20">
        <AudioWaveform
          src={cover.src}
          className="h-full w-full"
          showPlayerControls={false}
        />
      </div>
    );
  }

  return <FallbackIcon fileType={fileType} />;
}
