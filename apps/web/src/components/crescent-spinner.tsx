type CrescentSpinnerProps = {
  className?: string;
  size?: number;
  label?: string;
};

/** 月牙转圈：细月牙绕圆心旋转。 */
export function CrescentSpinner({ className, size = 28, label }: CrescentSpinnerProps) {
  return (
    <span
      className={`inline-flex items-center justify-center text-white ${className ?? ""}`}
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <svg
        viewBox="0 0 32 32"
        width={size}
        height={size}
        className="tf-crescent-spin"
        fill="none"
        aria-hidden
      >
        <path
          fill="currentColor"
          d="M22.7 6.05A12 12 0 1 0 22.7 25.95A10.2 10.2 0 0 1 22.7 6.05Z"
        />
      </svg>
    </span>
  );
}
