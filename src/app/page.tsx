import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getMe } from "@/features/auth/me";
import { displayNameFor } from "@/features/auth/profile";
import { Workspace } from "@/features/paths/workspace";

export default function HomePage() {
  return (
    <Suspense fallback={null}>
      <Home />
    </Suspense>
  );
}

async function Home() {
  const me = await getMe();
  if (!me) redirect("/login");
  // New accounts tell Path who they are first.
  if (!me.requesterUrl) redirect("/profile");

  return (
    <Workspace
      me={{
        name: displayNameFor(me.email, me.profile),
        profileUrl: me.requesterUrl,
        hasProfile: me.profile !== null,
        links: [me.profile?.linkedinUrl, me.profile?.githubUrl, me.profile?.websiteUrl].filter(
          (link): link is string => Boolean(link),
        ),
      }}
    />
  );
}
