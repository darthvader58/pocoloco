import { expect, test } from 'vitest';
import { Containers, type DockerEvent } from '../src/core/containers.ts';

const e = (Action: string, name: string, more: Record<string, string> = {}): DockerEvent => ({ Type: 'container', Action, Actor: { ID: `id-${name}`, Attributes: { name, image: 'x', ...more } } });
/** Sends events, one per second, waits a little, and gives back what Poco would say. */
const after = (events: DockerEvent[], o: { containers?: Containers; from?: number } = {}): string[] => {
  const c = o.containers ?? new Containers(), from = o.from ?? 1e12;
  events.forEach((x, i) => c.report(x, from + i * 1000));
  return c.take(from + events.length * 1000 + 5000, 5).map(n => `${n.mood}: ${n.text}`);
};

test('a container that worked for long and ended well is news', () => {
  expect(after([e('die', 'backup', { exitCode: '0', execDuration: '725' })])).toEqual(['done: Container backup finished after 12 minutes.']);
  expect(after([e('die', 'backup', { exitCode: '0', execDuration: '30' })])).toEqual([]);
});
test('without a duration, Poco counts from the start', () => {
  const c = new Containers();
  c.report(e('start', 'backup'), 1e12);
  expect(after([e('die', 'backup', { exitCode: '0' })], { containers: c, from: 1e12 + 720_000 })).toEqual(['done: Container backup finished after 12 minutes.']);
  c.report(e('start', 'quick'), 1e12);
  expect(after([e('die', 'quick', { exitCode: '0' })], { containers: c, from: 1e12 + 9000 })).toEqual([]);
  expect(after([e('die', 'older', { exitCode: '0' })])).toEqual(['done: Container older finished.']);
});
test('a crash is news, also right after the start', () => {
  expect(after([e('create', 'api'), e('start', 'api'), e('die', 'api', { exitCode: '1', execDuration: '1' })])).toEqual(['trouble: Container api stopped with an error (code 1).']);
});
test('a container without memory says so', () => {
  expect(after([e('start', 'api'), e('oom', 'api'), e('die', 'api', { exitCode: '137', execDuration: '3' })])).toEqual(['trouble: Container api ran out of memory.']);
});
test('what you stop yourself is no news', () => {
  expect(after([e('kill', 'api', { signal: '15' }), e('die', 'api', { exitCode: '143', execDuration: '9000' }), e('stop', 'api')])).toEqual([]);
  expect(after([e('kill', 'api', { signal: '15' }), e('kill', 'api', { signal: '9' }), e('die', 'api', { exitCode: '137', execDuration: '9000' })])).toEqual([]);
  expect(after([e('kill', 'api', { signal: '2' }), e('die', 'api', { exitCode: '0', execDuration: '9000' })])).toEqual([]);
});
test('a signal that only asked for something does not hide a crash hours later', () => {
  const c = new Containers();
  c.report(e('kill', 'nginx', { signal: '1' }), 1e12);
  expect(after([e('die', 'nginx', { exitCode: '1', execDuration: '9000' })], { containers: c, from: 1e12 + 3600_000 })).toEqual(['trouble: Container nginx stopped with an error (code 1).']);
});
test('what fails quickly in your own terminal is no news, because you see it there', () => {
  expect(after([e('create', 'odd_name'), e('attach', 'odd_name'), e('start', 'odd_name'), e('die', 'odd_name', { exitCode: '2', execDuration: '4' })])).toEqual([]);
  expect(after([e('attach', 'tests'), e('start', 'tests'), e('die', 'tests', { exitCode: '2', execDuration: '900' })])).toEqual(['trouble: Container tests stopped with an error (code 2).']);
});
test('a container that crashes again and again is news every 30 minutes at most', () => {
  const c = new Containers(), crash = e('die', 'api', { exitCode: '1', execDuration: '2' });
  expect(after([crash], { containers: c })).toHaveLength(1);
  for (let i = 1; i < 29; i++) expect(after([crash], { containers: c, from: 1e12 + i * 60_000 })).toEqual([]);
  expect(after([crash], { containers: c, from: 1e12 + 31 * 60_000 })).toHaveLength(1);
});
test('when all of Docker ends, its containers are no news', () => {
  const c = new Containers();
  c.report(e('die', 'api', { exitCode: '137' }), 1e12);
  expect(c.take(1e12 + 1000, 5)).toEqual([]);
  c.lost();
  expect(c.take(1e12 + 60_000, 5)).toEqual([]);
});
test('containers of Kubernetes and strange events are left out', () => {
  expect(after([e('die', 'k8s_api_api-7d9f_default_1', { exitCode: '1' })])).toEqual([]);
  for (const odd of [null, 7, {}, { Type: 'container' }, { Type: 'image', Action: 'die', Actor: { ID: 'x', Attributes: { name: 'x', exitCode: '1' } } }, { Type: 'container', Action: 'die', Actor: { ID: 'x' } }]) expect(after([odd as DockerEvent])).toEqual([]);
});
