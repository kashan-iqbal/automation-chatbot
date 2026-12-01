import React from "react";

import WorkSpaceProvider from "./workspaceProvider";

export default function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <WorkSpaceProvider>{children}</WorkSpaceProvider>;
}
