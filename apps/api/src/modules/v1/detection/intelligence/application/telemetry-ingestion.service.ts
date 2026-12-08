import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from "@nestjs/common";
import { connect, NatsConnection } from "nats";
import { requiredEnvInProduction } from "@soonwhy/shared";

@Injectable()
export class TelemetryIngestionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TelemetryIngestionService.name);
  private connection: NatsConnection | null = null;

  constructor() {}

  async onModuleInit(): Promise<void> {
    const servers = requiredEnvInProduction("NATS_URL", "nats://localhost:4222");
    try {
      this.connection = await connect({ servers, reconnect: true });
      this.logger.log(`Connected to NATS at ${servers}`);

      const sub = this.connection.subscribe("telemetry.>", {
        queue: "intelligence-processor",
      });

      (async () => {
        for await (const msg of sub) {
          try {
            const data = JSON.parse(msg.data.toString());
            await this.processTelemetry(data);
          } catch (error) {
            this.logger.error(`Failed to process telemetry message: ${error}`);
          }
        }
      })();

      this.logger.log('Telemetry ingestion service initialized');
    } catch (error) {
      this.logger.error(`Failed to initialize NATS connection: ${error}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.connection) {
      await this.connection.close();
      this.logger.log('NATS connection closed');
    }
  }

  private async processTelemetry(data: unknown): Promise<void> {
    // Keep this hook intentionally cheap. Telemetry payloads can be large and
    // eager JSON serialization here doubled the work for every NATS message
    // even when debug logging was disabled.
    void data;
  }
}
