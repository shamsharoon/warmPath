import { AuthForm } from "@/features/auth/auth-form";

export default function LoginPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">Warm Path</h1>
      <AuthForm />
    </main>
  );
}
