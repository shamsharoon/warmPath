"use client";

import { useEffect, useRef, useState } from "react";
import type { Presence } from "@/features/plaza/character";
import type { VoiceKey } from "./voices";

// The practice room's mouth and ears.
//
// Mouth: the persona's line is cut into chunks as it streams in (the first
// sentence on its own so speech starts right away, then the rest in bigger
// pieces). Every chunk is requested from /api/voice/speak the moment it's
// ready, so the next one is fetched while the current one plays, and all of
// them are scheduled back to back on one Web Audio clock: no gaps, no clip
// juggling. An analyser on the output drives the 3D mouth (Presence.level).
//
// Ears: the mic records and /api/voice/listen transcribes; it stops by itself
// after a pause. Without gateway voices the browser's own speech fills in.

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

function browserRecognition(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const scope = window as unknown as Record<string, unknown>;
  return (scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null) as
    | (new () => SpeechRecognitionLike)
    | null;
}

// ---------------------------------------------------------------------------
// Shared audio plumbing (one AudioContext for the whole page).

let sharedContext: AudioContext | null = null;
let sharedOutput: AnalyserNode | null = null;

function audioContext(): AudioContext | null {
  if (typeof AudioContext === "undefined") return null;
  sharedContext ??= new AudioContext();
  return sharedContext;
}

function output(ctx: AudioContext): AnalyserNode {
  if (!sharedOutput || sharedOutput.context !== ctx) {
    sharedOutput = ctx.createAnalyser();
    sharedOutput.fftSize = 512;
    sharedOutput.connect(ctx.destination);
  }
  return sharedOutput;
}

// Call from a click (e.g. the Practice button) so the browser lets the
// persona's first line play without another tap.
export function unlockAudio() {
  void audioContext()
    ?.resume()
    .catch(() => {});
}

async function running(ctx: AudioContext): Promise<boolean> {
  if (ctx.state === "running") return true;
  await Promise.race([ctx.resume().catch(() => {}), new Promise((done) => setTimeout(done, 400))]);
  return (ctx.state as AudioContextState) === "running";
}

let enabledRequest: Promise<boolean> | null = null;

// Whether the server has gateway voices. Asked once per page.
export function voicesEnabled(): Promise<boolean> {
  enabledRequest ??= fetch("/api/voice")
    .then((response) => response.json())
    .then((body: { enabled?: boolean }) => Boolean(body.enabled))
    .catch(() => false);
  return enabledRequest;
}

const clips = new Map<string, Promise<ArrayBuffer | null>>();

function fetchClip(text: string, voice: VoiceKey): Promise<ArrayBuffer | null> {
  const key = `${voice}|${text}`;
  let clip = clips.get(key);
  if (!clip) {
    clip = fetch("/api/voice/speak", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, voice }),
    })
      .then((response) => (response.ok ? response.arrayBuffer() : null))
      .catch(() => null);
    clips.set(key, clip);
    void clip.then((data) => {
      if (!data) clips.delete(key);
    });
    // Keep the cache small: drop the oldest.
    if (clips.size > 32) clips.delete(clips.keys().next().value!);
  }
  return clip;
}

// ---------------------------------------------------------------------------
// Chunking. The same rules run on a streaming line and on a finished one, so
// a prefetched opener hits the cache.

