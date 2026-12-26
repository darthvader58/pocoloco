import type { BubbleBridge } from '../preload/bubble.ts';

declare global { interface Window { bubble: BubbleBridge } }

const box = document.querySelector<HTMLElement>('#bubble')!, text = document.querySelector<HTMLElement>('#text')!;

window.bubble.onText(words => {
  // Always as plain text, so that a message can never add anything to the page.
  text.textContent = words;
  window.bubble.size(Math.ceil(box.offsetWidth), Math.ceil(box.offsetHeight));
});
window.bubble.onTail((x, below) => {
  box.style.setProperty('--tail', `${x}px`);
  box.classList.toggle('below', below);
});
addEventListener('pointerdown', () => window.bubble.click());
