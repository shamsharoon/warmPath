"use client";

import { ArrowUpRight, Search, UsersRound } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cancelTeammateSearch, checkTeammateSearch, startTeammateSearch } from "./actions";
import { ROSTER_LIMIT, type SearchInput, type Teammate } from "./roster";

const CHECK_INTERVAL_MS = 4_000;
const MAX_CHECK_RETRIES = 3;

function MatchCard({ match, graphAvailable }: { match: Teammate; graphAvailable: boolean }) {
  const introduction = match.introduction;
  const routeLabel = introduction
    ? introduction.names.length === 2 ? `Contact ${match.name} directly` : `Ask ${introduction.names[1]} first`
    : graphAvailable ? "No introduction in your saved network" : "Could not check your saved network";
  const availability = match.availability === "unknown"
    ? "Availability unknown"
    : match.availability === "available" ? "Available per roster" : "Unavailable per roster";

  return (
    <li className="rounded-2xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">{match.name}</h3>
        <p className="text-xs text-muted-foreground">{availability}</p>
      </div>
      <p className="mt-3 text-sm leading-relaxed">{match.evidence}</p>
      <a href={match.sourceUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-sm text-brand hover:underline">
        View evidence <ArrowUpRight className="size-3" aria-hidden />
      </a>
      <div className="mt-4 border-t pt-3 text-sm">
        {introduction ? (
          <details>
            <summary className="cursor-pointer font-medium">{routeLabel}</summary>
            <p className="mt-2 text-muted-foreground">{introduction.names.join(" → ")}</p>
            <ul className="mt-2 space-y-2">
              {introduction.hops.map((hop) => (
                <li key={JSON.stringify([hop.from, hop.to])}>
                  <p className="font-medium">{hop.from} → {hop.to}</p>
                  {hop.evidence ? <p className="text-muted-foreground">{hop.evidence}</p> : null}
                  {hop.sourceUrl ? (
                    <a href={hop.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand hover:underline">
                      View connection source <ArrowUpRight className="size-3" aria-hidden />
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          </details>
        ) : <p className="text-muted-foreground">{routeLabel}</p>}
        <a href={match.profileUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-brand hover:underline">
          Open profile <ArrowUpRight className="size-3" aria-hidden />
        </a>
      </div>
    </li>
  );
}

export function TeammateSearch() {
  const [pending, startTransition] = useTransition();
  const [stopping, startStop] = useTransition();
  const [error, setError] = useState("");
  const [progress, setProgress] = useState("");
  const [completed, setCompleted] = useState<{ matches: Teammate[]; graphAvailable: boolean } | null>(null);
  const [canStop, setCanStop] = useState(false);
  const active = useRef<string | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      active.current = null;
    };
  }, []);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const input: SearchInput = {
      skill: String(data.get("skill") ?? ""),
      roster: String(data.get("roster") ?? ""),
      optedIn: data.has("opt-in"),
    };

    setCompleted(null);
    setError("");
    setProgress("Starting public research…");
    startTransition(async () => {
      try {
        const started = await startTeammateSearch(input);
        if (!mounted.current) return;
        if ("error" in started) {
          setError(started.error);
          return;
        }
        const { token } = started;
        active.current = token;
        setCanStop(true);
        setProgress("Checking public work for the people on your roster. This can take a few minutes.");

        let retries = 0;
        while (active.current === token) {
          await new Promise((resolve) => setTimeout(resolve, CHECK_INTERVAL_MS));
          if (active.current !== token) break;
          const result = await checkTeammateSearch(token, input);
          if (active.current !== token) break;
          if (result.state === "working") {
            retries = 0;
            continue;
          }
          if (result.state === "retry" && ++retries < MAX_CHECK_RETRIES) continue;
          if (result.state === "done") setCompleted(result);
          else setError(result.error);
          break;
        }
      } catch {
        if (mounted.current) setError("Could not finish the search. Try again.");
      } finally {
        active.current = null;
        if (mounted.current) {
          setCanStop(false);
          setProgress("");
        }
      }
    });
  }

  function stop() {
    const token = active.current;
    if (!token || stopping) return;
    startStop(async () => {
      try {
        const result = await cancelTeammateSearch(token);
        if (active.current !== token) return;
        if (result.error) {
          setError(result.error);
        } else {
          active.current = null;
          setError("");
          setCanStop(false);
          setProgress("");
        }
      } catch {
        setError("Could not stop public research. Try again.");
      }
    });
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(290px,0.85fr)_minmax(0,1.15fr)]">
      <form onSubmit={submit} className="space-y-5 rounded-2xl border bg-card p-5 sm:p-6">
        <div className="space-y-2">
          <Label htmlFor="skill">What skill do you need?</Label>
          <Input id="skill" name="skill" placeholder="Built a project with a vector database" maxLength={240} required disabled={pending} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="roster">Opt-in event roster</Label>
          <textarea id="roster" name="roster" rows={7} maxLength={10_000} required disabled={pending} aria-describedby="roster-format"
            placeholder={"Alex Kim, https://github.com/alex-example, available\nJordan Lee, https://github.com/jordan-example"}
            className="block min-h-32 w-full resize-y rounded-lg border bg-background px-3 py-2 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          />
          <p id="roster-format" className="text-xs leading-relaxed text-muted-foreground">
            Paste up to {ROSTER_LIMIT} attendees, one per line. Use name, public profile URL, and optional availability.
            Use available, unavailable, or leave it blank. Rows can be comma- or tab-separated.
          </p>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="opt-in" required disabled={pending} className="mt-0.5 size-4 accent-brand" />
          <span>Everyone listed agreed to be included in teammate searches.</span>
        </label>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending || stopping}><Search aria-hidden /> Find teammates</Button>
          {canStop ? <Button type="button" variant="outline" disabled={stopping} onClick={stop}>Stop research</Button> : null}
        </div>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      </form>

      <section aria-label="Teammate matches" aria-busy={pending} className="min-w-0">
        {progress ? (
          <p role="status" className="rounded-xl border p-4 text-sm text-muted-foreground">{progress}</p>
        ) : completed ? (
          <>
            <h2 className="mb-3 text-lg font-semibold">Teammate matches</h2>
            {completed.matches.length > 0 ? (
              <ul className="space-y-3">
                {completed.matches.map((match) => <MatchCard key={match.profileUrl} match={match} graphAvailable={completed.graphAvailable} />)}
              </ul>
            ) : (
              <p role="status" className="text-sm text-muted-foreground">Public research returned no sourced matches. Try a broader skill description or a different roster.</p>
            )}
          </>
        ) : (
          <div className="rounded-2xl border p-5 text-sm leading-relaxed text-muted-foreground">
            <UsersRound className="mb-2 size-5 text-brand" aria-hidden />
            See what each match has built and who in your network could introduce you.
          </div>
        )}
      </section>
    </div>
  );
}
