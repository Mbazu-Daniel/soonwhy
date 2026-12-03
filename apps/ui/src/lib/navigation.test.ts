import { describe, expect, it } from 'vitest';
import { navGroups } from './navigation.config';
import { canSeeItem, itemState, visibleGroups, telemetryPresence } from './navigation';

const labels = (role: string | undefined) => visibleGroups(navGroups, role).flatMap((group) => group.items.map((item) => item.label));
const find = (label: string) => navGroups.flatMap((group) => group.items).find((item) => item.label === label)!;

describe('navigation', () => {
  it('hides admin items from members and while the role is unknown', () => {
    expect(labels('member')).not.toContain('API Keys');
    expect(labels(undefined)).not.toContain('Settings');
    expect(labels('member')).toContain('Queues');
  });

  it('shows admin items to admins and owners', () => {
    expect(labels('admin')).toEqual(expect.arrayContaining(['API Keys', 'AI Providers', 'Settings']));
    expect(labels('owner')).toEqual(expect.arrayContaining(['API Keys', 'AI Providers', 'Settings']));
  });

  it('drops a group when none of its items are visible', () => {
    const groups = visibleGroups([{ label: 'Admin only', items: [find('Settings')] }], 'member');
    expect(groups).toEqual([]);
  });

  it('treats an unrecognised role as having no privileges', () => {
    expect(canSeeItem(find('API Keys'), 'guest')).toBe(false);
  });

  it('marks telemetry-backed items as set up only when no telemetry is flowing', () => {
    expect(itemState(find('Queues'), false)).toBe('setup');
    expect(itemState(find('Queues'), true)).toBe('ready');
    expect(itemState(find('Queues'), null)).toBe('ready');
    expect(itemState(find('Logs'), false)).toBe('ready');
  });

  it('keeps protocol-specific dashboards out of primary navigation', () => {
    const operations = navGroups.find((group) => group.label === 'Operations');

    expect(operations?.items.map((item) => item.label)).not.toContain('WebSockets');
  });
});

describe('telemetryPresence', () => {
  it('counts a service that reported recently but is quiet now', () => {
    expect(telemetryPresence([{ telemetry: 'stale' }])).toBe(true);
    expect(telemetryPresence([{ telemetry: 'none' }, { telemetry: 'active' }])).toBe(true);
  });

  it('says no only when it knows nothing has reported', () => {
    expect(telemetryPresence([])).toBe(false);
    expect(telemetryPresence([{ telemetry: 'none' }])).toBe(false);
  });

  it('stays unknown while loading or when the status could not be read', () => {
    expect(telemetryPresence(undefined)).toBeNull();
    expect(telemetryPresence([{ telemetry: null }])).toBeNull();
  });
});

describe('queues and redis', () => {
  it('appear as one entry', () => {
    const operations = navGroups.find((group) => group.label === 'Operations')!;

    expect(operations.items.map((item) => item.to)).toContain('queues');
    expect(operations.items.map((item) => item.to)).not.toContain('redis');
  });
});
