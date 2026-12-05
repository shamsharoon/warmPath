// Feature flags. Each is off unless its env var is exactly "true".
// NEXT_PUBLIC_ so the browser and the server agree; Next.js inlines the
// value at build time, so changing it needs a restart (or a redeploy).

// The Plaza: the 3D network view, characters built from headshots, and the
// voice practice room. Prototype; off for everyone by default.
export const PLAZA = process.env.NEXT_PUBLIC_ENABLE_PLAZA === "true";

