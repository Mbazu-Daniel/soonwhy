import type { ERASURE_STATUS } from "./erasure.constants";

export type ErasureStatus = (typeof ERASURE_STATUS)[keyof typeof ERASURE_STATUS];

export type ErasureState = {
  status: string;
  attempts: number;
  submittedAt: Date | null;
};

export type ErasureStep =
  | { action: "submit" }
  | { action: "complete" }
  | { action: "wait"; nextAttemptAt: Date }
  | { action: "give_up"; reason: string };

export type ErasureOutcome = {
  status: ErasureStatus;
  attempts: number;
  nextAttemptAt: Date;
  lastError: string | null;
  failedForGood: boolean;
};
