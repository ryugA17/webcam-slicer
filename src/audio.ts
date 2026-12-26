let context: AudioContext | undefined;

/** Browsers only allow sound after a click, so call this from one. */
export function unlockAudio(): void {
  context ??= new AudioContext();
  void context.resume();
}

function envelope(volume: number, seconds: number): { at: AudioContext; out: GainNode } | undefined {
  if (!context) return;
  const out = context.createGain();
  out.gain.setValueAtTime(volume, context.currentTime);
  out.gain.exponentialRampToValueAtTime(0.001, context.currentTime + seconds);
  out.connect(context.destination);
  return { at: context, out };
}

function tone(type: OscillatorType, from: number, to: number, seconds: number, volume: number): void {
  const voice = envelope(volume, seconds);
  if (!voice) return;
  const oscillator = voice.at.createOscillator();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(from, voice.at.currentTime);
  oscillator.frequency.exponentialRampToValueAtTime(to, voice.at.currentTime + seconds);
  oscillator.connect(voice.out);
  oscillator.start();
  oscillator.stop(voice.at.currentTime + seconds);
}

function noise(cutoff: number, seconds: number, volume: number): void {
  const voice = envelope(volume, seconds);
  if (!voice) return;
  const buffer = voice.at.createBuffer(1, Math.ceil(voice.at.sampleRate * seconds), voice.at.sampleRate);
  buffer.getChannelData(0).forEach((_, i, samples) => (samples[i] = Math.random() * 2 - 1));
  const source = voice.at.createBufferSource();
  source.buffer = buffer;
  const filter = voice.at.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = cutoff;
  source.connect(filter).connect(voice.out);
  source.start();
}

export const sounds = {
  /** Rises in pitch with the streak. */
  slice(streak: number) {
    noise(2600, 0.14, 0.5);
    tone('triangle', 330 * 2 ** (Math.min(streak, 24) / 12), 180, 0.16, 0.22);
  },
  explode() {
    noise(180, 0.6, 1);
    tone('sine', 150, 32, 0.6, 0.6);
  },
  miss() {
    tone('sine', 190, 120, 0.15, 0.12);
  },
  finish() {
    tone('triangle', 660, 330, 0.7, 0.3);
  },
};
