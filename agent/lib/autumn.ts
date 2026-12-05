import type { AutumnFailure } from "@/features/autumn/errors";

// Tools throw on failure: eve hands the message to the model, which can
// tell the user or try something else. eve never retries a tool itself.
export async function autumn() {
  const { getAutumnClient } = await import("@/features/autumn/client");
  const client = getAutumnClient();
  if (client.err) {
    throw new Error("Autumn is not connected: AUTUMN_API_KEY is missing.");
  }
  return client.val;
}

export function fail(failure: AutumnFailure): never {
  throw new Error(failure.message);
}
