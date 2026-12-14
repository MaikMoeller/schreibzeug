import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { m } from "../paraglide/messages";
import { Button, TOUCH_SIZE } from "./button";
import { useNotice } from "./use-notice";

const SHOWN_MS = 1500;

type Announcement = { text: string; failed: boolean; id: number };

/**
 * The one button that copies a link or a token. `label` is required, as it is all a screenreader
 * hears: in a list every button needs its own (“Link für Clara kopieren”). The button says by
 * itself what happened, in a live region of its own that is always in the DOM (a region that
 * appears with its text is not announced) and that sits beside the button, so the focus stays on
 * it. `copiedText` tells what was copied where the label does not say enough; it never contains
 * the copied text, which may be a token. A clipboard that refuses (plain http, no permission)
 * is not an error of the page: the failure is shown and announced, and the text can still be
 * selected and copied by hand.
 */
export const CopyButton = ({
  text,
  label,
  copiedText = m.copy_button_copied(),
}: {
  text: string;
  label: string;
  copiedText?: string;
}) => {
  const [announcement, announce] = useNotice<Announcement>();
  const [checked, setChecked] = useState(false);
  const copy = async () => {
    // Without a secure context `navigator.clipboard` is missing and the call itself throws.
    const written = await Promise.resolve()
      .then(() => navigator.clipboard.writeText(text))
      .then(
        () => true,
        () => false,
      );
    announce({
      text: written ? copiedText : m.copy_button_failed(),
      failed: !written,
      id: (announcement?.id ?? 0) + 1,
    });
    setChecked(written);
    if (written) setTimeout(() => setChecked(false), SHOWN_MS);
  };
  return (
    <span className="relative inline-flex">
      <Button variant="ghost" className={TOUCH_SIZE} aria-label={label} onClick={() => void copy()}>
        {checked ? <Check size={15} /> : <Copy size={15} />}
      </Button>
      {/* The failure is shown to everyone, over the page and out of the row, so it takes no room from a link; “copied” is already told by the check mark. */}
      <span
        role="status"
        className={
          announcement?.failed
            ? "pointer-events-none absolute top-full right-0 z-10 mt-1 w-56 rounded-md border border-[var(--border)] bg-[var(--background)] p-2 text-xs text-red-600 shadow-md dark:text-red-400"
            : "sr-only"
        }
      >
        {/* A new element for every message, so the same text twice is heard twice. */}
        {announcement && <span key={announcement.id}>{announcement.text}</span>}
      </span>
    </span>
  );
};
