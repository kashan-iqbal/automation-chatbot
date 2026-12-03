import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  History,
  Monitor,
  Plug,
  Sparkles,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { UserSync } from "@/components/custom/UserSync";
import { AgentPreview } from "@/components/custom/marketing/AgentPreview";
import { SiteFooter } from "@/components/custom/marketing/SiteFooter";
import { SiteHeader } from "@/components/custom/marketing/SiteHeader";

/**
 * Everything claimed on this page is something the product does. No logos it
 * has not earned, no metrics it cannot show, no testimonials.
 */
const STEPS = [
  {
    title: "Connect what it needs",
    body: "Authorize Gmail, Notion and the rest from the Tools tab. The agent only ever sees what you connect, and you can disconnect any of it in one click.",
  },
  {
    title: "Describe the outcome",
    body: "Say what you want done and when. The agent drafts the routine — steps, schedule, tools — and shows it to you before anything is saved.",
  },
  {
    title: "It runs without you",
    body: "The schedule fires on its own, step by step, with retries. Every run is recorded: what it did, which tools it used, and what came back.",
  },
];

const CAPABILITIES = [
  {
    icon: Plug,
    title: "Connected tools",
    body: "Gmail and Notion today, with Slack, Calendar, GitHub and more in the catalog. Connect and disconnect from inside the agent.",
  },
  {
    icon: CalendarClock,
    title: "Routines on a schedule",
    body: "Daily, weekly, weekdays or one-off, in your own timezone — correct across daylight-saving changes, and never run twice.",
  },
  {
    icon: Monitor,
    title: "Its own VM desktop",
    body: "When no connected app fits, the agent opens a real browser in its own cloud desktop. Watch it work, and sign in yourself when a site asks.",
  },
  {
    icon: History,
    title: "Execution history",
    body: "Every run keeps its output, the tools it called and a step log — so you can see what happened while you were not watching.",
  },
];

export default function HomePage() {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <UserSync />
      <SiteHeader />

      <main className="flex-1">
        {/* Hero */}
        <section className="mx-auto w-full max-w-6xl px-5 pt-16 pb-20 lg:pt-24">
          <div className="grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border bg-muted/40 px-3 py-1 text-xs font-medium text-muted-foreground">
                <Sparkles className="size-3.5" />
                Recurring AI agent bots
              </span>

              <h1 className="mt-6 text-5xl font-semibold tracking-tight text-balance sm:text-6xl">
                Automate the work you repeat every day.
              </h1>

              <p className="mt-5 max-w-xl text-lg leading-relaxed text-muted-foreground text-pretty">
                Orbit agents remember their instructions, use the tools you
                connect, run on a schedule, and tell you what they did when the
                work is finished.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-2.5">
                <Button
                  size="lg"
                  render={<Link href="/workspace/create-agent" />}
                  nativeButton={false}
                >
                  Create an agent
                  <ArrowRight />
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  render={<Link href="#how-it-works" />}
                  nativeButton={false}
                >
                  See how it runs
                </Button>
              </div>

              <p className="mt-5 text-xs text-muted-foreground">
                Sign in with Google or GitHub. No card, nothing to install.
              </p>
            </div>

            <AgentPreview />
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="border-t bg-muted/25">
          <div className="mx-auto w-full max-w-6xl px-5 py-20">
            <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
              Three steps, then it looks after itself.
            </h2>

            <div className="mt-12 grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-3">
              {STEPS.map((step, index) => (
                <div key={step.title} className="bg-background p-6">
                  <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-xs font-semibold text-primary-foreground">
                    {index + 1}
                  </span>
                  <h3 className="mt-4 font-medium">{step.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    {step.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Capabilities */}
        <section id="capabilities" className="border-t">
          <div className="mx-auto w-full max-w-6xl px-5 py-20">
            <div className="max-w-2xl">
              <h2 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
                Built for work that actually has to happen.
              </h2>
              <p className="mt-4 text-muted-foreground text-pretty">
                An agent that only advises is a chat window. These agents do the
                thing, and leave a record of it.
              </p>
            </div>

            <div className="mt-12 grid gap-4 sm:grid-cols-2">
              {CAPABILITIES.map((item) => (
                <div
                  key={item.title}
                  className="rounded-xl border p-6 transition-colors hover:bg-muted/40"
                >
                  <span className="flex size-9 items-center justify-center rounded-lg border bg-muted/50">
                    <item.icon className="size-4" />
                  </span>
                  <h3 className="mt-4 font-medium">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    {item.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Routines */}
        <section id="routines" className="border-t bg-muted/25">
          <div className="mx-auto grid w-full max-w-6xl items-center gap-12 px-5 py-20 lg:grid-cols-2 lg:gap-16">
            <div>
              <h2 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
                Say it once. It keeps happening.
              </h2>
              <p className="mt-4 text-muted-foreground text-pretty">
                A routine is an instruction with a clock attached. Edit it by
                talking to the agent, run it immediately when you cannot wait,
                or deactivate it without losing its history.
              </p>

              <ul className="mt-8 space-y-3">
                {[
                  "Every weekday at 9am, summarise my unread email.",
                  "Each Monday, collect last week's updates into Notion.",
                  "Every evening, check the pricing page and tell me if it changed.",
                ].map((example) => (
                  <li
                    key={example}
                    className="rounded-lg border bg-background px-4 py-3 text-sm"
                  >
                    {example}
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border bg-background p-6">
              <h3 className="font-medium">What a run leaves behind</h3>
              <dl className="mt-5 space-y-4 text-sm">
                {[
                  ["Status", "Completed, failed, or still running"],
                  ["Output", "What the agent produced, in full"],
                  ["Tools used", "Every call it actually made"],
                  ["Step log", "Each stage, with its timing"],
                ].map(([term, detail]) => (
                  <div
                    key={term}
                    className="flex items-baseline justify-between gap-6 border-b pb-3 last:border-0 last:pb-0"
                  >
                    <dt className="font-medium">{term}</dt>
                    <dd className="text-right text-muted-foreground">
                      {detail}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </section>

        {/* Close */}
        <section className="border-t">
          <div className="mx-auto w-full max-w-6xl px-5 py-20">
            <div className="rounded-2xl bg-foreground px-8 py-14 text-center text-background">
              <h2 className="mx-auto max-w-xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
                Hand over the part you do every morning.
              </h2>
              <p className="mx-auto mt-4 max-w-lg text-background/70 text-pretty">
                Build your first agent in a couple of minutes and let it take
                the next one.
              </p>
              <Button
                size="lg"
                variant="outline"
                className="mt-8 border-transparent bg-background text-foreground hover:bg-background/90"
                render={<Link href="/workspace/create-agent" />}
                nativeButton={false}
              >
                Create an agent
                <ArrowRight />
              </Button>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
