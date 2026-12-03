"use client";

import * as React from "react";
import { signOut, useSession } from "next-auth/react";
import { ChevronsUpDown, LogOut } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarMenuButton } from "@/components/ui/sidebar";

/** First letters of the name, for the avatar fallback. */
function initials(value: string) {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/**
 * The signed-in user, and the only way out of the app.
 *
 * Signing out returns to the landing page rather than to /workspace, which
 * the middleware would immediately bounce back to /sign-in - leaving the user
 * staring at a login screen with no explanation.
 */
export function UserMenu() {
  const { data } = useSession();
  const user = data?.user;
  const userName = user?.name ?? user?.email ?? "Guest";

  const [isSigningOut, setIsSigningOut] = React.useState(false);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <SidebarMenuButton size="lg" tooltip={userName} className="gap-2.5">
            <Avatar size="sm" className="shrink-0">
              <AvatarImage src={user?.image ?? undefined} alt="" />
              <AvatarFallback>{initials(userName)}</AvatarFallback>
            </Avatar>
            <span className="truncate font-medium">{userName}</span>
            <ChevronsUpDown className="ml-auto size-4 shrink-0 opacity-60 group-data-[collapsible=icon]:hidden" />
          </SidebarMenuButton>
        }
      />

      <DropdownMenuContent align="end" side="top" className="min-w-56">
        <DropdownMenuLabel className="font-normal">
          <p className="truncate text-sm font-medium">{userName}</p>
          {user?.email ? (
            <p className="truncate text-xs text-muted-foreground">
              {user.email}
            </p>
          ) : null}
        </DropdownMenuLabel>

        <DropdownMenuSeparator />

        <DropdownMenuItem
          variant="destructive"
          disabled={isSigningOut}
          onClick={() => {
            setIsSigningOut(true);
            void signOut({ callbackUrl: "/" });
          }}
        >
          <LogOut />
          {isSigningOut ? "Signing out..." : "Sign out"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default UserMenu;
