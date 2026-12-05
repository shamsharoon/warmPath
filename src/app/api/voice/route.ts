import { connection } from "next/server";
import { voiceEnabled } from "@/features/practice/speech";
import { PLAZA } from "@/lib/flags";

// Lets the practice room know whether gateway voices are available.
export async function GET() {
  await connection();
  return Response.json({ enabled: PLAZA && voiceEnabled() });
}
