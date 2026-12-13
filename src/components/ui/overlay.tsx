import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/* ---------- Dialog ---------- */
export const Dialog = DialogPrimitive.Root;

export function DialogContent({
  title,
  description,
  children,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="theme-clinic fixed inset-0 z-50 bg-[rgb(23_32_51/0.4)] backdrop-blur-[2px] data-[state=open]:animate-[fade-in_200ms_var(--ease-out)]" />
      <DialogPrimitive.Content
        className={cn(
          "theme-clinic fixed left-1/2 top-1/2 z-50 w-[calc(100vw-32px)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line bg-surface p-6 shadow-lift",
          "data-[state=open]:animate-[dialog-in_260ms_var(--ease-out)]",
          className,
        )}
      >
        <div className="mb-4 pr-8">
          <DialogPrimitive.Title className="text-lg font-bold tracking-[-0.01em] text-ink">{title}</DialogPrimitive.Title>
          {description ? (
            <DialogPrimitive.Description className="mt-1 text-sm text-ink-2">{description}</DialogPrimitive.Description>
          ) : (
            <DialogPrimitive.Description className="sr-only">{String(title)}</DialogPrimitive.Description>
          )}
        </div>
        {children}
        <DialogPrimitive.Close
          aria-label="Close"
          className="absolute right-4 top-4 grid size-9 place-items-center rounded-lg text-ink-3 hover:bg-surface-2 hover:text-ink"
        >
          <X className="size-4" />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

/* ---------- Sheet (mobile drawer) ---------- */
export function SheetContent({
  children,
  side = "left",
  label,
  className,
}: {
  children: React.ReactNode;
  side?: "left" | "right";
  label: string;
  className?: string;
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="theme-clinic fixed inset-0 z-50 bg-[rgb(23_32_51/0.45)] data-[state=open]:animate-[fade-in_200ms_var(--ease-out)]" />
      <DialogPrimitive.Content
        className={cn(
          "theme-clinic fixed inset-y-0 z-50 flex w-[min(320px,86vw)] flex-col bg-surface shadow-lift",
          side === "left"
            ? "left-0 data-[state=open]:animate-[sheet-left_320ms_var(--ease-out)]"
            : "right-0 data-[state=open]:animate-[sheet-right_320ms_var(--ease-out)]",
          className,
        )}
      >
        <DialogPrimitive.Title className="sr-only">{label}</DialogPrimitive.Title>
        <DialogPrimitive.Description className="sr-only">{label}</DialogPrimitive.Description>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

/* ---------- Dropdown ---------- */
export const DropdownMenu = Dropdown.Root;
export const DropdownTrigger = Dropdown.Trigger;
export function DropdownContent({ className, ...props }: React.ComponentProps<typeof Dropdown.Content>) {
  return (
    <Dropdown.Portal>
      <Dropdown.Content
        sideOffset={8}
        align="end"
        className={cn(
          "theme-clinic z-50 min-w-56 rounded-xl border border-line bg-surface p-1.5 shadow-lift data-[state=open]:animate-[pop-in_180ms_var(--ease-out)]",
          className,
        )}
        {...props}
      />
    </Dropdown.Portal>
  );
}
export function DropdownItem({ className, ...props }: React.ComponentProps<typeof Dropdown.Item>) {
  return (
    <Dropdown.Item
      className={cn(
        "flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium text-ink outline-none data-[highlighted]:bg-surface-2 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:text-ink-3",
        className,
      )}
      {...props}
    />
  );
}
export const DropdownLabel = ({ className, ...props }: React.ComponentProps<typeof Dropdown.Label>) => (
  <Dropdown.Label className={cn("px-2.5 pb-1 pt-2 mono-label text-ink-3", className)} {...props} />
);
export const DropdownSeparator = () => <Dropdown.Separator className="my-1.5 h-px bg-line" />;
export const DropdownRadioGroup = Dropdown.RadioGroup;
export function DropdownRadioItem({ className, children, ...props }: React.ComponentProps<typeof Dropdown.RadioItem>) {
  return (
    <Dropdown.RadioItem
      className={cn(
        "flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium text-ink outline-none data-[highlighted]:bg-surface-2",
        className,
      )}
      {...props}
    >
      <span className="grid size-4 place-items-center rounded-full border border-line-strong">
        <Dropdown.ItemIndicator>
          <span className="block size-2 rounded-full bg-accent-strong" />
        </Dropdown.ItemIndicator>
      </span>
      {children}
    </Dropdown.RadioItem>
  );
}
