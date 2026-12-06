// A company as a route target ("who can connect me with RBC?"). It sits on
// the stage like a person: its id is made up from the name, and its avatar
// is the company's logo, from its website domain.

export type CompanyQuery = {
  name: string;
  // The company's website, e.g. "rbc.com". Used for the logo.
  domain?: string | null;
  // Other names it goes by, e.g. "Royal Bank of Canada".
  aliases?: string[];
  // When you work or worked there yourself, routes through other people only
  // come back if this is set: by default the answer is that you already know.
  throughOthers?: boolean;
};

export function companyIdFor(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `company:${slug || "unknown"}`;
}

export function cleanDomain(domain: string | null | undefined): string | null {
  if (!domain) return null;
  const host = domain
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#]/)[0];
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null;
}

const FAVICONS = "https://www.google.com/s2/favicons";

// The site's favicon: the last resort for a logo (company-logo.ts).
export function logoUrlFor(domain: string | null | undefined): string | null {
  const host = cleanDomain(domain);
  return host ? `${FAVICONS}?domain=${host}&sz=256` : null;
}

// Where company logos come from: Wikipedia, Simple Icons, favicons.
const LOGO_SOURCES = [FAVICONS, "https://upload.wikimedia.org/", "https://cdn.simpleicons.org/"];

export function isLogoUrl(url: string): boolean {
  return LOGO_SOURCES.some((source) => url.startsWith(source));
}

// True when `text` names the company: the name or an alias as whole words,
// so "RBC" matches "RBC Borealis" but not "Herbcorp".
export function companyMatcher(company: CompanyQuery): (text: string | null | undefined) => boolean {
  const names = [company.name, ...(company.aliases ?? [])]
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);
  const patterns = names.map(
    (name) =>
      new RegExp(`(^|[^a-z0-9])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`, "i"),
  );
  return (text) => !!text && patterns.some((pattern) => pattern.test(text));
}
