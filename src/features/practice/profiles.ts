// PROTOTYPE ONLY (mii-spike): public background for people in the mock
// network, so practice personas know their own jobs and school. Facts come
// from live Autumn probes (fixtures/probe-roles-batch.live.json and
// fixtures/probe-education.live.json on main), each sourced from their public
// LinkedIn or GitHub. The real version reads person_roles / education from
// Supabase. Drop before merging to main.
export const PUBLIC_BACKGROUND: Record<string, string[]> = {
  ali: [
    "Software Engineer Intern at Scotiabank (May to Aug 2025), then Software Engineer at Scotiabank (Nov 2025 to Jan 2026), back at Scotiabank as a Software Engineer Intern from Sep 2026.",
    "Software Engineer at SportsForce Baseball (until Aug 2026).",
    "Studying a BSc in Computer Science at Ontario Tech University (2022 to 2027).",
    "Works on the otu-webring project on GitHub with other Ontario Tech students.",
  ],
};
