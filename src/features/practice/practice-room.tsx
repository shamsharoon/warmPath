"use client";

import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  ArrowUp,
  Check,
  Copy,
  Keyboard,
  Lightbulb,
  Loader2,
  Mic,
  RotateCcw,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Presence } from "@/features/plaza/character";
import { loadPersona } from "./preload";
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

// While streaming, a tag can be half-written at the end ("[agr"): never say it.
function speakable(text: string) {
  return text.replace(/\[[^\]]*$/, "");
}

const SCENARIO_TITLE: Record<PracticeContext["scenario"], (c: PracticeContext) => string> = {
  ask_intro: (c) => `Ask ${c.person.name.split(" ")[0]} for an intro to ${c.target?.name ?? "them"}`,
  pitch_target: (c) => `Pitch ${c.person.name.split(" ")[0]}`,
  reconnect: (c) => `Catch up with ${c.person.name.split(" ")[0]}`,
};

// Overlays the plaza once you've walked up to someone. Everything floats on
// the scene: what it's for up top, their speech bubble over their head, and
// one big mic at the bottom. The 3D character in the middle talks with this
// room's voice through `presence`.
export function PracticeRoom({
  context,
  presence,
  onClose,
}: {
  context: PracticeContext;
  presence: React.RefObject<Presence>;
  onClose: () => void;
}) {
  const voice = useVoice(presence);
  const first = context.person.name.split(" ")[0];
  const [persona, setPersona] = useState<Persona | null>(null);
  const [voiceKey, setVoiceKey] = useState<VoiceKey>("sal");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [streaming, setStreaming] = useState<string | null>(null);
  const [mood, setMood] = useState<Mood>("neutral");
  const [agreed, setAgreed] = useState(false);
  const [draft, setDraft] = useState("");
  const [typing, setTyping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hints, setHints] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [scoring, setScoring] = useState(false);
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const speakRef = useRef(voice.speak);
  speakRef.current = voice.speak;

  // Walk up: build the persona (usually ready already, see preload.ts), then
  // they say hello.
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
    presence.current.mood = mood;
  }, [presence, mood]);

  useEffect(() => {
    if (typing) input.current?.focus();
  }, [typing]);

  const thinking = streaming !== null && voice.state !== "speaking";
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
    // Speech starts with the first finished sentence, while the rest streams.
    const utterance = voice.begin(voiceKey);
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
        utterance.push(speakable(line.text));
      }
      const line = parseLine(raw);
      if (!line.text) {
        // The model errored mid-stream (e.g. no AI Gateway key): give the
        // line back so they can send it again.
        voice.stop();
        setTurns(turns);
        setDraft(message);
        setTyping(true);
        throw new Error(`${first} didn't answer. Check the AI Gateway key and try again.`);
      }
      setTurns([...next, { role: "persona", text: raw }]);
      setStreaming(null);
      setMood(line.agrees ? "happy" : (line.mood ?? "neutral"));
      if (line.agrees) setAgreed(true);
      await utterance.end(line.text);
    } catch (cause) {
      setStreaming(null);
      setMood("neutral");
      setError(cause instanceof Error ? cause.message : "Something went wrong.");
    }
  }

  function talk() {
    if (!persona || streaming !== null) return;
    voice.unlock();
    setError(null);
    voice.listen({
      onText: (text) => void say(text),
      onInterim: setDraft,
      onError: setError,
    });
  }

  // Space to talk, like a walkie-talkie (not while typing).
  const talkRef = useRef(talk);
  talkRef.current = talk;
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.code !== "Space" || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, button, [contenteditable]")) return;
      event.preventDefault();
      talkRef.current();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function score() {
    if (!persona) return;
    voice.stop();
    voice.cancelListening();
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
  // Stays the same while a line streams in and once it lands: no flicker.
  const personaLines = lines.filter((line) => line.role === "persona").length;
  const lastYou = [...turns].reverse().find((line) => line.role === "user");
  const bubble =
    streaming !== null ? streaming || null : lastPersona ? parseLine(lastPersona.text).text : null;
  const listening = voice.state === "listening";
  const transcribing = voice.state === "transcribing";
  const speaking = voice.state === "speaking";

  const status = !persona
    ? error
      ? null
      : `Getting to know ${first}…`
    : listening
      ? "Listening… pause or tap to send"
      : transcribing
        ? "Got it…"
        : thinking
          ? `${first} is thinking…`
          : speaking
            ? `${first} is talking. Tap to cut in`
            : voice.canListen
              ? "Tap to talk, or press space"
              : "Type your reply";

  return (
    <motion.section
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.35, ease: EASE, delay: 0.15 }}
      className="pointer-events-none absolute inset-0 z-20 flex flex-col"
    >
      <header className="flex items-start gap-3 px-4 pt-3">
        <button
          type="button"
          onClick={() => {
            voice.stop();
            voice.cancelListening();
            onClose();
          }}
          aria-label="Stop practicing"
          title="Stop practicing"
          className="pointer-events-auto grid size-9 shrink-0 place-items-center rounded-full bg-card/80 text-muted-foreground shadow-sm backdrop-blur transition hover:bg-card hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
        </button>
        <div className="flex min-w-0 flex-col pt-0.5">
          <h2 className="truncate text-[16px] font-semibold tracking-tight">
            {SCENARIO_TITLE[context.scenario](context)}
          </h2>
          <p className="text-[12px] text-muted-foreground">
            Practice persona from public evidence. Not the real {first}.
          </p>
        </div>
        <div className="pointer-events-auto ml-auto flex shrink-0 items-center gap-1.5">
          {voice.enabled ? (
            <select
              aria-label="Voice"
              value={voiceKey}
              onChange={(event) => setVoiceKey(event.target.value as VoiceKey)}
              className="h-8 rounded-full bg-card/80 px-3 text-[12px] text-muted-foreground shadow-sm backdrop-blur outline-none hover:text-foreground"
            >
              {Object.entries(VOICES).map(([key, entry]) => (
                <option key={key} value={key}>
                  {entry.label}
                </option>
              ))}
            </select>
          ) : null}
          <button
            type="button"
            aria-pressed={hints}
            onClick={() => setHints(!hints)}
            disabled={!persona}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-card/80 px-3 text-[12px] text-muted-foreground shadow-sm backdrop-blur hover:text-foreground aria-pressed:bg-brand aria-pressed:text-brand-foreground disabled:opacity-50"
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
              className="pointer-events-auto absolute top-3 left-4 z-10 flex max-h-[calc(100%-1.5rem)] w-60 flex-col gap-3 overflow-y-auto rounded-2xl bg-card/95 p-4 text-[13px] shadow-float backdrop-blur"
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
          // Sits just above their head (the camera frames them low enough).
          <div className="absolute inset-x-0 top-[4%] flex flex-col items-center gap-2 px-6">
            <AnimatePresence mode="wait">
              {bubble ? (
                <motion.div
                  key={`line-${personaLines + (streaming !== null ? 1 : 0)}`}
                  initial={{ opacity: 0, y: 6, scale: 0.97 }}
                  animate={{ opacity: listening ? 0.55 : 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.22, ease: EASE }}
                  className="pointer-events-auto relative max-w-[28rem] rounded-[20px] bg-card px-4 py-2.5 text-center text-[15px] leading-snug shadow-float"
                >
                  <p className="max-h-28 overflow-y-auto">{bubble}</p>
                  <span className="absolute -bottom-1.5 left-1/2 size-3 -translate-x-1/2 rotate-45 rounded-[2px] bg-card" />
                </motion.div>
              ) : thinking || !persona ? (
                <motion.div
                  key="dots"
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  className="relative flex gap-1 rounded-[20px] bg-card px-4 py-3.5 shadow-float"
                >
                  {[0, 1, 2].map((dot) => (
                    <motion.span
                      key={dot}
                      className="size-1.5 rounded-full bg-muted-foreground"
                      animate={{ opacity: [0.3, 1, 0.3] }}
                      transition={{ duration: 1, repeat: Infinity, delay: dot * 0.15 }}
                    />
                  ))}
                  <span className="absolute -bottom-1.5 left-1/2 size-3 -translate-x-1/2 rotate-45 rounded-[2px] bg-card" />
                </motion.div>
              ) : null}
            </AnimatePresence>
            <AnimatePresence>
              {agreed ? (
                <motion.span
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[12px] font-medium text-emerald-700"
                >
                  <Check className="size-3" />
                  {first} said yes. End and score when you&apos;re ready
                </motion.span>
              ) : null}
            </AnimatePresence>
          </div>
        )}
      </div>

      {!feedback ? (
        <footer className="flex flex-col items-center gap-2 bg-gradient-to-t from-stage via-stage/85 to-transparent px-4 pt-10 pb-4">
          <AnimatePresence mode="wait">
            {error ? (
              <motion.p
                key="error"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="max-w-[28rem] text-center text-[13px] text-destructive"
              >
                {error}
              </motion.p>
            ) : listening && draft ? (
              <motion.p
                key="interim"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="max-w-[28rem] truncate text-center text-[13px] text-foreground/70"
              >
                {draft}
              </motion.p>
            ) : lastYou && !listening ? (
              <motion.p
                key={lastYou.text}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="max-w-[28rem] truncate text-center text-[13px] text-muted-foreground"
              >
                You: {lastYou.text}
              </motion.p>
            ) : null}
          </AnimatePresence>

          <div className="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-3">
            <div className="flex justify-end">
              {typing ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void say(draft);
                  }}
                  className="pointer-events-auto w-full max-w-[22rem]"
                >
                  <div className="path-composer" data-busy={streaming !== null ? "" : undefined}>
                    <div className="flex items-center rounded-[17px] bg-card pr-1.5">
                      <input
                        ref={input}
                        value={draft}
                        onChange={(event) => setDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Escape") setTyping(false);
                        }}
                        placeholder={`Say something to ${first}`}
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
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setTyping(true)}
                  aria-label="Type instead"
                  title="Type instead"
                  className="pointer-events-auto grid size-10 place-items-center rounded-full bg-card/80 text-muted-foreground shadow-sm backdrop-blur hover:bg-card hover:text-foreground"
                >
                  <Keyboard className="size-4" />
                </button>
              )}
            </div>

            <div className="relative grid size-16 place-items-center">
              {/* Grows with your voice while listening. */}
              <span
                ref={(element) => {
                  voice.meter.current = element;
                }}
                aria-hidden
                className={`absolute inset-0 rounded-full bg-brand/25 transition-opacity duration-200 ${
                  listening ? "opacity-100" : "opacity-0"
                }`}
                style={{ transform: "scale(calc(1 + var(--mic, 0) * 0.55))" }}
              />
              {speaking ? (
                <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-foreground/10" />
              ) : null}
              <button
                type="button"
                disabled={!voice.canListen || !persona || transcribing || streaming !== null}
                onClick={talk}
                aria-label={listening ? "Send" : speaking ? "Cut in and talk" : "Talk"}
                title={voice.canListen ? undefined : "This browser can't listen. Type instead."}
                className={`pointer-events-auto relative grid size-16 place-items-center rounded-full shadow-float transition-[background-color,transform] duration-200 hover:scale-[1.04] active:scale-95 disabled:opacity-40 disabled:hover:scale-100 ${
                  listening ? "bg-brand text-brand-foreground" : "bg-foreground text-background"
                }`}
              >
                {transcribing || thinking ? (
                  <Loader2 className="size-6 animate-spin" />
                ) : listening ? (
                  <ArrowUp className="size-6" strokeWidth={2.5} />
                ) : (
                  <Mic className="size-6" strokeWidth={2.25} />
                )}
              </button>
            </div>

            <div className="flex justify-start">
              <button
                type="button"
                onClick={() => void score()}
                disabled={turns.length === 0 || scoring || streaming !== null}
                className={`pointer-events-auto inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium shadow-sm backdrop-blur transition disabled:opacity-40 ${
                  agreed
                    ? "bg-brand text-brand-foreground"
                    : "bg-card/80 text-muted-foreground hover:bg-card hover:text-foreground"
                }`}
              >
                {scoring ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                End and score
              </button>
            </div>
          </div>

          <p className="h-4 text-[12px] text-muted-foreground" aria-live="polite">
            {status}
          </p>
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
