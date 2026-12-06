import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getMe } from "@/features/auth/me";
import { getUserBrandDeals } from "@/features/auth/user-brand-deals";
import { upgradeSavedDeals } from "@/features/autumn/brand-deals-brief";
import { displayNameFor } from "@/features/auth/profile";
import { listSavedGoals } from "@/features/goals/goals";
import { canUseAiGateway } from "@/lib/server-env";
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
  const [goalsResult, dealsResult] = await Promise.all([listSavedGoals(me.userId), getUserBrandDeals(me.userId)]);
  const initialBrandDeals = dealsResult.ok && dealsResult.val ? upgradeSavedDeals(dealsResult.val) : null;
  const initialGoals = goalsResult.ok ? goalsResult.val : [];
  return (
    <Workspace
      liveAssistantEnabled={canUseAiGateway()}
      me={{
        name: displayNameFor(me.email, me.profile),
        profileUrl: me.requesterUrl,
        hasProfile: me.profile !== null,
        links: [me.profile?.linkedinUrl, me.profile?.githubUrl, me.profile?.websiteUrl].filter(
          (link): link is string => Boolean(link),
        ),
      }}
      initialGoals={initialGoals}
      initialBrandDeals={initialBrandDeals ? { ...initialBrandDeals, fromSaved: true } : null}
    />
  );
}
