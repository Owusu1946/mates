import { Checkbox as BaseCheckbox } from "@base-ui/react/checkbox";
import type { ComponentProps } from "react";
import { cn } from "../../lib/utils.ts";
import { Icon } from "./Icon.tsx";

/** A labelled checkbox uses the app's colours, including its checked and focus states. */
export function Checkbox({ className, ...props }: ComponentProps<typeof BaseCheckbox.Root>) {
  return (
    <BaseCheckbox.Root {...props} className={cn("flex size-4 shrink-0 items-center justify-center rounded-sm border border-field-line bg-raised text-brand-ink outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-canvas data-checked:border-brand data-checked:bg-brand data-disabled:cursor-not-allowed data-disabled:opacity-64", className)}>
      <BaseCheckbox.Indicator className="flex">
        <Icon name="check" size={12} />
      </BaseCheckbox.Indicator>
    </BaseCheckbox.Root>
  );
}