const BOUNDARY = /[.!?…]+["'”’)\]]*\s+/g;
const FIRST_MIN = 12;
const NEXT_MIN = 40;
const MAX_CHUNK = 480;

function nextChunk(text: string, from: number, first: boolean): { chunk: string; next: number } | null {
  const rest = text.slice(from);
  let cut = -1;
  BOUNDARY.lastIndex = 0;
  for (let match = BOUNDARY.exec(rest); match; match = BOUNDARY.exec(rest)) {
    const end = match.index + match[0].length;
    if (end > MAX_CHUNK) break;
    cut = end;
    if (first && end >= FIRST_MIN) break;
  }
  if (cut < 0 || cut < (first ? FIRST_MIN : NEXT_MIN)) return null;
  return { chunk: rest.slice(0, cut).trim(), next: from + cut };
}

function splitLong(text: string): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > MAX_CHUNK) {
    const window = rest.slice(0, MAX_CHUNK);
    const at = Math.max(window.lastIndexOf(". "), window.lastIndexOf(", "), window.lastIndexOf(" "));
    const cut = at > 40 ? at + 1 : MAX_CHUNK;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

export function chunksOf(text: string): string[] {
  const chunks: string[] = [];
  let from = 0;
  let first = true;
  for (let piece = nextChunk(text, from, first); piece; piece = nextChunk(text, from, first)) {
    chunks.push(piece.chunk);
    from = piece.next;
    first = false;
  }
  return [...chunks, ...splitLong(text.slice(from))];
}

// Warm the cache for a line we expect to say soon (the persona's opener).
export function prefetchSpeech(text: string, voice: VoiceKey) {
  void voicesEnabled().then((on) => {
    if (on) for (const chunk of chunksOf(text)) void fetchClip(chunk, voice);
  });
}

// mp3 clips carry encoder padding and TTS adds air at both ends. Trim it so
// chunks butt together, then add one even pause between sentences.
const PAUSE = 0.14;

function trimSilence(ctx: AudioContext, buffer: AudioBuffer): AudioBuffer {
  const data = buffer.getChannelData(0);
  const threshold = 0.012;
  let start = 0;
  let end = data.length - 1;
  while (start < end && Math.abs(data[start]) < threshold) start += 1;
  while (end > start && Math.abs(data[end]) < threshold) end -= 1;
  start = Math.max(0, start - Math.round(buffer.sampleRate * 0.02));
  end = Math.min(data.length, end + Math.round(buffer.sampleRate * 0.08));
  if (end - start < buffer.sampleRate * 0.05) return buffer;
  const trimmed = ctx.createBuffer(buffer.numberOfChannels, end - start, buffer.sampleRate);
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    trimmed.copyToChannel(buffer.getChannelData(channel).subarray(start, end), channel);
  }
  return trimmed;
}

// Outside the engine so nothing treats the element as state.
function setMeter(element: HTMLElement | null, level: number) {
  element?.style.setProperty("--mic", level.toFixed(3));
}

function rms(analyser: AnalyserNode, samples: Uint8Array<ArrayBuffer>): number {
  analyser.getByteTimeDomainData(samples);
  let sum = 0;
  for (const sample of samples) sum += ((sample - 128) / 128) ** 2;
  return Math.sqrt(sum / samples.length);
}

// ---------------------------------------------------------------------------

export type VoiceState = "idle" | "speaking" | "listening" | "transcribing";

export type Utterance = {
  // The line so far (tags stripped). Speaks every finished chunk.
  push: (text: string) => void;
  // The whole line. Speaks what's left and resolves when it's all been said.
  end: (text: string) => Promise<void>;
};

type Mic = {
  analyser: AnalyserNode;
  source: MediaStreamAudioSourceNode;
  started: number;
  floor: number;
  heard: boolean;
  quietSince: number;
};

class VoiceEngine {
  state: VoiceState = "idle";
  private run = 0;
  private listenRun = 0;
  private chain: Promise<void> = Promise.resolve();
  private sources = new Set<AudioBufferSourceNode>();
  private cancels = new Set<() => void>();
  private nextAt = 0;
  private frame = 0;
  private mouth: "off" | "audio" | "flap" = "off";
  private flapStart = 0;
  private samples = new Uint8Array(512);
  private micSamples = new Uint8Array(1024);
  private mic: Mic | null = null;
  private recorder: MediaRecorder | null = null;
  private recognition: SpeechRecognitionLike | null = null;

  constructor(
    private presence: React.RefObject<Presence>,
    private onState: (state: VoiceState) => void,
    private meter: React.RefObject<HTMLElement | null>,
  ) {}

  private set(state: VoiceState) {
    if (this.state === state) return;
    this.state = state;
    this.onState(state);
  }

  // --- mouth -------------------------------------------------------------

  private loop() {
    if (!this.frame) this.frame = requestAnimationFrame(this.tick);
  }

  private tick = () => {
    const presence = this.presence.current;
    let target = 0;
    if (this.mouth === "audio" && sharedOutput) {
      target = Math.min(1, rms(sharedOutput, this.samples) * 5);
    } else if (this.mouth === "flap") {
      // Browser speech has no audio to measure: flap while it talks.
      const t = (performance.now() - this.flapStart) / 1000;
      target = 0.35 + 0.35 * Math.abs(Math.sin(t * 11)) * Math.abs(Math.sin(t * 3.1));
    }
    if (presence) presence.level += (target - presence.level) * (target > presence.level ? 0.6 : 0.3);

    const mic = this.mic;
    if (mic) {
      const now = performance.now();
      const level = rms(mic.analyser, this.micSamples);
      setMeter(this.meter.current, Math.min(1, level * 6));
      if (now - mic.started < 350) {
        mic.floor = Math.min(0.05, Math.max(mic.floor, level));
      } else if (level > Math.max(0.02, mic.floor * 2.5)) {
        mic.heard = true;
        mic.quietSince = 0;
      } else if (mic.heard) {
        mic.quietSince ||= now;
        // A pause after speaking: send it.
        if (now - mic.quietSince > 1300) this.finishListening();
      }
      if (now - mic.started > 30_000) this.finishListening();
    }

    if (this.mouth === "off" && !this.mic && (!presence || presence.level < 0.01)) {
      if (presence) presence.level = 0;
      this.frame = 0;
      return;
    }
    this.frame = requestAnimationFrame(this.tick);
  };

