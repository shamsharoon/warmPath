import { AuthForm } from "@/features/auth/auth-form";
import { PathAvatar } from "@/features/paths/path-avatar";

export default function LoginPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-16">
      <div className="flex flex-col items-center gap-3 text-center">
        <PathAvatar className="size-14" />
        <h1 className="text-2xl font-semibold tracking-tight">Warm Path</h1>
        <p className="text-[13px] text-muted-foreground">
          Sign in, or create an account to map your own network.
        </p>
      </div>
      <AuthForm />
    </main>
  );
}
