import Link from "next/link";
import { getServerSession } from "next-auth";
import { ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { BrandMark } from "@/components/custom/marketing/BrandMark";
import { authOptions } from "@/lib/auth";

/**
 * Links point at real sections of this page. Nothing here promises a page
 * that does not exist.
 */
const NAV = [
  { label: "How it works", href: "#how-it-works" },
  { label: "Capabilities", href: "#capabilities" },
  { label: "Routines", href: "#routines" },
];

export async function SiteHeader() {
  // Offering "Sign in" to somebody who is already signed in is a dead end:
  // the page it leads to now redirects straight back here.
  const session = await getServerSession(authOptions);
  const isSignedIn = Boolean(session?.user?.email);

  return (
    <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur-sm">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-6 px-5">
        <BrandMark />

        <nav className="hidden items-center gap-1 md:flex">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-1.5">
          {isSignedIn ? null : (
            <Button
              variant="ghost"
              size="sm"
              render={<Link href="/sign-in" />}
              nativeButton={false}
            >
              Sign in
            </Button>
          )}
          <Button
            size="sm"
            render={<Link href="/workspace" />}
            nativeButton={false}
          >
            {isSignedIn ? "Open workspace" : "Launch"}
            <ArrowRight />
          </Button>
        </div>
      </div>
    </header>
  );
}

export default SiteHeader;
