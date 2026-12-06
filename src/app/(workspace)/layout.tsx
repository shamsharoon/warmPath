import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getMe } from "@/features/auth/me";
import { displayNameFor } from "@/features/auth/profile";
import { listSavedGoals } from "@/features/goals/goals";
import { Workspace } from "@/features/paths/workspace";

// One Workspace for /network, /brand, /creators and /plaza. A layout stays
// mounted when you move between the pages under it, so switching tabs keeps
// the stage on screen (no blank fallback while the server answers) and the
// composer can fly to its new spot. Workspace reads the tab from the URL.
export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Suspense fallback={null}>
        <SignedInWorkspace />
      </Suspense>
      {children}
    </>
  );
}

async function SignedInWorkspace() {
  const me = await getMe();
  if (!me) redirect("/login");
  if (!me.requesterUrl) redirect("/profile");
  const goalsResult = await listSavedGoals(me.userId);
  const initialGoals = goalsResult.ok ? goalsResult.val : [];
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
      initialGoals={initialGoals}
    />
  );
}
