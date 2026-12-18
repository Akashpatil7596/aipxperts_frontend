"use client";

import { useEffect, useState, type InputHTMLAttributes } from "react";
import { useDebouncedValue } from "@/lib/use-debounced-value";

/**
 * A text input that reports its value after the user pauses typing. It
 * follows `value` when that changes from outside (e.g. "Clear filters" or the
 * back button), without echoing it back through `onCommit`.
 */
export function DebouncedInput({
  value,
  onCommit,
  delayMs = 350,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string;
  onCommit: (value: string) => void;
  delayMs?: number;
}) {
  const [draft, setDraft] = useState(value);
  const [synced, setSynced] = useState(value);
  // Adopt an outside change during render (React's "adjusting state on prop change").
  if (value !== synced) {
    setSynced(value);
    setDraft(value);
  }

  const debounced = useDebouncedValue(draft, delayMs);
  useEffect(() => {
    if (debounced.trim() !== value) onCommit(debounced.trim());
    // Only when the user's typing settles; `value` changes must not re-commit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  return (
    <input
      {...props}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && draft.trim() !== value) onCommit(draft.trim());
        props.onKeyDown?.(e);
      }}
    />
  );
}
