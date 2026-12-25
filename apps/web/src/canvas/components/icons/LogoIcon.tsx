import type { IconProps } from "./TrackpadIcon";

export function LogoIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" {...props}>
      <image href="/takeflow-logo.svg" width="64" height="64" />
    </svg>
  );
}
