import type { MemberRole, NavGroup, NavItem, NavItemState, ServiceTelemetry } from './navigation.types';

const ROLE_RANK: Record<MemberRole, number> = { member: 0, admin: 1, owner: 2 };

function rankOf(role: string | undefined): number {
  return role && role in ROLE_RANK ? ROLE_RANK[role as MemberRole] : -1;
}

export function canSeeItem(item: NavItem, role: string | undefined): boolean {
  if (!item.minRole) return true;
  return rankOf(role) >= ROLE_RANK[item.minRole];
}

export function visibleGroups(groups: NavGroup[], role: string | undefined): NavGroup[] {
  return groups
    .map((group) => ({ ...group, items: group.items.filter((item) => canSeeItem(item, role)) }))
    .filter((group) => group.items.length > 0);
}

export function itemState(item: NavItem, hasTelemetry: boolean | null): NavItemState {
  return item.needsTelemetry && hasTelemetry === false ? 'setup' : 'ready';
}

export function telemetryPresence(services: ServiceTelemetry[] | undefined): boolean | null {
  if (!services) return null;
  if (services.some((service) => service.telemetry === 'active' || service.telemetry === 'stale')) return true;
  return services.some((service) => service.telemetry === null) ? null : false;
}