  private startMouth(kind: "audio" | "flap") {
    this.mouth = kind;
    if (kind === "flap") this.flapStart = performance.now();
    this.loop();
  }

  // --- speaking ----------------------------------------------------------

  stopSpeech() {
    this.run += 1;
    for (const source of this.sources) {
      source.onended = null;
      try {
        source.stop();
      } catch {}
    }
    this.sources.clear();
    this.nextAt = 0;
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    for (const cancel of this.cancels) cancel();
    this.cancels.clear();
    this.chain = Promise.resolve();
    this.mouth = "off";
    if (this.state === "speaking") this.set("idle");
  }

  begin(voice: VoiceKey): Utterance {
    this.stopSpeech();
    const run = this.run;
    let sent = 0;
    let first = true;
    let closed = false;
    let queued = 0;
    let finished = 0;
    let resolveDone: () => void = () => {};
    const done = new Promise<void>((resolve) => {
      resolveDone = resolve;
    });
    this.cancels.add(resolveDone);

    const settle = () => {
      if (!closed || finished < queued) return;
      this.cancels.delete(resolveDone);
      if (run === this.run) {
        this.mouth = "off";
        this.set("idle");
      }
      resolveDone();
    };
    const chunkDone = () => {
      finished += 1;
      settle();
    };

    const enqueue = (text: string) => {
      queued += 1;
      // Ask for the audio now; play it when everything before it is queued.
      const clip = voicesEnabled().then((on) => (on ? fetchClip(text, voice) : null));
      this.chain = this.chain.then(async () => {
        if (run !== this.run) return;
        const data = await clip;
        if (run !== this.run) return;
        if (data && (await this.schedule(data, run, chunkDone))) return;
        if (run !== this.run) return;
        await this.speakBrowser(text, run);
        chunkDone();
      }).catch(chunkDone);
    };

    const push = (text: string) => {
      if (closed || run !== this.run) return;
      for (let piece = nextChunk(text, sent, first); piece; piece = nextChunk(text, sent, first)) {
        sent = piece.next;
        first = false;
        enqueue(piece.chunk);
      }
    };

    return {
      push,
      end: (text) => {
        if (!closed && run === this.run) {
          push(text);
          for (const part of splitLong(text.slice(sent))) enqueue(part);
          closed = true;
          settle();
        }
        return done;
      },
    };
  }

  speak(text: string, voice: VoiceKey): Promise<void> {
    return this.begin(voice).end(text);
  }

  private async schedule(data: ArrayBuffer, run: number, onEnded: () => void): Promise<boolean> {
    const ctx = audioContext();
    if (!ctx || !(await running(ctx))) return false;
    let buffer: AudioBuffer;
    try {
      // decodeAudioData detaches its input; keep the cached copy intact.
      buffer = trimSilence(ctx, await ctx.decodeAudioData(data.slice(0)));
    } catch {
      return false;
    }
    if (run !== this.run) return true;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(output(ctx));
    const now = ctx.currentTime;
    const at = this.nextAt > now ? this.nextAt + PAUSE : now + 0.02;
    source.onended = () => {
      this.sources.delete(source);
      onEnded();
    };
    source.start(at);
    this.sources.add(source);
    this.nextAt = at + buffer.duration;
    setTimeout(
      () => {
        if (run !== this.run) return;
        this.set("speaking");
        this.startMouth("audio");
      },
      Math.max(0, (at - now) * 1000),
    );
    return true;
  }

  private speakBrowser(text: string, run: number) {
    return new Promise<void>((resolve) => {
      if (typeof speechSynthesis === "undefined" || run !== this.run) {
        resolve();
        return;
      }
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.05;
      const finish = () => {
        this.cancels.delete(finish);
        resolve();
      };
      this.cancels.add(finish);
      utterance.onstart = () => {
        if (run !== this.run) return;
        this.set("speaking");
        this.startMouth("flap");
      };
      utterance.onend = finish;
      utterance.onerror = finish;
      speechSynthesis.speak(utterance);
    });
  }

  // --- listening ---------------------------------------------------------

