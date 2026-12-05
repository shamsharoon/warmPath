import { Button } from "@/components/ui/button";
import { signOutAction } from "@/features/auth/actions";
import { Workspace } from "@/features/paths/workspace";

export default function HomePage() {
  return (
    <Workspace
      signOut={
        <form action={signOutAction}>
          <Button type="submit" variant="ghost" size="sm">
            Sign out
          </Button>
        </form>
      }
    />
  );
}
