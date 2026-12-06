import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { getMe } from "@/features/auth/me";
import { TeammateSearch } from "@/features/teammates/teammate-search";

export default function TeammatesPage() {
  return (
    <main className="mx-auto w-full max-w-5xl px-5 py-8 sm:px-8 sm:py-12">
      <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Warm Path
      </Link>
      <h1 className="mt-5 text-3xl font-semibold tracking-tight">Find a teammate</h1>
      <p className="mt-2 mb-6 max-w-2xl text-sm leading-relaxed text-muted-foreground">
        Search an opt-in event roster for a skill. Warm Path looks for public work that demonstrates it and checks your saved network for introductions.
      </p>
      <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Loading teammate search…</p>}>
        <SignedInSearch />
      </Suspense>
    </main>
  );
}

async function SignedInSearch() {
  const me = await getMe();
  if (!me) redirect("/login");
  if (!me.requesterUrl) redirect("/profile");
  return <TeammateSearch />;
}
