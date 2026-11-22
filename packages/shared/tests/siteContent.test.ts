import { expect, test } from 'vitest';
import { findDuplicatePageDescriptions } from '../src/schemas/siteContent';

test('effective descriptions identify every colliding page across defaults and overrides', () => {
  const defaults = {
    home: 'Family portraits in Connecticut',
    family: 'A family photography session',
    about: 'Meet Rebekah',
    portfolio: 'Explore the portfolio',
  };
  const overrides = { home: '', family: defaults.home, portfolio: defaults.home };
  expect(findDuplicatePageDescriptions(defaults, overrides)).toEqual([
    ['home', 'family', 'portfolio'],
  ]);
  expect(findDuplicatePageDescriptions(defaults, {})).toEqual([]);
});

test('whitespace, case and equivalent Unicode spelling cannot create distinct previews', () => {
  const copy = 'Explore family portraits made at the Café and in our Connecticut studio.';
  const defaults = {
    home: copy,
    about: 'Meet the photographer behind our Connecticut family portrait sessions.',
  };
  for (const override of [
    copy + ' ',
    copy.replace(' at the ', '\tat the\u00a0'),
    copy.toUpperCase().normalize('NFD'),
  ]) {
    const overrides = Object.freeze({ about: override });
    expect(findDuplicatePageDescriptions(defaults, overrides)).toEqual([['home', 'about']]);
    expect(overrides.about).toBe(override);
  }
  expect(
    findDuplicatePageDescriptions(defaults, { about: copy.replace('family', 'maternity') }),
  ).toEqual([]);
});
