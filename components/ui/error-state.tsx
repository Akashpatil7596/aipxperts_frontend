"use client";

import { getErrorMessage } from "@/lib/api";
import { Button } from "./button";
import { Icon } from "./icon";

/** A failed load, with the reason and an optional retry. */
export function ErrorState({
  title = "Couldn't load this",
  error,
  message,
  onRetry,
  retrying = false,
}: {
  title?: string;
  /** Any thrown value; turned into a readable message. */
  error?: unknown;
  /** Overrides the message derived from `error`. */
  message?: string;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  const text = message ?? (error !== undefined ? getErrorMessage(error) : undefined);
  return (
    <div role="alert" className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <div className="mb-4 rounded-full bg-red-50 p-3 text-red-600">
        <Icon name="alert" className="h-6 w-6" />
      </div>
      <h3 className="text-base font-semibold text-slate-900">{title}</h3>
      {text && <p className="mt-1 max-w-md text-sm text-slate-600">{text}</p>}
      {onRetry && (
        <Button variant="secondary" className="mt-5" onClick={onRetry} loading={retrying}>
          {!retrying && <Icon name="refresh" className="h-4 w-4" />}
          Try again
        </Button>
      )}
    </div>
  );
}
