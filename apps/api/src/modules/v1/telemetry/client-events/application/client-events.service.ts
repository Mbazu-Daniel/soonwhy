import { Injectable, Logger } from "@nestjs/common";
import { QuickwitService, QUICKWIT_INDEXES } from "@soonwhy/shared";
import { ClientEventInput } from "../domain/dto";
import { toLogDocument } from "../domain/client-event-document";
import { sanitizeClientEvent } from "../domain/client-event-privacy";

@Injectable()
export class ClientEventsService {
  private readonly logger = new Logger(ClientEventsService.name);

  constructor(private readonly quickwit: QuickwitService) {}

  async ingestEvents(
    orgId: string,
    projectId: string,
    events: ClientEventInput[],
  ): Promise<void> {
    const now = new Date().toISOString();

    const documents = events.map(sanitizeClientEvent).map((event) => toLogDocument(orgId, projectId, event, now));

    try {
      await this.quickwit.ingest(QUICKWIT_INDEXES.logs, documents);
    } catch (error) {
      this.logger.error(
        `Failed to ingest ${documents.length} client events`,
        error instanceof Error ? error.message : String(error),
      );
      throw error;
    }
  }
}
