"use client";

const TINTS = ["#e4defd", "#fde2d3", "#d8f0e0", "#fbdcea", "#fbeec8", "#d6e8fb"];

// The same person always gets the same tint, in every column.
function tintFor(id: string) {
  let hash = 0;
  for (const char of id) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  return TINTS[hash % TINTS.length];
}

export function initials(name: string) {
  const parts = name.split(" ");
  return (parts[0][0] + (parts[1]?.[0] ?? "")).toUpperCase();
}

export function Avatar({ id, name }: { id: string; name: string }) {
  return (
    <span
      data-avatar
      className="grid size-9 shrink-0 place-items-center rounded-full text-[11px] font-medium text-foreground/70"
      style={{ background: tintFor(id) }}
    >
      {initials(name)}
    </span>
  );
}
