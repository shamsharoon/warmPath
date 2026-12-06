import { generateText, Output, streamText } from "ai";
import { Err, Ok, type Result } from "ts-results";
import { MODEL } from "@/features/ai/model";
import {
  feedbackSchema,
  type Feedback,
  type Persona,
  personaSchema,
  type PracticeContext,
  type Turn,
} from "./types";
import { VOICE_MENU } from "./voices";

// Server only. Builds a practice persona from public evidence, plays it, and
// coaches the user afterwards. Every call goes through MODEL (AI Gateway).

const SCENARIO: Record<PracticeContext["scenario"], (c: PracticeContext) => string> = {
  ask_intro: (c) =>
    `${c.requesterName} is about to ask ${c.person.name} for an introduction to ${c.target?.name ?? "someone"}${c.topic ? ` about ${c.topic}` : ""}.`,
  pitch_target: (c) =>
    `${c.requesterName} has just been introduced to ${c.person.name} and wants to pitch them${c.topic ? ` about ${c.topic}` : ""}${c.goal ? ` (goal: ${c.goal})` : ""}.`,
  reconnect: (c) =>
    `${c.requesterName} wants to reconnect with ${c.person.name} and ask for help${c.topic ? ` with ${c.topic}` : ""}.`,
};

function facts(context: PracticeContext): string {
  const lines: string[] = [];
  if (context.tieToYou) {
    lines.push(
      `- Tie to ${context.requesterName}: ${context.tieToYou.label} (strength ${context.tieToYou.strength} of 3).`,
    );
  } else {
    lines.push(`- ${context.person.name} does not know ${context.requesterName} directly.`);
  }
  for (const fact of context.background) {
    lines.push(`- About ${context.person.name}: ${fact}`);
  }
  for (const item of context.evidence) {
    const parts = [`${item.label} with ${item.withName}`];
    if (item.evidence) parts.push(item.evidence);
    if (item.context) parts.push(`context: ${item.context}`);
    if (item.date) parts.push(`date: ${item.date}`);
    lines.push(`- ${parts.join("; ")}`);
  }
  return lines.join("\n");
}

export async function buildPersona(
  context: PracticeContext,
): Promise<Result<Persona, Error>> {
  try {
    const { output } = await generateText({
      model: MODEL,
      output: Output.object({ schema: personaSchema }),
      prompt: [
        `Create a practice persona of ${context.person.name} so ${context.requesterName} can rehearse a conversation with them.`,
        SCENARIO[context.scenario](context),
        "",
        "Public evidence about them (the only facts you may use):",
        facts(context),
        "",
        "Rules:",
        "- Ground the role and what they care about in the evidence. Hedge anything the evidence does not say.",
        "- Invent a believable temperament and objections, but never invent private facts, opinions on real controversies, or personal details.",
        "- Make them realistic, not a pushover: a busy person who needs a clear, specific, easy-to-decline ask.",
        `- Pick a voice that fits their first name and temperament, from: ${VOICE_MENU}.`,
      ].join("\n"),
    });
    return Ok(output);
  } catch (cause) {
    return Err(cause instanceof Error ? cause : new Error("Persona failed.", { cause }));
  }
}

// When the gateway is down the room still opens with a plain persona.
export function fallbackPersona(context: PracticeContext): Persona {
  const first = context.person.name.split(" ")[0];
  const shared = context.evidence[0];
  return {
    role: shared ? `${shared.label} with ${shared.withName}` : "Someone in your extended network",
    temperament: context.tieToYou && context.tieToYou.strength >= 2 ? "warm" : "busy",
    caresAbout: [shared?.context ?? "their own projects", "their time"],
    likelyObjections: [
      context.scenario === "ask_intro"
        ? `Why should I put my name on this intro to ${context.target?.name ?? "them"}?`
        : "What exactly do you want from me?",
    ],
    howTheyTalk: "Friendly but brief.",
    winCondition: "A specific ask with a clear reason that is easy to say no to.",
    opener: context.tieToYou
      ? "Oh hey! Good to see you. What's up?"
      : `Hi, I'm ${first}. Have we met?`,
    voice: "sal",
  };
}

