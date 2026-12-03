import { BadRequestException, Body, Controller, Get, Post, Query, Req, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { CurrentOrg, OrgContext } from "../../../../../common/decorators/current-org.decorator";
import { TenantGuard } from "../../../../../common/middleware/tenant-context.guard";
import type { TenantRequest } from "../../../../../common/middleware/tenant-context.middleware.types";
import { QueueCommandsService } from "../application/queue-commands.service";
import { DEFAULT_COMMAND_LIST_LIMIT, QUEUE_COMMAND_ACTIONS } from "../domain/queue-commands.constants";

const requestSchema = z.object({
  projectId: z.string().min(1),
  queue: z.string().min(1).max(200),
  jobId: z.string().min(1).max(200),
  action: z.enum(QUEUE_COMMAND_ACTIONS),
});

const listSchema = z.object({
  projectId: z.string().min(1),
  limit: z.coerce.number().int().min(1).max(100).default(DEFAULT_COMMAND_LIST_LIMIT),
});

@UseGuards(TenantGuard)
@Controller("queues/commands")
export class QueueCommandsController {
  constructor(private readonly service: QueueCommandsService) {}

  @Post()
  async request(@CurrentOrg() org: OrgContext, @Req() req: TenantRequest, @Body() body: unknown) {
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const { projectId, ...command } = parsed.data;
    return this.service.request({ orgId: org.orgId, projectId }, command, req.user!.id);
  }

  @Get()
  async list(@CurrentOrg() org: OrgContext, @Query() query: Record<string, unknown>) {
    const parsed = listSchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.service.list({ orgId: org.orgId, projectId: parsed.data.projectId }, parsed.data.limit);
  }
}
