import { Injectable, NotFoundException } from "@nestjs/common";
import { MAX_WINDOW_MINUTES, MIN_WINDOW_MINUTES_TO_JUDGE_ABSENCE } from "../domain/deploy-impact.constants";
import { compareWindows } from "../domain/deploy-impact";
import { DeployImpactRepository } from "../infrastructure/deploy-impact.repository";

const MINUTE_MS = 60_000;

@Injectable()
export class DeployImpactService {
  constructor(private readonly repository: DeployImpactRepository) {}

  async impact(scope: { orgId: string; projectId: string }, deploymentId: string, windowMinutes: number, now = new Date()) {
    const deployment = await this.repository.findDeployment(deploymentId, scope.orgId, scope.projectId);
    if (!deployment?.deployedAt) throw new NotFoundException("Deployment not found");

    const window = Math.min(Math.max(Math.floor(windowMinutes), 1), MAX_WINDOW_MINUTES);
    const deployedAt = deployment.deployedAt.getTime();
    const afterEnd = Math.min(deployedAt + window * MINUTE_MS, now.getTime());
    const afterMinutes = (afterEnd - deployedAt) / MINUTE_MS;
    const base = { ...scope, service: deployment.serviceName };

    const [before, after] = await Promise.all([
      this.repository.snapshot({
        ...base,
        from: new Date(deployedAt - window * MINUTE_MS).toISOString(),
        to: new Date(deployedAt).toISOString(),
        minutes: window,
      }),
      this.repository.snapshot({
        ...base,
        from: new Date(deployedAt).toISOString(),
        to: new Date(afterEnd).toISOString(),
        minutes: afterMinutes,
      }),
    ]);

    const report = compareWindows(before, after);
    const tooEarly = afterMinutes < MIN_WINDOW_MINUTES_TO_JUDGE_ABSENCE;
    return {
      deployment: {
        id: deployment.id,
        service: deployment.serviceName,
        version: deployment.version,
        commitSha: deployment.commitSha,
        deployedAt: deployment.deployedAt.toISOString(),
      },
      windowMinutes: window,
      afterMinutes,
      ...(tooEarly ? { ...report, verdict: "insufficient_data" as const } : report),
    };
  }
}
