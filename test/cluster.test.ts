import { expect, test } from 'vitest';
import { Cluster, localContext, parseRows } from '../src/core/cluster.ts';

const row = (kind: string, name: string, o: { owner?: string; done?: string; wait?: string; last?: string } = {}): string => [kind, 'default', name, ...(o.owner ?? '<none> <none>').split(' '), o.done ?? '<none>', o.wait ?? '<none>', o.last ?? '<none>'].join('   ');
const say = (c: Cluster, rows: string[], minute = 0): string[] => c.look(parseRows(rows.join('\n')), 1e12 + minute * 60_000).map(n => `${n.mood}: ${n.text}`);

test('a job is news when it ends, but not if it had ended before', () => {
  const c = new Cluster();
  expect(say(c, [row('Job', 'old', { done: 'SuccessCriteriaMet,Complete' }), row('Job', 'backup')])).toEqual([]);
  expect(say(c, [row('Job', 'old', { done: 'Complete' }), row('Job', 'backup', { done: 'SuccessCriteriaMet,Complete' }), row('Job', 'fast', { done: 'Complete' })])).toEqual(['done: Job backup finished.', 'done: Job fast finished.']);
  expect(say(c, [row('Job', 'backup', { done: 'Complete' }), row('Job', 'load', { done: 'FailureTarget' })])).toEqual([]);
  expect(say(c, [row('Job', 'load', { done: 'FailureTarget,Failed' })])).toEqual(['trouble: Job load failed.']);
});
test('of jobs that run by the clock, only the ones that failed are news', () => {
  const c = new Cluster(), owner = 'CronJob nightly';
  say(c, []);
  expect(say(c, [row('Job', 'nightly-28391', { owner, done: 'Complete' })])).toEqual([]);
  expect(say(c, [row('Job', 'nightly-28392', { owner, done: 'Failed' })])).toEqual(['trouble: Job nightly failed.']);
});
test('a pod that keeps crashing is news once, until it was well for a while', () => {
  const c = new Cluster(), owner = 'ReplicaSet api-7d9f8b6c5', pod = (wait?: string) => row('Pod', 'api-7d9f8b6c5-x2x9z', { owner, last: 'Error', ...(wait ? { wait } : {}) });
  expect(say(c, [pod('CrashLoopBackOff')])).toEqual(['trouble: Pod api keeps crashing.']);
  for (let m = 1; m < 60; m++) expect(say(c, [pod(m % 2 ? undefined : 'CrashLoopBackOff')], m)).toEqual([]);
  for (let m = 60; m < 75; m++) say(c, [pod()], m);
  expect(say(c, [pod('CrashLoopBackOff')], 76)).toEqual(['trouble: Pod api keeps crashing.']);
});
test('two pods of the same kind are one piece of news, and memory is named', () => {
  const owner = 'ReplicaSet api-7d9f8b6c5', o = { owner, wait: 'CrashLoopBackOff', last: 'OOMKilled' };
  expect(say(new Cluster(), [row('Pod', 'api-7d9f8b6c5-aaaaa', o), row('Pod', 'api-7d9f8b6c5-bbbbb', o)])).toEqual(['trouble: Pod api keeps running out of memory.']);
  expect(say(new Cluster(), [row('Pod', 'db-0', { owner: 'StatefulSet db', wait: 'CrashLoopBackOff' })])).toEqual(['trouble: Pod db keeps crashing.']);
  expect(say(new Cluster(), [row('Pod', 'alone', { wait: 'ContainerCreating' })])).toEqual([]);
});
test('odd lines are left out', () => {
  expect(parseRows('No resources found\n\nJob default')).toEqual([]);
});

const config = (server: string, user: object = { 'client-key-data': 'DATA+OMITTED' }, cluster: object = {}) => ({ 'current-context': 'mine', clusters: [{ name: 'c', cluster: { server, ...cluster } }], users: [{ name: 'u', user }] });
test('only a cluster on this computer is watched', () => {
  for (const server of ['https://127.0.0.1:52350', 'https://localhost:6443', 'https://[::1]:6443', 'https://kubernetes.docker.internal:6443', 'https://0.0.0.0:6550']) expect(localContext(config(server)), server).toEqual({ name: 'mine', server });
  for (const server of ['https://10.0.0.4:6443', 'https://ABC.eks.amazonaws.com', 'https://127.0.0.1.evil.com', 'https://localhost.evil.com:1', 'https://192.168.1.5:6443', 'nonsense', '']) expect(localContext(config(server)), server).toBeNull();
});
test('neither is one that needs a login program or a detour, because those go online', () => {
  const server = 'https://127.0.0.1:6443';
  expect(localContext(config(server, { exec: { command: 'aws' } }))).toBeNull();
  expect(localContext(config(server, { 'auth-provider': { name: 'gcp' } }))).toBeNull();
  expect(localContext(config(server, {}, { 'proxy-url': 'http://example.com' }))).toBeNull();
  for (const odd of [null, {}, [], { clusters: [] }, { ...config(server), 'current-context': '' }]) expect(localContext(odd)).toBeNull();
});
