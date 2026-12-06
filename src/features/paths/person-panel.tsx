"use client";

import { ArrowUpRight, Briefcase, Check, Copy, GraduationCap, Info, Mic, PenLine, Route as RouteIcon, Sparkles, Undo2, UserX, X } from "lucide-react";
import { useState } from "react";
import { Avatar } from "./avatar";
import type { Closeness } from "@/features/graph/types";
import { type Hop, type PathResult, type Person, type Route, tiesOf } from "./graph";

// Evidence quality, not relationship closeness: how well this link is
// backed up by what Path found, not how well the two people know each other.
const STRENGTH_WORDS = ["None", "Thin", "Documented", "Strong"];
const MAX_TOPICS = 3;
// Topics are saved lower case ("hackathon ai builds"); show them as
// "Hackathon AI builds".
const SPELLINGS: Record<string, string> = Object.fromEntries(
  ["AI", "ML", "LLM", "LLMs", "API", "APIs", "UI", "UX", "AR", "VR", "NLP", "SQL", "AWS", "GPU", "iOS", "CLI", "SaaS", "SEO"].map(
    (word) => [word.toLowerCase(), word],
  ),
);
function topicLabel(topic: string): string {
  const words = topic
    .trim()
    .split(/\s+/)
    .map((word) => SPELLINGS[word.toLowerCase()] ?? word);
  // Capital first letter, unless it's a set spelling like "iOS".
  if (words[0] && !SPELLINGS[words[0].toLowerCase()]) {
    words[0] = words[0].charAt(0).toUpperCase() + words[0].slice(1);
  }
  return words.join(" ");
}

