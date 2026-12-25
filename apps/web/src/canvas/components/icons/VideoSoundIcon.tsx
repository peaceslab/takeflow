import React from "react";
import { cn } from "@canvas/lib/utils";
import type { IconProps } from "./TrackpadIcon";

interface VideoSoundIconProps extends IconProps {
  muted?: boolean;
}

export function VideoSoundIcon({
  size = 16,
  className,
  muted = false,
  ...props
}: VideoSoundIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("select-none transition-all duration-300", className)}
      {...props}
    >
      <path
        d="M6 15h-2a1 1 0 0 1 -1 -1v-4a1 1 0 0 1 1 -1h2l3.5 -4.5a.8 .8 0 0 1 1.5 .5v14a.8 .8 0 0 1 -1.5 .5l-3.5 -4.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="transition-colors duration-300"
      />
      <path
        d="M15 8a5 5 0 0 1 0 8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="transition-colors duration-300"
      />
      <path
        d="M17.7 5a9 9 0 0 1 0 14"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="transition-colors duration-300"
      />
      <line
        x1="2"
        y1="2"
        x2="22"
        y2="22"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        style={{
          strokeDasharray: 30,
          strokeDashoffset: muted ? 0 : 30,
          transition: "stroke-dashoffset 300ms ease-out",
        }}
      />
    </svg>
  );
}
