import { expect, test } from 'vitest';
import { releaseGate } from '../release-gate';
import { readFileSync } from 'node:fs';

function checkedTasks(feature: string) {
  return readFileSync('specs/' + feature + '/tasks.md', 'utf8').replaceAll('- [ ] T', '- [X] T');
}
const predecessor = checkedTasks('001-radiant-images-website');
const candidate = checkedTasks('002-radiant-images-v1-intent');
const settings = {
  WEB_ORIGIN: 'https://photos.release-fixture.dev',
  API_ORIGIN: 'https://api.release-fixture.dev',
  PUBLIC_CONTACT_EMAIL: 'hello@release-fixture.dev',
  TURNSTILE_SITE_KEY: 'actual-public-site-key',
};
test('production task checks keep the two feature lists and their lettered parts distinct', () => {
  const check = (oldTasks: string, newTasks: string, flag = 'false') =>
    releaseGate(oldTasks, { ...settings, SESSION_SHARING_ENABLED: flag }, newTasks);
  const offOnly = candidate
    .replace('- [X] T072 ', '- [ ] T072 ')
    .replace('- [X] T073 ', '- [ ] T073 ');
  for (const flag of ['', 'false', 'TRUE', '1', ' true '])
    expect(() => check(predecessor, offOnly, flag)).not.toThrow();
  expect(() => check(predecessor, offOnly, 'true')).toThrow(/002.*T072/);
  expect(() => check(predecessor, candidate, 'true')).not.toThrow();
  for (const id of ['T001', 'T062', 'T063a', 'T065d', 'T074', 'T076l']) {
    expect(() =>
      check(predecessor, candidate.replace('- [X] ' + id + ' ', '- [ ] ' + id + ' ')),
    ).toThrow(new RegExp('002.*' + id));
    expect(() => check(predecessor, candidate.replace('- [X] ' + id + ' ', '- omitted '))).toThrow(
      new RegExp('002.*' + id),
    );
  }
  expect(() => check(predecessor.replace('- [X] T063 ', '- [ ] T063 '), candidate)).toThrow(
    /001.*T063/,
  );
  expect(() => check(predecessor, candidate + '\n- [ ] T081 New release task')).toThrow(
    /002.*T081/,
  );
  expect(() => check(predecessor, '')).toThrow(/002/);
});
const checkSettings = (values: Record<string, string>) =>
  releaseGate(predecessor, values, candidate);
test.each([
  ['https://apps.release-fixture.dev', 'https://apps.release-fixture.dev'],
  ['https://apps.release-fixture.dev:8443', 'https://apps.release-fixture.dev'],
  ['https://apps.release-fixture.dev.', 'https://apps.release-fixture.dev'],
  ['https://radiantimagesct.com', 'https://api.release-fixture.dev'],
  ['https://web.release-fixture.dev', 'https://radiantimagesct.com.'],
])('production refuses conflicting application hostnames %s and %s', (web, api) => {
  expect(() =>
    checkSettings({
      WEB_ORIGIN: web,
      API_ORIGIN: api,
      PUBLIC_CONTACT_EMAIL: 'hello@release-fixture.dev',
      TURNSTILE_SITE_KEY: 'fixture-approved-site-key',
    }),
  ).toThrow(/application hostnames|branding site/);
});
test('release refuses unfinished acceptance and synthetic or non-HTTPS deployment values', () => {
  const valid = {
    WEB_ORIGIN: 'https://photos.release-fixture.dev',
    API_ORIGIN: 'https://api.release-fixture.dev',
    PUBLIC_CONTACT_EMAIL: 'hello@release-fixture.dev',
    TURNSTILE_SITE_KEY: 'actual-public-site-key',
  };
  expect(() => releaseGate('- [ ] T001 unresolved', valid, candidate)).toThrow();
  expect(() => checkSettings({ ...valid, WEB_ORIGIN: 'http://localhost:5173' })).toThrow();
  expect(() =>
    checkSettings({ ...valid, PUBLIC_CONTACT_EMAIL: 'hello@example.invalid' }),
  ).toThrow();
  expect(() =>
    checkSettings({
      ...valid,
      TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
    }),
  ).toThrow();
  expect(() => checkSettings(valid)).not.toThrow();
  for (const host of [
    'photos.example.com',
    'api.example.test',
    'example.org',
    'site.local',
    '[::1]',
    '10.0.0.1',
  ])
    expect(() => checkSettings({ ...valid, WEB_ORIGIN: `https://${host}` })).toThrow();
  for (const email of ['hello@example.com', 'hello@site.test', 'hello@example.org'])
    expect(() => checkSettings({ ...valid, PUBLIC_CONTACT_EMAIL: email })).toThrow();
});
