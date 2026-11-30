import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "../../../../../common/db";
import { findInvitationByPublicId } from "../../../../../common/db/find-invitation-by-public-id";
import { invitations, members, organizations, telemetryErasures } from "../../../../../common/db/schema";
import { erasureNotBefore } from "../../../telemetry/erasure/domain/erasure.rules";

@Injectable()
export class OrganizationsRepository {
  async getOrganizationById(id: string) {
    return db.query.organizations.findFirst({
      where: and(eq(organizations.id, id), isNull(organizations.deletedAt)),
    });
  }

  async getOrganizationBySlug(slug: string) {
    return db.query.organizations.findFirst({
      where: eq(organizations.slug, slug),
    });
  }

  async updateOrganization(
    id: string,
    data: { name?: string; slug?: string; logo?: string },
  ) {
    const [updated] = await db
      .update(organizations)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(organizations.id, id))
      .returning();
    return updated;
  }

  async deleteOrganization(id: string, requestedBy?: string) {
    return db.transaction(async (tx) => {
      const now = new Date();
      const [deleted] = await tx
        .update(organizations)
        .set({ deletedAt: now, updatedAt: now })
        .where(and(eq(organizations.id, id), isNull(organizations.deletedAt)))
        .returning();
      if (!deleted) return deleted;
      await tx
        .insert(telemetryErasures)
        .values({ id: randomUUID(), orgId: id, requestedBy: requestedBy ?? null, requestedAt: now, notBefore: erasureNotBefore(now), nextAttemptAt: now })
        .onConflictDoNothing();
      return deleted;
    });
  }

  async getActiveOrganizationIds(ids: string[]) {
    if (ids.length === 0) return [];
    const rows = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(
        and(inArray(organizations.id, ids), isNull(organizations.deletedAt)),
      );
    return rows.map((row) => row.id);
  }

  async getMemberByUserId(organizationId: string, userId: string) {
    return db.query.members.findFirst({
      where: and(
        eq(members.organizationId, organizationId),
        eq(members.userId, userId),
      ),
    });
  }

  async getInvitationByPublicId(publicId: string) {
    return findInvitationByPublicId(publicId);
  }

  async getInvitationPublicIdsByIds(ids: string[]) {
    if (ids.length === 0) return new Map<string, string>();
    const rows = await db
      .select({ id: invitations.id, publicId: invitations.publicId })
      .from(invitations)
      .where(inArray(invitations.id, ids));
    return new Map(
      rows.flatMap((row) => (row.publicId ? [[row.id, row.publicId] as const] : [])),
    );
  }

  async getMemberById(organizationId: string, memberId: string) {
    return db.query.members.findFirst({
      where: and(
        eq(members.organizationId, organizationId),
        eq(members.id, memberId),
      ),
    });
  }

  async updateMember(
    organizationId: string,
    memberId: string,
    data: { name?: string | null },
  ) {
    const [updated] = await db
      .update(members)
      .set(data)
      .where(and(eq(members.id, memberId), eq(members.organizationId, organizationId)))
      .returning();
    return updated;
  }
}
