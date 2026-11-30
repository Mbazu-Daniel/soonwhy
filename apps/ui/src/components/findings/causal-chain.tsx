import { useQuery } from '@tanstack/react-query';
import { api } from '~/lib/api';
import { LikelyCauses } from '~/components/findings/likely-causes';
import { CHAIN_CONFIDENCE_LABEL, hasChain, hopOffsetLabel, type CausalChain } from '~/lib/causal-chain';
import { likelyCauses, ruleLabel } from '~/lib/findings';
import type { DetectionFinding } from '~/lib/findings.types';

export function CausalChainSection({ projectId, finding }: { projectId: string; finding: DetectionFinding }) {
  const linked = likelyCauses(finding).length > 0;
  const { data } = useQuery({
    queryKey: ['finding-causal-chain', projectId, finding.id],
    queryFn: () => api.get<CausalChain>(`/projects/${projectId}/findings/${finding.id}/causal-chain`),
    enabled: linked,
  });

  if (!hasChain(data)) return <LikelyCauses finding={finding} />;

  const root = data.hops[0]!;
  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">How this started</h2>
        {data.confidence && <span className="text-xs text-muted-foreground">Weakest link: {CHAIN_CONFIDENCE_LABEL[data.confidence].toLowerCase()}</span>}
      </div>
      <ol className="space-y-0">
        {data.hops.map((hop, index) => (
          <li key={hop.findingId} className="relative pl-6">
            <span className="absolute left-1 top-3 h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
            {index < data.hops.length - 1 && <span className="absolute left-[7px] top-5 h-full w-px bg-border" aria-hidden="true" />}
            <div className="rounded-xl border border-border bg-muted p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{hop.title}</span>
                <span className="text-xs text-muted-foreground">{hopOffsetLabel(hop, root)}</span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{ruleLabel(hop.type)} on {hop.serviceName}</p>
            </div>
            {hop.leadsTo && (
              <p className="py-2 text-xs text-muted-foreground">
                {CHAIN_CONFIDENCE_LABEL[hop.leadsTo.confidence]}: {hop.leadsTo.reason}
              </p>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
