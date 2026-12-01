"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { Orbit, Plus, RefreshCw, Store } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
} from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { useWorkspaceAgents } from "@/components/custom/workspace/WorkspaceAgentsProvider";

/**
 * Fixed widths — a random width would differ between the server and client
 * render and trip a hydration mismatch.
 */
const AGENT_SKELETON_WIDTHS = ["70%", "55%", "80%"];

const initials = (value: string) =>
  value
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join("");

export function AppSidebar() {
  const pathname = usePathname();
  const { data: session } = useSession();

  // The list lives in the workspace provider, so a rename made in the agent
  // config panel shows up here immediately.
  const { agents, isLoading, error, refresh } = useWorkspaceAgents();

  const user = session?.user;
  const userName = user?.name ?? user?.email ?? "Guest";

  return (
    <Sidebar collapsible="icon">
      {/* Brand + primary action */}
      <SidebarHeader className="gap-3 p-3">
        <Link
          href="/"
          className="flex items-center gap-2.5 rounded-md outline-hidden focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
            <Orbit className="size-[18px]" />
          </span>
          <span className="text-base font-semibold tracking-tight group-data-[collapsible=icon]:hidden">
            Orbit
          </span>
        </Link>

        <Button
          render={<Link href="/workspace/create-agent" />}
          nativeButton={false}
          size="lg"
          className="w-full justify-start group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
        >
          <Plus />
          <span className="group-data-[collapsible=icon]:hidden">
            Create New Agent
          </span>
        </Button>
      </SidebarHeader>

      {/* Agent list */}
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Your Agents</SidebarGroupLabel>
          <SidebarGroupContent>
            {isLoading ? (
              <SidebarMenu>
                {AGENT_SKELETON_WIDTHS.map((width) => (
                  <SidebarMenuItem key={width}>
                    <div className="flex h-12 items-center gap-2.5 px-2">
                      <Skeleton className="size-6 shrink-0 rounded-full" />
                      <Skeleton
                        className="h-4 group-data-[collapsible=icon]:hidden"
                        style={{ width }}
                      />
                    </div>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            ) : error ? (
              <div className="space-y-2 px-2 py-1.5 group-data-[collapsible=icon]:hidden">
                <p className="text-xs text-muted-foreground">{error}</p>
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => void refresh()}
                >
                  <RefreshCw />
                  Retry
                </Button>
              </div>
            ) : agents.length === 0 ? (
              <p className="px-2 py-1.5 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
                No agents yet. Create your first one.
              </p>
            ) : (
              <SidebarMenu>
                {agents.map((agent) => {
                  const href = `/workspace/agent/${agent.id}`;

                  return (
                    <SidebarMenuItem key={agent.id}>
                      <SidebarMenuButton
                        render={<Link href={href} />}
                        isActive={pathname === href}
                        tooltip={agent.name}
                        size="lg"
                        className="gap-2.5"
                      >
                        <Avatar size="sm" className="shrink-0">
                          <AvatarImage src={agent.agentImage} alt="" />
                          <AvatarFallback>
                            {initials(agent.name)}
                          </AvatarFallback>
                        </Avatar>
                        <span className="truncate">{agent.name}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            )}
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      {/* Marketplace + signed-in user */}
      <SidebarFooter className="gap-1 p-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              render={<Link href="/marketplace" />}
              isActive={pathname === "/marketplace"}
              tooltip="Marketplace"
            >
              <Store />
              <span>Marketplace</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>

        <SidebarSeparator className="my-1" />

        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" tooltip={userName} className="gap-2.5">
              <Avatar size="sm" className="shrink-0">
                <AvatarImage src={user?.image ?? undefined} alt="" />
                <AvatarFallback>{initials(userName)}</AvatarFallback>
              </Avatar>
              <span className="truncate font-medium">{userName}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}

export default AppSidebar;
