import React from 'react';
import { Button } from '@canvas/components/ui/button';

interface CameraIconProps {
  isEnabled?: boolean;
  onToggle?: (e?: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
}

export const CameraIcon: React.FC<CameraIconProps> = ({
  isEnabled = true,
  onToggle,
  className = ""
}) => {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      onClick={onToggle}
      className={`select-none transition-all duration-300 ${className} ${onToggle ? 'cursor-pointer' : 'cursor-default'}`}
    >
      <svg
        width="20"
        height="19"
        viewBox="0 0 20 19"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="select-none transition-all duration-300 w-5 h-5"
      >
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M0.352344 4.82589C0.119727 5.38128 8.00038e-09 5.97654 1.08497e-08 6.57769V9.89194C-1.86028e-05 10.0122 0.0239129 10.1313 0.0704281 10.2423C0.116943 10.3534 0.185131 10.4544 0.271097 10.5394C0.357063 10.6244 0.459124 10.6919 0.571451 10.7379C0.683778 10.7839 0.80417 10.8076 0.925754 10.8076C1.04734 10.8076 1.16773 10.7839 1.28006 10.7379C1.39238 10.6919 1.49445 10.6244 1.58041 10.5394C1.66638 10.4544 1.73457 10.3534 1.78108 10.2423C1.8276 10.1313 1.85153 10.0122 1.85151 9.89194V6.57769C1.85151 5.84925 2.14411 5.15063 2.66495 4.63554C3.18579 4.12045 3.8922 3.83108 4.62877 3.83108H11.8747C12.6112 3.83108 13.3176 4.12045 13.8385 4.63554C14.3593 5.15063 14.6519 5.84925 14.6519 6.57769V13.2044C14.6519 13.9328 14.3593 14.6314 13.8385 15.1465C13.3176 15.6616 12.6112 15.951 11.8747 15.951H6.42011C6.29852 15.951 6.17813 15.9746 6.06579 16.0206C5.95346 16.0666 5.85139 16.1341 5.76541 16.2191C5.67943 16.3041 5.61123 16.405 5.56469 16.5161C5.51816 16.6272 5.49421 16.7463 5.49421 16.8665C5.49421 16.9868 5.51816 17.1058 5.56469 17.2169C5.61123 17.328 5.67943 17.4289 5.76541 17.514C5.85139 17.599 5.95346 17.6664 6.06579 17.7124C6.17813 17.7584 6.29852 17.7821 6.42011 17.7821H11.8747C12.9604 17.7819 14.0115 17.4044 14.8444 16.7156C15.6772 16.0268 16.2389 15.0705 16.4312 14.0137L17.0885 14.4678C18.3151 15.3156 20 14.4477 20 12.9672V6.81482C20 5.33439 18.3151 4.46555 17.0885 5.31425L16.4312 5.76836C16.2389 4.7116 15.6772 3.75527 14.8444 3.06647C14.0115 2.37767 12.9604 2.00019 11.8747 2H4.62877C4.02091 2 3.41901 2.11841 2.85742 2.34846C2.29583 2.57851 1.78556 2.9157 1.35574 3.34078C0.925915 3.76585 0.584962 4.27049 0.352344 4.82589ZM16.609 11.7764C16.6778 11.9071 16.7775 12.0194 16.8996 12.1039C17.4282 12.469 18.1494 12.0907 18.1494 11.4483V8.3338C18.1494 7.69137 17.4282 7.31303 16.8996 7.67817C16.7775 7.76261 16.6778 7.87495 16.609 8.00565C16.5402 8.13635 16.5043 8.28155 16.5044 8.42891V11.3531C16.5043 11.5005 16.5402 11.6457 16.609 11.7764Z"
          className="transition-colors duration-300 fill-primary"
        />
        <ellipse
          cx="4.15272"
          cy="6.64781"
          rx="1.15272"
          ry="1.14"
          className="transition-all duration-300 fill-foreground"
        />
        <foreignObject x="0" y="10" width="20" height="10">
          <div className="absolute left-0 top-0 w-full h-full italic font-extrabold text-[6px] leading-none"
               style={{ fontFamily: 'Inter, sans-serif' }}>
            <span
              className={`absolute left-0 top-0 transition-all duration-300 transform text-foreground ${
                isEnabled ? 'opacity-0 -translate-y-1' : 'opacity-100 translate-y-0'
              }`}
            >
              OFF
            </span>
            <span
              className={`absolute left-0 top-0 transition-all duration-300 transform text-foreground ${
                isEnabled ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-1'
              }`}
            >
              ON
            </span>
          </div>
        </foreignObject>
        <line
          x1="0.7"
          y1="1"
          x2="19"
          y2="18.3"
          className="stroke-foreground"
          strokeWidth="2"
          strokeLinecap="round"
          style={{
            strokeDasharray: '25',
            strokeDashoffset: isEnabled ? '25' : '0',
            opacity: isEnabled ? 0 : 1,
            transition: 'stroke-dashoffset 300ms ease-out, opacity 300ms ease-out'
          }}
        />
      </svg>
    </Button>
  );
};