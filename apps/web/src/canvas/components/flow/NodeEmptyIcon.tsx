import type { ComponentType } from "react";

/** 节点还没有产出时，居中显示的类型小图标 */
export function NodeEmptyIcon({
  icon: Icon,
}: {
  icon: ComponentType<{ className?: string; strokeWidth?: number; "aria-hidden"?: boolean }>;
}) {
  return (
    <div className="pointer-events-none flex h-full items-center justify-center">
      <Icon className="size-5 text-zinc-500" strokeWidth={1.5} aria-hidden />
    </div>
  );
}
