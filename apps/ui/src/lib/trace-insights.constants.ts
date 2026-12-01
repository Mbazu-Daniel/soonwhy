export const INSIGHT_SEVERITY_CLASS = {
  critical: 'border-red-500 text-red-600',
  warning: 'border-amber-500 text-amber-600',
  info: 'border-blue-500 text-blue-600',
} as const;

export const CONTRIBUTION_LABELS = {
  databaseMs: 'Database',
  dependencyMs: 'Other services',
  applicationMs: 'Your code',
} as const;

export const CONTRIBUTION_BAR_CLASS = {
  databaseMs: 'bg-violet-500',
  dependencyMs: 'bg-amber-500',
  applicationMs: 'bg-sky-500',
} as const;
