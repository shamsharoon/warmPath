import { redirect } from "next/navigation";

// Find creators hidden for now; redirect to /network.
export default function CreatorsPage() {
  redirect("/network");
}
