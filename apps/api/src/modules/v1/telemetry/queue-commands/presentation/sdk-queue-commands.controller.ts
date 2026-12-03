import { BadRequestException, Body, Controller, Headers, HttpCode, HttpStatus, Param, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ApiKeyAuthenticator } from "@soonwhy/shared";
import { z } from "zod";
import { requireApiKey } from "../../../../../common/auth/require-api-key";
import { INGEST_THROTTLE } from "../../../../../common/throttling/throttling.constants";
import { QueueCommandsService } from "../application/queue-commands.service";

const reportSchema = z.object({ ok: z.boolean(), message: z.string().optional() });

@Controller("sdk/queue-commands")
export class SdkQueueCommandsController {
  constructor(
    private readonly service: QueueCommandsService,
    private readonly apiKeys: ApiKeyAuthenticator,
  ) {}

  @Post("claim")
  @HttpCode(HttpStatus.OK)
  @Throttle(INGEST_THROTTLE)
  async claim(@Headers("authorization") authorization?: string) {
    const key = await requireApiKey(this.apiKeys, authorization);
    return this.service.claim({ orgId: key.organizationId, projectId: key.projectId });
  }

  @Post(":id/result")
  @HttpCode(HttpStatus.OK)
  @Throttle(INGEST_THROTTLE)
  async report(@Param("id") id: string, @Body() body: unknown, @Headers("authorization") authorization?: string) {
    const key = await requireApiKey(this.apiKeys, authorization);
    const parsed = reportSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.service.report({ orgId: key.organizationId, projectId: key.projectId }, id, parsed.data);
  }
}