  // First call starts the mic; a second call (or a pause) sends it.
  listen(
    enabled: boolean,
    handlers: {
      onText: (text: string) => void;
      onInterim?: (text: string) => void;
      onError?: (message: string) => void;
    },
  ) {
    if (this.state === "listening") {
      this.finishListening();
      return;
    }
    if (this.state === "transcribing") return;
    this.stopSpeech();
    const run = ++this.listenRun;

    if (enabled && typeof MediaRecorder !== "undefined" && navigator.mediaDevices) {
      this.set("listening");
      navigator.mediaDevices
        .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
        .then((stream) => {
          if (run !== this.listenRun) {
            for (const track of stream.getTracks()) track.stop();
            return;
          }
          const chunks: Blob[] = [];
          const media = new MediaRecorder(stream);
          this.recorder = media;
          media.ondataavailable = (event) => {
            if (event.data.size > 0) chunks.push(event.data);
          };
          media.onstop = async () => {
            for (const track of stream.getTracks()) track.stop();
            this.mic?.source.disconnect();
            this.mic = null;
            this.recorder = null;
            setMeter(this.meter.current, 0);
            if (run !== this.listenRun) return;
            const audio = new Blob(chunks, { type: media.mimeType });
            if (audio.size < 2000) {
              this.set("idle");
              return;
            }
            this.set("transcribing");
            const form = new FormData();
            form.append("audio", audio);
            try {
              const response = await fetch("/api/voice/listen", { method: "POST", body: form });
              const body = (await response.json()) as { text?: string };
              if (run !== this.listenRun) return;
              this.set("idle");
              if (body.text) handlers.onText(body.text);
              else handlers.onError?.("Didn't catch that. Try again, or type it.");
            } catch {
              if (run !== this.listenRun) return;
              this.set("idle");
              handlers.onError?.("Didn't catch that. Try again, or type it.");
            }
          };
          const ctx = audioContext();
          if (ctx) {
            void ctx.resume().catch(() => {});
            const source = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 1024;
            source.connect(analyser);
            this.mic = { analyser, source, started: performance.now(), floor: 0, heard: false, quietSince: 0 };
            this.loop();
          }
          media.start(250);
        })
        .catch(() => {
          if (run !== this.listenRun) return;
          this.set("idle");
          handlers.onError?.("The mic is blocked. Allow it in the address bar, or type instead.");
        });
      return;
    }

    const Recognition = browserRecognition();
    if (!Recognition) return;
    const session = new Recognition();
    this.recognition = session;
    session.lang = "en-US";
    session.interimResults = true;
    // Ends by itself after a pause.
    session.continuous = false;
    let heard = "";
    session.onresult = (event) => {
      heard = Array.from(event.results)
        .map((result) => result[0].transcript)
        .join(" ");
      handlers.onInterim?.(heard);
    };
    session.onend = () => {
      this.recognition = null;
      if (run !== this.listenRun) return;
      this.set("idle");
      if (heard.trim()) handlers.onText(heard.trim());
    };
    session.onerror = () => {
      if (run === this.listenRun) this.set("idle");
    };
    session.start();
    this.set("listening");
  }

  finishListening() {
    if (this.recorder?.state === "recording") this.recorder.stop();
    this.recognition?.stop();
  }

  cancelListening() {
    this.listenRun += 1;
    if (this.recorder?.state === "recording") this.recorder.stop();
    this.recognition?.abort();
    if (this.state === "listening" || this.state === "transcribing") this.set("idle");
  }

  dispose() {
    this.stopSpeech();
    this.cancelListening();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (this.presence.current) this.presence.current.level = 0;
  }
}

export function useVoice(presence: React.RefObject<Presence>) {
  const [state, setState] = useState<VoiceState>("idle");
  const [enabled, setEnabled] = useState(false);
  const [canListen, setCanListen] = useState(false);
  // The mic button's level ring; the engine sets `--mic` on it.
  const meter = useRef<HTMLElement | null>(null);
  const [engine] = useState(() => new VoiceEngine(presence, setState, meter));

  useEffect(() => {
    let live = true;
    void voicesEnabled().then((on) => {
      if (!live) return;
      setEnabled(on);
      setCanListen(
        (on && typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices)) ||
          browserRecognition() !== null,
      );
    });
    return () => {
      live = false;
      engine.dispose();
    };
  }, [engine]);

  return {
    state,
    enabled,
    canListen,
    meter,
    unlock: unlockAudio,
    begin: (voice: VoiceKey) => engine.begin(voice),
    speak: (text: string, voice: VoiceKey) => engine.speak(text, voice),
    stop: () => engine.stopSpeech(),
    listen: (handlers: Parameters<VoiceEngine["listen"]>[1]) => engine.listen(enabled, handlers),
    cancelListening: () => engine.cancelListening(),
  };
}
