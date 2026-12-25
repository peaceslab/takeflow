import { cn } from "@canvas/lib/utils"

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
interface VisuallyHiddenProps extends React.HTMLAttributes<HTMLSpanElement> {}

const VisuallyHidden = ({ className, ...props }: VisuallyHiddenProps) => {
  return (
    <span
      className={cn(
        "absolute w-px h-px p-0 -m-px overflow-hidden whitespace-nowrap border-0",
        className
      )}
      {...props}
    />
  )
}

export { VisuallyHidden }