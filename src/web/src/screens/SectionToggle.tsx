/**
 * Purpose: A clickable card heading that opens and closes its section, used by
 * the Roles & Permissions screen's Permission Matrix and Employee Access cards.
 * It reads like SectionTitle, with a chevron that points down when open.
 */

import { BRAND } from "../ui/theme.ts";
import { Icon } from "../ui/Icon.tsx";

export function SectionToggle({
  title,
  open,
  onToggle,
}: {
  readonly title: string;
  readonly open: boolean;
  readonly onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="flex items-center gap-2 font-semibold text-sm uppercase tracking-wide cursor-pointer hover:opacity-80"
      style={{ color: BRAND.navy }}
    >
      <Icon name={open ? "chevronDown" : "chevronRight"} className="w-4 h-4" strokeWidth={2.5} />
      {title}
    </button>
  );
}
