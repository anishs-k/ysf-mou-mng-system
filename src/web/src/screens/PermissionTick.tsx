/**
 * Purpose: The View / Change tick of the Roles & Permissions screen (SPEC-33),
 * shared with the Employee Access editor (SPEC-39), which also marks a tick that
 * differs from the role as added or removed.
 */

export function Tick({
  checked,
  locked,
  label,
  onChange,
  tone,
}: {
  checked: boolean;
  locked: boolean;
  label: string;
  onChange?: () => void;
  /** SPEC-39: marks a tick that differs from the role - "added" or "removed". */
  tone?: "added" | "removed";
}) {
  const toneClass = tone === "added" ? "bg-green-50 text-green-800 rounded px-1" : tone === "removed" ? "bg-red-50 text-[#B91C1C] rounded px-1 line-through" : "";
  return (
    <label className={`inline-flex items-center gap-1 text-xs ${locked ? "text-muted-foreground" : "cursor-pointer text-foreground"} ${toneClass}`}>
      <input type="checkbox" checked={checked} disabled={locked} onChange={onChange} aria-label={label} className="w-4 h-4 accent-[#1B5FAE]" />
      {label.endsWith("View") ? "View" : "Change"}
    </label>
  );
}
