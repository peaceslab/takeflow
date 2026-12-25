import type { SVGProps } from 'react';
import { cn } from '@canvas/lib/utils';

/**
 * 「导入画布」图标：下方圆角托盘 + 向下箭头（与提交图标镜像）。
 */
export function ImportCanvasIcon({
  size = 16,
  className,
  ...props
}: SVGProps<SVGSVGElement> & { size?: number | string }) {
  const dim = typeof size === 'number' ? size : undefined;
  return (
    <svg
      width={dim}
      height={dim}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('shrink-0', className)}
      aria-hidden
      {...props}
    >
      <path
        d="M12 13.5V3.75"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M8 9.75L12 13.5L16 9.75"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="3.5"
        y="14.5"
        width="17"
        height="6.5"
        rx="2.25"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <path d="M7.25 17.75L8.5 16.5L9.75 17.75L8.5 19L7.25 17.75Z" fill="currentColor" />
      <path d="M10.75 17.75L12 16.5L13.25 17.75L12 19L10.75 17.75Z" fill="currentColor" />
    </svg>
  );
}
