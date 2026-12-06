import type { BrandDeal } from "@/features/autumn/brand-deals-brief";
import { DB_UTILS } from "./db/dbUtils";

export async function saveBrandPeople(researched: BrandDeal[], creatorUrl: string | null) {
  const saveErrors: string[] = [];
  for (const deal of researched) {
    for (const post of deal.posts) {
      if (post.creator.profileUrl === null) {
        continue;
      }
      const savedCreatorPost = await DB_UTILS.savePersonInfo({
        profileUrl: post.creator.profileUrl,
        name: post.creator.name,
        info: {
          sponsored_post: {
            brand: deal.brand,
            url: post.url,
            title: post.title,
            platform: post.platform,
            date: post.date,
            disclosure: post.disclosure,
            audience: post.creator.audience,
          },
        },
      });
      if (savedCreatorPost.err) {
        saveErrors.push(savedCreatorPost.val.message);
      }
    }

    if (deal.contact.profileUrl === null) {
      continue;
    }
    const saved = await DB_UTILS.savePersonInfo({
      profileUrl: deal.contact.profileUrl,
      name: deal.contact.name,
      info: {
        brand_deal: contactInfo(deal, creatorUrl),
        ...linkedInFields(deal),
      },
    });
    if (saved.err) {
      saveErrors.push(saved.val.message);
    }
  }
  return saveErrors;
}

// Brand research already found the contact on LinkedIn, so fill what
// the avatar lookup (src/features/paths/linkedin-photos.ts) would ask
// Autumn for, and mark it done so it doesn't start a second task.
function linkedInFields(deal: BrandDeal): Record<string, unknown> {
  const url = deal.contact.profileUrl;
  if (url === null || !/linkedin\.com\/in\//i.test(url) || deal.contact.name === null) {
    return {};
  }
  const now = new Date().toISOString();
  const fields: Record<string, unknown> = {
    linkedin_url: url.toLowerCase(),
    linkedin_name: deal.contact.name,
    linkedin_lookup_at: now,
    linkedin_name_checked_at: now,
  };
  const photo = deal.contact.photoUrl;
  if (photo && /^https:\/\//.test(photo)) {
    fields.autumn_photo_url = photo;
  }
  return fields;
}

function contactInfo(deal: BrandDeal, creatorUrl: string | null) {
  return {
    brand: deal.brand,
    brandUrl: deal.brandUrl,
    role: deal.contact.role,
    creatorProgramUrl: deal.creatorProgramUrl,
    foundFor: creatorUrl,
  };
}
