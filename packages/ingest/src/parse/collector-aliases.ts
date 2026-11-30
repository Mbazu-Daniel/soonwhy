import { COLLECTOR_ATTRIBUTE_ALIASES, COLLECTOR_INSTANCE_ATTRIBUTES, COLLECTOR_METRIC_ALIASES, DEFAULT_REDIS_INSTANCE, MONGODB_METRIC_PREFIX, MYSQL_METRIC_PREFIX, POSTGRES_METRIC_PREFIX, REDIS_METRIC_PREFIX, RESOURCE_ADDRESS_KEY, RESOURCE_PORT_KEY } from "./collector-aliases.constants";

function resourceInstance(resource: Record<string, unknown>): string | undefined {
  const address = resource[RESOURCE_ADDRESS_KEY];
  if (typeof address !== "string" || !address) return undefined;
  const port = resource[RESOURCE_PORT_KEY];
  return port === undefined || port === "" ? address : `${address}:${String(port)}`;
}

export function canonicalMetric(
  name: string,
  attributes: Record<string, string>,
  resource: Record<string, unknown> = {},
): { name: string; attributes: Record<string, string> } {
  const alias = COLLECTOR_METRIC_ALIASES[name] ?? COLLECTOR_ATTRIBUTE_ALIASES.find((entry) => entry.metric === name && attributes[entry.attribute] === entry.value);
  const isRedis = name.startsWith(REDIS_METRIC_PREFIX);
  const isCollectorDatabase = name.startsWith(POSTGRES_METRIC_PREFIX) || name.startsWith(MYSQL_METRIC_PREFIX) || name.startsWith(MONGODB_METRIC_PREFIX);
  if (!alias && !isRedis && !isCollectorDatabase) return { name, attributes };
  const next = { ...attributes };
  if (!next.instance) {
    const source = COLLECTOR_INSTANCE_ATTRIBUTES.find((key) => next[key]);
    const found = source ? next[source] : resourceInstance(resource) ?? (isRedis ? DEFAULT_REDIS_INSTANCE : undefined);
    if (found) next.instance = found;
  }
  if (alias?.state && !next.state) next.state = alias.state;
  return { name: alias?.name ?? name, attributes: next };
}
