export interface EndpointIdentity {
  serviceName: string;
  method: string;
  url: string;
}

export const endpointKey = ({ serviceName, method, url }: EndpointIdentity): string => JSON.stringify([serviceName, method, url]);

export function parseEndpointKey(key: string): EndpointIdentity | undefined {
  try {
    const parsed: unknown = JSON.parse(key);
    if (!Array.isArray(parsed) || parsed.length !== 3 || !parsed.every((part) => typeof part === "string" && part !== "")) return undefined;
    const [serviceName, method, url] = parsed as [string, string, string];
    return { serviceName, method, url };
  } catch {
    return undefined;
  }
}
