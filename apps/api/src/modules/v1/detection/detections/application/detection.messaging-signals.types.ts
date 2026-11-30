import type { MessagingSpan } from "../domain/detection-search.types";

export type MessagingSpanWindow = {
  current: MessagingSpan[];
  baseline: MessagingSpan[];
};
