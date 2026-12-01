export interface SessionRequest {
  method: string;
  headers: Record<string, string | string[] | undefined>;
}

export type SessionCredential =
  | { headers: { authorization: string }; viaCookie: false }
  | { headers: { cookie: string }; viaCookie: true };
