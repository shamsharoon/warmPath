// All model calls go through Vercel AI Gateway. Pass this string as `model`
// to generateText / streamText from "ai". Auth is automatic: on Vercel it
// uses the project's OIDC token; locally run `vercel env pull .env.local`
// (the token lasts about 12 hours). Swap providers by changing this string.
export const MODEL = "anthropic/claude-sonnet-5.5";
