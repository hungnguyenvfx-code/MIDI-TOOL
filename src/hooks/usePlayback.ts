import { useCallback, useEffect, useRef, useState } from 'react';
import * as Tone from 'tone';
import type { Project } from '../types';
import { filePathToUrl, maxProjectTicks, ticksToSeconds } from '../lib/music';
import { useEditorStore } from '../store/editorStore';
import { claimPlayback } from '../lib/playbackFocus';

interface PlayingAudio {
  id: string;
  element: HTMLAudioElement;
}

export function usePlayback(project: Project) {
  const [isPlaying, setIsPlaying] = useState(false);
  const synthRef = useRef<Tone.PolySynth | null>(null);
  const timersRef = useRef<number[]>([]);
  const noteTimersRef = useRef<number[]>([]);
  const audioRef = useRef<PlayingAudio[]>([]);
  const startRef = useRef({ tick: 0, time: 0 });
  const projectRef = useRef(project);
  const controlSignatureRef = useRef('');
  const internalPlayheadRef = useRef(project.playheadTicks);
  const generationRef = useRef(0);
  const setPlayheadTicks = useEditorStore((state) => state.setPlayheadTicks);

  useEffect(() => {
    projectRef.current = project;
  }, [project]);

  const stopInternal = useCallback((updateState = true) => {
    generationRef.current++;
    timersRef.current.forEach((timer) => window.clearTimeout(timer));
    timersRef.current = [];
    noteTimersRef.current.forEach((timer) => window.clearTimeout(timer));
    noteTimersRef.current = [];
    audioRef.current.forEach(({ element }) => {
      element.pause();
      element.src = '';
    });
    audioRef.current = [];
    synthRef.current?.releaseAll();
    if (updateState) {
      setIsPlaying(false);
    }
  }, []);

  const stop = useCallback(() => stopInternal(true), [stopInternal]);

  const startPlayback = useCallback(async (snapshot: Project) => {
    const ownsPlayback = claimPlayback(stop);
    const generation = generationRef.current;
    await Tone.start();
    if (!ownsPlayback() || generation !== generationRef.current) return;
    if (!synthRef.current) {
      synthRef.current = new Tone.PolySynth(Tone.Synth, {
        envelope: { attack: 0.01, decay: 0.12, sustain: 0.35, release: 0.4 }
      }).toDestination();
    }

    const startTick = snapshot.playheadTicks;
    const activeSolo = snapshot.tracks.some((track) => track.solo) || snapshot.audioReferences.some((audio) => audio.solo);
    const playableTracks = snapshot.tracks.filter((track) => !track.mute && (!activeSolo || track.solo));

    playableTracks.forEach((track) => {
      track.notes.forEach((note) => {
        const noteEnd = note.startTicks + note.durationTicks;
        if (noteEnd <= startTick) return;

        const delay = Math.max(0, ticksToSeconds(note.startTicks - startTick, snapshot.tempoBpm, snapshot.ppq));
        const duration = ticksToSeconds(noteEnd - Math.max(startTick, note.startTicks), snapshot.tempoBpm, snapshot.ppq);
        const playNote = () => {
          synthRef.current?.triggerAttackRelease(
            Tone.Frequency(note.pitch, 'midi').toNote(),
            Math.max(0.03, duration),
            undefined,
            Math.max(0.02, note.velocity * track.volume)
          );
        };

        if (delay <= 0) {
          playNote();
        } else {
          noteTimersRef.current.push(window.setTimeout(playNote, delay * 1000));
        }
      });
    });

    snapshot.audioReferences
      .filter((audio) => !audio.mute && (!activeSolo || audio.solo))
      .forEach((audio) => {
        const offsetSeconds = ticksToSeconds(audio.offsetTicks, snapshot.tempoBpm, snapshot.ppq);
        const startSeconds = ticksToSeconds(startTick, snapshot.tempoBpm, snapshot.ppq) - offsetSeconds;
        const element = new Audio(audio.sourceUrl || filePathToUrl(audio.filePath));
        element.volume = audio.volume;
        if (startSeconds > 0) {
          element.currentTime = startSeconds;
        }
        const delayMs = startSeconds < 0 ? Math.abs(startSeconds) * 1000 : 0;
        const timer = window.setTimeout(() => {
          element.play().catch(() => undefined);
        }, delayMs);
        timersRef.current.push(timer);
        audioRef.current.push({ id: audio.id, element });
      });

    startRef.current = { tick: startTick, time: performance.now() };
    setIsPlaying(true);
  }, [stop]);

  useEffect(() => {
    if (!isPlaying) {
      internalPlayheadRef.current = project.playheadTicks;
      return;
    }

    if (Math.abs(project.playheadTicks - internalPlayheadRef.current) > project.ppq / 8) {
      stopInternal(false);
      void startPlayback(project);
    }
  }, [isPlaying, project, project.playheadTicks, startPlayback, stopInternal]);

  useEffect(() => stop, [stop]);

  const play = useCallback(async () => {
    if (isPlaying) {
      stop();
      return;
    }

    await startPlayback(project);
  }, [isPlaying, project, startPlayback, stop]);

  const controlSignature = JSON.stringify({
    tracks: project.tracks.map((track) => ({
      id: track.id,
      mute: track.mute,
      solo: track.solo,
      volume: track.volume
    })),
    audio: project.audioReferences.map((audio) => ({
      id: audio.id,
      offsetTicks: audio.offsetTicks,
      volume: audio.volume,
      mute: audio.mute,
      solo: audio.solo
    }))
  });

  useEffect(() => {
    if (!isPlaying) {
      controlSignatureRef.current = controlSignature;
      return;
    }

    if (controlSignatureRef.current && controlSignatureRef.current !== controlSignature) {
      stopInternal(false);
      void startPlayback(projectRef.current);
    }
    controlSignatureRef.current = controlSignature;
  }, [controlSignature, isPlaying, startPlayback, stopInternal]);

  useEffect(() => {
    if (!isPlaying) return undefined;

    const interval = window.setInterval(() => {
      const snapshot = projectRef.current;
      const elapsedSeconds = (performance.now() - startRef.current.time) / 1000;
      const nextTick = startRef.current.tick + Math.round((elapsedSeconds * snapshot.tempoBpm * snapshot.ppq) / 60);
      internalPlayheadRef.current = nextTick;
      setPlayheadTicks(nextTick);

      if (nextTick >= maxProjectTicks(snapshot) + snapshot.ppq) {
        stop();
      }
    }, 33);

    return () => window.clearInterval(interval);
  }, [isPlaying, setPlayheadTicks, stop]);

  return { isPlaying, play, stop };
}
