"use server";

import { createHash } from "node:crypto";
import { z } from "zod";
import { getMe } from "@/features/auth/me";
import { displayNameFor } from "@/features/auth/profile";
import { getUserBrandDeals, saveUserBrandDeals } from "@/features/auth/user-brand-deals";
import { BRAND_DEAL_COLUMNS, BRAND_DEAL_COLUMN_NAMES, NAMED_POSTS_PER_BRAND, brandDealsFromRawRows, buildNamedBrandPrompt, hasBrandDetails, upgradeSavedDeals, type BrandDeal } from "@/features/autumn/brand-deals-brief";
import { brandKey, lookupBrandDeals, saveBrandResearch } from "@/features/autumn/brand-research";
import { getAutumnClient } from "@/features/autumn/client";
import { createTaskGrant, readTaskGrant } from "@/features/autumn/task-grant";
import { addYouTubeDetails } from "@/features/autumn/youtube-videos";
import { saveBrandPeople } from "@/features/research/save-brand-people";
import { serverEnv } from "@/lib/server-env";
import type { BrandDealsOutput } from "./brand-deals";

const purpose = "brand-search";
const namesSchema = z.array(z.string().trim().min(1).max(80)).min(1).max(3);

function requestKey(names: string[]) {
  return createHash("sha256").update(JSON.stringify(names.map(brandKey))).digest("hex");
}

async function saveForUser(userId: string, brands: BrandDeal[], taskId: string, notFound: string[]) {
  const saved = await getUserBrandDeals(userId);
  const current = saved.ok && saved.val ? upgradeSavedDeals(saved.val) : null;
  const snapshot = { ...current, niche: current?.niche ?? null, autumnTaskId: taskId, brands: current?.brands ?? [] };
  const updated = brands.length ? await saveUserBrandDeals(userId, snapshot, brands) : null;
  const unmodified = snapshot.brands.filter((old) => !brands.some((fresh) => brandKey(fresh.brand ?? "") === brandKey(old.brand ?? "")));
  return {
    niche: snapshot.niche,
    brands: updated?.ok ? updated.val.brands : [...brands, ...unmodified],
    notFound,
    fromSaved: taskId === "shared",
  } satisfies BrandDealsOutput;
}

type Start = { state: "failed"; error: string } | { state: "done"; output: BrandDealsOutput } | { state: "working"; token: string; names: string[] };

export async function startBrandSearch(input: string[]): Promise<Start> {
  const parsed = namesSchema.safeParse(input);
  if (!parsed.success) return { state: "failed", error: "Enter one to three brand names, separated by commas." };
  const me = await getMe();
  if (!me?.requesterUrl) return { state: "failed", error: "Add a public profile to look up brands." };
  const names = [...new Map(parsed.data.map((name) => [brandKey(name), name])).values()];
  const shared = await lookupBrandDeals(names);
  if (shared.err) return { state: "failed", error: shared.val.message };
  const hasSaved = (name: string) => {
    const deal = shared.val.get(brandKey(name));
    return deal && hasBrandDetails(deal);
  };
  const missing = names.filter((name) => !hasSaved(name));
  if (!missing.length) {
    return { state: "done", output: await saveForUser(me.userId, [...shared.val.values()], "shared", []) };
  }
  const key = serverEnv.AUTUMN_API_KEY;
  const client = getAutumnClient();
  if (!key || client.err) return { state: "failed", error: "Public brand research is unavailable right now." };
  const started = await client.val.startTask({
    prompt: buildNamedBrandPrompt({ creator: { name: displayNameFor(me.email, me.profile), profileUrl: me.requesterUrl }, brands: missing }),
    schema: BRAND_DEAL_COLUMNS,
    schemaOrder: BRAND_DEAL_COLUMN_NAMES,
    targetCount: missing.length * NAMED_POSTS_PER_BRAND,
  });
  if (started.err) return { state: "failed", error: started.val.message };
  return {
    state: "working",
    names,
    token: createTaskGrant({ taskId: started.val.taskId, userId: me.userId, inputHash: requestKey(names) }, key, purpose),
  };
}

async function authorize(token: string) {
  const key = serverEnv.AUTUMN_API_KEY;
  const grant = key ? readTaskGrant(token, key, purpose) : null;
  if (!grant) return null;
  const me = await getMe();
  const client = getAutumnClient();
  return me?.userId === grant.userId && !client.err ? { grant, autumn: client.val, requesterUrl: me.requesterUrl } : null;
}

export async function checkBrandSearch(token: string, names: string[]) {
  const query = namesSchema.safeParse(names);
  const job = await authorize(token);
  if (!query.success || !job || job.grant.inputHash !== requestKey(query.data)) return { state: "failed", error: "This brand search expired." } as const;
  const { autumn, grant } = job;
  const status = await autumn.getState(grant.taskId);
  if (status.err) return { state: "retry", error: status.val.message } as const;
  if (status.val.state === "needs_input") {
    await autumn.stopTask(grant.taskId);
    return { state: "failed", error: "Try a more specific brand name." } as const;
  }
  if (!status.val.done) return { state: "working" } as const;
  if (status.val.state !== "completed") return { state: "failed", error: "Brand research ended before it could finish." } as const;
  const rows = await autumn.getRows(grant.taskId, null);
  if (rows.err) return { state: "retry", error: rows.val.message } as const;
  const deals = await addYouTubeDetails(brandDealsFromRawRows(rows.val.rows.map((row) => row.raw)).brands.filter(hasBrandDetails));
  const shared = await lookupBrandDeals(query.data);
  const researched = [];
  const found = [];
  const notFound: string[] = [];
  for (const name of query.data) {
    const key = brandKey(name);
    const deal = deals.find((entry) => entry.brand && brandKey(entry.brand) === key);
    const cached = shared.ok ? shared.val.get(key) : undefined;
    if (deal) {
      researched.push({ name, deal });
      found.push(deal);
    } else if (cached && hasBrandDetails(cached)) found.push(cached);
    else notFound.push(name);
  }
  const [, , output] = await Promise.all([
    saveBrandResearch(researched, grant.taskId),
    saveBrandPeople(researched.map(({ deal }) => deal), job.requesterUrl),
    saveForUser(grant.userId, found, grant.taskId, notFound),
  ]);
  return { state: "done", output } as const;
}

export async function stopBrandSearch(token: string) {
  const job = await authorize(token);
  if (!job) return { error: "This brand search expired." };
  const stopped = await job.autumn.stopTask(job.grant.taskId);
  return stopped.err ? { error: stopped.val.message } : {};
}
