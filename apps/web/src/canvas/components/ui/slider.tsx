"use client"

import * as React from "react"
import * as SliderPrimitive from "@radix-ui/react-slider"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@canvas/lib/utils"

const sliderTrackVariants = cva(
  "relative w-full grow overflow-hidden rounded-full",
  {
    variants: {
      variant: {
        default: "h-1.5 bg-muted",
        director: "h-1 bg-[#4F4F4F]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
)

const sliderRangeVariants = cva("absolute h-full", {
  variants: {
    variant: {
      default: "bg-white",
      director: "bg-[#00C2FF]",
    },
  },
  defaultVariants: {
    variant: "default",
  },
})

const sliderThumbVariants = cva(
  "block border-0 transition-colors focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default:
          "h-4 w-4 rounded-full bg-white shadow-md ring-offset-background focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        director:
          "h-2.5 w-5 rounded-full bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.35)] focus-visible:ring-2 focus-visible:ring-[#00C2FF]/40",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
)

export interface SliderProps
  extends React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root>,
    VariantProps<typeof sliderTrackVariants> {}

const Slider = React.forwardRef<
  React.ElementRef<typeof SliderPrimitive.Root>,
  SliderProps
>(({ className, variant, ...props }, ref) => (
  <SliderPrimitive.Root
    ref={ref}
    className={cn(
      "relative flex w-full touch-none select-none items-center",
      variant === "director" && "min-h-5",
      className,
    )}
    {...props}
  >
    <SliderPrimitive.Track className={sliderTrackVariants({ variant })}>
      <SliderPrimitive.Range className={sliderRangeVariants({ variant })} />
    </SliderPrimitive.Track>
    <SliderPrimitive.Thumb className={sliderThumbVariants({ variant })} />
  </SliderPrimitive.Root>
))
Slider.displayName = SliderPrimitive.Root.displayName

const DirectorSlider = React.forwardRef<
  React.ElementRef<typeof SliderPrimitive.Root>,
  Omit<SliderProps, "variant">
>((props, ref) => <Slider ref={ref} variant="director" {...props} />)
DirectorSlider.displayName = "DirectorSlider"

export { Slider, DirectorSlider }
