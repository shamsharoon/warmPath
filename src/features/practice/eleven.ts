import { Err, Ok, type Result } from "ts-results";
import { NotConnectedError } from "@/lib/errors";
import { serverEnv } from "@/lib/server-env";

// Server only. ElevenLabs over plain REST: the persona's voice (text to
// speech) and the user's mic (Scribe speech to text). Without
// ELEVENLABS_API_KEY the room still works: the browser speaks and listens.

const BASE_URL = "https://api.elevenlabs.io/v1";
// Flash is the low-latency model; good enough for a back-and-forth.
const TTS_MODEL = "eleven_flash_v2_5";
const STT_MODEL = "scribe_v2";

export function voiceEnabled() {
  return serverEnv.ELEVENLABS_API_KEY !== undefined;
}

function key(): Result<string, NotConnectedError> {
  const value = serverEnv.ELEVENLABS_API_KEY;
  return value === undefined ? Err(new NotConnectedError("ElevenLabs")) : Ok(value);
}

export async function speak(
  text: string,
  voiceId: string,
): Promise<Result<ReadableStream<Uint8Array>, Error>> {
  const apiKey = key();
  if (apiKey.err) return apiKey;
  const response = await fetch(
    `${BASE_URL}/text-to-speech/${encodeURIComponent(voiceId)}/stream?output_format=mp3_44100_64`,
    {
      method: "POST",
      headers: { "xi-api-key": apiKey.val, "content-type": "application/json" },
      body: JSON.stringify({
        text,
        model_id: TTS_MODEL,
        voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.2 },
      }),
    },
  );
  if (!response.ok || !response.body) {
    return Err(new Error(`ElevenLabs speech failed (${response.status}).`));
  }
  return Ok(response.body);
}

export async function transcribe(audio: Blob): Promise<Result<string, Error>> {
  const apiKey = key();
  if (apiKey.err) return apiKey;
  const form = new FormData();
  form.append("model_id", STT_MODEL);
  form.append("file", audio, "speech.webm");
  form.append("tag_audio_events", "false");
  const response = await fetch(`${BASE_URL}/speech-to-text`, {
    method: "POST",
    headers: { "xi-api-key": apiKey.val },
    body: form,
  });
  if (!response.ok) {
    return Err(new Error(`ElevenLabs transcription failed (${response.status}).`));
  }
  const body = (await response.json()) as { text?: unknown };
  return Ok(typeof body.text === "string" ? body.text.trim() : "");
}
