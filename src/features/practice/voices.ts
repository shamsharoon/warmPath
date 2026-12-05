// Stock voices through Vercel AI Gateway (same AI_GATEWAY_API_KEY as the
// models). Never a clone of the real person: the persona is a practice
// partner, not an impersonation. The persona model picks one that fits; the
// user can switch it in the room.
//
// Grok TTS (xAI) and MAI-Voice Flash (Microsoft) both came back in ~0.6 s
// for a sentence in our tests, which keeps the back-and-forth snappy.
const GROK = "spacexai/grok-tts";
const MAI = "microsoft/mai-voice-2.1-flash";

export const VOICES = {
  ara: { model: GROK, voice: "ara", label: "Ara, warm", hint: "woman, warm and friendly", backup: "iris" },
  eve: { model: GROK, voice: "eve", label: "Eve, upbeat", hint: "woman, bright and upbeat", backup: "iris" },
  iris: { model: MAI, voice: "Iris", label: "Iris, clear", hint: "woman, clear and even", backup: "ara" },
  leo: { model: GROK, voice: "leo", label: "Leo, steady", hint: "man, steady and assured", backup: "grant" },
  rex: { model: GROK, voice: "rex", label: "Rex, direct", hint: "man, confident and direct", backup: "grant" },
  sal: { model: GROK, voice: "sal", label: "Sal, relaxed", hint: "man, smooth and relaxed", backup: "jasper" },
  grant: { model: MAI, voice: "Grant", label: "Grant, low", hint: "man, low and warm", backup: "rex" },
  jasper: { model: MAI, voice: "Jasper", label: "Jasper, light", hint: "man, light and friendly", backup: "sal" },
} as const;

export type VoiceKey = keyof typeof VOICES;

export const VOICE_KEYS = Object.keys(VOICES) as [VoiceKey, ...VoiceKey[]];

export function isVoiceKey(key: string): key is VoiceKey {
  return key in VOICES;
}

// For the persona prompt: "ara (woman, warm and friendly), ...".
export const VOICE_MENU = VOICE_KEYS.map((key) => `${key} (${VOICES[key].hint})`).join(", ");
