import { describe, expect, it } from 'vitest';
import { maskProtectedValues } from './protected-values';

describe('maskProtectedValues', () => {
  it('replaces a value that is wholly encrypted', () => {
    expect(maskProtectedValues('pii:v1:rlPNjYYZom1_Ih-HYb94')).toBe('[hidden: personal data]');
  });

  it('replaces every encrypted token inside other text', () => {
    expect(maskProtectedValues('send to pii:v1:abc failed for pii:v1:def.')).toBe('send to [hidden: personal data] failed for [hidden: personal data].');
  });

  it('leaves ordinary text alone', () => {
    expect(maskProtectedValues('{"id":1}')).toBe('{"id":1}');
  });
});
