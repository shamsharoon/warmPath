import { ArrowRight, ArrowUpRight, CodeXml } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Avatar } from "./avatar";

const publicLink = z.url({ protocol: /^https?$/ });
const matchSchema = z.object({
  name: z.string().nullable(),
  profileUrl: publicLink,
  currentRole: z.string().nullable(),
  fitEvidence: z.string().trim().min(1),
  fitSource: publicLink,
});

export const skillMatchesSchema = z.object({
  goal: z.string(),
  candidates: z.array(z.unknown()).transform((candidates) =>
    candidates.flatMap((candidate) => {
      const match = matchSchema.safeParse(candidate);
      return match.success ? [match.data] : [];
    }),
  ),
});

type SkillMatchesOutput = z.output<typeof skillMatchesSchema>;
export type SkillMatch = z.output<typeof matchSchema>;

export function SkillMatches({ output, onOpenRoute }: {
  output: SkillMatchesOutput;
  onOpenRoute: (candidate: SkillMatch) => void;
}) {
  return (
    <div className="min-h-0 overflow-y-auto px-4 pt-5 pb-36 sm:px-8">
      <div className="mx-auto max-w-4xl">
        <p className="mb-5 max-w-2xl text-sm leading-relaxed text-muted-foreground">{output.goal}</p>
        {output.candidates.length ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {output.candidates.map((candidate) => {
              const name = candidate.name?.trim() || new URL(candidate.profileUrl).pathname.split("/").filter(Boolean).at(-1) || "Public profile";
              return (
                <li key={candidate.profileUrl} className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
                  <div className="flex items-center gap-3">
                    <Avatar id={candidate.profileUrl} name={name} profileUrl={candidate.profileUrl} size={44} />
                    <div className="min-w-0">
                      <h2 className="break-words font-semibold">{name}</h2>
                      {candidate.currentRole ? <p className="text-sm text-muted-foreground">{candidate.currentRole}</p> : null}
                    </div>
                  </div>
                  <p className="flex-1 text-sm leading-relaxed text-foreground/85">{candidate.fitEvidence}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                    <a href={candidate.fitSource} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-brand hover:underline">
                      Evidence <ArrowUpRight className="size-3.5" aria-hidden />
                    </a>
                    <Button variant="outline" onClick={() => onOpenRoute(candidate)}>
                      Check introduction <ArrowRight aria-hidden />
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">Availability unknown</p>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="rounded-2xl border border-dashed bg-card p-6 text-sm text-muted-foreground">
            <CodeXml className="mb-3 size-5 text-brand" aria-hidden />
            Public research returned no matches with a source. Try a broader skill or name a specific project.
          </div>
        )}
      </div>
    </div>
  );
}
