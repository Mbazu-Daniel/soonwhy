import { ForbiddenException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { recordAuditEvent } from "../../../../../common/audit-logs";
import { ProjectsController } from "./projects.controller";

vi.mock("../../../../../common/audit-logs", () => ({ recordAuditEvent: vi.fn().mockResolvedValue({}) }));

function build() {
  const service = {
    createProject: vi.fn().mockResolvedValue({ id: "p1" }),
    updateProject: vi.fn().mockResolvedValue({ id: "p1" }),
    deleteProject: vi.fn().mockResolvedValue(undefined),
    updateProjectSettings: vi.fn().mockResolvedValue({}),
    getProjectsForOrg: vi.fn().mockResolvedValue([]),
    getProjectById: vi.fn().mockResolvedValue({ id: "p1" }),
    getProjectSettings: vi.fn().mockResolvedValue({}),
  };
  return { service, controller: new ProjectsController(service as never) };
}

const as = (userRole: string) => ({ orgId: "org-1", userRole });

describe("ProjectsController", () => {
  it.each(["owner", "admin", "member,admin", "owner, member"])("lets the role %j create, update and delete projects", async (role) => {
    const { controller, service } = build();
    await controller.createProject(as(role), { name: "API", slug: "api" } as never);
    await controller.updateProject(as(role), "p1", { name: "New" } as never);
    await controller.deleteProject(as(role), "user-1", "p1");
    expect(service.createProject).toHaveBeenCalledWith("org-1", { name: "API", slug: "api" });
    expect(service.updateProject).toHaveBeenCalledWith("p1", "org-1", { name: "New" });
    expect(service.deleteProject).toHaveBeenCalledWith("p1", "org-1", "user-1");
  });

  it.each(["member", "viewer", "", "administrator", "superadmin"])("rejects the role %j when it creates, updates or deletes a project", async (role) => {
    const { controller, service } = build();
    await expect(controller.createProject(as(role), { name: "API", slug: "api" } as never)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.updateProject(as(role), "p1", {} as never)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.deleteProject(as(role), "user-1", "p1")).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.createProject).not.toHaveBeenCalled();
    expect(service.updateProject).not.toHaveBeenCalled();
    expect(service.deleteProject).not.toHaveBeenCalled();
  });

  it("audits the deletion and the erasure request, and only when a project was deleted", async () => {
    vi.mocked(recordAuditEvent).mockClear();
    const { controller, service } = build();

    service.deleteProject.mockResolvedValueOnce(true);
    await controller.deleteProject(as("owner"), "user-1", "p1");
    const actions = vi.mocked(recordAuditEvent).mock.calls.map(([event]) => event.action);

    expect(actions).toEqual(["project.delete", "telemetry.erasure.requested"]);
    expect(vi.mocked(recordAuditEvent).mock.calls[0]![0]).toMatchObject({ userId: "user-1", organizationId: "org-1", metadata: { projectId: "p1" } });

    vi.mocked(recordAuditEvent).mockClear();
    service.deleteProject.mockResolvedValueOnce(false);
    await controller.deleteProject(as("owner"), "user-1", "p1");
    expect(recordAuditEvent).not.toHaveBeenCalled();
  });

  it("rejects a request with no role at all", async () => {
    const { controller } = build();
    await expect(controller.deleteProject({ orgId: "org-1" } as never, "user-1", "p1")).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("lets a member read projects and their settings, always inside the organization", async () => {
    const { controller, service } = build();
    await controller.getProjectsForOrg(as("member"));
    await controller.getProjectById(as("member"), "p1");
    await controller.getProjectSettings(as("member"), "p1");
    expect(service.getProjectsForOrg).toHaveBeenCalledWith("org-1");
    expect(service.getProjectById).toHaveBeenCalledWith("p1", "org-1");
    expect(service.getProjectSettings).toHaveBeenCalledWith("p1", "org-1");
  });

  it("lets a member change project settings", async () => {
    const { controller, service } = build();
    await controller.updateProjectSettings(as("member"), "p1", { retentionDays: 7 } as never);
    expect(service.updateProjectSettings).toHaveBeenCalledWith("p1", "org-1", { retentionDays: 7 });
  });
});
