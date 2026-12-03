import { Calendar, CheckCircle2, Clock, Mail, Monitor } from "lucide-react";

/**
 * A still of the product, drawn with the app's own tokens.
 *
 * Every label here matches something the app actually does - the routine
 * card, the tool chips, the run history row and the VM desktop panel. It is
 * a picture of the real thing rather than an invented dashboard, so the first
 * screen after signing in is not a surprise.
 */
export function AgentPreview() {
  return (
    <div className="rounded-2xl border bg-foreground p-2.5 text-background shadow-xl">
      {/* Window chrome */}
      <div className="flex items-center justify-between px-2 pt-1 pb-3">
        <div className="flex gap-1.5">
          <span className="size-2.5 rounded-full bg-background/25" />
          <span className="size-2.5 rounded-full bg-background/25" />
          <span className="size-2.5 rounded-full bg-background/25" />
        </div>
        <span className="rounded-md bg-background/10 px-2 py-0.5 font-mono text-[11px] text-background/70">
          orbit/agent/run
        </span>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-5">
        {/* Routine */}
        <div className="space-y-2.5 sm:col-span-2">
          <div className="rounded-xl bg-background/[0.07] p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium">Weekday inbox brief</p>
              <span className="flex items-center gap-1 rounded-full bg-emerald-400/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                <span className="size-1.5 rounded-full bg-emerald-400" />
                Active
              </span>
            </div>

            <ol className="mt-2.5 space-y-2">
              {[
                "Read unread email",
                "Summarise what matters",
                "Post the digest to Notion",
              ].map((step, index) => (
                <li key={step} className="flex items-start gap-2">
                  <span className="mt-px flex size-4 shrink-0 items-center justify-center rounded bg-background/10 text-[10px] text-background/70">
                    {index + 1}
                  </span>
                  <span className="text-[11px] leading-4 text-background/75">
                    {step}
                  </span>
                </li>
              ))}
            </ol>
          </div>

          <div className="rounded-xl bg-background/[0.07] p-3">
            <p className="text-[11px] font-medium text-background/60">
              Tools in use
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[
                { icon: Mail, label: "Gmail" },
                { icon: Calendar, label: "Notion" },
                { icon: Monitor, label: "VM desktop" },
              ].map((tool) => (
                <span
                  key={tool.label}
                  className="flex items-center gap-1 rounded-md bg-background/10 px-1.5 py-1 text-[10px] text-background/80"
                >
                  <tool.icon className="size-3" />
                  {tool.label}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Run */}
        <div className="space-y-2.5 sm:col-span-3">
          <div className="rounded-xl bg-background p-3.5 text-foreground">
            <p className="text-[10px] font-medium tracking-widest text-muted-foreground uppercase">
              Next run
            </p>
            <p className="mt-1 text-sm leading-snug font-medium">
              Weekdays at 9:00 AM — read the inbox, summarise, file it
            </p>

            <div className="mt-3 grid grid-cols-3 gap-2">
              {[
                { value: "18", label: "Runs" },
                { value: "100%", label: "Completed" },
                { value: "4.2s", label: "Median" },
              ].map((stat) => (
                <div key={stat.label} className="rounded-lg border px-2 py-1.5">
                  <p className="text-sm font-semibold">{stat.value}</p>
                  <p className="text-[10px] text-muted-foreground">
                    {stat.label}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl bg-background/[0.07] p-3">
            <p className="text-[11px] font-medium text-background/60">
              Execution history
            </p>
            <ul className="mt-2 space-y-1.5">
              {[
                { when: "Today, 9:00 AM", note: "12 emails · 3 need a reply" },
                { when: "Yesterday, 9:00 AM", note: "7 emails · filed to Notion" },
              ].map((run) => (
                <li
                  key={run.when}
                  className="flex items-center gap-2 rounded-lg bg-background/5 px-2 py-1.5"
                >
                  <CheckCircle2 className="size-3.5 shrink-0 text-emerald-400" />
                  <span className="text-[11px] text-background/80">
                    {run.when}
                  </span>
                  <span className="ml-auto truncate text-[10px] text-background/50">
                    {run.note}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex items-center gap-2 rounded-xl bg-background/[0.07] px-3 py-2.5">
            <Clock className="size-3.5 shrink-0 text-background/50" />
            <p className="text-[11px] text-background/70">
              Runs on a schedule, reports back when it is done.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default AgentPreview;
