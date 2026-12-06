import { redirect } from "next/navigation";
import { PLAZA } from "@/lib/flags";

// The Workspace itself lives in ../layout.tsx so it stays mounted across tabs.
export default function PlazaPage() {
  if (!PLAZA) redirect("/network");
  return null;
}
