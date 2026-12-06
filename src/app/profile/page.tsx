import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { signOutAction } from "@/features/auth/actions";
import { getMe } from "@/features/auth/me";
import { ProfileForm } from "@/features/auth/profile-form";
import { Avatar } from "@/features/paths/avatar";
import { PathAvatar } from "@/features/paths/path-avatar";

export default function ProfilePage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-16">
      <Suspense fallback={null}>
        <Profile />
      </Suspense>
    </main>
  );
}

async function Profile() {
  const me = await getMe();
  if (!me) redirect("/login");

  return (
    <>
      <div className="flex flex-col items-center gap-3 text-center">
        {me.profile ? (
          <Avatar
            id={me.userId}
            name={me.profile.name}
            links={[me.profile.linkedinUrl, me.profile.githubUrl]}
            size={64}
            className="text-[18px]"
          />
        ) : (
          <PathAvatar className="size-14" />
        )}
        <h1 className="text-2xl font-semibold tracking-tight">
          {me.profile ? "Your profile" : "Tell Path who you are"}
        </h1>
        <p className="text-[13px] text-muted-foreground">
          Path builds your network from these links: people you&apos;ve worked,
          studied or shipped with.
        </p>
      </div>
      <ProfileForm profile={me.profile} />
      {me.profile ? (
        <Link href="/" className="text-center text-[13px] text-muted-foreground hover:text-foreground">
          Back to my graph
        </Link>
      ) : null}
      <div className="flex items-center justify-center gap-2 text-[12px] text-muted-foreground">
        {me.email ? <span>Signed in as {me.email}</span> : null}
        <form action={signOutAction}>
          <Button type="submit" variant="ghost" size="sm" className="h-7 px-2 text-[12px]">
            Sign out
          </Button>
        </form>
      </div>
    </>
  );
}
