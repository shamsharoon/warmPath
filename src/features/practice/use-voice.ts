"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// The practice room's mouth and ears. With ElevenLabs set up on the server
// the persona speaks through /api/voice/speak and the mic goes to Scribe via
// /api/voice/listen. Without it, the browser's own speech fills in.

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
};

function browserRecognition(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const scope = window as unknown as Record<string, unknown>;
  return (scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null) as
    | (new () => SpeechRecognitionLike)
    | null;
}

// Outside the hook so the React compiler doesn't treat the element as state.
function load(element: HTMLAudioElement, url: string) {
  element.src = url;
}

export type VoiceState = "idle" | "speaking" | "listening" | "transcribing";

export function useVoice() {
  const [eleven, setEleven] = useState(false);
  const [state, setState] = useState<VoiceState>("idle");
  // 0..1, how open the buddy's mouth is right now.
  const [level, setLevel] = useState(0);
  const [canListen, setCanListen] = useState(false);

  const audio = useRef<HTMLAudioElement | null>(null);
  const context = useRef<AudioContext | null>(null);
  const analyser = useRef<AnalyserNode | null>(null);
  const frame = useRef(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const finish = useRef<(() => void) | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/voice")
      .then((response) => response.json())
      .then((body: { enabled?: boolean }) => {
        if (!live) return;
        setEleven(Boolean(body.enabled));
        setCanListen(
          Boolean(body.enabled && typeof MediaRecorder !== "undefined") || browserRecognition() !== null,
        );
      })
      .catch(() => {
        if (live) setCanListen(browserRecognition() !== null);
      });
    return () => {
      live = false;
    };
  }, []);

  const stopMouth = useCallback(() => {
    cancelAnimationFrame(frame.current);
    setLevel(0);
  }, []);

  const stop = useCallback(() => {
    audio.current?.pause();
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    stopMouth();
    finish.current?.();
    finish.current = null;
    setState((current) => (current === "speaking" ? "idle" : current));
  }, [stopMouth]);

  // Call from a click so the browser lets audio play later.
  const unlock = useCallback(() => {
    if (!context.current && typeof AudioContext !== "undefined") {
      context.current = new AudioContext();
    }
    void context.current?.resume();
  }, []);

  const speakBrowser = useCallback(
    (text: string) =>
      new Promise<void>((resolve) => {
        if (typeof speechSynthesis === "undefined") {
          resolve();
          return;
        }
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.05;
        const started = performance.now();
        // No audio to measure: flap the mouth while it talks.
        const flap = () => {
          const t = (performance.now() - started) / 1000;
          setLevel(0.35 + 0.35 * Math.abs(Math.sin(t * 11)) * Math.abs(Math.sin(t * 3.1)));
          frame.current = requestAnimationFrame(flap);
        };
        const done = () => {
          stopMouth();
          setState("idle");
          finish.current = null;
          resolve();
        };
        finish.current = resolve;
        utterance.onstart = () => {
          frame.current = requestAnimationFrame(flap);
        };
        utterance.onend = done;
        utterance.onerror = done;
        setState("speaking");
        speechSynthesis.speak(utterance);
      }),
    [stopMouth],
  );

  const speak = useCallback(
    async (text: string, voice: string) => {
      stop();
      if (!text.trim()) return;
      if (!eleven) {
        await speakBrowser(text);
        return;
      }
      setState("speaking");
      try {
        const response = await fetch("/api/voice/speak", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text, voice }),
        });
        if (!response.ok) throw new Error("speech failed");
        const url = URL.createObjectURL(await response.blob());
        const element = audio.current ?? new Audio();
        audio.current = element;
        load(element, url);

        if (context.current && !analyser.current) {
          const node = context.current.createAnalyser();
          node.fftSize = 512;
          context.current.createMediaElementSource(element).connect(node);
          node.connect(context.current.destination);
          analyser.current = node;
        }
        const samples = new Uint8Array(analyser.current?.fftSize ?? 0);
        const measure = () => {
          if (analyser.current) {
            analyser.current.getByteTimeDomainData(samples);
            let sum = 0;
            for (const sample of samples) sum += ((sample - 128) / 128) ** 2;
            const rms = Math.sqrt(sum / samples.length);
            setLevel(Math.min(1, rms * 5));
          }
          frame.current = requestAnimationFrame(measure);
        };

        await new Promise<void>((resolve) => {
          finish.current = resolve;
          element.onended = () => resolve();
          element.onerror = () => resolve();
          void element.play().then(
            () => {
              frame.current = requestAnimationFrame(measure);
            },
            () => resolve(),
          );
        });
        URL.revokeObjectURL(url);
      } catch {
        // ElevenLabs hiccup mid-demo: say it with the browser instead.
        await speakBrowser(text);
      } finally {
        stopMouth();
        finish.current = null;
        setState((current) => (current === "speaking" ? "idle" : current));
      }
    },
    [eleven, speakBrowser, stop, stopMouth],
  );

  // First call starts the mic, second call stops it and resolves with text.
  const listen = useCallback(
    (onText: (text: string) => void, onInterim?: (text: string) => void) => {
      stop();
      if (state === "listening") {
        recorder.current?.stop();
        recognition.current?.stop();
        return;
      }

      if (eleven && typeof MediaRecorder !== "undefined") {
        void navigator.mediaDevices
          .getUserMedia({ audio: true })
          .then((stream) => {
            const chunks: Blob[] = [];
            const media = new MediaRecorder(stream);
            recorder.current = media;
            media.ondataavailable = (event) => chunks.push(event.data);
            media.onstop = async () => {
              for (const track of stream.getTracks()) track.stop();
              recorder.current = null;
              setState("transcribing");
              const form = new FormData();
              form.append("audio", new Blob(chunks, { type: media.mimeType }));
              try {
                const response = await fetch("/api/voice/listen", { method: "POST", body: form });
                const body = (await response.json()) as { text?: string };
                if (body.text) onText(body.text);
              } finally {
                setState("idle");
              }
            };
            media.start();
            setState("listening");
          })
          .catch(() => setState("idle"));
        return;
      }

      const Recognition = browserRecognition();
      if (!Recognition) return;
      const session = new Recognition();
      recognition.current = session;
      session.lang = "en-US";
      session.interimResults = true;
      session.continuous = true;
      let heard = "";
      session.onresult = (event) => {
        heard = Array.from(event.results)
          .map((result) => result[0].transcript)
          .join(" ");
        onInterim?.(heard);
      };
      session.onend = () => {
        recognition.current = null;
        setState("idle");
        if (heard.trim()) onText(heard.trim());
      };
      session.onerror = () => setState("idle");
      session.start();
      setState("listening");
    },
    [eleven, state, stop],
  );

  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      audio.current?.pause();
      recorder.current?.stop();
      recognition.current?.stop();
      if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
      void context.current?.close();
    },
    [],
  );

  return { eleven, state, level, canListen, speak, stop, listen, unlock };
}
