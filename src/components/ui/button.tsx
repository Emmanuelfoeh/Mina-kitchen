import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

/**
 * `default` is the vendor's colour.
 *
 * `--primary` resolves to `--brand`, so the primary button on every storefront
 * belongs to the restaurant serving it. Its text colour is `--brand-ink`,
 * which `brand.ts` computes from measured contrast rather than a lightness
 * guess — on the platform's own default orange, white would be 2.8:1.
 *
 * Hover darkens through `--brand-hover` instead of `bg-primary/90`. Opacity
 * blends the button toward whatever is behind it, so the same hover looked
 * like two different colours on a white card and a tinted section.
 *
 * **Heights step down, not up.** 44px is the floor for a touch target and a
 * phone behind a service counter is where this admin actually gets used, so
 * the control is 44px by default and tightens to 36px from `md` where there
 * is a pointer. Every size was 36px everywhere before.
 */
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:ring-[3px] focus-visible:ring-brand-ring focus-visible:border-ring aria-invalid:ring-destructive/20 aria-invalid:border-destructive",
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-brand-hover',
        destructive:
          'bg-destructive text-white hover:bg-destructive/90 focus-visible:ring-destructive/25',
        outline:
          'border border-input bg-background shadow-xs hover:bg-muted hover:text-foreground',
        secondary:
          'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        /** Brand-coloured text on a brand tint — nav items, chips, quiet CTAs. */
        tinted:
          'bg-brand-subtle text-brand hover:bg-brand-muted border border-transparent',
        ghost: 'hover:bg-muted hover:text-foreground',
        link: 'text-brand underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-11 px-4 py-2 md:h-9 has-[>svg]:px-3',
        sm: 'h-9 rounded-md gap-1.5 px-3 md:h-8 has-[>svg]:px-2.5',
        lg: 'h-12 rounded-md px-6 md:h-10 has-[>svg]:px-4',
        icon: 'size-11 md:size-9',
        'icon-sm': 'size-9 md:size-8',
        'icon-lg': 'size-12 md:size-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

function Button({
  className,
  variant = 'default',
  size = 'default',
  asChild = false,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot : 'button';

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
