"use client";

import React from "react";

import { AppSidebar } from "@/components/custom/workspace/AppSidebar";
import { WorkspaceAgentsProvider } from "@/components/custom/workspace/WorkspaceAgentsProvider";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";

const WorkSpaceProvider = ({ children }: { children: React.ReactNode }) => {
  return (
    <WorkspaceAgentsProvider>
      <SidebarProvider>
        <AppSidebar />
        <SidebarInset>{children}</SidebarInset>
      </SidebarProvider>
    </WorkspaceAgentsProvider>
  );
};

export default WorkSpaceProvider;
