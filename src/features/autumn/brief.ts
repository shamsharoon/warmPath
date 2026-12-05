import type { AutumnSchema, AutumnStartInput } from "./types";

// Builds the Autumn brief for connector discovery. Each signal is its own
// column so citations stay tight (one source URL per cell). Per-hop columns
// use `r2c_` (requester-to-connector) and `c2t_` (connector-to-target).
//
// Autumn stores list types as plain text, so we ask for one fact per column
// and let a separate row cover a second project/thread/etc.

export type ConnectorBriefInput = {
  requester: { profileUrl: string; name?: string };
  target: { profileUrl: string; name?: string } | null;
  // Natural-language goal used when there is no named target.
  goal?: string | null;
  targetCount?: number;
};

const SIGNAL_COLUMNS = [
  {
    key: "project_collaboration",
    type: "str" as const,
    description:
      "A specific co-authored repository, paper, hackathon project, commit history, or shipped product. Include repo or project name and role or contribution counts if visible.",
  },
  {
    key: "work_overlap",
    type: "str" as const,
    description:
      "Shared employer with role and date range when both people were there. Call out team or org overlap if cited.",
  },
  {
    key: "education_overlap",
    type: "str" as const,
    description:
      "Same school, program, lab, cohort, student club, or fellowship. Include year or cohort when visible.",
  },
  {
    key: "social_signal",
    type: "str" as const,
    description:
      "Public social interactions each has made toward the other on X/Twitter, Mastodon, Bluesky, LinkedIn, Threads, or similar. Include replies, reposts, quote tweets, and visible likes. Cite the specific post URL.",
  },
  {
    key: "public_discourse",
    type: "str" as const,
    description:
      "Public threads where both engaged: Hacker News comments, Reddit threads, GitHub issues or PR reviews, Discord or Slack community transcripts if indexed, Lobsters, Stack Overflow. Cite the thread URL.",
  },
  {
    key: "event_colocation",
    type: "str" as const,
    description:
      "Same conference, meetup, hackathon, podcast, panel, or workshop. Include event name and date. Panel co-appearances and co-interviews count.",
  },
  {
    key: "public_recognition",
    type: "str" as const,
    description:
      "One person has publicly thanked, cited, endorsed, or recommended the other. Include the specific post, acknowledgment, testimonial, or recommendation URL.",
  },
];

function hopColumns(prefix: "r2c" | "c2t"): AutumnSchema {
  const schema: AutumnSchema = {};
  for (const sig of SIGNAL_COLUMNS) {
    schema[`${prefix}_${sig.key}`] = {
      type: sig.type,
      description: sig.description,
    };
  }
  return schema;
}

function hopColumnOrder(prefix: "r2c" | "c2t"): string[] {
  return SIGNAL_COLUMNS.map((s) => `${prefix}_${s.key}`);
}

const CORE_SCHEMA: AutumnSchema = {
  connector_name: {
    type: "str",
    description: "Full name of the connector you identified.",
  },
  connector_profile_url: {
    type: "url",
    description:
      "Primary public profile URL for the connector (GitHub, LinkedIn, personal site).",
  },
  target_profile_url: {
    type: "url",
    description: "Public profile URL for the named target, when applicable.",
  },
  route_type: {
    type: "str",
    description:
      "'direct' when the requester themselves is the connector, else 'via_connector'.",
  },
  relationship_date: {
    type: "str",
    description:
      "Most recent dated interaction or collaboration across all evidence for this row (YYYY-MM or YYYY-MM-DD).",
  },
};

const CORE_ORDER = [
  "connector_name",
  "connector_profile_url",
  "target_profile_url",
  "route_type",
  "relationship_date",
];

export function buildConnectorBrief(
  input: ConnectorBriefInput,
): AutumnStartInput {
  const schema: AutumnSchema = {
    ...CORE_SCHEMA,
    ...hopColumns("r2c"),
    ...hopColumns("c2t"),
  };

  const schemaOrder = [
    ...CORE_ORDER,
    ...hopColumnOrder("r2c"),
    ...hopColumnOrder("c2t"),
  ];

  return {
    prompt: buildPrompt(input),
    schema,
    schemaOrder,
    targetCount: input.targetCount ?? 10,
  };
}

function buildPrompt(input: ConnectorBriefInput): string {
  const { requester, target, goal } = input;
  const lines: string[] = [];

  lines.push(
    "Find up to the requested number of distinct people who could introduce the requester to the target or goal. Include a direct-route row only when the requester is already connected to the target themselves.",
  );
  lines.push("");
  lines.push(`Requester: ${requester.name ?? requester.profileUrl}`);
  lines.push(`Requester profile: ${requester.profileUrl}`);
  if (target) {
    lines.push(`Target: ${target.name ?? target.profileUrl}`);
    lines.push(`Target profile: ${target.profileUrl}`);
  }
  if (goal) {
    lines.push(`Goal context: ${goal}`);
  }
  lines.push("");
  lines.push(
    "For every connector row, research both hops in depth and fill every evidence column you can with cited public sources:",
  );
  lines.push("- `r2c_*` columns: evidence between the requester and this connector.");
  lines.push("- `c2t_*` columns: evidence between this connector and the target.");
  lines.push("");
  lines.push(
    "Check LinkedIn first for every person: /in/ profile pages, work history, endorsements, posts, article shares, visible likes and comments. Only after you have exhausted what LinkedIn says, pull from other public surfaces: X/Twitter and Bluesky (replies, reposts, quote tweets, visible likes), GitHub (co-contributed repos, PR reviews, issue threads), personal sites and blogs, conference and meetup pages, podcast transcripts, YouTube appearances, Hacker News and Reddit threads, Devpost and Hackathon project pages, academic papers and co-author lists, Stack Overflow, press releases, podcast guest lists, and public endorsements or testimonials.",
  );
  lines.push("");
  lines.push(
    "Leave a cell empty when no credible public evidence of that kind exists. Do not infer. Every cell you populate must carry a source URL that directly supports the claim.",
  );
  lines.push("");
  lines.push(
    "Prefer breadth of distinct connectors. Do not rank them. Do not deduplicate by shared project unless two rows describe the same connector.",
  );

  return lines.join("\n");
}
