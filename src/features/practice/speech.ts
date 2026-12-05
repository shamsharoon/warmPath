import { gateway, generateSpeech, transcribe as transcribeAudio } from "ai";
import { Err, Ok, type Result } from "ts-results";
import { serverEnv } from "@/lib/server-env";
import { VOICES, type VoiceKey } from "./voices";

// Server only. The practice room's voice and ears through Vercel AI Gateway,
// on the same credential as the text models (AI_GATEWAY_API_KEY locally, the
// Vercel OIDC token when deployed). Without either the room still works: the
// browser speaks and listens instead.

// Handles webm (Chrome) and mp4 (Safari) clips from MediaRecorder, ~0.6-0.9 s.
const STT_MODELS = ["openai/gpt-4o-mini-transcribe", "openai/gpt-4o-transcribe"];

export function voiceEnabled() {
  return Boolean(serverEnv.AI_GATEWAY_API_KEY || serverEnv.VERCEL_OIDC_TOKEN || serverEnv.VERCEL);
}

async function say(text: string, key: VoiceKey, abortSignal?: AbortSignal) {
  const { model, voice } = VOICES[key];
  const { audio } = await generateSpeech({
    model: gateway.speech(model),
    text,
    voice,
    outputFormat: "mp3",
    maxRetries: 0,
    abortSignal,
  });
  return audio.uint8Array;
}

// One short chunk of the persona's line as mp3. Falls back to a similar
// voice from the other provider if the first one hiccups.
export async function speak(
  text: string,
  key: VoiceKey,
  abortSignal?: AbortSignal,
): Promise<Result<Uint8Array, Error>> {
  try {
    return Ok(await say(text, key, abortSignal));
  } catch (first) {
    if (abortSignal?.aborted) return Err(new Error("Speech cancelled."));
    console.error(`[voice] ${VOICES[key].model} failed, trying backup:`, (first as Error).message);
    try {
      return Ok(await say(text, VOICES[key].backup, abortSignal));
    } catch (cause) {
      return Err(cause instanceof Error ? cause : new Error("Speech failed.", { cause }));
    }
  }
}

export async function transcribe(audio: Uint8Array): Promise<Result<string, Error>> {
  let last: unknown = null;
  for (const model of STT_MODELS) {
    try {
      const { text } = await transcribeAudio({
        model: gateway.transcription(model),
        audio,
        maxRetries: 0,
      });
      return Ok(text.trim());
    } catch (cause) {
      last = cause;
      console.error(`[voice] ${model} transcription failed:`, (cause as Error).message);
    }
  }
  return Err(last instanceof Error ? last : new Error("Transcription failed."));
}
