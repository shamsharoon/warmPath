import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getMe } from "@/features/auth/me";
import { displayNameFor } from "@/features/auth/profile";
import { listSavedGoals } from "@/features/goals/goals";
import { Workspace } from "@/features/paths/workspace";

export default function NetworkPage() {
  return (
    <Suspense fallback={null}>
      <Network />
    </Suspense>
  );
}

async function Network() {
  const me = await getMe();
  if (!me) redirect("/login");
  if (!me.requesterUrl) redirect("/profile");
  const goalsResult = await listSavedGoals(me.userId);
  const initialGoals = goalsResult.ok ? goalsResult.val : [];
  return (
    <Workspace
      mode="network"
      me={{
        name: displayNameFor(me.email, me.profile),
        profileUrl: me.requesterUrl,
        hasProfile: me.profile !== null,
        links: [me.profile?.linkedinUrl, me.profile?.githubUrl, me.profile?.websiteUrl].filter(
          (link): link is string => Boolean(link),
        ),
      }}
      initialGoals={initialGoals}
    />
  );
}
