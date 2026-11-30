import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TraceInsights } from './trace-insights';

const base = { durationMs: 1000, criticalPath: [], findings: [] };
const contributions = { databaseMs: 300, dependencyMs: 400, applicationMs: 300, databaseShare: 0.3, dependencyShare: 0.4 };

describe('TraceInsights', () => {
  it('shows where the time went even when there is nothing to fix', () => {
    const html = renderToStaticMarkup(<TraceInsights insights={{ ...base, contributions }} onSelectSpan={() => undefined} />);

    expect(html).toContain('Database 30%');
    expect(html).toContain('Other services 40%');
    expect(html).toContain('Your code 30%');
  });

  it('says when parent spans are missing', () => {
    const html = renderToStaticMarkup(<TraceInsights insights={{ ...base, rootCount: 2, contributions }} onSelectSpan={() => undefined} />);

    expect(html).toContain('2 separate parts');
  });

  it('renders nothing when there are no findings and no time data', () => {
    expect(renderToStaticMarkup(<TraceInsights insights={base} onSelectSpan={() => undefined} />)).toBe('');
    expect(renderToStaticMarkup(<TraceInsights onSelectSpan={() => undefined} />)).toBe('');
  });
});
