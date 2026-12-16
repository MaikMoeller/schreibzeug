import type { Ref } from "react";
import { m } from "../paraglide/messages";
import { CopyButton } from "./copy-button";

/** A line to copy: a token, the command that connects Claude Code, a link to reset a password. */
export const CopyLine = ({
  label,
  value,
  inputRef,
}: {
  label: string;
  value: string;
  /** Für den Fokus, wenn die Zeile gerade erschienen ist. */
  inputRef?: Ref<HTMLInputElement>;
}) => (
  <div className="flex flex-wrap items-center gap-2">
    <input
      ref={inputRef}
      readOnly
      aria-label={label}
      value={value}
      onFocus={(event) => event.currentTarget.select()}
      className="h-8 max-sm:h-11 min-w-0 flex-1 rounded-md border border-[var(--border)] bg-[var(--muted)] px-2 font-mono text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--foreground)]"
    />
    <CopyButton text={value} label={m.access_tokens_copy({ label })} />
  </div>
);
