import type { SoundId } from '../core/clip.ts';
import { synth } from '../core/sounds.ts';

/** Plays one of Poco's sounds. The audio device is only used while a sound is playing. */
export function playSound(id: SoundId, volume: number): void {
  if (volume <= 0) return;
  const audio = new AudioContext();
  const wave = synth(id, audio.sampleRate), buffer = audio.createBuffer(1, wave.length, audio.sampleRate);
  buffer.copyToChannel(wave, 0);
  const source = audio.createBufferSource(), gain = audio.createGain();
  source.buffer = buffer;
  gain.gain.value = Math.min(1, volume) * 0.5;
  source.connect(gain).connect(audio.destination);
  const letGo = (): void => { clearTimeout(late); if (audio.state !== 'closed') void audio.close(); };
  // While the computer is locked or half asleep it may never play the sound, and then the sound never ends.
  const late = setTimeout(letGo, buffer.duration * 1000 + 2000);
  source.onended = letGo;
  source.start();
}
