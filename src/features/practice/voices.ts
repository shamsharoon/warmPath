// Stock ElevenLabs voices from the default library. Never a clone of the real
// person: the persona is a practice partner, not an impersonation. The model
// picks one that fits the persona; the user can switch it in the room.
export const VOICES = {
  sarah: { id: "EXAVITQu4vr4xnSDxMaL", label: "Sarah, soft" },
  laura: { id: "FGY2WhTYpPnrIDTdsKH5", label: "Laura, upbeat" },
  alice: { id: "Xb7hH8MSUJpSbSDYk0k2", label: "Alice, crisp British" },
  matilda: { id: "XrExE9yKIg1WjnnlVkGX", label: "Matilda, friendly" },
  jessica: { id: "cgSgspJ2msm6clMCkdW9", label: "Jessica, expressive" },
  lily: { id: "pFZP5JQG7iQjIQuC4Bku", label: "Lily, warm British" },
  river: { id: "SAz9YHcvj6GT2YYXdXww", label: "River, relaxed" },
  george: { id: "JBFqnCBsd6RMkjVDRZzb", label: "George, warm British" },
  charlie: { id: "IKne3meq5aSn9XLyUdCD", label: "Charlie, casual" },
  liam: { id: "TX3LPaxmHKxFdv7VOQHJ", label: "Liam, young" },
  will: { id: "bIHbv24MWmeRgasZH58o", label: "Will, easygoing" },
  chris: { id: "iP95p4xoKVk53GoZ742B", label: "Chris, laid-back" },
  brian: { id: "nPczCjzI2devNBz1zQrb", label: "Brian, deep" },
  daniel: { id: "onwK4e9ZLuTAKqWW03F9", label: "Daniel, formal" },
} as const;

export type VoiceKey = keyof typeof VOICES;

export const VOICE_KEYS = Object.keys(VOICES) as [VoiceKey, ...VoiceKey[]];

export function voiceIdFor(key: string): string | null {
  return key in VOICES ? VOICES[key as VoiceKey].id : null;
}
