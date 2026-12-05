import { defineAgent } from "eve";

// Same model as src/features/ai/model.ts, routed through Vercel AI Gateway.
// Kept as a literal so `eve set model` and the TUI's /model can edit it.
export default defineAgent({
  model: "anthropic/claude-sonnet-5.5",
  reasoning: "low",
});
