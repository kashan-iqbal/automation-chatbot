import { Suspense } from "react";

import { AuthPanel } from "@/components/custom/marketing/AuthPanel";
import { redirectIfSignedIn } from "@/lib/redirect-if-signed-in";

export const metadata = {
  title: "Create your workspace · Orbit",
};

export default async function SignUpPage() {
  // Already signed in? Never show the provider buttons.
  await redirectIfSignedIn();

  return (
    <Suspense fallback={null}>
      <AuthPanel mode="sign-up" />
    </Suspense>
  );
}
