import { joinCompositeKey } from "../../../../../common/composite-key";

import { aggregateAnomalyData } from './root-cause.anomaly';
import type {
  RootCauseCandidate,
} from './root-cause.types';

interface Finding {
  id: string;
  type: string;
  serviceName: string;
  operationName?: string;
  traceId?: string;
  timestamp: string;
  severity?: 'warning' | 'critical';
  observedValue?: number;
  baselineValue?: number;
  threshold?: number;
  data?: Record<string, unknown>;
}

interface DependencyInfo {
  upstream: string[];
  downstream: string[];
}

export class CandidateGenerator {
  generateFromFindings(unordered: Finding[]): RootCauseCandidate[] {
    const findings = [...unordered].sort((a, b) => a.id.localeCompare(b.id));
    const serviceFindings = this.groupByService(findings);

    const serviceCandidates = Object.entries(serviceFindings).map(([serviceName, findings]) =>
      this.generateServiceCandidate(serviceName, findings),
    );

    const operationCandidates = this.generateOperationCandidates(findings);

    return [...serviceCandidates, ...operationCandidates];
  }

  private groupByService(findings: Finding[]): Record<string, Finding[]> {
    const grouped: Record<string, Finding[]> = {};
    for (const finding of findings) {
      if (!grouped[finding.serviceName]) {
        grouped[finding.serviceName] = [];
      }
      grouped[finding.serviceName]!.push(finding);
    }
    return grouped;
  }

  private generateServiceCandidate(serviceName: string, findings: Finding[]): RootCauseCandidate {
    const traceIds = [...new Set(findings.map((f) => f.traceId).filter(Boolean))].sort();
    const timeWindow = this.calculateTimeWindow(findings);

    const anomalyData = aggregateAnomalyData(findings);

    return {
      id: joinCompositeKey(["candidate", "service", serviceName]),
      serviceName,
      candidateType: 'service',
      findingIds: findings.map((f) => f.id),
      traceIds,
      dependencies: {
        upstream: [],
        downstream: [],
      },
      timeWindow,
      anomalyData,
    };
  }

  private generateOperationCandidates(findings: Finding[]): RootCauseCandidate[] {
    const candidates: RootCauseCandidate[] = [];

    for (const finding of findings) {
      if (finding.operationName) {
        candidates.push({
          id: joinCompositeKey(["candidate", "operation", finding.serviceName, finding.operationName, finding.id]),
          serviceName: finding.serviceName,
          operationName: finding.operationName,
          candidateType: 'operation',
          findingIds: [finding.id],
          traceIds: finding.traceId ? [finding.traceId] : [],
          dependencies: {
            upstream: [],
            downstream: [],
          },
          timeWindow: {
            start: finding.timestamp,
            end: finding.timestamp,
          },
          anomalyData: aggregateAnomalyData([finding]),
        });
      }
    }

    return candidates;
  }

  private calculateTimeWindow(findings: Finding[]): { start: string; end: string } {
    const timestamps = findings.map((f) => new Date(f.timestamp).getTime()).filter(Number.isFinite);
    if (timestamps.length === 0) return { start: findings[0]!.timestamp, end: findings[0]!.timestamp };
    const start = new Date(timestamps.reduce((a, b) => Math.min(a, b))).toISOString();
    const end = new Date(timestamps.reduce((a, b) => Math.max(a, b))).toISOString();
    return { start, end };
  }

  enrichWithDependencies(
    candidates: RootCauseCandidate[],
    dependencyMap: Map<string, DependencyInfo>,
  ): RootCauseCandidate[] {
    return candidates.map((candidate) => {
      const deps = dependencyMap.get(candidate.serviceName) || {
        upstream: [],
        downstream: [],
      };
      return {
        ...candidate,
        dependencies: deps,
      };
    });
  }
}