// "github.com/vincentwong": enough to tell same-named people apart.
function profileLabel(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/$/, "")}`;
  } catch {
    return url;
  }
}

function sourceLabel(url: string): string {
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, "");
  } catch {
    return "Source";
  }
}

// "How well do you know them?": the user's answer replaces the guess Path
// made from public evidence, and routes rerank. Clicking the chosen answer
// again clears it.
function ClosenessPicker({
  first,
  current,
  saving,
  error,
  onPick,
}: {
  first: string;
  current: Closeness | null;
  saving: boolean;
  error: string | null;
  onPick: (closeness: Closeness | null) => void;
}) {
  const options: { value: Closeness; label: string }[] = [
    { value: "close", label: "Well" },
    { value: "barely", label: "Barely" },
  ];
  return (
    <div className="flex flex-col gap-2">
      <Eyebrow>How well do you know {first}?</Eyebrow>
      <div className="flex gap-1.5" role="group" aria-label={`How well do you know ${first}?`}>
        {options.map((option) => {
          const chosen = current === option.value;
          return (
            <button
              key={option.value}
              type="button"
              disabled={saving}
              aria-pressed={chosen}
              onClick={() => onPick(chosen ? null : option.value)}
              className={`inline-flex flex-1 items-center justify-center gap-1 rounded-full border px-3 py-1.5 text-[13px] transition disabled:opacity-50 ${
                chosen
                  ? "border-foreground bg-foreground text-background"
                  : "border-foreground/15 hover:border-foreground/40"
              }`}
            >
              {chosen ? <Check className="size-3.5" /> : null}
              {option.label}
            </button>
          );
        })}
      </div>
      <p className={`text-[12px] leading-snug ${error ? "text-destructive" : "text-muted-foreground"}`}>
        {error ??
          (saving
            ? "Reranking your routes…"
            : current
              ? "Routes use what you said. Click it again to undo."
              : "Path guessed from public evidence. Fix it if it's wrong.")}
      </p>
    </div>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[12px] font-medium text-muted-foreground">
      {children}
    </p>
  );
}

// Claim exists but Path could not resolve a public URL to back it up. Shown
// where a real source link would be so a reader never mistakes the claim
// for a verified citation.
function UnverifiedChip() {
  return (
    <span
      title="Path found a claim but could not resolve a public source to back it up."
      className="inline-flex w-fit items-center rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400"
    >
      Unverified citation
    </span>
  );
}

// Escape a user-supplied string for safe use inside a RegExp.
function escapeRe(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Render plain text with two kinds of emphasis:
//   1. markdown **bold**  ⇒  <strong>
//   2. any known-name term (people in the current graph)  ⇒  <strong>
// Falls back to raw text when nothing matches.
export function RichReply({ text, names }: { text: string; names: string[] }) {
  // Build a single alternation regex: either **...** or one of the names.
  const sortedNames = [...new Set(names.filter((n) => n && n.length > 1))]
    .sort((a, b) => b.length - a.length)
    .map(escapeRe);
  const namePattern = sortedNames.length ? `(${sortedNames.join("|")})` : null;
  const patterns = ["\\*\\*(.+?)\\*\\*"];
  if (namePattern) patterns.push(`\\b${namePattern}\\b`);
  const splitter = new RegExp(patterns.join("|"), "g");

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = splitter.exec(text)) !== null) {
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index));
    const bold = match[1] ?? match[2] ?? match[0];
    nodes.push(
      <strong key={key++} className="font-semibold text-foreground">
        {bold}
      </strong>,
    );
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return (
    <p className="text-[13px] leading-relaxed whitespace-pre-wrap text-foreground/85">
      {nodes}
    </p>
  );
}

// Who a "Draft my ask to Vincent Wong for…" request is for, so the reply
// shows as a message to send, not as Path talking. Null for other requests.
export function draftRecipient(request: string | null): string | null {
  if (!request) return null;
  const match = /\bDraft (?:my|the) (?:ask|pitch) to (.+?)(?: for | at |\.|$)/i.exec(request);
  return match ? match[1].trim() : null;
}

// Path's reply: plain text, or a message the user can copy and send.
export function ReplyBody({ text, names, recipient }: { text: string; names: string[]; recipient: string | null }) {
  const [copied, setCopied] = useState(false);
  if (!recipient) {
    return (
      <>
        <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Path says</p>
        <RichReply text={text} names={names} />
      </>
    );
  }
  const message = text.replace(/\*\*(.+?)\*\*/g, "$1");
  return (
    <>
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        Message to {recipient.split(" ")[0]}
      </p>
      <div className="rounded-xl bg-background px-3 py-2.5 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--foreground)_10%,transparent)]">
        <p className="text-[13px] leading-relaxed whitespace-pre-wrap text-foreground/85">{message}</p>
      </div>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard.writeText(message);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
        className="mt-1 inline-flex cursor-pointer items-center gap-1.5 self-start rounded-full px-3 py-1.5 text-[12px] font-medium text-foreground/80 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--foreground)_16%,transparent)] hover:bg-foreground/[0.06] hover:text-foreground"
      >
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        {copied ? "Copied" : "Copy message"}
      </button>
    </>
  );
}

export function PersonPanel({
  personId,
  result,
  route,
  busy,
  onClose,
  onSelect,
  onExclude,
  onRestore,
  onDraft,
  onReach,
  onPractice,
  talking = false,
  reply = null,
  replyError = false,
  replyTo = null,
  onAsk,
  onCorrect,
}: {
  personId: string;
  result: PathResult;
  route: Route | null;
  busy: boolean;
  onClose: () => void;
  onSelect: (routeId: string) => void;
  onExclude: (personId: string) => void;
  onRestore: (personId: string) => void;
  onDraft: (route: Route) => void;
  onReach: (personId: string) => void;
  // Left out when the Plaza flag is off: no practice button then.
  onPractice?: (personId: string) => void;
  // Mid-practice with this person: practising and excluding make no sense.
  talking?: boolean;
  // Latest assistant text (drafted ask, explanation, etc.) to show in the
  // empty space above the action buttons.
  reply?: string | null;
  // The reply is an error message: shown in red.
  replyError?: boolean;
  // The reply is a drafted message to this person: shown as one to copy.
  replyTo?: string | null;
  // Sends Path a message, for the next steps offered when there's no route.
  onAsk?: (message: string) => void;
  // Saves how well the user knows this person; resolves with an error
  // message, or null once routes have reloaded. Left out on mock data.
  onCorrect?: (person: Person, closeness: Closeness | null) => Promise<string | null>;
}) {
  const [correcting, setCorrecting] = useState(false);
  const [correctError, setCorrectError] = useState<string | null>(null);
  const person = result.people[personId];
  const everyRoute = [...result.routes, ...result.leads];
  const contact = result.contacts.find((entry) => entry.person.id === personId);
  const candidate = result.candidates.find((entry) => entry.person.id === personId);
  const excluded = result.search.excluded.includes(personId);
  const isTarget = result.target?.id === personId;
  const youName = result.search.networkId === "personal" ? "you" : result.owner.name;

  // With a search running: the links on its routes. Browsing: everyone
  // this person has a documented link with.
  const browsing = !result.target;
  const browseTies = result.ties?.[personId] ?? tiesOf(personId);
  // All the evidence linking the signed-in user to this person — shown as
  // its own "How you know them" section so the user can see WHY someone is
  // in their network, not just that they are.
  const youTies: Hop[] = personId !== result.owner.id
    ? browseTies.filter((hop) => hop.to === result.owner.id)
    : [];
  const links: Hop[] = browsing
    ? browseTies.filter((hop) => hop.to !== result.owner.id)
    : [];
  for (const entry of browsing ? [] : everyRoute) {
    for (const hop of entry.hops) {
      const involved = hop.from === personId || hop.to === personId;
      const known = links.some((link) => link.from === hop.from && link.to === hop.to);
      if (involved && hop.kind === "researched" && !known) {
        links.push(hop);
      }
    }
  }

  const through = everyRoute.filter((entry) => entry.people.includes(personId));
  const first = person.name.split(" ")[0];
  const draftable =
    route && route.status === "route" && route.people.includes(personId) ? route : null;
  const reachable = browsing && !contact && personId !== result.owner.id;
  const practicable = Boolean(onPractice) && personId !== result.owner.id && !talking;
  const excludable = Boolean(contact) && !talking;
  // The target, with no route found: say so, and offer what Path can do
  // next instead of leaving an empty panel.
  const noRoute = isTarget && through.length === 0 && !busy && Boolean(onAsk);
  // A company target (company search, src/features/paths/company.ts).
  const isCompany = personId.startsWith("company:");
  const correctable =
    Boolean(onCorrect) && personId !== result.owner.id && !isCompany && Boolean(person.profileUrl);
  const closeness = contact?.correction ?? null;
  async function pickCloseness(next: Closeness | null) {
    if (!onCorrect) return;
    setCorrecting(true);
    setCorrectError(null);
    const error = await onCorrect(person, next);
    setCorrectError(error);
    setCorrecting(false);
  }

  const about = result.about?.[personId];
  const workLine = about?.currentCompany
    ? [
        about.currentRole,
        about.currentTeam ? `on ${about.currentTeam}` : null,
        `at ${about.currentCompany}`,
      ]
        .filter(Boolean)
        .join(" ")
    : null;

  return (
    <aside className="ml-2 flex h-full w-[19rem] flex-col rounded-2xl bg-card">
      <header className="flex items-start justify-between gap-3 px-5 pt-5 pb-4">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <Avatar
            id={person.id}
            name={person.name}
            profileUrl={person.profileUrl}
            size={48}
          />
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="text-[18px] leading-tight font-semibold tracking-tight">{person.name}</h2>
            <p className="text-[13px] text-muted-foreground">
              {contact?.correction
                ? contact.label
                : contact
                ? `${contact.label} · ${STRENGTH_WORDS[contact.strength]} evidence`
                : isTarget
                  ? "Who you want to reach"
                  : candidate
                    ? "Fits what you asked for"
                    : `Not someone ${youName} know${youName === "you" ? "" : "s"} directly`}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-5 pb-5">
        {noRoute ? (
          <div className="flex flex-col gap-1.5">
            <Eyebrow>No route yet</Eyebrow>
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              {isCompany
                ? `No one in your graph has worked at ${person.name} yet. Path can find people who work there.`
                : `No one in your graph has a strong enough link to ${first} yet. Path can research one on the web.`}
            </p>
            {person.linkedinUrl || person.profileUrl ? (
              <a
                href={person.linkedinUrl || person.profileUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex w-fit items-center gap-1 text-[12px] text-brand underline-offset-2 hover:underline"
              >
                {profileLabel(person.linkedinUrl || person.profileUrl)}
                <ArrowUpRight className="size-3" />
              </a>
            ) : null}
          </div>
        ) : null}
        {about && (workLine || about.school || about.topics.length > 0) ? (
          <div className="flex flex-col gap-2">
            {workLine ? (
              <div className="flex items-start gap-2 text-[13px]">
                <Briefcase className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                <span className="text-foreground/85">{workLine}</span>
              </div>
            ) : null}
            {about.school ? (
              <div className="flex items-start gap-2 text-[13px]">
                <GraduationCap className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                <span className="text-foreground/85">{about.school}</span>
              </div>
            ) : null}
            {about.topics.length > 0 ? (
              <div className="flex items-start gap-2 text-[13px]">
                <Sparkles className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                {/* What they're into: three at most, one per line. */}
                <ul className="flex flex-col gap-0.5 text-foreground/85">
                  {about.topics.slice(0, MAX_TOPICS).map((topic) => (
                    <li key={topic}>{topicLabel(topic)}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
        {correctable ? (
          <ClosenessPicker
            first={first}
            current={closeness}
            saving={correcting}
            error={correctError}
            onPick={(next) => void pickCloseness(next)}
          />
        ) : null}
        {candidate ? (
          <div className="flex flex-col gap-1.5">
            <Eyebrow>Why they fit</Eyebrow>
            <p className="text-[14px]">{candidate.fitEvidence}</p>
            <p className="text-[13px] text-muted-foreground">
              Availability {candidate.availability ?? "unknown"}. Ask before you count on them.
            </p>
          </div>
        ) : null}

        {youTies.length > 0 ? (
          <div className="flex flex-col gap-2">
            <Eyebrow>{youName === "you" ? `How you know ${first}` : `How ${youName} knows ${first}`}</Eyebrow>
            <ul className="flex flex-col gap-2.5 rounded-xl border border-foreground/10 bg-foreground/[0.02] px-3 py-2.5">
              {youTies.map((hop) => (
                <li key={`you>${hop.from}>${hop.to}`} className="flex flex-col gap-1">
                  <p className="text-[12px] font-medium text-foreground/90">
                    {hop.label}
                  </p>
                  {hop.evidence ? (
                    <p className="text-[12px] leading-snug text-muted-foreground">
                      {hop.evidence}
                    </p>
                  ) : (
                    <p className="text-[12px] italic text-muted-foreground">
                      Lead — page found, no claim verified.
                    </p>
                  )}
                  {hop.sourceUrl ? (
                    <a
                      href={hop.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex w-fit items-center gap-1 text-[11px] text-brand underline-offset-2 hover:underline"
                    >
                      {sourceLabel(hop.sourceUrl)}
                      <ArrowUpRight className="size-3" />
                    </a>
                  ) : hop.hasUnresolvedSource ? (
                    <UnverifiedChip />
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {links.length > 0 ? (
          <div className="flex flex-col gap-2">
            <Eyebrow>{browsing ? `Who ${first} knows` : "What connects them"}</Eyebrow>
            <ul className="flex flex-col gap-4">
              {links.map((hop) => {
                const other = result.people[hop.from === personId ? hop.to : hop.from];
                const strengthWord = STRENGTH_WORDS[Math.min(3, Math.max(0, Math.round(hop.strength)))];
                return (
                  <li key={`${hop.from}>${hop.to}`} className="flex items-center gap-3">
                    <Avatar id={other.id} name={other.name} profileUrl={other.profileUrl} />
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-[14px] font-medium">{other.name}</p>
                        <span className="shrink-0 rounded-full bg-foreground/[0.06] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                          {strengthWord}
                        </span>
                      </div>
                      <p className="text-[12px] text-muted-foreground">{hop.label}</p>
                      {hop.sourceUrl ? (
                        <a
                          href={hop.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex w-fit items-center gap-0.5 text-[12px] text-brand underline-offset-2 hover:underline"
                        >
                          {sourceLabel(hop.sourceUrl)}
                          <ArrowUpRight className="size-3" />
                        </a>
                      ) : hop.hasUnresolvedSource ? (
                        <UnverifiedChip />
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : result.target && !isTarget ? (
          <p className="text-[13px] text-muted-foreground">
            Nothing on record connects {first} to {result.target.name}.
          </p>
        ) : null}

        {through.length > 0 ? (
          <div className="flex flex-col gap-2">
            <Eyebrow>{isTarget ? "Ways in" : `Routes through ${first}`}</Eyebrow>
            <ul className="flex flex-col gap-1.5">
              {[...through]
                .sort((a, b) => {
                  // Best ask first, then non-leads, then the rest.
                  const aBest = a.id === result.picks.best ? 0 : 1;
                  const bBest = b.id === result.picks.best ? 0 : 1;
                  if (aBest !== bBest) return aBest - bBest;
                  const aLead = a.status === "lead" ? 1 : 0;
                  const bLead = b.status === "lead" ? 1 : 0;
                  return aLead - bLead;
                })
                .map((entry) => {
                const isBest = entry.id === result.picks.best;
                const isPicked = entry.id === route?.id;
                return (
                <li
                  key={entry.id}
                  className={`overflow-hidden rounded-xl border transition ${
                    isPicked ? "border-brand" : "border-foreground/10"
                  } ${isBest ? "bg-brand/[0.06]" : ""}`}
                >
                  <button
                    type="button"
                    onClick={() => onSelect(entry.id)}
                    aria-pressed={isPicked}
                    className="flex w-full flex-col gap-0.5 px-3 py-2 text-left transition hover:bg-foreground/[0.02]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className={`text-[13px] ${isBest ? "font-semibold" : ""}`}>
                        {entry.people
                          .map((id, index) =>
                            index === 0 && youName === "you" ? "You" : result.people[id].name,
                          )
                          .join(" → ")}
                      </span>
                      {isBest ? (
                        <span className="shrink-0 rounded-full bg-brand px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand-foreground">
                          Best
                        </span>
                      ) : null}
                    </div>
                  </button>

                </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {reply ? (
          <div
            role={replyError ? "alert" : undefined}
            className={`mt-auto flex flex-col gap-1.5 rounded-xl border px-3 py-2.5 ${
              replyError ? "border-destructive/30 bg-destructive/[0.04]" : "border-foreground/[0.08] bg-foreground/[0.03]"
            }`}
          >
            {replyError ? (
              <>
                <p className="text-[11px] font-medium uppercase tracking-wide text-destructive">Something went wrong</p>
                <p className="text-[13px] leading-relaxed whitespace-pre-wrap text-destructive">{reply}</p>
              </>
            ) : (
              <ReplyBody
                text={reply}
                names={Object.values(result.people).map((p) => p.name).filter((n): n is string => Boolean(n))}
                recipient={replyTo}
              />
            )}
          </div>
        ) : null}
      </div>

      {draftable || excludable || reachable || practicable || noRoute ? (
        <footer className="flex flex-col gap-2 p-4">
          {noRoute ? (
            <>
              <button
                type="button"
                onClick={() =>
                  onAsk?.(
                    isCompany
                      ? `Find people who work at ${person.name}.`
                      : `Research a warm lead to ${person.name}.`,
                  )
                }
                className="inline-flex items-center justify-center gap-1.5 rounded-full bg-foreground px-4 py-2 text-[13px] text-background hover:bg-foreground/85"
              >
                <RouteIcon className="size-3.5" />
                {isCompany ? `Find people at ${person.name}` : `Research a way to ${first}`}
              </button>
              {isCompany ? null : (
              <button
                type="button"
                onClick={() => onAsk?.(`Tell me about ${person.name}.`)}
                className="inline-flex items-center justify-center gap-1.5 rounded-full border px-4 py-2 text-[13px] hover:border-foreground/40"
              >
                <Info className="size-3.5" />
                Tell me about {first}
              </button>
              )}
            </>
          ) : null}
          {reachable ? (
            <button
              type="button"
              onClick={() => onReach(personId)}
              className="inline-flex items-center justify-center gap-1.5 rounded-full bg-foreground px-4 py-2 text-[13px] text-background hover:bg-foreground/85"
            >
              <RouteIcon className="size-3.5" />
              Find a way to {first}
            </button>
          ) : null}
          {draftable ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onDraft(draftable)}
              className="inline-flex items-center justify-center gap-1.5 rounded-full bg-foreground px-4 py-2 text-[13px] text-background hover:bg-foreground/85 disabled:opacity-50"
            >
              <PenLine className="size-3.5" />
              Draft the ask to {result.people[draftable.people[1]].name.split(" ")[0]}
            </button>
          ) : null}
          {practicable ? (
            <button
              type="button"
              onClick={() => onPractice?.(personId)}
              className="inline-flex items-center justify-center gap-1.5 rounded-full border border-brand/40 px-4 py-2 text-[13px] text-brand hover:border-brand hover:bg-brand/[0.06]"
            >
              <Mic className="size-3.5" />
              {draftable && draftable.people[1] === personId
                ? `Practice the ask on ${first}`
                : `Practice talking to ${first}`}
            </button>
          ) : null}
          {excludable && excluded ? (
            <button
              type="button"
              onClick={() => onRestore(personId)}
              className="inline-flex items-center justify-center gap-1.5 rounded-full border px-4 py-2 text-[13px] hover:border-foreground/40"
            >
              <Undo2 className="size-3.5" />
              Ask {first} again
            </button>
          ) : excludable ? (
            <button
              type="button"
              onClick={() => onExclude(personId)}
              className="inline-flex items-center justify-center gap-1.5 rounded-full border px-4 py-2 text-[13px] text-muted-foreground hover:border-foreground/40 hover:text-foreground"
            >
              <UserX className="size-3.5" />
              Don&apos;t ask {first}
            </button>
          ) : null}
        </footer>
      ) : null}
    </aside>
  );
}
