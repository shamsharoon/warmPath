// Quick probe: mimic what graph-live.findPaths returns for Vincent, no target,
// so we can see whether jmckesey has ties in the computed map.
//
// Run: node --env-file=.env.local scripts/check-ties.mjs

import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } },
);

const SIGNAL_BASE = {
  project_collaboration: 3,
  work_overlap: 2,
  event_colocation: 2,
  public_recognition: 2,
  social_signal: 2,
  public_discourse: 2,
  education_overlap: 1,
  hackathon_teammates: 3,
  co_authors: 3,
  coworkers: 2,
  event_co_speakers: 2,
  public_interaction: 2,
  classmates: 1,
};

const idOf = (url) => {
  const s = url.lastIndexOf("/");
  return (s >= 0 ? url.slice(s + 1) : url).toLowerCase();
};

const { data: rels, error } = await supabase
  .from("relationships")
  .select("from_profile_url, to_profile_url, type, evidence, confirmed");
if (error) { console.error(error); process.exit(1); }

const pairs = new Map();
for (const r of rels) {
  const a = r.from_profile_url, b = r.to_profile_url;
  const [lo, hi] = a < b ? [a, b] : [b, a];
  const key = `${lo}|${hi}`;
  if (!pairs.has(key)) pairs.set(key, { a: lo, b: hi, rows: [] });
  pairs.get(key).rows.push(r);
}

const ties = {};
for (const { a, b, rows } of pairs.values()) {
  const confirmed = rows.some((r) => r.confirmed);
  const withEv = rows.filter((r) => r.evidence != null);
  const isLead = !confirmed && withEv.length === 0;
  let strength = 0;
  if (confirmed) strength = 3;
  else if (withEv.length) {
    const types = new Set();
    for (const r of withEv) {
      const base = r.type ? SIGNAL_BASE[r.type] : null;
      if (base && base > strength) strength = base;
      if (r.type) types.add(r.type);
    }
    if (types.size >= 3) strength = Math.min(3, strength + 1);
  }
  if (strength <= 0 && !isLead) continue;
  (ties[idOf(a)] ??= []).push({ to: idOf(b), strength });
  (ties[idOf(b)] ??= []).push({ to: idOf(a), strength });
}

console.log("vinceklw ties:", ties["vinceklw"]?.length ?? 0);
console.log("jmckesey ties:", ties["jmckesey"]?.length ?? 0);
console.log("  →", ties["jmckesey"]);
console.log("juliancruzet ties:", ties["juliancruzet"]?.length ?? 0);
console.log("  →", ties["juliancruzet"]);
