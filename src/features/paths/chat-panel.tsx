"use client";

import type { EveMessage, EveToolPart } from "eve/react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUp, Check, Search, Sparkles, Square, SquarePen, UserRound, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PathAvatar } from "./path-avatar";

// Path: the assistant panel. Plain replies, one quiet line per tool step,
// suggestions that sit right above the composer.

const TOOL_STEPS: Record<string, { running: string; done: string }> = {
  find_warm_path: { running: "Searching your network", done: "Searched your network" },
  autumn_get_credits: { running: "Checking Autumn credits", done: "Checked Autumn credits" },
  get_warm_lead: { running: "Researching a warm lead on Autumn", done: "Found a warm lead" },
  get_information: { running: "Looking this person up on Autumn", done: "Pulled their public info" },
  research_my_network: { running: "Mapping your network on Autumn", done: "Mapped your network" },
  find_people_for_goal: { running: "Searching Autumn for people who fit", done: "Found candidates on Autumn" },
  find_brand_deals: { running: "Finding brands that pay creators like you", done: "Found brand deals" },
};

const FOLLOW_UPS = ["Draft the ask", "Why this route?", "Who else could help?"];

const EASE = [0.2, 0.7, 0.2, 1] as const;

// While an Autumn tool runs, its latest progress snapshot sits in
// part.output (ResearchProgress in agent/lib/autumn-run.ts).
type ResearchProgress = {
  researching: true;
  startedAt: number | null;
  activity: string[];
  found: number;
  preview?: { title: string; detail: string | null }[];
};

function researchProgress(part: EveToolPart): ResearchProgress | null {
  const output = part.output as Partial<ResearchProgress> | undefined;
  if (!output?.researching || !Array.isArray(output.activity)) {
    return null;
  }
  return output as ResearchProgress;
}

// Seconds since `from`, ticking once a second.
function useElapsed(from: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return Math.max(0, Math.floor((now - from) / 1000));
}

function clock(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = String(seconds % 60).padStart(2, "0");
  return `${minutes}:${rest}`;
}

function hostAndPath(text: string): string {
  try {
    const url = new URL(text);
    return `${url.hostname.replace(/^www\./, "")}${url.pathname.replace(/\/$/, "")}`;
  } catch {
    return text;
  }
}

// The live view under a running Autumn step: what it is doing right now,
// the last few things it did, and whoever it has found so far.
function LiveResearch({ progress }: { progress: ResearchProgress | null }) {
  const lines = progress?.activity ?? [];
  const recent = lines.slice(-3);
  const preview = (progress?.preview ?? []).slice(0, 5);
  if (recent.length === 0 && preview.length === 0) {
    return null;
  }
  return (
    <div className="ml-[22px] mt-1.5 flex flex-col gap-1.5 border-l border-border pl-3">
      <div className="flex flex-col gap-0.5">
        <AnimatePresence initial={false}>
          {recent.map((line, index) => (
            <motion.p
              key={`${lines.length - recent.length + index}-${line}`}
              initial={{ opacity: 0, y: 3 }}
              animate={{ opacity: index === recent.length - 1 ? 0.85 : 0.45, y: 0 }}
              transition={{ duration: 0.3, ease: EASE }}
              className="text-[12px] leading-snug text-muted-foreground"
            >
              {line}
            </motion.p>
          ))}
        </AnimatePresence>
      </div>
      {preview.length > 0 ? (
        <div className="flex flex-col gap-1">
          <AnimatePresence initial={false}>
            {preview.map((item) => (
              <motion.div
                key={item.title}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, ease: EASE }}
                className="flex items-baseline gap-1.5 text-[12.5px]"
              >
                <UserRound className="size-3 shrink-0 translate-y-0.5 text-muted-foreground" />
                <span className="font-medium">{item.title}</span>
                {item.detail ? (
                  <span className="truncate text-muted-foreground">{hostAndPath(item.detail)}</span>
                ) : null}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      ) : null}
    </div>
  );
}

function RunningStep({ label, progress }: { label: string; progress: ResearchProgress | null }) {
  // Before the first snapshot there is no start time; count from mount.
  const [mountedAt] = useState(() => Date.now());
  const elapsed = useElapsed(progress?.startedAt ?? mountedAt);
  const found = progress?.found ?? 0;
  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-2 text-[13px]">
        <Search className="size-3.5 text-muted-foreground" />
        <span>
          <span className="path-shimmer font-medium">{label}…</span>
          <span className="tabular-nums text-foreground/40"> · {clock(elapsed)}</span>
          {found > 0 ? <span className="text-foreground/40"> · {found} found</span> : null}
        </span>
      </div>
      <LiveResearch progress={progress} />
    </div>
  );
}

