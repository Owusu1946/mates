import type { ReactNode } from "react";
import { cn } from "../lib/utils.ts";

export { Select } from "../components/ui/Select.tsx";


export function SettingsPage({ title, description, children, actions, className }: { title: string; description?: string; children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cn("mx-auto flex max-w-2xl flex-col gap-7 px-5 py-5 min-[850px]:px-7", className)}>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">{title}</h2>
          {description && <p className="mt-0.5 text-sm text-ink-soft">{description}</p>}
        </div>
        {actions}
      </header>
      {children}
    </div>
  );
}

export function Group({ title, description, children, className }: { title?: string; description?: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("flex flex-col gap-2", className)}>
      {(title || description) && (
        <div className="px-1">
          {title && <h3 className="text-sm font-medium">{title}</h3>}
          {description && <p className="text-xs text-ink-soft">{description}</p>}
        </div>
      )}
      <div className="settings-group divide-y divide-line rounded-surface border border-line">{children}</div>
    </section>
  );
}

export function Row({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center gap-4 px-3.5 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="text-sm wrap-anywhere">{label}</div>
        {hint && <div className="text-xs text-ink-soft wrap-anywhere">{hint}</div>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
}
