import { Injectable } from "@nestjs/common";
import { ThrottlerGuard, type ThrottlerRequest } from "@nestjs/throttler";
import { ADDRESS_CEILING_MULTIPLIER } from "./throttling.constants";
import { resolveAddressCeilingTracker, resolveThrottleTracker } from "./throttling.tracker";
import type { ThrottleRequest } from "./throttling.types";

@Injectable()
export class ApiThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(request: ThrottleRequest): Promise<string> {
    return resolveThrottleTracker(request);
  }

  protected async handleRequest(request: ThrottlerRequest): Promise<boolean> {
    if (!(await super.handleRequest(request))) return false;
    return super.handleRequest({
      ...request,
      limit: request.limit * ADDRESS_CEILING_MULTIPLIER,
      throttler: { ...request.throttler, setHeaders: false },
      getTracker: async (req) => resolveAddressCeilingTracker(req as ThrottleRequest),
    });
  }
}
