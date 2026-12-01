import { notFound, redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { and, asc, desc, eq, gte } from "drizzle-orm";

import { AgentProvider } from "@/components/custom/workspace/agent/AgentProvider";
import { RoutinesProvider } from "@/components/custom/workspace/agent/RoutinesProvider";
import { VmProvider } from "@/components/custom/workspace/agent/VmProvider";
import { VmDesktopOverlay } from "@/components/custom/workspace/agent/vm/VmDesktopOverlay";
import { AgentChat } from "@/components/custom/workspace/agent/chat/AgentChat";
import { ChatProvider } from "@/components/custom/workspace/agent/chat/ChatProvider";
import { AgentConfigPanel } from "@/components/custom/workspace/agent/config/AgentConfigPanel";
import type {
  AgentSummary,
  ChatMessage,
} from "@/components/custom/workspace/agent/types";
import {
  AgentConfig,
  CHAT_RETENTION_DAYS,
  ChatMessages,
  Routines,
  Tools,
  db,
} from "@/db";
import { authOptions } from "@/lib/auth";
import { isUuid } from "@/lib/agent";
import type { RoutineRecord } from "@/lib/routine";

/** Always read the agent fresh; this page is per-user data. */
export const dynamic = "force-dynamic";

/** Most recent turns rendered on load. */
const HISTORY_LIMIT = 100;

type PageProps = {
  params: Promise<{ agentId: string }>;
};

const AgentSpacePage = async ({ params }: PageProps) => {
  const { agentId } = await params;

  const session = await getServerSession(authOptions);
  const email = session?.user?.email;

  if (!email) {
    redirect("/sign-in");
  }

  // Postgres throws on a malformed uuid, so reject it before querying.
  if (!isUuid(agentId)) {
    notFound();
  }

  const [agent] = await db
    .select({
      id: AgentConfig.id,
      name: AgentConfig.name,
      description: AgentConfig.description,
      agentImage: AgentConfig.agentImage,
      createdAt: AgentConfig.createdAt,
    })
    .from(AgentConfig)
    // Ownership is part of the lookup: another user's id simply does not exist.
    .where(and(eq(AgentConfig.id, agentId), eq(AgentConfig.userEmail, email)))
    .limit(1);

  if (!agent) {
    notFound();
  }

  // The conversation is rendered on the server, so there is no empty flash
  // and no extra endpoint just to read history.
  const history = await db
    .select({
      id: ChatMessages.id,
      role: ChatMessages.role,
      content: ChatMessages.content,
      response: ChatMessages.response,
      createdAt: ChatMessages.createdAt,
    })
    .from(ChatMessages)
    .where(
      and(
        eq(ChatMessages.agentId, agent.id),
        eq(ChatMessages.userEmail, email),
        // Matches the retention window the chat route enforces, so an expired
        // turn never reappears just because the sweep has not run yet.
        gte(
          ChatMessages.createdAt,
          new Date(Date.now() - CHAT_RETENTION_DAYS * 24 * 60 * 60 * 1000)
        )
      )
    )
    .orderBy(asc(ChatMessages.createdAt))
    .limit(HISTORY_LIMIT);

  const summary: AgentSummary = {
    ...agent,
    createdAt: agent.createdAt.toISOString(),
  };

  const initialMessages: ChatMessage[] = history.map((message) => ({
    id: message.id,
    role: message.role === "assistant" ? "assistant" : "user",
    content: message.content,
    createdAt: message.createdAt.toISOString(),
    status: "sent",
    response: message.response ?? null,
  }));

  // Saved routines, rendered on the server for the same reason as history.
  const routineRows = await db
    .select({
      id: Routines.id,
      name: Routines.name,
      goal: Routines.goal,
      instructions: Routines.instructions,
      schedule: Routines.schedule,
      tools: Routines.tools,
      isActive: Routines.isActive,
      nextRunAt: Routines.nextRunAt,
      lastRunAt: Routines.lastRunAt,
      lastRunStatus: Routines.lastRunStatus,
      createdAt: Routines.createdAt,
    })
    .from(Routines)
    // Scoped by owner as well as agent, so an id alone grants nothing.
    .where(and(eq(Routines.agentId, agent.id), eq(Routines.userEmail, email)))
    .orderBy(desc(Routines.createdAt));

  const initialRoutines: RoutineRecord[] = routineRows.map((routine) => ({
    ...routine,
    tools: routine.tools ?? [],
    nextRunAt: routine.nextRunAt?.toISOString() ?? null,
    lastRunAt: routine.lastRunAt?.toISOString() ?? null,
    createdAt: routine.createdAt.toISOString(),
  }));

  // slug -> display name, so tool cards show "Slack" rather than "slack".
  const catalog = await db
    .select({ slug: Tools.slug, name: Tools.name })
    .from(Tools)
    .where(eq(Tools.isActive, true));

  const toolNames = Object.fromEntries(
    catalog.map((tool) => [tool.slug, tool.name])
  );

  return (
    <AgentProvider agent={summary}>
      {/* Routines sit above the chat: both columns read the same list. */}
      <RoutinesProvider
        agentId={summary.id}
        initialRoutines={initialRoutines}
      >
        <ChatProvider
          agentId={summary.id}
          initialMessages={initialMessages}
          toolNames={toolNames}
        >
          <VmProvider agentId={summary.id}>
            <div className="flex h-svh w-full overflow-hidden">
              <AgentChat />
              <AgentConfigPanel />
            </div>

            {/* Fullscreen, but in place - nothing underneath unmounts. */}
            <VmDesktopOverlay />
          </VmProvider>
        </ChatProvider>
      </RoutinesProvider>
    </AgentProvider>
  );
};

export default AgentSpacePage;
