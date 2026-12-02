import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-normal rounded-md text-sm font-normal cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow hover:bg-primary/90",
        destructive: "bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90",
        outline:
          "border border-input bg-card text-card-foreground shadow-sm hover:bg-accent hover:text-accent-foreground",
        hero: "bg-gradient-gold text-gold-foreground font-extrabold shadow-gold hover:brightness-105 active:scale-[0.98] transition-all",
        glow: "bg-gradient-primary text-primary-foreground font-extrabold shadow-lift hover:brightness-110 active:scale-[0.98] transition-all",
        soft: "bg-secondary text-secondary-foreground font-bold hover:bg-accent",
        glass: "bg-glass text-night-foreground border border-night-foreground/15 hover:bg-night-foreground/10",
        secondary: "bg-secondary text-secondary-foreground shadow-sm hover:bg-secondary/80",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-auto min-h-10 px-4 py-2",
        sm: "h-auto min-h-9 rounded-md px-3 py-1.5 text-xs",
        lg: "h-auto min-h-11 rounded-md px-8 py-2",
        xl: "h-auto min-h-14 rounded-2xl px-6 py-3 text-base [&_svg]:size-5",
        pill: "h-auto min-h-11 rounded-full px-6 py-2 text-sm",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
