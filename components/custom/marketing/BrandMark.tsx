import Link from "next/link";
import { Orbit } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * The Orbit lockup.
 *
 * Identical to the one in the workspace sidebar, so the mark does not shift
 * between the marketing pages, the auth pages and the app itself.
 */
export function BrandMark({
  className,
  href = "/",
  inverted = false,
}: {
  className?: string;
  /** Rendered as plain text, not a link, when this is null. */
  href?: string | null;
  /** For use on a dark panel. */
  inverted?: boolean;
}) {
  const content = (
    <>
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-lg",
          inverted
            ? "bg-background text-foreground"
            : "bg-primary text-primary-foreground"
        )}
      >
        <Orbit className="size-[18px]" />
      </span>
      <span className="text-base font-semibold tracking-tight">Orbit</span>
    </>
  );

  if (!href) {
    return (
      <span className={cn("flex items-center gap-2.5", className)}>
        {content}
      </span>
    );
  }

  return (
    <Link
      href={href}
      className={cn(
        "flex items-center gap-2.5 rounded-md outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
    >
      {content}
    </Link>
  );
}

export default BrandMark;
