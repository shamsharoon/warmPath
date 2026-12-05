"use client";

import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  ArrowUp,
  Check,
  Copy,
  Lightbulb,
  Loader2,
  Mic,
  RotateCcw,
  Square,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Presence } from "@/features/plaza/character";
import type { Feedback, Mood, Persona, PracticeContext, Turn } from "./types";
import { useVoice } from "./use-voice";
import { VOICES, type VoiceKey } from "./voices";

const EASE = [0.2, 0.7, 0.2, 1] as const;

// The persona's raw line carries a mood tag up front and maybe [agrees] at
// the end. Strip them for the bubble and the voice.
function parseLine(raw: string): { text: string; mood: Mood | null; agrees: boolean } {
  const mood = raw.match(/^\s*\[(neutral|happy|skeptical|thinking)\]/i)?.[1]?.toLowerCase() as
    | Mood
    | undefined;
  const agrees = /\[agrees\]/i.test(raw);
  const text = raw
    .replace(/\[[a-z ]{2,20}\]/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return { text, mood: mood ?? null, agrees };
}

// One persona request per brief, so React's double effects in dev (and a
// quick back-and-forth) don't pay for two model calls.
const personaRequests = new Map<string, Promise<Persona>>();

function loadPersona(context: PracticeContext): Promise<Persona> {
  const key = JSON.stringify(context);
  let request = personaRequests.get(key);
  if (!request) {
    request = fetch("/api/practice/persona", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: key,
    }).then(async (response) => {
      const body = (await response.json()) as { persona?: Persona; error?: string };
      if (!body.persona) throw new Error(body.error ?? "Persona failed.");
      return body.persona;
    });
    request.catch(() => personaRequests.delete(key));
    personaRequests.set(key, request);
  }
  return request;
}

const SCENARIO_TITLE: Record<PracticeContext["scenario"], (c: PracticeContext) => string> = {
  ask_intro: (c) => `Ask ${c.person.name.split(" ")[0]} for an intro to ${c.target?.name ?? "them"}`,
  pitch_target: (c) => `Pitch ${c.person.name.split(" ")[0]}`,
  reconnect: (c) => `Catch up with ${c.person.name.split(" ")[0]}`,
};