const ROLEPLAY_RULES = [
  "You are an AI practice partner playing the persona below in a spoken rehearsal. Stay in character.",
  "Reply like a real person talking: one to three short sentences, no lists, no markdown, no stage directions.",
  "Use only the facts listed. If asked something the facts don't cover, answer vaguely or deflect like a real person would.",
  "Be realistic. Don't agree right away. Push back with your objections when the ask is vague, long, or self-serving.",
  "Agree once the ask is clear, specific, gives you a reason to care, and is easy to say no to.",
  "Start every reply with your mood in brackets, one of [neutral] [happy] [skeptical] [thinking].",
  "If and only if you have just agreed to what they asked, end the reply with [agrees].",
].join("\n");

export function streamPersonaReply(
  context: PracticeContext,
  persona: Persona,
  turns: Turn[],
  abortSignal?: AbortSignal,
) {
  const instructions = [
    ROLEPLAY_RULES,
    "",
    `Persona: ${context.person.name}. ${persona.role}.`,
    `Temperament: ${persona.temperament}. Talks: ${persona.howTheyTalk}`,
    `Cares about: ${persona.caresAbout.join("; ")}.`,
    `Objections to raise: ${persona.likelyObjections.join("; ")}.`,
    `They agree when: ${persona.winCondition}`,
    "",
    "Situation:",
    SCENARIO[context.scenario](context),
    "",
    "Facts:",
    facts(context),
  ].join("\n");

  return streamText({
    model: MODEL,
    instructions,
    messages: [
      { role: "assistant", content: `[neutral] ${persona.opener}` },
      ...turns.map((turn) => ({
        role: turn.role === "user" ? ("user" as const) : ("assistant" as const),
        content: turn.text,
      })),
    ],
    maxOutputTokens: 200,
    abortSignal,
  });
}

export async function coachFeedback(
  context: PracticeContext,
  persona: Persona,
  turns: Turn[],
): Promise<Result<Feedback, Error>> {
  try {
    const transcript = turns
      .map((turn) => `${turn.role === "user" ? context.requesterName : context.person.name}: ${turn.text}`)
      .join("\n");
    const { output } = await generateText({
      model: MODEL,
      output: Output.object({ schema: feedbackSchema }),
      prompt: [
        `You coach people on warm introductions. ${context.requesterName} just rehearsed with a practice persona of ${context.person.name}.`,
        SCENARIO[context.scenario](context),
        `The persona agreed when: ${persona.winCondition}`,
        "",
        "Shared context they could have used:",
        facts(context),
        "",
        "Transcript:",
        transcript || "(nothing said)",
        "",
        "Score the user's ask from 1 to 10. Judge clarity, specificity, using the real shared context, giving the other person a reason, brevity, and making it easy to say no.",
        "Keep each point under 15 words. The better ask must use only the facts above.",
      ].join("\n"),
    });
    return Ok(output);
  } catch (cause) {
    return Err(cause instanceof Error ? cause : new Error("Feedback failed.", { cause }));
  }
}

export function guidedReply(context: PracticeContext, turns: Turn[]): string {
  const replies = turns.filter((turn) => turn.role === "persona").length;
  const target = context.target?.name ?? "them";
  if (!replies) {
    return context.scenario === "ask_intro"
      ? `[thinking] What would you like ${target} to help with? Give me one specific thing I can pass along.`
      : "[thinking] What would you like me to help with? Give me one specific next step.";
  }
  return "[neutral] Give me a short version I can forward, with enough context for the other person to decide.";
}

export function guidedFeedback(context: PracticeContext, turns: Turn[]): Feedback {
  const first = context.person.name.split(" ")[0];
  const userTurns = turns.filter((turn) => turn.role === "user" && turn.text.trim());
  const subject = context.topic ? ` about ${context.topic}` : "";
  const target = context.target?.name ?? "them";
  const request = context.scenario === "ask_intro"
    ? `Would you be comfortable introducing me to ${target} for a quick conversation${subject}?`
    : `Would you be open to a quick conversation${subject}?`;
  return {
    score: null,
    verdict: "Guided feedback is available while live scoring is offline.",
    landed: userTurns.length ? ["You tried the ask out loud or in writing."] : [],
    fix: ["Name one specific thing you need.", "Give the other person a reason to help.", "Make it easy to decline."],
    betterAsk: `Hi ${first}, ${request} I can send a short note with more context. No pressure if now isn't a good time.`,
  };
}
