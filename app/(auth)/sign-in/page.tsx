import { Suspense } from "react";

import { AuthPanel } from "@/components/custom/marketing/AuthPanel";
import { redirectIfSignedIn } from "@/lib/redirect-if-signed-in";

export const metadata = {
  title: "Sign in · Orbit",
};

export default async function SignInPage() {
  // Already signed in? Never show the provider buttons.
  await redirectIfSignedIn();

  return (
    // useSearchParams needs a Suspense boundary.
    <Suspense fallback={null}>
      <AuthPanel mode="sign-in" />
    </Suspense>
  );
}
