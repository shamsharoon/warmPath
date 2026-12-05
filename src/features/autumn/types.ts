export type AutumnTaskState =
  | "queued"
  | "working"
  | "needs_input"
  | "completed"
  | "failed"
  | "canceled";

export type AutumnTaskStatus = {
  state: AutumnTaskState;
  done: boolean;
  message: string | null;
  rows: number;
  creditsUsed: number;
  error: string | null;
  errorCode: string | null;
};

export type AutumnCellValue = string | string[] | number | boolean | null;

export type AutumnRow = {
  rowId: string;
  cells: Record<string, AutumnCellValue>;
  // Source URL for each cell, keyed by column name.
  sources: Record<string, string | null>;
  // The row exactly as Autumn sent it. The graph normalizer reads cells,
  // source ids, and `_sources` from here.
  raw: Record<string, unknown>;
};

export type AutumnRowsPage = {
  rows: AutumnRow[];
  nextCursor: string;
};

export type AutumnColumnType = "str" | "int" | "float" | "bool" | "url";

// Autumn stores list types as plain text, so keep one fact per column.
export type AutumnSchema = Record<
  string,
  { type: AutumnColumnType; description: string }
>;

export type AutumnStartInput = {
  prompt: string;
  schema: AutumnSchema;
  schemaOrder: string[];
  targetCount: number;
};

export type AutumnCredits = {
  remaining: number | null;
  used: number;
  total: number | null;
};
