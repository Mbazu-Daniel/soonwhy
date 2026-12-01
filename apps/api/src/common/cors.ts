import type { CorsOptions } from "@nestjs/common/interfaces/external/cors-options.interface";
import {
  DEV_ORIGINS,
  INTAKE_ALLOWED_HEADERS,
  INTAKE_PREFLIGHT_MAX_AGE_SECONDS,
  PUBLIC_INTAKE_PATHS,
} from "./cors.constants";

interface RequestLike {
  originalUrl?: string;
  url?: string;
}

function pathOf(request: RequestLike): string {
  const url = request.originalUrl ?? request.url ?? "";
  return url.split("?")[0]?.replace(/\/+$/, "") ?? "";
}

export function dashboardOrigins(): string[] {
  const configured = process.env.FRONTEND_URL;
  return configured ? [configured] : [...DEV_ORIGINS];
}

export function corsOptionsFor(request: RequestLike): CorsOptions {
  if (PUBLIC_INTAKE_PATHS.includes(pathOf(request))) {
    return {
      origin: true,
      credentials: false,
      methods: ["POST", "OPTIONS"],
      allowedHeaders: [...INTAKE_ALLOWED_HEADERS],
      maxAge: INTAKE_PREFLIGHT_MAX_AGE_SECONDS,
    };
  }
  return { origin: process.env.FRONTEND_URL || [...DEV_ORIGINS], credentials: true };
}

export function applyCors(
  request: RequestLike,
  callback: (error: Error | null, options: CorsOptions) => void,
): void {
  callback(null, corsOptionsFor(request));
}
