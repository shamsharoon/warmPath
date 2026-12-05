// Plaza prototype (flag only): extra public background for practice
// personas, used when the live loader has no `about` for someone. Facts come
// from live Autumn probes (fixtures/probe-roles-batch.live.json,
// fixtures/probe-education.live.json), sourced from public LinkedIn/GitHub.
// Keyed by live person id.
export const PUBLIC_BACKGROUND: Record<string, string[]> = {
  shambo2: [
    "Software Engineer Intern at Scotiabank (May to Aug 2025), then Software Engineer at Scotiabank (Nov 2025 to Jan 2026), back at Scotiabank as a Software Engineer Intern from Sep 2026.",
    "Software Engineer at SportsForce Baseball (until Aug 2026).",
    "Studying a BSc in Computer Science at Ontario Tech University (2022 to 2027).",
    "Works on the otu-webring project on GitHub with other Ontario Tech students.",
  ],
};
