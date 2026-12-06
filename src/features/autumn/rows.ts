import { z } from "zod";

import type { AutumnCellValue, AutumnRow } from "./types";

export const rawRowSchema = z.record(z.string(), z.unknown());
export type RawAutumnRow = z.infer<typeof rawRowSchema>;

const cellSchema = z.looseObject({
  value: z.unknown(),
  source_id: z.string().nullish(),
});

const sourceUrlSchema = z.union([
  z.string(),
  z.looseObject({ url: z.string() }),
]);

function toCellValue(value: unknown): AutumnCellValue {
  if (value === null || value === undefined) {
    return null;
  }
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    const items: string[] = [];
    for (const item of value) {
      items.push(typeof item === "string" ? item : JSON.stringify(item));
    }
    return items;
  }
  return JSON.stringify(value);
}

export function readPublicSourceUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const url = URL.parse(value.trim());
  return url && (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password
    ? url.href
    : null;
}

function readSourceUrls(raw: unknown): Record<string, string> {
  const urls: Record<string, string> = {};
  const sources = rawRowSchema.safeParse(raw);
  if (!sources.success) {
    return urls;
  }

  for (const [sourceId, entry] of Object.entries(sources.data)) {
    const source = sourceUrlSchema.safeParse(entry);
    if (!source.success) {
      continue;
    }
    urls[sourceId] =
      typeof source.data === "string" ? source.data : source.data.url;
  }
  return urls;
}

export function toAutumnRow(raw: RawAutumnRow, position: number): AutumnRow {
  const sourceUrls = readSourceUrls(raw._sources);
  const cells: AutumnRow["cells"] = {};
  const sources: AutumnRow["sources"] = {};

  for (const [column, entry] of Object.entries(raw)) {
    if (column.startsWith("_")) {
      continue;
    }

    const cell = cellSchema.safeParse(entry);
    if (!cell.success) {
      cells[column] = toCellValue(entry);
      sources[column] = null;
      continue;
    }

    cells[column] = toCellValue(cell.data.value);
    const sourceId = cell.data.source_id;
    sources[column] =
      typeof sourceId === "string" ? (sourceUrls[sourceId] ?? null) : null;
  }

  const rowId =
    typeof raw._row_id === "string" || typeof raw._row_id === "number"
      ? String(raw._row_id)
      : String(position);

  return { rowId, cells, sources, raw };
}
