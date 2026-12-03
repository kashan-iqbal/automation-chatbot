"use client";

import * as React from "react";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { BrandMark } from "@/components/custom/marketing/BrandMark";

/** Brand glyphs, inline because they are not in the icon set. */
function GoogleGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.57c2.08-1.92 3.27-4.74 3.27-8.09Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.76c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.11a6.6 6.6 0 0 1 0-4.22V7.05H2.18a11 11 0 0 0 0 9.9l3.66-2.84Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1a11 11 0 0 0-9.82 6.05l3.66 2.84C6.71 7.3 9.14 5.38 12 5.38Z"
      />
    </svg>
  );
}

function GithubGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-hidden="true">
      <path d="M12 .5A11.5 11.5 0 0 0 .5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.34-1.3-1.7-1.3-1.7-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.2 1.77 1.2 1.03 1.77 2.7 1.26 3.36.97.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.7 0-1.26.45-2.29 1.19-3.1-.12-.3-.52-1.47.11-3.06 0 0 .97-.31 3.18 1.18a11 11 0 0 1 5.8 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.12 3.05.74.82 1.18 1.85 1.18 3.11 0 4.43-2.69 5.41-5.25 5.69.41.36.78 1.06.78 2.14v3.17c0 .31.2.67.8.56A11.5 11.5 0 0 0 23.5 12 11.5 11.5 0 0 0 12 .5Z" />
    </svg>
  );
}

const PROVIDER_MESSAGES: Record<string, string> = {
  OAuthSignin: "Could not reach the provider. Try again.",
  OAuthCallback: "The provider rejected the sign-in. Try again.",
  OAuthAccountNotLinked:
    "That email is already registered with a different provider. Use the one you signed up with.",
  AccessDenied: "Access was denied by the provider.",
};

/**
 * Shared by sign-in and sign-up.
 *
 * Both are the same OAuth flow - the only honest difference is the wording,
 * since the provider creates the account on first use either way.
 */
export function AuthPanel({
  mode,
}: {
  mode: "sign-in" | "sign-up";
}) {
  const params = useSearchParams();
  const callbackUrl = params.get("callbackUrl") || "/workspace";
  const urlError = params.get("error");

  const [pending, setPending] = React.useState<"google" | "github" | null>(null);
  const [error, setError] = React.useState<string | null>(
    urlError ? (PROVIDER_MESSAGES[urlError] ?? "Could not sign you in.") : null
  );

  const run = (provider: "google" | "github") => {
    setPending(provider);
    setError(null);
    void signIn(provider, { callbackUrl });
  };

  const isSignUp = mode === "sign-up";

  return (
    <div className="flex min-h-svh flex-col bg-muted/25">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-5">
        <BrandMark />
        <Button
          variant="ghost"
          size="sm"
          render={<Link href="/" />}
          nativeButton={false}
        >
          <ArrowLeft />
          Back
        </Button>
      </header>

      <main className="flex flex-1 items-center justify-center px-5 pb-16">
        <div className="w-full max-w-sm">
          <div className="rounded-2xl border bg-background p-7 shadow-sm">
            <h1 className="text-2xl font-semibold tracking-tight">
              {isSignUp ? "Create your workspace" : "Welcome back"}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {isSignUp
                ? "Use a provider you already have. Your agents and routines live in your workspace."
                : "Sign in to get back to your agents and their routines."}
            </p>

            {error ? (
              <div className="mt-5 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
                <p className="text-xs text-destructive">{error}</p>
              </div>
            ) : null}

            <div className="mt-6 space-y-2.5">
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="w-full justify-center"
                disabled={pending !== null}
                onClick={() => run("google")}
              >
                {pending === "google" ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <GoogleGlyph />
                )}
                Continue with Google
              </Button>

              <Button
                type="button"
                variant="outline"
                size="lg"
                className="w-full justify-center"
                disabled={pending !== null}
                onClick={() => run("github")}
              >
                {pending === "github" ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <GithubGlyph />
                )}
                Continue with GitHub
              </Button>
            </div>

            <p className="mt-6 text-center text-sm text-muted-foreground">
              {isSignUp ? "Already have an account? " : "New here? "}
              <Link
                href={isSignUp ? "/sign-in" : "/sign-up"}
                className="font-medium text-foreground underline underline-offset-4"
              >
                {isSignUp ? "Sign in" : "Create one"}
              </Link>
            </p>
          </div>

          <p className="mt-5 text-center text-xs text-muted-foreground">
            Orbit only reads the apps you connect, and you can disconnect any of
            them at any time.
          </p>
        </div>
      </main>
    </div>
  );
}

export default AuthPanel;
