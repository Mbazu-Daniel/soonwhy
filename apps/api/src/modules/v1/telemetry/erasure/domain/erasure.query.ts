import { quickwitOrgQuery, quickwitTenantQuery } from "../../../../../common/quickwit/query";

export function erasureQuery(orgId: string, projectId: string | null | undefined): string {
  return projectId ? quickwitTenantQuery(orgId, projectId) : quickwitOrgQuery(orgId);
}
