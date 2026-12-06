import { z } from "zod";
import { VOICE_KEYS } from "./voices";

// Everything the practice room knows about the person you walk up to. Built
// on the client from the graph result, so it only ever holds facts the graph
// already shows (public evidence), never anything private.
export const practiceContextSchema = z.object({
  person: z.object({ id: z.string().min(1), name: z.string().min(1) }),
  requesterName: z.string().min(1),
  scenario: z.enum(["ask_intro", "pitch_target", "reconnect"]),
  target: z.object({ id: z.string(), name: z.string() }).nullable(),
  topic: z.string().max(200).nullable(),
  goal: z.string().max(200).nullable(),
  tieToYou: z
    .object({ label: z.string(), strength: z.number().min(0).max(3) })
    .nullable(),
  evidence: z
    .array(
      z.object({
        withName: z.string(),
        label: z.string(),
        evidence: z.string().nullable(),
        context: z.string().nullable(),
        date: z.string().nullable(),
      }),
    )
    .max(12),
  // Public facts about the person themselves: jobs, school, projects.
  background: z.array(z.string().max(300)).max(12).default([]),
});

export type PracticeContext = z.infer<typeof practiceContextSchema>;

export const personaSchema = z.object({
  role: z
    .string()
    .describe("Who they seem to be from the evidence, hedged, under 12 words."),
  temperament: z.enum(["warm", "busy", "skeptical", "direct", "curious"]),
  caresAbout: z.array(z.string()).min(1).max(3),
  likelyObjections: z.array(z.string()).min(1).max(3),
  howTheyTalk: z.string().describe("Speaking style in under 15 words."),
  winCondition: z
    .string()
    .describe("What the user must do or say for them to agree."),
  opener: z
    .string()
    .describe("What they say first when the user walks up. One short spoken line."),
  voice: z.enum(VOICE_KEYS),
});

export type Persona = z.infer<typeof personaSchema>;

export const turnSchema = z.object({
  role: z.enum(["user", "persona"]),
  text: z.string().max(2000),
});

export type Turn = z.infer<typeof turnSchema>;

export const feedbackSchema = z.object({
  score: z.number().int().min(1).max(10),
  verdict: z.string().describe("One plain sentence on how the ask went."),
  landed: z.array(z.string()).max(3),
  fix: z.array(z.string()).max(3),
  betterAsk: z
    .string()
    .describe("A rewritten ask the user could send, under 70 words."),
});

export type Feedback = Omit<z.infer<typeof feedbackSchema>, "score"> & { score: number | null };

export const MOODS = ["neutral", "happy", "skeptical", "thinking"] as const;
export type Mood = (typeof MOODS)[number];
