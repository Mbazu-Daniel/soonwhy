import { likelyCauses, ruleLabel } from '~/lib/findings';
import type { DetectionFinding } from '~/lib/findings.types';

const CONFIDENCE_LABEL = { high: 'Strong link', medium: 'Probable link', low: 'Possible link' } as const;

export function LikelyCauses({ finding }: { finding: DetectionFinding }) {
  const causes = likelyCauses(finding);
  if (causes.length === 0) return null;

  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold">Likely upstream cause</h2>
      <ul className="space-y-2">
        {causes.map((cause) => (
          <li key={cause.findingId} className="rounded-xl border border-border bg-muted p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">{cause.title}</span>
              <span className="text-xs text-muted-foreground">{CONFIDENCE_LABEL[cause.confidence]}</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {ruleLabel(cause.type)} on {cause.service}. {cause.reason}.
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
