import { expect, test } from 'vitest';
import { NewsDesk, type News } from '../src/core/news.ts';

const done = (id: string, text: string): News => ({ id, mood: 'done', text });

test('news stays new until it was told', () => {
  const desk = new NewsDesk();
  desk.add([done('1', 'Claude is done!')]);
  expect(desk.look()).toEqual({ mood: 'done', text: 'Claude is done!' });
  expect(desk.look()).not.toBeNull();
  desk.clear();
  expect(desk.look()).toBeNull();
});
test('several at once share one bubble, and the most important one sets the mood', () => {
  const desk = new NewsDesk();
  desk.add([done('1', 'Claude is done!'), { id: '2', mood: 'question', text: 'Codex is asking you something.' }, { id: '3', mood: 'trouble', text: 'Grok ran into a problem.' }]);
  expect(desk.look()).toEqual({ mood: 'question', text: 'Codex is asking you something. Grok ran into a problem. Claude is done!' });
});
test('the same words are said once', () => {
  const desk = new NewsDesk();
  desk.add([done('1', 'Claude is done!'), done('2', 'Claude is done!')]);
  expect(desk.look()!.text).toBe('Claude is done!');
});
test('a long list stays short', () => {
  const desk = new NewsDesk();
  desk.add([1, 2, 3, 4, 5].map(i => done(String(i), `Job ${i} is done.`)));
  expect(desk.look()!.text).toBe('Job 1 is done. Job 2 is done. And 3 more.');
});
test('newer news about the same thing takes the place of older news', () => {
  const desk = new NewsDesk();
  desk.add([{ id: '1', mood: 'question', text: 'Codex is asking you something.' }]);
  desk.add([done('1', 'Codex is done!')]);
  expect(desk.look()).toEqual({ mood: 'done', text: 'Codex is done!' });
});
test('news that has become pointless can be taken back', () => {
  const desk = new NewsDesk();
  desk.add([done('1', 'Claude is done!'), done('2', 'Codex is done!')]);
  desk.drop(n => n.id === '1');
  expect(desk.look()!.text).toBe('Codex is done!');
});
