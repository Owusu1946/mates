import { Select as BaseSelect } from "@base-ui/react/select";
import { buttonVariants } from "./Button.tsx";
import { Icon } from "./Icon.tsx";

/** A compact choice with the same surface and keyboard behaviour as the app's menus. */
export function Select<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; label: string }) {
  return (
    <BaseSelect.Root items={options} value={value} onValueChange={(next) => next !== null && onChange(next)}>
      <BaseSelect.Trigger aria-label={label} className={buttonVariants({ variant: "outline", size: "default" })}>
        <BaseSelect.Value />
        <BaseSelect.Icon>
          <Icon name="chevronDown" />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner align="end" alignItemWithTrigger={false} sideOffset={6} className="z-50 outline-none">
          <BaseSelect.Popup className="motion-popover min-w-(--anchor-width) origin-(--transform-origin) overflow-hidden rounded-xl border border-line bg-raised p-1 text-sm text-ink shadow-lg shadow-black/10 outline-none dark:shadow-black/50">
            <BaseSelect.List className="max-h-[min(18rem,var(--available-height))] overflow-y-auto scroll-py-1">
              <BaseSelect.Group>
                {options.map((option) => (
                  <BaseSelect.Item key={option.value} value={option.value} className="flex min-h-8 cursor-default items-center gap-4 rounded-lg px-2 outline-none select-none data-highlighted:bg-hover-fill">
                    <BaseSelect.ItemText className="flex-1">{option.label}</BaseSelect.ItemText>
                    <span className="size-4">
                      <BaseSelect.ItemIndicator>
                        <Icon name="check" size={16} />
                      </BaseSelect.ItemIndicator>
                    </span>
                  </BaseSelect.Item>
                ))}
              </BaseSelect.Group>
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}
