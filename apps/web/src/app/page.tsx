import { LoginForm } from "@/components/login-form";
import { NestMark } from "@/components/nest-mark";
import { CloudEagleWordmark } from "@/components/wordmark";
import { Card } from "@/components/ui/card";

export default function LoginPage() {
  return (
    <main className="flex flex-1 items-center justify-center bg-background px-6 py-16">
      <div className="flex w-full max-w-[448px] flex-col items-center">
        <NestMark size={48} />
        <h1 className="mt-3 text-center text-2xl leading-8 font-semibold text-foreground">
          Nest
        </h1>
        <p className="mt-1 flex items-center justify-center gap-2">
          <span className="text-sm leading-5 text-muted-foreground">by</span>
          <CloudEagleWordmark height={18} />
        </p>

        <Card className="mt-8 w-full gap-6 rounded-[12px] border border-border px-6 py-8 shadow-[0_1px_2px_#14142B14] ring-0 sm:px-8">
          <div className="flex flex-col gap-2">
            <h2 className="text-2xl leading-8 font-semibold text-foreground">
              Sign in to Nest
            </h2>
            <p className="text-base leading-6 text-muted-foreground">
              Use your CloudEagle work email.
            </p>
          </div>
          <LoginForm />
        </Card>

        <p className="mt-6 text-center text-xs leading-4 text-muted-foreground">
          Keys stay in the Tool Gateway. Nothing is pushed to GitHub.
        </p>
      </div>
    </main>
  );
}