// Overlays the plaza once you've walked up to someone: their speech bubble
// up top, the transcript and your mic at the bottom. The 3D character in the
// middle talks with this room's voice through `presence`.
export function PracticeRoom({
  context,
  presence,
  onClose,
}: {
  context: PracticeContext;
  presence: React.RefObject<Presence>;
  onClose: () => void;
}) {
  const voice = useVoice();
  const first = context.person.name.split(" ")[0];
  const [persona, setPersona] = useState<Persona | null>(null);
  const [voiceKey, setVoiceKey] = useState<VoiceKey>("river");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [streaming, setStreaming] = useState<string | null>(null);
  const [mood, setMood] = useState<Mood>("neutral");
  const [agreed, setAgreed] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [hints, setHints] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [scoring, setScoring] = useState(false);
  const [copied, setCopied] = useState(false);
  const transcriptEnd = useRef<HTMLDivElement>(null);
  const speakRef = useRef(voice.speak);
  speakRef.current = voice.speak;

  // Walk up: build the persona, then they say hello.
  useEffect(() => {
    let live = true;
    loadPersona(context)
      .then((built) => {
        if (!live) return;
        setPersona(built);
        setVoiceKey(built.voice);
        void speakRef.current(built.opener, built.voice);
      })
      .catch((cause: Error) => live && setError(cause.message));
    return () => {
      live = false;
    };
  }, [context]);

  useEffect(() => {
    transcriptEnd.current?.scrollIntoView({ block: "end" });
  }, [turns, streaming]);

  useEffect(() => {
    presence.current.level = voice.level;
    presence.current.mood = mood;
  }, [presence, voice.level, mood]);

  const busy = streaming !== null || voice.state === "transcribing" || !persona;

  async function say(text: string) {
    const message = text.trim();
    if (!message || !persona || streaming !== null) return;
    voice.unlock();
    voice.stop();
    setDraft("");
    setError(null);
    const next: Turn[] = [...turns, { role: "user", text: message }];
    setTurns(next);
    setStreaming("");
    setMood("thinking");
    try {
      const response = await fetch("/api/practice/reply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ context, persona, turns: next }),
      });
      if (!response.ok || !response.body) throw new Error(`${first} didn't answer. Try again.`);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let raw = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        raw += decoder.decode(value, { stream: true });
        const line = parseLine(raw);
        if (line.mood) setMood(line.mood);
        setStreaming(line.text);
      }
      const line = parseLine(raw);
      if (!line.text) {
        // The model errored mid-stream (e.g. no AI Gateway key): give the
        // line back so they can send it again.
        setTurns(turns);
        setDraft(message);
        throw new Error(`${first} didn't answer. Check the AI Gateway key and try again.`);
      }
      setTurns([...next, { role: "persona", text: raw }]);
      setStreaming(null);
      setMood(line.agrees ? "happy" : (line.mood ?? "neutral"));
      if (line.agrees) setAgreed(true);
      await voice.speak(line.text, voiceKey);
    } catch (cause) {
      setStreaming(null);
      setMood("neutral");
      setError(cause instanceof Error ? cause.message : "Something went wrong.");
    }
  }

  async function score() {
    if (!persona) return;
    voice.stop();
    setScoring(true);
    setError(null);
    try {
      const response = await fetch("/api/practice/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ context, persona, turns }),
      });
      const body = (await response.json()) as { feedback?: Feedback; error?: string };
      if (!body.feedback) throw new Error(body.error ?? "Couldn't score this one.");
      setFeedback(body.feedback);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't score this one.");
    } finally {
      setScoring(false);
    }
  }

  function restart() {
    voice.stop();
    setTurns([]);
    setFeedback(null);
    setAgreed(false);
    setMood("neutral");
    if (persona) void voice.speak(persona.opener, voiceKey);
  }

  const lines = persona ? [{ role: "persona" as const, text: persona.opener }, ...turns] : [];
  const lastPersona = [...lines].reverse().find((line) => line.role === "persona");
  const bubble =
    streaming !== null
      ? streaming || "…"
      : voice.state === "listening"
        ? null
        : lastPersona
          ? parseLine(lastPersona.text).text
          : null;
  const listening = voice.state === "listening";

  return (
    <motion.section
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25, ease: EASE }}
      className="pointer-events-none absolute inset-0 z-20 flex flex-col"
    >
      <header className="pointer-events-auto m-3 flex items-center gap-3 rounded-2xl bg-card/90 py-2 pr-3 pl-2 shadow-float backdrop-blur">
        <button
          type="button"
          onClick={() => {
            voice.stop();
            onClose();
          }}
          aria-label="Back to routes"
          className="grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
        </button>
        <div className="flex min-w-0 flex-col">
          <h2 className="truncate text-[17px] font-semibold tracking-tight">
            {SCENARIO_TITLE[context.scenario](context)}
          </h2>
          <p className="text-[12px] text-muted-foreground">
            AI practice persona built from public evidence. Not the real {first}.
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {voice.eleven ? (
            <select
              aria-label="Voice"
              value={voiceKey}
              onChange={(event) => setVoiceKey(event.target.value as VoiceKey)}
              className="rounded-full border bg-card px-3 py-1 text-[12px] text-muted-foreground"
            >
              {Object.entries(VOICES).map(([key, entry]) => (
                <option key={key} value={key}>
                  {entry.label}
                </option>
              ))}
            </select>
          ) : (
            <span className="rounded-full bg-foreground/[0.06] px-2.5 py-1 text-[12px] text-muted-foreground">
              Browser voice
            </span>
          )}
          <button
            type="button"
            aria-pressed={hints}
            onClick={() => setHints(!hints)}
            disabled={!persona}
            className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] text-muted-foreground hover:text-foreground aria-pressed:border-brand aria-pressed:text-brand disabled:opacity-50"
          >
            <Lightbulb className="size-3.5" />
            Hints
          </button>
        </div>
      </header>

      <div className="relative min-h-0 flex-1">
        <AnimatePresence>
          {hints && persona ? (
            <motion.aside
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -8 }}
              transition={{ duration: 0.2, ease: EASE }}
              className="pointer-events-auto absolute top-0 left-3 z-10 flex w-64 flex-col gap-3 rounded-2xl bg-card/95 p-4 text-[13px] shadow-float"
            >
              <div>
                <p className="text-[12px] font-medium text-muted-foreground">Who they seem to be</p>
                <p>{persona.role}</p>
              </div>
              <div>
                <p className="text-[12px] font-medium text-muted-foreground">They care about</p>
                <ul className="list-disc pl-4">
                  {persona.caresAbout.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="text-[12px] font-medium text-muted-foreground">Watch for</p>
                <ul className="list-disc pl-4">
                  {persona.likelyObjections.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </motion.aside>
          ) : null}
        </AnimatePresence>

        {feedback ? (
          <div className="pointer-events-auto absolute inset-0 grid place-items-center bg-stage/55 backdrop-blur-[2px]">
            <FeedbackCard
              feedback={feedback}
              first={first}
              copied={copied}
              onCopy={() => {
                void navigator.clipboard.writeText(feedback.betterAsk);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
              onRetry={restart}
            />
          </div>
        ) : (
          <div className="absolute inset-x-0 top-[2%] flex justify-center px-6">
            <AnimatePresence mode="wait">
              {bubble ? (
                <motion.div
                  key={lastPersona?.text ?? "stream"}
                  initial={{ opacity: 0, y: 6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.22, ease: EASE }}
                  className="pointer-events-auto relative max-w-[30rem] rounded-2xl bg-card px-4 py-2.5 text-center text-[15px] leading-snug shadow-float"
                >
                  <p className="max-h-28 overflow-y-auto">{bubble}</p>
                  <span className="absolute -bottom-1.5 left-1/2 size-3 -translate-x-1/2 rotate-45 bg-card" />
                </motion.div>
              ) : !persona && !error ? (
                <p key="arriving" className="path-shimmer rounded-full bg-card/80 px-3 py-1 text-[14px] font-medium">
                  Getting to know {first}…
                </p>
              ) : null}
            </AnimatePresence>
          </div>
        )}
      </div>

      {!feedback ? (
        <footer className="pointer-events-auto flex flex-col gap-2 bg-gradient-to-t from-stage via-stage/90 to-transparent px-5 pt-6 pb-4">
          <div className="flex items-center justify-center gap-2">
            <p className="text-[14px] font-semibold">{context.person.name}</p>
            {persona ? <p className="text-[12px] text-muted-foreground">{persona.role}</p> : null}
            {agreed ? (
              <motion.span
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[12px] font-medium text-emerald-700"
              >
                <Check className="size-3" />
                Said yes
              </motion.span>
            ) : null}
          </div>
          {turns.length > 0 ? (
            <div className="max-h-28 overflow-y-auto rounded-xl px-1 text-[13px]">
              {lines.slice(-6).map((line, index) => (
                <p key={`${index}-${line.text.slice(0, 12)}`} className="py-0.5">
                  <span className="font-medium">
                    {line.role === "user" ? "You" : first}:
                  </span>{" "}
                  <span className="text-foreground/80">{parseLine(line.text).text}</span>
                </p>
              ))}
              <div ref={transcriptEnd} />
            </div>
          ) : null}

          {error ? <p className="text-[13px] text-destructive">{error}</p> : null}

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void say(draft);
            }}
            className="flex items-center gap-2"
          >
            <button
              type="button"
              disabled={!voice.canListen || streaming !== null || !persona}
              onClick={() => {
                voice.unlock();
                voice.listen((text) => void say(text), setDraft);
              }}
              aria-label={listening ? "Stop and send" : "Talk"}
              title={voice.canListen ? undefined : "This browser can't listen. Type instead."}
              className={`grid size-11 shrink-0 place-items-center rounded-full transition-colors disabled:opacity-40 ${
                listening
                  ? "practice-listening bg-brand text-brand-foreground"
                  : "bg-foreground text-background hover:bg-foreground/85"
              }`}
            >
              {voice.state === "transcribing" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : listening ? (
                <Square className="size-4" />
              ) : (
                <Mic className="size-4" />
              )}
            </button>
            <div className="path-composer flex-1" data-busy={streaming !== null ? "" : undefined}>
              <div className="flex items-center rounded-[17px] bg-card pr-1.5">
                <input
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder={listening ? "Listening…" : `Say something to ${first}`}
                  disabled={busy}
                  className="min-w-0 flex-1 bg-transparent px-4 py-2.5 text-[14px] outline-none placeholder:text-muted-foreground"
                />
                <button
                  type="submit"
                  disabled={busy || !draft.trim()}
                  aria-label="Send"
                  className="grid size-8 place-items-center rounded-full bg-brand text-brand-foreground disabled:opacity-30"
                >
                  <ArrowUp className="size-4" />
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void score()}
              disabled={turns.length === 0 || scoring || streaming !== null}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2.5 text-[13px] font-medium disabled:opacity-40 ${
                agreed
                  ? "bg-brand text-brand-foreground"
                  : "border text-muted-foreground hover:text-foreground"
              }`}
            >
              {scoring ? <Loader2 className="size-3.5 animate-spin" /> : null}
              End and score
            </button>
          </form>
        </footer>
      ) : null}
    </motion.section>
  );
}

function FeedbackCard({
  feedback,
  first,
  copied,
  onCopy,
  onRetry,
}: {
  feedback: Feedback;
  first: string;
  copied: boolean;
  onCopy: () => void;
  onRetry: () => void;
}) {
  const ring = 2 * Math.PI * 26;
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: EASE }}
      className="flex w-[min(34rem,92%)] flex-col gap-5 rounded-2xl bg-card p-6 shadow-float"
    >
      <div className="flex items-center gap-4">
        <svg viewBox="0 0 64 64" className="size-16 -rotate-90">
          <circle cx="32" cy="32" r="26" fill="none" stroke="var(--border)" strokeWidth="6" />
          <motion.circle
            cx="32"
            cy="32"
            r="26"
            fill="none"
            stroke="var(--brand)"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={ring}
            initial={{ strokeDashoffset: ring }}
            animate={{ strokeDashoffset: ring * (1 - feedback.score / 10) }}
            transition={{ duration: 0.8, ease: EASE }}
          />
          <text
            x="32"
            y="32"
            dy="0.35em"
            textAnchor="middle"
            className="rotate-90 fill-foreground text-[18px] font-semibold"
            style={{ transformOrigin: "32px 32px" }}
          >
            {feedback.score}
          </text>
        </svg>
        <p className="text-[15px] leading-snug">{feedback.verdict}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <p className="pb-1 text-[12px] font-medium text-muted-foreground">What landed</p>
          <ul className="flex flex-col gap-1 text-[13px]">
            {feedback.landed.map((item) => (
              <li key={item} className="flex gap-1.5">
                <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-600" />
                {item}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="pb-1 text-[12px] font-medium text-muted-foreground">Fix next time</p>
          <ul className="flex flex-col gap-1 text-[13px]">
            {feedback.fix.map((item) => (
              <li key={item} className="flex gap-1.5">
                <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-brand" />
                {item}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="rounded-xl bg-stage p-4">
        <p className="pb-1 text-[12px] font-medium text-muted-foreground">Try this ask with {first}</p>
        <p className="text-[14px] leading-relaxed">{feedback.betterAsk}</p>
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onCopy}
          className="inline-flex items-center gap-1.5 rounded-full bg-foreground px-4 py-2 text-[13px] text-background hover:bg-foreground/85"
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          {copied ? "Copied" : "Copy the ask"}
        </button>
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-[13px] hover:border-foreground/40"
        >
          <RotateCcw className="size-3.5" />
          Practice again
        </button>
      </div>
    </motion.div>
  );
}
