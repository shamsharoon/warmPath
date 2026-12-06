// Checks "how well do you know them" corrections against the real saved
// graph. Read only, except check 10, which saves, reads back and deletes
// one correction on the dev@warmpath.test login. Run:
//   pnpm check:corrections [your profile URL]
// Defaults to Shams's GitHub. Exits 1 if any check fails.

import {
  applyTieCorrections,
  loadTieCorrections,
  saveTieCorrection,
  type TieCorrection,
} from "@/features/graph/corrections";
import { findConnection } from "@/features/graph/find-connection";
import { loadGraphFromSupabase } from "@/features/graph/load-supabase";
import type { Graph, PersonId, RankedPath } from "@/features/graph/types";
import { findPaths } from "@/features/paths/graph-live";
import { createAdminClient } from "@/lib/supabase/admin";

const me = (process.argv[2] ?? "https://github.com/shamsharoon").toLowerCase();
let failures = 0;

function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `\n      ${detail}` : ""}`);
  if (!ok) failures += 1;
}

function nameOf(graph: Graph, id: PersonId): string {
  return graph.people[id]?.name ?? id.split("/").pop() ?? id;
}

function describe(graph: Graph, path: RankedPath | null): string {
  if (!path) return "no recommended route";
  return path.people.map((id) => (id === me ? "You" : nameOf(graph, id))).join(" → ");
}

function withCorrections(base: Graph, corrections: TieCorrection[]): Graph {
  const graph = structuredClone(base);
  applyTieCorrections(graph, corrections);
  return graph;
}

async function recommend(graph: Graph, target: PersonId) {
  return findConnection({ graph, targetId: target, query: null });
}

function myContacts(graph: Graph): PersonId[] {
  const out: PersonId[] = [];
  for (const edge of graph.edges) {
    if (edge.strength < 2 || edge.isLead) continue;
    if (edge.a === me) out.push(edge.b);
    if (edge.b === me) out.push(edge.a);
  }
  return out;
}

// Someone two steps away with routes through at least two different people
// you know, so a correction has somewhere to move the recommendation.
async function pickTarget(graph: Graph): Promise<PersonId | null> {
  const contacts = new Set(myContacts(graph));
  const firstHops = new Map<PersonId, Set<PersonId>>();
  for (const edge of graph.edges) {
    if (edge.strength < 2 || edge.isLead) continue;
    for (const [from, to] of [[edge.a, edge.b], [edge.b, edge.a]]) {
      if (!contacts.has(from) || to === me || contacts.has(to)) continue;
      const set = firstHops.get(to) ?? new Set();
      set.add(from);
      firstHops.set(to, set);
    }
  }
  let best: PersonId | null = null;
  let bestCount = 1;
  for (const [person, via] of firstHops) {
    if (via.size > bestCount) {
      best = person;
      bestCount = via.size;
    }
  }
  return best;
}

async function main() {
  let started = performance.now();
  const base = await loadGraphFromSupabase(me);
  console.log(
    `Loaded ${Object.keys(base.people).length} people, ${base.edges.length} ties in ${Math.round(performance.now() - started)}ms\n`,
  );
  if (!base.people[me]) {
    console.log(`${me} is not in the graph. Pass your profile URL.`);
    process.exit(1);
  }

  const target = await pickTarget(base);
  if (!target) {
    console.log("No one two steps away with two ways in. Nothing to check.");
    process.exit(1);
  }
  console.log(`Target: ${nameOf(base, target)} (${target})\n`);

  // 1. No corrections: research alone picks a route.
  const before = await recommend(base, target);
  const firstAsk = before.default?.people[1] ?? null;
  check("Research alone recommends a route", Boolean(firstAsk), describe(base, before.default));
  if (!firstAsk) process.exit(1);

  // 2. "Barely" on the person Path wanted you to ask moves the
  // recommendation to someone else.
  const barelyFirst = withCorrections(base, [{ personUrl: firstAsk, closeness: "barely" }]);
  const after = await recommend(barelyFirst, target);
  check(
    `"Barely" on ${nameOf(base, firstAsk)} moves the recommendation off them`,
    Boolean(after.default) && after.default!.people[1] !== firstAsk,
    `${describe(base, before.default)}  ⇒  ${describe(base, after.default)}`,
  );
  check(
    "No route recommends asking someone you barely know",
    [after.default, ...after.alternatives].every((path) => !path || path.people[1] !== firstAsk),
    after.alternatives.map((path) => describe(base, path)).join(" | ") || "no alternatives",
  );

  // 3. The base graph is untouched: corrections never leak between users.
  const again = await recommend(base, target);
  check(
    "Correcting one copy leaves the saved graph unchanged",
    describe(base, again.default) === describe(base, before.default),
    describe(base, again.default),
  );

  // 4. "Barely" on everyone who can get you there: no recommended route,
  // instead of quietly recommending a weak one.
  const everyone: TieCorrection[] = [];
  for (const contact of myContacts(base)) everyone.push({ personUrl: contact, closeness: "barely" });
  const none = await recommend(withCorrections(base, everyone), target);
  check(
    `"Barely" on all ${everyone.length} people you know leaves no recommendation`,
    none.default === null,
    describe(base, none.default),
  );

  // 5. "Well" on the target, whom research never tied to you, makes a
  // direct route: you don't need an intro to someone you know.
  const closeToTarget = await recommend(withCorrections(base, [{ personUrl: target, closeness: "close" }]), target);
  check(
    `"Well" on ${nameOf(base, target)} recommends reaching out directly`,
    closeToTarget.default?.people.length === 2,
    describe(base, closeToTarget.default),
  );

  // 6. "Well" on a weaker connector lifts them back above the others once
  // the first choice is marked "barely".
  const secondAsk = after.default?.people[1] ?? null;
  if (secondAsk) {
    const lifted = await recommend(
      withCorrections(base, [
        { personUrl: firstAsk, closeness: "barely" },
        { personUrl: secondAsk, closeness: "close" },
      ]),
      target,
    );
    check(
      `"Well" on ${nameOf(base, secondAsk)} keeps them as the one to ask`,
      lifted.default?.people[1] === secondAsk,
      describe(base, lifted.default),
    );
  }

  // 7. A correction saved against an old profile link (merged into
  // someone's main one) still applies to them.
  const aliasEntry = Object.entries(base.aliases ?? {}).find(([, kept]) => kept === firstAsk);
  if (aliasEntry) {
    const viaAlias = await recommend(withCorrections(base, [{ personUrl: aliasEntry[0], closeness: "barely" }]), target);
    check(
      "A correction on a merged profile link applies to the person",
      viaAlias.default?.people[1] !== firstAsk,
      `${aliasEntry[0]} → ${describe(base, viaAlias.default)}`,
    );
  } else {
    console.log(`SKIP  ${nameOf(base, firstAsk)} has no merged profile links`);
  }

  // 8. A correction about yourself or someone not in the graph is ignored.
  const ignored = await recommend(
    withCorrections(base, [
      { personUrl: me, closeness: "barely" },
      { personUrl: "https://github.com/not-a-real-person-xyz", closeness: "close" },
    ]),
    target,
  );
  check(
    "Corrections about yourself or unknown people change nothing",
    describe(base, ignored.default) === describe(base, before.default),
    describe(base, ignored.default),
  );

  // 9. Speed of the full page load the app does (graph, photos, jobs).
  const times: number[] = [];
  for (let run = 0; run < 3; run += 1) {
    started = performance.now();
    await findPaths({ networkId: "personal", excluded: [], targetId: target.split("/").pop() }, me);
    times.push(Math.round(performance.now() - started));
  }
  check("Route search loads in under a second", Math.min(...times) < 1000, `${times.join("ms, ")}ms`);

  await checkSaving();

  console.log(`\n${failures === 0 ? "All checks passed." : `${failures} check(s) failed.`}`);
  process.exit(failures === 0 ? 0 : 1);
}

// 10. Saving, reading back, changing and clearing a correction in the
// database, on the dev login with a made-up profile URL so no real user's
// routes change. Skipped until the tie_corrections migration is applied.
async function checkSaving() {
  const supabase = createAdminClient().unwrap();
  const probe = await supabase.from("tie_corrections").select("user_id").limit(1);
  if (probe.error) {
    console.log(`SKIP  Saving corrections: table not there yet (${probe.error.message}). Run pnpm db:push.`);
    return;
  }
  const { data } = await supabase.auth.admin.listUsers();
  const dev = data.users.find((user) => user.email === "dev@warmpath.test");
  if (!dev) {
    console.log("SKIP  Saving corrections: no dev@warmpath.test login");
    return;
  }
  const ownerUrl = "https://github.com/warm-path-check-owner";
  const personUrl = "https://github.com/warm-path-check-person";
  const steps: string[] = [];
  const save = async (closeness: "close" | "barely" | null) => {
    const saved = await saveTieCorrection({ userId: dev.id, ownerUrl, personUrl, closeness });
    if (saved.err) throw saved.val;
    const read = await loadTieCorrections(supabase, ownerUrl);
    steps.push(`${closeness ?? "cleared"} → ${read.map((row) => row.closeness).join(",") || "none"}`);
    return read;
  };
  try {
    const first = await save("close");
    const changed = await save("barely");
    const cleared = await save(null);
    check(
      "Saving, changing and clearing a correction round-trips through the database",
      first.length === 1 &&
        first[0].closeness === "close" &&
        changed.length === 1 &&
        changed[0].closeness === "barely" &&
        cleared.length === 0,
      steps.join(" | "),
    );
  } finally {
    await supabase.from("tie_corrections").delete().eq("owner_url", ownerUrl);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
