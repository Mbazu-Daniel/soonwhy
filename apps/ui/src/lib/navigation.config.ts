import { AlertTriangle, BarChart3, Bell, BrainCircuit, Database, GitBranch, HeartPulse, KeyRound, Layers, LayoutDashboard, ScrollText, Send, Server, Settings, Siren, Sparkles, Webhook } from 'lucide-react';
import type { NavGroup } from './navigation.types';

export const navGroups: NavGroup[] = [
  { label: 'Workspace', items: [
    { to: 'overview', label: 'Overview', icon: LayoutDashboard, exact: true },
  ] },
  { label: 'Observability', items: [
    { to: 'services', label: 'Services', icon: Server },
    { to: 'errors', label: 'Errors', icon: AlertTriangle },
    { to: 'logs', label: 'Logs', icon: ScrollText },
    { to: 'traces', label: 'Traces', icon: GitBranch },
    { to: 'metrics', label: 'Metrics', icon: BarChart3 },
  ] },
  { label: 'Operations', items: [
    { to: 'queues', label: 'Queues', icon: Layers, needsTelemetry: true },
    { to: 'webhooks', label: 'Webhooks', icon: Webhook, needsTelemetry: true },
    { to: 'database', label: 'Database', icon: Database, needsTelemetry: true },
  ] },
  { label: 'Reliability', items: [
    { to: 'intelligence/findings', label: 'Findings', icon: BrainCircuit },
    { to: 'incidents', label: 'Incidents', icon: Siren },
    { to: 'alerts', label: 'Alerts', icon: Bell },
    { to: 'synthetic-probes', label: 'Uptime', icon: HeartPulse },
  ] },
  { label: 'Configuration', items: [
    { to: 'notifications', label: 'Notifications', icon: Send },
    { to: 'api-keys', label: 'API Keys', icon: KeyRound, minRole: 'admin' },
  ] },
  { label: 'Organization', items: [
    { to: 'ai', label: 'AI Providers', icon: Sparkles, orgLevel: true, minRole: 'admin' },
    { to: 'settings', label: 'Settings', icon: Settings, orgLevel: true, minRole: 'admin' },
  ] },
];
