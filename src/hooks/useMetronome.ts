import { useEffect, useLayoutEffect, useRef } from 'react';
import type { Project } from '../types';

/** Schedule short clicks on the shared project grid, for either playback owner. */
export function useMetronome(project: Project, enabled: boolean, playing: boolean, volume = 75) {
  const volumeRef = useRef(volume);
  const masterRef = useRef<GainNode | null>(null);
  useLayoutEffect(() => {
    volumeRef.current = volume;
    const master = masterRef.current;
    if (master) {
      const now = master.context.currentTime;
      master.gain.cancelAndHoldAtTime(now);
      master.gain.linearRampToValueAtTime(volume / 100, now + .012);
    }
  }, [volume]);
  const clock = useRef({ project, updated: performance.now() });
  useLayoutEffect(() => { clock.current = { project, updated: performance.now() }; }, [project, enabled, playing]);
  useEffect(() => {
    if (!enabled || !playing) return;
    const context = new AudioContext();
    const master = context.createGain();
    master.gain.value = volumeRef.current / 100;
    master.connect(context.destination);
    masterRef.current = master;
    void context.resume().catch(() => undefined);
    const voices = new Map<OscillatorNode, GainNode>();
    let nextBeat: number | undefined;
    let previousTick: number | undefined;
    let previousTime = performance.now();
    let signature = '';
    function clearVoices() {
      voices.forEach((gain, voice) => { voice.onended = null; voice.stop(); voice.disconnect(); gain.disconnect(); });
      voices.clear();
    }
    function schedule() {
      const { project: p, updated } = clock.current;
      const now = performance.now();
      const ticksPerSecond = p.ppq * p.tempoBpm / 60;
      const tick = p.playheadTicks + Math.max(0, now - updated) / 1000 * ticksPerSecond;
      const beatTicks = p.ppq * 4 / p.timeSignature[1];
      const origin = p.gridOriginTicks ?? 0;
      const key = `${p.ppq}:${p.tempoBpm}:${p.timeSignature}:${origin}`;
      const discontinuity = previousTick !== undefined && Math.abs(tick - previousTick - (now - previousTime) / 1000 * ticksPerSecond) > Math.max(2, ticksPerSecond * .09);
      if (key !== signature || discontinuity) {
        clearVoices(); nextBeat = undefined; signature = key;
      }
      previousTick = tick; previousTime = now;
      // Allow the beat at the initial cursor, without replaying a past beat.
      if (nextBeat === undefined) nextBeat = Math.ceil((tick - origin - ticksPerSecond * .015) / beatTicks);
      while (origin + nextBeat * beatTicks <= tick + ticksPerSecond * .08) {
        const delay = (origin + nextBeat * beatTicks - tick) / ticksPerSecond;
        if (delay >= -.025) {
          const downbeat = ((nextBeat % p.timeSignature[0]) + p.timeSignature[0]) % p.timeSignature[0] === 0;
          const at = context.currentTime + Math.max(0, delay);
          const oscillator = context.createOscillator();
          const gain = context.createGain();
          oscillator.frequency.setValueAtTime(downbeat ? 1500 : 950, at);
          gain.gain.setValueAtTime(0, at);
          gain.gain.linearRampToValueAtTime(downbeat ? .8 : .54, at + .001);
          gain.gain.exponentialRampToValueAtTime(.0001, at + .035);
          oscillator.connect(gain); gain.connect(master);
          voices.set(oscillator, gain);
          oscillator.onended = () => { voices.delete(oscillator); oscillator.disconnect(); gain.disconnect(); };
          oscillator.start(at); oscillator.stop(at + .04);
        }
        nextBeat++;
      }
    }
    schedule();
    const timer = window.setInterval(schedule, 20);
    return () => { clearInterval(timer); clearVoices(); master.disconnect(); masterRef.current = null; void context.close(); };
  }, [enabled, playing]);
}
