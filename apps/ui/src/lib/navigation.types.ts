import type { LucideIcon } from 'lucide-react';

export type MemberRole = 'owner' | 'admin' | 'member';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
  orgLevel?: boolean;
  minRole?: Exclude<MemberRole, 'member'>;
  needsTelemetry?: boolean;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export type NavItemState = 'ready' | 'setup';

export interface ServiceTelemetry {
  telemetry: 'active' | 'stale' | 'none' | null;
}
