import { MAX_BREADCRUMBS, MAX_CRUMB_MESSAGE_LENGTH, MAX_CRUMB_TYPE_LENGTH } from "./constants.js";
import type { Breadcrumb } from "./types.js";

export class BreadcrumbBuffer {
  private crumbs: Breadcrumb[] = [];

  constructor(private readonly limit = MAX_BREADCRUMBS) {}

  add(type: string, message?: string, data?: Record<string, unknown>, now = new Date()): void {
    this.crumbs.push({
      type: type.slice(0, MAX_CRUMB_TYPE_LENGTH) || "custom",
      timestamp: now.toISOString(),
      ...(message ? { message: message.slice(0, MAX_CRUMB_MESSAGE_LENGTH) } : {}),
      ...(data && Object.keys(data).length > 0 ? { data } : {}),
    });
    if (this.crumbs.length > this.limit) this.crumbs.splice(0, this.crumbs.length - this.limit);
  }

  snapshot(): Breadcrumb[] {
    return this.crumbs.map((crumb) => ({ ...crumb }));
  }
}
