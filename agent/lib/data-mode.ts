// Whether this turn runs on mock data only: the header's "Mock data" toggle,
// passed in by agent/channels/eve.ts as an auth attribute.
type WithAuth = {
  session: { auth: { current?: { attributes?: Record<string, unknown> } | null } };
};

export function usesMockData(ctx: WithAuth): boolean {
  return ctx.session.auth.current?.attributes?.dataMode === "mock";
}

// Thrown by the research tools in mock mode, so nothing touches Supabase or
// spends Autumn credits. eve passes the message to the model.
export const MOCK_ONLY =
  "The app is on mock data only, so web research is off. Use find_warm_path, which answers from the mock network. If it can't help, say so and suggest turning off Mock data in the header.";
