"use client";

import type { ChangeEvent, ComponentProps } from "react";
import { formatAmountInput, groupDigits } from "@/lib/amount-input";

/**
 * `<input>` that adds thousands commas as you type when it is an amount field (`inputMode="decimal"`).
 * Works for controlled (`value`) and uncontrolled (`defaultValue`) inputs; the caret stays where you type.
 */
export function TextInput(props: ComponentProps<"input">) {
  if (props.inputMode !== "decimal" || (props.type && props.type !== "text")) return <input {...props} />;
  const { onChange, value, defaultValue, ...rest } = props;
  const fmt = (v: typeof value) => (typeof v === "string" ? groupDigits(v) : typeof v === "number" ? groupDigits(String(v)) : v);
  return (
    <input
      {...rest}
      {...(value !== undefined ? { value: fmt(value) } : {})}
      {...(defaultValue !== undefined ? { defaultValue: fmt(defaultValue) } : {})}
      onChange={(e: ChangeEvent<HTMLInputElement>) => {
        const el = e.target;
        const next = formatAmountInput(el.value, el.selectionStart ?? el.value.length);
        if (next.value !== el.value) {
          el.value = next.value;
          el.setSelectionRange(next.caret, next.caret);
        }
        onChange?.(e);
      }}
    />
  );
}