function toolDetail(part: EveToolPart): string {
  if (part.name !== "find_warm_path" || part.state !== "completed") {
    return "";
  }
  const output = part.output as { routes?: unknown[]; leads?: unknown[] };
  const routes = output.routes?.length ?? 0;
  const leads = output.leads?.length ?? 0;
  return `${routes} route${routes === 1 ? "" : "s"}${leads ? `, ${leads} to verify` : ""}`;
}

function ToolStep({ part }: { part: EveToolPart }) {
  const step = TOOL_STEPS[part.name] ?? { running: part.label, done: part.label };
  const done = part.state === "completed";
  const failed = part.state === "failed" || part.state === "rejected";
  const detail = toolDetail(part);
  if (!done && !failed) {
    return <RunningStep label={step.running} progress={researchProgress(part)} />;
  }
  return (
    <div className="flex items-center gap-2 text-[13px]">
      {done ? (
        <Check className="size-3.5 text-muted-foreground" />
      ) : (
        <X className="size-3.5 text-destructive" />
      )}
      {done || failed ? (
        <span className="text-muted-foreground">
          {failed ? `${step.running} failed` : step.done}
          {detail ? <span className="text-foreground/40"> · {detail}</span> : null}
        </span>
      ) : null}
    </div>
  );
}

export function ChatPanel({
  messages,
  busy,
  error,
  examples,
  onSend,
  onStop,
  onClear,
}: {
  messages: readonly EveMessage[];
  busy: boolean;
  error: string | null;
  examples: string[];
  onSend: (message: string) => void;
  onStop: () => void;
  onClear: () => void;
}) {
  const end = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages, busy]);

  // Grow with the message, up to a few lines.
  useEffect(() => {
    const element = field.current;
    if (element) {
      element.style.height = "auto";
      element.style.height = `${Math.min(element.scrollHeight, 128)}px`;
    }
  }, [draft]);

  function send(text: string) {
    const message = text.trim();
    if (!message || busy) {
      return;
    }
    onSend(message);
    setDraft("");
  }

  const last = messages.at(-1);
  // Thinking before anything has come back from this turn.
  const waiting =
    busy && (last?.role === "user" || (last?.role === "assistant" && last.parts.length === 0));
  const searched = messages.some((message) =>
    message.parts.some((part) => part.type === "tool" && part.name === "find_warm_path"),
  );
  const showFollowUps = !busy && searched && last?.role === "assistant";

  return (
    <aside className="flex h-full min-h-0 flex-col rounded-2xl bg-card">
      {/* Fixed height, and the new-chat button keeps its space even when
          hidden, so nothing shifts when the first message arrives. */}
      <header className="flex h-12 shrink-0 items-center justify-between pr-2.5 pl-4 pt-1">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
          <PathAvatar className="size-6" />
          Path
        </h2>
        <button
          type="button"
          onClick={onClear}
          aria-label="New chat"
          aria-hidden={messages.length === 0}
          tabIndex={messages.length === 0 ? -1 : 0}
          className={`grid size-8 place-items-center rounded-full text-muted-foreground transition-opacity hover:bg-foreground/[0.06] hover:text-foreground ${
            messages.length === 0 ? "pointer-events-none opacity-0" : "opacity-100"
          }`}
        >
          <SquarePen className="size-4" />
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-3 [scrollbar-gutter:stable]">
        {messages.length === 0 ? (
          <div className="mt-auto flex flex-col gap-4">
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, ease: EASE }}
              className="flex flex-col gap-1.5 px-1"
            >
              <PathAvatar className="mb-2 size-12" />
              <p className="text-[20px] leading-tight font-semibold tracking-tight">
                Hi, I&apos;m Path
              </p>
              <p className="text-[13px] leading-relaxed text-muted-foreground">
                Name a person or describe who you need. Path finds the warmest intro through
                people you know.
              </p>
            </motion.div>
            <div className="flex flex-col">
              {examples.map((example, index) => {
                const Icon = example.startsWith("Find") ? Sparkles : UserRound;
                return (
                  <motion.button
                    key={example}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35, delay: 0.08 + index * 0.05, ease: EASE }}
                    type="button"
                    onClick={() => send(example)}
                    className="flex items-start gap-2.5 rounded-xl px-2 py-2 text-left text-[13px] leading-snug hover:bg-foreground/[0.05]"
                  >
                    <Icon className="mt-px size-4 shrink-0 text-brand" />
                    {example}
                  </motion.button>
                );
              })}
            </div>
          </div>
        ) : null}

        {messages.map((message) =>
          message.role === "user" ? (
            <motion.div
              key={message.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: EASE }}
              className="ml-8 self-end rounded-2xl rounded-br-md bg-foreground/[0.055] px-3.5 py-2 text-[14px] leading-relaxed"
            >
              {message.parts.map((part) => (part.type === "text" ? part.text : ""))}
            </motion.div>
          ) : (
            <motion.div
              key={message.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: EASE }}
              className="flex flex-col gap-2.5"
            >
              {message.parts.map((part, index) => {
                if (part.type === "tool" && !part.hidden) {
                  return <ToolStep key={part.callId} part={part} />;
                }
                if (part.type === "text" && part.text) {
                  return (
                    <p
                      key={part.id ?? index}
                      className="text-[14px] leading-relaxed whitespace-pre-wrap"
                    >
                      {part.text}
                    </p>
                  );
                }
                return null;
              })}
            </motion.div>
          ),
        )}

        {waiting ? (
          <p className="path-shimmer text-[13px] font-medium">Thinking…</p>
        ) : null}

        <AnimatePresence>
          {showFollowUps ? (
            <motion.div
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3, delay: 0.15, ease: EASE }}
              className="flex flex-wrap gap-1.5"
            >
              {FOLLOW_UPS.map((followUp) => (
                <button
                  key={followUp}
                  type="button"
                  onClick={() => send(followUp)}
                  className="rounded-full bg-foreground/[0.05] px-3 py-1.5 text-[12px] font-medium hover:bg-foreground/[0.09]"
                >
                  {followUp}
                </button>
              ))}
            </motion.div>
          ) : null}
        </AnimatePresence>

        {error ? <p className="text-[13px] text-destructive">{error}</p> : null}
        <div ref={end} />
      </div>

      <form
        className="px-3 pb-2"
        onSubmit={(event) => {
          event.preventDefault();
          send(draft);
        }}
      >
        {/* Light orbits the border while focused or working (globals.css). */}
        <div className="path-composer" data-busy={busy || undefined}>
          <div className="flex items-end gap-2 rounded-[17px] bg-card py-2 pr-2 pl-3.5">
            <textarea
              ref={field}
              name="message"
              rows={1}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  send(draft);
                }
              }}
              placeholder="Ask Path who to reach…"
              aria-label="Message Path"
              className="min-h-7 flex-1 resize-none bg-transparent py-1 text-[14px] leading-5 outline-none placeholder:text-muted-foreground"
            />
            {busy ? (
              <button
                type="button"
                onClick={onStop}
                aria-label="Stop"
                className="grid size-7 shrink-0 place-items-center rounded-full bg-foreground text-background hover:bg-foreground/85"
              >
                <Square className="size-2.5 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                aria-label="Send"
                disabled={!draft.trim()}
                className="grid size-7 shrink-0 place-items-center rounded-full bg-brand text-brand-foreground transition-opacity hover:bg-brand/90 disabled:bg-foreground/10 disabled:text-foreground/40"
              >
                <ArrowUp className="size-4" />
              </button>
            )}
          </div>
        </div>
        <p className="pt-2 text-center text-[11px] text-muted-foreground">
          Path can make mistakes. Check the sources.
        </p>
      </form>
    </aside>
  );
}
