import { lazy, Suspense, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

import { cn } from "./utils";

// World's searchable picker: the kit part every choice from a list goes through, in place of the system's <select>,
// whose popup the desktop app draws light and blue in the dark panel. It looks and behaves like BlackShard's Combobox
// (src/components/ui/combobox.tsx): a trigger like the kit's fields, and a dark list like the panel's menus with a search
// field on top that filters as you type. Only the trigger loads with the screen; the list (picker-list.tsx) loads the
// first time one opens.

export interface PickerOption<T extends string = string> {
  value: T;
  label: string;
  // A small second line under the label, found by the search too.
  hint?: string;
  // A leading picture, such as the engram's photo.
  icon?: ReactNode;
  // Extra words the search matches besides the label and the hint.
  keywords?: string;
  disabled?: boolean;
}

// Lists this long or longer show the search field; shorter ones open as a plain list.
export const SEARCH_FROM = 7;

const LAYOUT = /^(?:[a-z0-9-]+:)*(?:w-|max-w-|min-w-|flex-|basis-|shrink|grow|self-|col-span|justify-self-|order-)/;

export function splitLayout(className: string | undefined): [string, string] {
  const outer: string[] = [];
  const inner: string[] = [];
  for (const token of (className ?? "").split(/\s+/).filter(Boolean)) (LAYOUT.test(token) ? outer : inner).push(token);
  return [outer.join(" "), inner.join(" ")];
}

export type Opening = { at?: "first" | "last"; text: string };

// Cast back to the generic list, which lazy() would narrow to string options.
const List = lazy(() => import("./picker-list")) as unknown as typeof import("./picker-list").default;

export interface PickerProps<T extends string> {
  value: T | "";
  options: PickerOption<T>[];
  onChange: (value: T) => void;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  title?: string;
  disabled?: boolean;
  required?: boolean;
  invalid?: boolean;
  placeholder?: string;
  // Overrides the automatic choice (search from SEARCH_FROM options).
  search?: boolean;
  searchPlaceholder?: string;
  // Layout classes (w-, flex-, …) go to the wrapper, the rest to the trigger, as the kit's fields do.
  className?: string;
  listClassName?: string;
}

export function Picker<T extends string>({ value, options, onChange, required, invalid, placeholder, search, searchPlaceholder, className, listClassName, ...field }: PickerProps<T>) {
  const ref = useRef<HTMLButtonElement>(null);
  const keys = useRef<((e: KeyboardEvent) => void) | null>(null);
  const listId = useId();
  const [open, setOpen] = useState<Opening | null>(null);
  const selected = options.find((o) => o.value === value);
  const [outer, inner] = splitLayout(className);
  return (
    <div className={cn("relative", outer)}>
      <button
        ref={ref}
        type="button"
        role="combobox"
        data-slot="picker"
        data-value={value}
        aria-haspopup="listbox"
        aria-expanded={!!open}
        aria-controls={open ? listId : undefined}
        aria-required={required || undefined}
        aria-invalid={invalid || undefined}
        {...field}
        onClick={() => setOpen(open ? null : { text: "" })}
        onKeyDown={(e) => {
          if (open) return keys.current?.(e);
          const k = e.key;
          if (!["ArrowDown", "ArrowUp", "Enter", " ", "Home", "End"].includes(k) && (k.length > 1 || e.metaKey || e.ctrlKey || e.altKey)) return;
          // Typing on a closed picker opens it with what was typed, as a jump or in the search.
          e.preventDefault();
          setOpen({ at: k === "Home" ? "first" : k === "End" ? "last" : undefined, text: k.length > 1 || k === " " ? "" : k });
        }}
        className={cn(
          "flex h-9 w-full cursor-pointer items-center gap-2 rounded-lg bg-input py-0 pr-9 pl-3 text-left text-[13px] text-foreground ring-1 ring-inset ring-border outline-none transition-[box-shadow] hover:ring-muted-foreground/40 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:ring-destructive/60 aria-expanded:ring-muted-foreground/40 max-md:h-11 max-md:rounded-xl max-md:pl-3.5 max-md:text-[15px]",
          inner,
        )}
      >
        {selected?.icon}
        <span data-picker-value="" className={cn("min-w-0 flex-1 truncate", !selected && "text-muted-foreground")}>
          {selected?.label ?? placeholder}
        </span>
        <ChevronDown className={cn("pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open && (
        <Suspense>
          <List
            id={listId}
            trigger={ref}
            keys={keys}
            opening={open}
            value={value}
            options={options}
            onChange={onChange}
            onClose={() => setOpen(null)}
            searchable={search ?? options.length >= SEARCH_FROM}
            searchPlaceholder={searchPlaceholder}
            label={field["aria-label"]}
            labelledBy={field["aria-labelledby"]}
            disabled={field.disabled}
            className={listClassName}
          />
        </Suspense>
      )}
    </div>
  );
}
