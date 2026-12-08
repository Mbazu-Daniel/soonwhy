import { ForbiddenException, Injectable, NestMiddleware, NotFoundException } from "@nestjs/common";
import { Response, NextFunction } from "express";
import { and, eq, sql } from "drizzle-orm";
import { auth } from "../config/better-auth.config";
import { db } from "../db";
import { members } from "../db/schema/auth";
import { organizations } from "../db/schema/organizations";
import { projects } from "../db/schema/projects";
import { dashboardOrigins } from "../cors";
import { sessionCredential } from "./session-credential";
import { organizationIdFromUrl, projectIdFromUrl } from "./organization-path";
import type { TenantRequest } from "./tenant-context.middleware.types";

@Injectable()
export class TenantContextMiddleware implements NestMiddleware {
  async use(req: TenantRequest, _res: Response, next: NextFunction) {
    const credential = sessionCredential(req, dashboardOrigins());

    if (!credential) {
      next();
      return;
    }

    const session = await auth.api.getSession({ headers: credential.headers });

    if (!session?.user) {
      next();
      return;
    }

    req.user = session.user;
    const sessionToken = session.session?.token;
    if (credential.viaCookie && sessionToken && !req.headers.authorization) req.headers.authorization = `Bearer ${sessionToken}`;

    const orgId = organizationIdFromUrl(req.originalUrl || req.url);
    if (orgId) {
      const headerOrg = headerValue(req.headers["x-org-id"]);
      if (headerOrg && headerOrg !== orgId) {
        throw new ForbiddenException(
          "X-Org-Id does not match the organization in the path",
        );
      }

      const [member] = await db
        .select({ role: members.role, deletedAt: organizations.deletedAt })
        .from(members)
        .innerJoin(
          organizations,
          eq(organizations.id, members.organizationId),
        )
        .where(
          and(
            eq(members.userId, session.user.id),
            eq(members.organizationId, orgId),
          ),
        )
        .limit(1);

      if (!member) {
        throw new ForbiddenException("Not a member of this organization");
      }

      if (member.deletedAt) {
        throw new ForbiddenException("Organization not found");
      }

      const projectId = projectIdFromUrl(req.originalUrl || req.url);
      if (projectId) {
        const [project] = await db
          .select({ id: projects.id })
          .from(projects)
          .where(and(eq(projects.id, projectId), eq(projects.organizationId, orgId)))
          .limit(1);
        if (!project) throw new NotFoundException("Project not found");
      }

      await db.execute(sql`SELECT set_config('app.org_id', ${orgId}, true)`);

      req.orgId = orgId;
      req.userRole = member.role;
    }

    next();
  }
}

function headerValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}
