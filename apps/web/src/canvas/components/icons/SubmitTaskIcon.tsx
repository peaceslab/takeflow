import type { SVGProps } from 'react';
import { cn } from '@canvas/lib/utils';

/**
 * 「提交任务」工具栏图标，对齐 storyboard-03/assets/fig4-submit-task-icon.png：
 * 上方上箭头 + 下方圆角托盘（内含两个小菱形点）。
 */
export function SubmitTaskIcon({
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
      {/* 上箭头：竖线 + 箭头尖 */}
      <path
        d="M12 2.75V12.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M8 6.5L12 2.75L16 6.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* 圆角托盘 */}
      <rect
        x="3.5"
        y="14.5"
        width="17"
        height="6.5"
        rx="2.25"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      {/* 托盘内左侧两个小菱形点 */}
      <path d="M7.25 17.75L8.5 16.5L9.75 17.75L8.5 19L7.25 17.75Z" fill="currentColor" />
      <path d="M10.75 17.75L12 16.5L13.25 17.75L12 19L10.75 17.75Z" fill="currentColor" />
    </svg>
  );
}
