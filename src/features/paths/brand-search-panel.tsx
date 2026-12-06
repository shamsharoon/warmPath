"use client";

import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { checkBrandSearch, startBrandSearch, stopBrandSearch } from "./brand-search-actions";
import type { BrandDealsOutput } from "./brand-deals";
import { ReplyBody } from "./person-panel";

export function BrandSearchPanel({ draft, onClearDraft, onResults }: {
  draft: { recipient: string; text: string } | null;
  onClearDraft: () => void;
  onResults: (output: BrandDealsOutput) => void;
}) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = useRef<{ token: string | null } | null>(null);

  useEffect(() => () => {
    const token = active.current?.token;
    active.current = null;
    if (token) void stopBrandSearch(token).catch(() => {});
  }, []);

  async function search() {
    if (active.current || !value.trim()) return;
    const run = { token: null as string | null };
    active.current = run;
    onClearDraft();
    setBusy(true);
    setError(null);
    try {
      const result = await startBrandSearch(value.split(",").map((name) => name.trim()));
      if (active.current !== run) {
        if (result.state === "working") await stopBrandSearch(result.token);
        return;
      }
      if (result.state === "failed") {
        setError(result.error);
        return;
      }
      if (result.state === "done") {
        onResults(result.output);
        return;
      }
      run.token = result.token;
      let retries = 0;
      while (active.current === run) {
        await new Promise((resolve) => setTimeout(resolve, 4_000));
        if (active.current !== run) break;
        const status = await checkBrandSearch(result.token, result.names);
        if (active.current !== run) break;
        if (status.state === "working") {
          retries = 0;
          continue;
        }
        if (status.state === "retry" && ++retries < 3) continue;
        if (status.state === "done") onResults(status.output);
        else {
          setError(status.error);
          if (status.state === "retry") void stopBrandSearch(result.token).catch(() => {});
        }
        break;
      }
    } catch {
      if (active.current === run) setError("Could not finish brand research. Try again.");
    } finally {
      if (active.current === run) {
        active.current = null;
        setBusy(false);
      }
    }
  }

  async function stop() {
    const run = active.current;
    if (!run || stopping) return;
    setStopping(true);
    try {
      const result = run.token ? await stopBrandSearch(run.token) : {};
      if (active.current !== run) return;
      if (result.error) setError(result.error);
      else {
        active.current = null;
        setBusy(false);
        setError(null);
      }
    } catch {
      if (active.current === run) setError("Could not stop brand research. Try again.");
    } finally {
      setStopping(false);
    }
  }

  return (
    <aside className="flex h-full flex-col gap-5 overflow-y-auto rounded-2xl bg-card p-5 lg:ml-2 lg:w-[19rem]">
      <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void search(); }}>
        <h2 className="text-[17px] font-semibold tracking-tight">Research brands</h2>
        <div className="space-y-2">
          <Label htmlFor="brand-names">Brand names</Label>
          <Input id="brand-names" value={value} onChange={(event) => setValue(event.target.value)}
            placeholder="For example, Notion" aria-describedby="brand-research-help" maxLength={242} disabled={busy || stopping} />
          <p id="brand-research-help" className="text-xs text-muted-foreground">Enter up to three names, separated by commas.</p>
        </div>
        {busy ? (
          <Button type="button" variant="outline" onClick={() => void stop()} disabled={stopping}>Stop research</Button>
        ) : (
          <Button type="submit" disabled={!value.trim() || stopping}><Search aria-hidden /> Find brand deals</Button>
        )}
        {busy ? <p role="status" className="text-sm text-muted-foreground">Looking for public partnership evidence…</p> : null}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      </form>
      {draft ? (
        <div className="flex flex-col gap-2 border-t pt-4">
          <ReplyBody key={draft.text} text={draft.text} names={[]} recipient={draft.recipient} />
        </div>
      ) : null}
    </aside>
  );
}
