// Turns Autumn's raw event feed (GET /task/{id}/stream?verbose=1) into
// short lines a person can follow: what Autumn is thinking, which search it
// runs, and when it saves rows.

export type AutumnActivity =
  | { kind: "thought"; text: string }
  | { kind: "step"; text: string }
  | { kind: "saved"; text: string; rows: number };

// Autumn's research helpers, as they appear in the code it runs.
const STEP_NAMES: [string, string][] = [
  ["github_repos", "Searching GitHub repositories"],
  ["github_discover", "Finding contributors on GitHub"],
  ["github_intel", "Reading GitHub profiles"],
  ["github", "Searching GitHub"],
  ["linkedin", "Reading LinkedIn"],
  ["youtube", "Searching YouTube"],
  ["tiktok", "Searching TikTok"],
  ["instagram", "Searching Instagram"],
  ["twitter", "Searching X"],
  ["social", "Searching social media"],
  ["search", "Searching the web"],
  ["scrape", "Reading pages"],
  ["extract", "Reading pages"],
  ["fetch", "Reading pages"],
];

function stepName(code: string): string | null {
  const lower = code.toLowerCase();
  for (const [needle, name] of STEP_NAMES) {
    if (lower.includes(`${needle}(`) || lower.includes(`${needle}_`)) {
      return name;
    }
  }
  return null;
}

// Thoughts can run long; keep the first sentence.
function firstSentence(text: string): string {
  const trimmed = text.trim().replace(/\s+/g, " ");
  const end = trimmed.search(/[.!?](\s|$)/);
  const sentence = end === -1 ? trimmed : trimmed.slice(0, end + 1);
  return sentence.length > 140 ? `${sentence.slice(0, 137)}…` : sentence;
}

// One raw event to an activity line, or null for bookkeeping events.
export function toActivity(event: string, data: Record<string, unknown>): AutumnActivity | null {
  if (event === "thinking" && typeof data.text === "string" && data.text.trim()) {
    return { kind: "thought", text: firstSentence(data.text) };
  }
  if (event === "tool_start" && data.tool === "execute_code") {
    const input = data.input as { code?: unknown } | undefined;
    const name = typeof input?.code === "string" ? stepName(input.code) : null;
    return name === null ? null : { kind: "step", text: name };
  }
  if (event === "file_preview") {
    const file = data.file as { rows?: unknown } | undefined;
    if (typeof file?.rows === "number") {
      return { kind: "saved", text: `Saved ${file.rows} so far`, rows: file.rows };
    }
  }
  return null;
}
