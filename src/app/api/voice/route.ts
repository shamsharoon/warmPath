import { connection } from "next/server";
import { voiceEnabled } from "@/features/practice/eleven";

// Lets the practice room know whether ElevenLabs is set up.
export async function GET() {
  await connection();
  return Response.json({ enabled: voiceEnabled() });
}
