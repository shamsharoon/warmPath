import { readTaskRows } from "./autumn-run";
import { cellText } from "./resolve-person";

// A prompt line listing who an earlier search found, so a "find more"
// search skips them.
export async function alreadyFound(taskId: string, nameColumn: string, urlColumn: string) {
  const rows = await readTaskRows(taskId);
  const people: string[] = [];
  for (const row of rows) {
    const name = cellText(row, nameColumn);
    const url = cellText(row, urlColumn);
    if (name !== null || url !== null) {
      people.push([name, url].filter(Boolean).join(" "));
    }
  }
  if (people.length === 0) {
    return "";
  }
  return `Already found, do not include: ${people.join("; ")}.`;
}
