import React from "react";
import { cn } from "@canvas/lib/utils";

export interface IconProps extends React.SVGProps<SVGSVGElement> {
  size?: number | string;
  className?: string;
}

export function TrackpadIcon({
  className,
  ...props
}: IconProps) {
  return (
    <svg
      width={13}
      height={19}
      viewBox="0 0 13 19"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("stroke-current", className)}
      strokeWidth="1.2"
      strokeLinejoin="round"
      {...props}
    >
      <path
        d="M0.599976 4.8765C0.599976 2.51471 2.51458 0.600098 4.87637 0.600098H7.7273C10.0891 0.600098 12.0037 2.51471 12.0037 4.8765V13.3237C12.0037 15.6855 10.0891 17.6001 7.7273 17.6001H4.87638C2.51459 17.6001 0.599976 15.6855 0.599976 13.3237V4.8765Z"
        stroke="#CCCCCC"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path
        d="M5.34089 5.67852L6.05362 4.82324L6.05362 9.09964L6.76636 7.81672"
        stroke="#1FA2DC"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
