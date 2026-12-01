import { z } from "zod";

export const HTTP_PROTOCOLS = new Set(["http:", "https:"]);

export const httpUrl = z
  .string()
  .trim()
  .url()
  .refine((value) => {
    try {
      return HTTP_PROTOCOLS.has(new URL(value).protocol);
    } catch {
      return false;
    }
  }, "URL must start with http:// or https://");
