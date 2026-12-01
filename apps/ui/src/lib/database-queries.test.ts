import { describe, expect, it } from 'vitest';
import { changeText, changeTone, durationText, errorText, listedShareText, shareText } from './database-queries';

describe('durationText', () => {
  it('uses the unit that reads best', () => {
    expect(durationText(0.55)).toBe('0.55 ms');
    expect(durationText(1500)).toBe('1.5 s');
    expect(durationText(90_000)).toBe('1.5 min');
    expect(durationText(7_200_000)).toBe('2.0 h');
  });
  it('is zero for nothing or for bad input', () => {
    expect(durationText(0)).toBe('0 ms');
    expect(durationText(Number.NaN)).toBe('0 ms');
  });
});

describe('shareText', () => {
  it('shows tiny shares honestly and whole shares plainly', () => {
    expect(shareText(0)).toBe('0%');
    expect(shareText(0.0004)).toBe('<0.1%');
    expect(shareText(0.052)).toBe('5.2%');
    expect(shareText(0.5)).toBe('50%');
  });
});

describe('change', () => {
  it('says new, unknown, steady, up and down', () => {
    expect(changeText(null, true)).toBe('new');
    expect(changeText(null, false)).toBe('—');
    expect(changeText(0.4, false)).toBe('no change');
    expect(changeText(120, false)).toBe('+120%');
    expect(changeText(-35, false)).toBe('−35%');
  });
  it('treats a big rise as worse and a big fall as better', () => {
    expect(changeTone(50, false)).toBe('worse');
    expect(changeTone(-50, false)).toBe('better');
    expect(changeTone(5, false)).toBe('neutral');
    expect(changeTone(500, true)).toBe('neutral');
  });
});

describe('errorText and listed share', () => {
  it('shows nothing when there are no errors', () => {
    expect(errorText(0, 0)).toBe('—');
    expect(errorText(10, 0.2)).toBe('10 (20%)');
  });
  it('says when the list is only part of the database time', () => {
    expect(listedShareText(1, 3, 3)).toBe('All queries are listed.');
    expect(listedShareText(0.8, 25, 400)).toBe('The 25 listed queries use 80% of database time, out of 400 queries.');
  });
});
