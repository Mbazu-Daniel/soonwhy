import { describe, expect, it } from 'vitest';
import { BreadcrumbList } from '~/components/errors/breadcrumb-list';
import { IssueStatusActions, IssueStatusBadge } from '~/components/errors/issue-status';
import { StackTraceView } from '~/components/errors/stack-trace-view';
import { TraceExceptionView } from '~/components/errors/trace-exception-view';
import { usersLabel, type Breadcrumb, type ErrorIssueState, type ResolvedFrame } from '~/lib/error-groups';
import { renderHtml } from '~/test-utils/render-html';

const STACK = [
  'TypeError: boom',
  '    at placeOrder (/app/src/orders.ts:42:7)',
  '    at Layer.handle (/app/node_modules/express/lib/router/layer.js:95:5)',
].join('\n');

function issue(status: ErrorIssueState['status']): ErrorIssueState {
  return { status } as ErrorIssueState;
}

describe('IssueStatusBadge', () => {
  it.each([
    ['unresolved', 'Unresolved'],
    ['regressed', 'Regressed'],
    ['resolved', 'Resolved'],
    ['ignored', 'Ignored'],
  ] as const)('shows the %s label', (status, label) => {
    expect(renderHtml(<IssueStatusBadge status={status} />)).toContain(label);
  });
});

describe('IssueStatusActions', () => {
  it('offers Resolve and Ignore on an open issue', () => {
    const html = renderHtml(<IssueStatusActions projectId="p1" fingerprint="f1" issue={issue('unresolved')} />);
    expect(html).toContain('Resolve');
    expect(html).toContain('Ignore');
    expect(html).not.toContain('Reopen');
  });

  it('offers Reopen on a resolved issue', () => {
    const html = renderHtml(<IssueStatusActions projectId="p1" fingerprint="f1" issue={issue('resolved')} />);
    expect(html).toContain('Reopen');
    expect(html).not.toContain('Ignore');
  });

  it('offers Reopen on an ignored issue', () => {
    const html = renderHtml(<IssueStatusActions projectId="p1" fingerprint="f1" issue={issue('ignored')} />);
    expect(html).toContain('Reopen');
  });

  it('shows no error message before anything is tried', () => {
    const html = renderHtml(<IssueStatusActions projectId="p1" fingerprint="f1" issue={issue('regressed')} />);
    expect(html).not.toContain('Could not update the status');
  });
});

describe('StackTraceView', () => {
  it('shows app frames and hides library frames by default', () => {
    const html = renderHtml(<StackTraceView stack={STACK} />);
    expect(html).toContain('placeOrder');
    expect(html).toContain('/app/src/orders.ts:42:7');
    expect(html).not.toContain('Layer.handle');
    expect(html).toContain('1 library and internal frame hidden');
    expect(html).toContain('Show all frames');
  });

  it('falls back to plain text when there are no frames', () => {
    const html = renderHtml(<StackTraceView stack="something went wrong" />);
    expect(html).toContain('<pre');
    expect(html).toContain('something went wrong');
  });

  it('escapes markup inside a stack', () => {
    const html = renderHtml(<StackTraceView stack="<img src=x onerror=alert(1)>" />);
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });
});

describe('TraceExceptionView', () => {
  const exception = { type: 'TimeoutError', message: 'upstream slow', stacktrace: STACK, spanName: 'GET /orders', spanId: 's1' };

  it('explains where the exception came from', () => {
    const html = renderHtml(<TraceExceptionView exception={exception} />);
    expect(html).toContain('carries no stack');
    expect(html).toContain('GET /orders');
    expect(html).toContain('TimeoutError: upstream slow');
    expect(html).toContain('placeOrder');
  });

  it('omits the stack and span name when missing', () => {
    const html = renderHtml(<TraceExceptionView exception={{ ...exception, stacktrace: '', spanName: '' }} />);
    expect(html).toContain('TimeoutError: upstream slow');
    expect(html).not.toContain('Show all frames');
    expect(html).not.toContain(' in <span');
  });
});

const BROWSER_STACK = [
  'TypeError: boom',
  '    at a (src/cart.ts:4:11)',
  '    at onClick (src/button.ts:9:3)',
].join('\n');

const FRAME = (source: string, line: number, column: number, text: string): ResolvedFrame => ({
  name: 'a',
  source,
  line,
  column,
  generatedUrl: 'https://cdn.example.com/assets/main.js',
  context: { line, before: ['function checkout() {', '  if (!cart) {'], text, after: ['  }', '}'] },
});

