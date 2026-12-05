"use client";

import { ArrowUpRight, Briefcase, GraduationCap, Mic, PenLine, Route as RouteIcon, Sparkles, Undo2, UserX, X } from "lucide-react";
import { Avatar } from "./avatar";
import { type Hop, type PathResult, type Route, tiesOf } from "./graph";

const STRENGTH_WORDS = ["Thin", "Weak", "Medium", "Strong"];

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

// "2026-10" or "2026-10-15" → "Oct 2026". "2026" → "2026".
function prettyDate(value: string | null): string | null {
  if (!value) return null;
  const match = /^(\d{4})(?:-(\d{1,2}))?/.exec(value);
  if (!match) return value;
  const year = match[1];
  const month = match[2] ? parseInt(match[2], 10) : null;
  if (!month || month < 1 || month > 12) return year;
  return `${MONTHS[month - 1]} ${year}`;
}

// Strip "(github.com/x)", "(https://...)", trailing "(domain.com)" from
// evidence text so the reader isn't eating URLs mid-sentence.
function cleanEvidence(text: string): string {
  return text
    .replace(/\s*\((?:https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s)]*)?\)/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function sourceLabel(url: string): string {
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, "");
  } catch {
    return "Source";
  }
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[12px] font-medium text-muted-foreground">
      {children}
    </p>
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
}) {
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
              {contact
                ? `${contact.label} · ${STRENGTH_WORDS[contact.strength]} tie to ${youName}`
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
        {about && (workLine || about.school || about.topics.length > 0) ? (
          <div className="flex flex-col gap-2 rounded-xl border px-3 py-2.5">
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
                <span className="text-foreground/85">{about.topics.join(" · ")}</span>
              </div>
            ) : null}
          </div>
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

        {links.length > 0 ? (
          <div className="flex flex-col gap-2">
            <Eyebrow>{browsing ? `Who ${first} knows` : "What connects them"}</Eyebrow>
            <ul className="flex flex-col gap-3">
              {links.map((hop) => {
                const other = result.people[hop.from === personId ? hop.to : hop.from];
                const strengthWord = STRENGTH_WORDS[Math.min(3, Math.max(0, Math.round(hop.strength)))];
                const prettyWhen = prettyDate(hop.date);
                const cleaned = hop.evidence ? cleanEvidence(hop.evidence) : null;
                return (
                  <li
                    key={`${hop.from}>${hop.to}`}
                    className="flex gap-3 rounded-xl border px-3 py-2.5"
                  >
                    <Avatar id={other.id} name={other.name} profileUrl={other.profileUrl} />
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="truncate text-[14px] font-medium">{other.name}</p>
                        <span className="shrink-0 rounded-full bg-foreground/[0.06] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                          {strengthWord}
                        </span>
                      </div>
                      <p className="text-[12px] text-muted-foreground">
                        {hop.label}
                        {prettyWhen ? ` · ${prettyWhen}` : ""}
                      </p>
                      {cleaned ? (
                        <p className="text-[13px] leading-snug text-foreground/85">
                          {cleaned}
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
                          className="inline-flex w-fit items-center gap-1 text-[12px] text-brand underline-offset-2 hover:underline"
                        >
                          {sourceLabel(hop.sourceUrl)}
                          <ArrowUpRight className="size-3" />
                        </a>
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
              {through.map((entry) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(entry.id)}
                    aria-pressed={entry.id === route?.id}
                    className="flex w-full flex-col gap-0.5 rounded-xl border px-3 py-2 text-left hover:border-foreground/40 aria-pressed:border-brand"
                  >
                    <span className="text-[13px]">
                      {entry.people
                        .map((id, index) =>
                          index === 0 && youName === "you" ? "You" : result.people[id].name,
                        )
                        .join(" → ")}
                    </span>
                    <span className="text-[12px] text-muted-foreground">
                      {entry.status === "lead"
                        ? "Lead to verify"
                        : `${STRENGTH_WORDS[Math.min(3, Math.round(entry.weakest))]} weakest link`}
                      {entry.id === result.picks.best ? " · Best ask" : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {isTarget && result.notes.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <Eyebrow>Check first</Eyebrow>
            {result.notes.map((note) => (
              <p key={note} className="text-[13px] text-muted-foreground">
                {note}
              </p>
            ))}
          </div>
        ) : null}
      </div>

      {draftable || excludable || reachable || practicable ? (
        <footer className="flex flex-col gap-2 p-4">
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
