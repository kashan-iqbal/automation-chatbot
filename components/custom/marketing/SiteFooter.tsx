import Link from "next/link";

import { BrandMark } from "@/components/custom/marketing/BrandMark";

export function SiteFooter() {
  return (
    <footer className="border-t">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-5 py-8 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1.5">
          <BrandMark />
          <p className="text-xs text-muted-foreground">
            Agents that remember, run on a schedule, and report back.
          </p>
        </div>

        <nav className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
          <Link href="#how-it-works" className="hover:text-foreground">
            How it works
          </Link>
          <Link href="#capabilities" className="hover:text-foreground">
            Capabilities
          </Link>
          <Link href="/sign-in" className="hover:text-foreground">
            Sign in
          </Link>
        </nav>
      </div>
    </footer>
  );
}

export default SiteFooter;
