import { defineTool } from "eve/tools";
import { z } from "zod";
import type { PathResult, Person, Search } from "@/features/paths/graph";
import { usesMockData } from "../lib/data-mode";
import { signedInUser } from "../lib/me";

// PROTOTYPE: searches the mock fixture graph. Vincent's graph tool replaces
// the body; the web UI reads `search` from the output to draw the routes.
// Names that always mean a company, never a person. Stan, the creator
// platform, hosts the hackathon this app is built for.
const KNOWN_COMPANIES: Record<string, { name: string; domain: string; aliases: string[] }> = {
  stan: { name: "Stan", domain: "stan.store", aliases: ["Stan Store", "stan.store"] },
  "stan store": { name: "Stan", domain: "stan.store", aliases: ["Stan Store", "stan.store"] },
};

export default defineTool({
  description:
    "Search the saved relationship graph for warm routes. Pass `target` for a named person, `company` for routes to anyone who works or worked at a company, or `goal` to find people who fit a goal. Returns ranked routes with evidence for every hop, leads that still need verifying, and notes.",
  inputSchema: z.object({
    target: z.string().optional().describe("Name of the person to reach."),
    company: z
      .string()
      .optional()
      .describe("Name of a company or organization to reach, as the user said it, e.g. `RBC`. Use instead of target."),
    companyDomain: z
      .string()
      .optional()
      .describe("With company: its main website domain, e.g. `rbc.com`. Shown as its logo. Always pass it when you know it."),
    companyThroughOthers: z
      .boolean()
      .default(false)
      .describe("With company: also find routes through other people when the user already works or worked there. Only when the user asks for that."),
    companyAliases: z
      .array(z.string())
      .default([])
      .describe("With company: other names it goes by, e.g. `Royal Bank of Canada`. Leave out divisions; they match anyway."),
    goal: z
      .enum(["vector_database_teammate", "running_creator"])
      .optional()
      .describe("Use instead of target when the user describes who they need."),
    topic: z
      .string()
      .optional()
      .describe("What the user wants to talk about, in a few words."),
    network: z
      .enum(["personal", "brand"])
      .default("personal")
      .describe("`brand` for a brand looking for creators."),
    exclude: z
      .array(z.string())
      .default([])
      .describe("First names of connectors the user does not want to ask."),
  }),
  async execute({ target, company, companyDomain, companyAliases, companyThroughOthers, goal, topic, network, exclude }, ctx) {
    // The header's "Mock data" toggle: answer from the mock fixture only.
    // Live routes start from the signed-in user.
    let findPaths: (search: Search) => PathResult | Promise<PathResult>;
    let findPerson: (query: string) => Person | null | Promise<Person | null>;
    if (usesMockData(ctx)) {
      ({ findPaths, findPerson } = await import("@/features/paths/graph-mock"));
    } else {
      const me = signedInUser(ctx);
      if (!me) {
        throw new Error(
          "The user hasn't added their GitHub or LinkedIn yet. Ask them to open their profile (top right) and add one.",
        );
      }
      const live = await import("@/features/paths/graph-live");
      findPaths = (search) => live.findPaths(search, me.profileUrl);
      findPerson = (query) => live.findPerson(query, me.profileUrl);
    }

    if (company && usesMockData(ctx)) {
      throw new Error(
        "Company search works on live data only. Say so and suggest turning off Mock data in the header.",
      );
    }

    let targetId: string | undefined;
    // No saved person by that name: it may be a company ("Boardy"), so try
    // it as one before sending the agent to research a person.
    let asCompany: string | undefined;
    const notFound = `No one named "${target}" in the saved graph, and no one in it has worked at a company by that name. If "${target}" is a company, product or brand, say so: do not research it as a person. If it is a person outside the user's network, call get_warm_lead with them as the target to research a route.`;
    const known = target && !company ? KNOWN_COMPANIES[target.trim().toLowerCase()] : undefined;
    if (known) {
      company = known.name;
      companyDomain ??= known.domain;
      companyAliases = [...new Set([...companyAliases, ...known.aliases])];
    }
    if (target && !company) {
      const found = await findPerson(target);
      if (found) {
        targetId = found.id;
      } else if (usesMockData(ctx)) {
        throw new Error(notFound);
      } else {
        asCompany = target;
      }
    }
    const companyName = company ?? asCompany;
    if (!targetId && !goal && !companyName) {
      throw new Error("Pass a target, a company or a goal.");
    }

    const excluded: string[] = [];
    for (const name of exclude) {
      const found = await findPerson(name);
      if (found) {
        excluded.push(found.id);
      }
    }

    const result = await findPaths({
      networkId: network,
      targetId,
      goal,
      topic,
      excluded,
      company: companyName
        ? {
            name: companyName,
            domain: companyDomain ?? null,
            aliases: companyAliases,
            throughOthers: companyThroughOthers,
          }
        : undefined,
    });
    if (asCompany && result.routes.length === 0) {
      throw new Error(notFound);
    }
    // The UI has the people lookup already; keep the model's copy small.
    const { contacts: _contacts, ...rest } = result;
    // Every route starts with the user. Say so in words, or the model reads
    // the user's own name as the first person to ask.
    const YOU = "you (the user)";
    const nameOf = (id: string) => (id === result.owner.id ? YOU : (result.people[id]?.name ?? id));
    const routeSummary = [...result.routes, ...result.leads].map((route) => {
      const path = route.people.map(nameOf).join(" → ");
      const lead = route.status === "lead" ? " This is a lead: verify the link first." : "";
      if (route.people.length === 2) {
        const target = nameOf(route.people[1]);
        return `${path}: direct. The user already knows ${target} and can ask them themself. No intro needed.${lead}`;
      }
      return `${path}: the user asks ${nameOf(route.people[1])} first.${lead}`;
    });
    return {
      ...rest,
      owner: { ...rest.owner, name: YOU },
      people: { ...rest.people, [result.owner.id]: { ...result.owner, name: YOU } },
      routeSummary,
    };
  },
});