describe('StackTraceView with source maps', () => {
  const frames = [FRAME('src/cart.ts', 4, 11, '    throw new Error("empty");'), FRAME('src/button.ts', 9, 3, '  checkout();')];

  it('opens the code around the first app frame by default', () => {
    const html = renderHtml(<StackTraceView stack={BROWSER_STACK} sourceMaps={{ release: '1.4.0', frames }} />);
    expect(html).toContain('throw new Error(&quot;empty&quot;);');
    expect(html).toContain('function checkout() {');
    expect(html).toContain('Hide code');
    expect(html).toContain('Show code');
    expect(html).not.toContain('checkout();');
  });

  it('numbers the lines so the failing one is easy to find', () => {
    const html = renderHtml(<StackTraceView stack={BROWSER_STACK} sourceMaps={{ release: '1.4.0', frames }} />);
    expect(html).toMatch(/>2<\/span>.*function checkout/s);
    expect(html).toMatch(/>4<\/span>.*throw new Error/s);
  });

  it('shows no code controls when nothing was resolved', () => {
    const html = renderHtml(<StackTraceView stack={BROWSER_STACK} />);
    expect(html).not.toContain('Show code');
    expect(html).not.toContain('Hide code');
  });

  it('keeps working for a frame with no code in the map', () => {
    const html = renderHtml(<StackTraceView stack={BROWSER_STACK} sourceMaps={{ release: '1.4.0', frames: [{ ...frames[0]!, context: null }] }} />);
    expect(html).toContain('src/cart.ts:4:11');
    expect(html).not.toContain('Show code');
  });

  const MINIFIED = 'Error: x\n    at a (https://cdn.example.com/assets/main.js:1:39)';

  it('says how to upload maps when a browser stack stayed minified', () => {
    const html = renderHtml(<StackTraceView stack={MINIFIED} sourceMaps={{ release: '1.4.0', frames: [] }} />);
    expect(html).toContain('were not found');
    expect(html).toContain('soonwhy-sourcemaps upload --release 1.4.0');
  });

  it('says a release is missing when a minified browser error has none', () => {
    const html = renderHtml(<StackTraceView stack={MINIFIED} sourceMaps={{ release: '', frames: [] }} />);
    expect(html).toContain('has no release');
    expect(html).not.toContain('soonwhy-sourcemaps upload');
  });

  it('stays quiet for server stacks, which never had maps', () => {
    const html = renderHtml(<StackTraceView stack={STACK} sourceMaps={{ release: '1.4.0', frames: [] }} />);
    expect(html).not.toContain('were not found');
    expect(html).not.toContain('has no release');
  });
});

describe('usersLabel', () => {
  it('uses the singular for one person and groups digits for many', () => {
    expect(usersLabel(1)).toBe('1 user affected');
    expect(usersLabel(2)).toBe('2 users affected');
    expect(usersLabel(1200)).toBe('1,200 users affected');
  });
});

describe('BreadcrumbList', () => {
  const crumb = (overrides: Partial<Breadcrumb>): Breadcrumb => ({ type: 'click', message: '', timestamp: '2026-11-14T10:00:00.000Z', data: {}, ...overrides });

  it('lists the trail in order with type and message', () => {
    const html = renderHtml(<BreadcrumbList breadcrumbs={[crumb({ type: 'navigation', message: 'open cart' }), crumb({ type: 'click', message: 'pay now' })]} />);
    expect(html.indexOf('open cart')).toBeGreaterThan(-1);
    expect(html.indexOf('open cart')).toBeLessThan(html.indexOf('pay now'));
    expect(html).toContain('navigation');
    expect(html).toContain('What happened before the error');
  });

  it('summarises request details from the data', () => {
    const html = renderHtml(<BreadcrumbList breadcrumbs={[crumb({ type: 'http', data: { url: 'https://api.example.com/pay', status: 500, method: 'POST' } })]} />);
    expect(html).toContain('url https://api.example.com/pay');
    expect(html).toContain('status 500');
    expect(html).toContain('method POST');
  });

  it('copes with a missing or invalid timestamp', () => {
    const html = renderHtml(<BreadcrumbList breadcrumbs={[crumb({ timestamp: '', message: 'no time' }), crumb({ timestamp: 'garbage', message: 'bad time' })]} />);
    expect(html).toContain('no time');
    expect(html).toContain('bad time');
    expect(html).not.toContain('Invalid Date');
  });

  it('emphasises the step right before the error', () => {
    const html = renderHtml(<BreadcrumbList breadcrumbs={[crumb({ message: 'first' }), crumb({ message: 'last' })]} />);
    expect(html.match(/font-medium/g)).toHaveLength(1);
  });
});
