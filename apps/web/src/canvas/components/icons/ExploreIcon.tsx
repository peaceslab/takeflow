import React from "react";
import { cn } from "@canvas/lib/utils";
import type { IconProps } from "./TrackpadIcon";

export function ExploreIcon({ size = 18, className, ...props }: IconProps) {
  const width = typeof size === "number" ? size : size;
  const height =
    typeof size === "number" ? (size * 16) / 17 : size;

  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 17 16"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("text-inherit", className)}
      {...props}
    >
      <path
        d="M13.6118 8.72809C15.3309 10.4132 16.2714 11.8807 15.9309 12.5901C15.3721 13.7408 11.5935 12.3859 7.48942 9.56511C3.38681 6.7443 0.511233 3.52468 1.06925 2.37476C1.41726 1.65754 3.26381 2.02482 5.42161 3.00922"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M3.33333 7.99998C3.33333 8.61282 3.45404 9.21965 3.68856 9.78584C3.92308 10.352 4.26683 10.8665 4.70017 11.2998C5.13351 11.7332 5.64796 12.0769 6.21414 12.3114C6.78033 12.5459 7.38716 12.6666 8 12.6666C8.61283 12.6666 9.21967 12.5459 9.78586 12.3114C10.352 12.0769 10.8665 11.7332 11.2998 11.2998C11.7332 10.8665 12.0769 10.352 12.3114 9.78584C12.546 9.21965 12.6667 8.61282 12.6667 7.99998C12.6667 7.38714 12.546 6.78031 12.3114 6.21412C12.0769 5.64794 11.7332 5.13349 11.2998 4.70015C10.8665 4.26681 10.352 3.92306 9.78586 3.68854C9.21967 3.45402 8.61283 3.33331 8 3.33331C7.38716 3.33331 6.78033 3.45402 6.21414 3.68854C5.64796 3.92306 5.13351 4.26681 4.70017 4.70015C4.26683 5.13349 3.92308 5.64794 3.68856 6.21412C3.45404 6.78031 3.33333 7.38714 3.33333 7.99998Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

