import { redirect } from "next/navigation";

// Plaza hidden for now; redirect to /network.
export default function PlazaPage() {
  redirect("/network");
}
