import type { AudioAnalysis, AudioSection } from '../types';

export const MUSIC_TYPE_LABELS = { track: 'Track Type', song: 'Song Type', hybrid: 'Hybrid Type' } as const;
export const MUSIC_TYPE_VERSION = 3;
const trackNames = ['Intro', 'Verse', 'Build Up', 'Break Down', 'Bridge', 'Drop', 'Outro', 'Fill'];
const songNames = ['Intro', 'Verse', 'Pre-Chorus', 'Chorus', 'Instrumental (Interlude)', 'Outro'];

// Tempo is supporting evidence, never a hard genre or time-signature switch.
export function classifyMusicType(sections: AudioSection[], grid: AudioAnalysis): NonNullable<AudioAnalysis['musicType']> {
  const musical = sections.filter(s => !s.endCue && s.group !== '?' && s.naming);
  const duration = musical.reduce((sum, s) => sum + s.endSeconds - s.startSeconds, 0);
  const mean = (read: (s: AudioSection) => number) => musical.reduce((sum, s) => sum + read(s) * (s.endSeconds - s.startSeconds), 0) / Math.max(.001, duration);
  const vocalCoverage = mean(s => s.naming!.vocalCoverage);
  const sustainedVocalPhrases = musical.filter(s => s.naming!.vocalCoverage >= .6 && s.naming!.longestVocalBeats >= 4).length / Math.max(1, musical.length);
  const kickCoverage = mean(s => s.naming!.kickCoverage);
  const steadyDance = musical.some(s => s.naming!.kickCoverage >= .8 && s.naming!.kickVariation <= .45);
  const arrangement = musical.some(s => s.label === 'Build Up' || s.label === 'Chorus' || s.buildUpRhythm?.score) && musical.some(s => s.label === 'Drop');
  const danceEvidence = (grid.bpm >= 120 && grid.bpm <= 140 ? .3 : grid.bpm > 110 ? .15 : 0) +
    (steadyDance && grid.beatsPerBar === 4 ? .35 : 0) + (arrangement ? .35 : 0);
  const fullVoice = vocalCoverage >= .35 && sustainedVocalPhrases >= .25;
  const type = fullVoice ? danceEvidence >= .6 && steadyDance && arrangement ? 'hybrid' : 'song' : 'track';
  const reason = `${Math.round(vocalCoverage * 100)}% Vocal; ${Math.round(sustainedVocalPhrases * 100)}% phrases with sustained Vocal; ${Math.round(kickCoverage * 100)}% beat-aligned kick; ${grid.bpm.toFixed(1)} BPM` +
    (arrangement ? '; Build Up / Drop contrast' : '; no confirmed Build Up / Drop pair');
  return { version: MUSIC_TYPE_VERSION, type, vocalCoverage, sustainedVocalPhrases, kickCoverage, danceEvidence, reason,
    sectionNames: type === 'track' ? trackNames : type === 'song' ? songNames : [...new Set([...trackNames, ...songNames])] };
}

export function selectSectionVocabulary(sections: AudioSection[], grid: AudioAnalysis): AudioSection[] {
  const kind = classifyMusicType(sections, grid).type;
  const result = sections.map(s => ({ ...s, naming: s.naming && { ...s.naming } }));
  const set = (i: number, label: NonNullable<AudioSection['naming']>['rule']) => {
    result[i].label = label!; if (result[i].naming) result[i].naming!.rule = label;
  };
  if (kind === 'hybrid') {
    // Vocal-remix builds may span a quieter vocal phrase then the dense roll.
    // Keep both when the first continues a Verse chain and feeds the next build.
    for (let i = 1; i < result.length - 1; i++) {
      const s = result[i], m = s.naming;
      if (s.label === 'Break Down' && result[i - 1].label === 'Verse' && result[i + 1].label === 'Build Up' &&
        m && m.vocalCoverage >= .75 && m.longestVocalBeats >= 8 && m.midCoverage > .75 && Math.abs((s.beats ?? 0) - 32) < .25) set(i, 'Build Up');
    }
    // In a vocal remix the pre-Drop build is the song's Chorus. Walk the
    // complete build chain, allowing the already-detected pickup gap to Drop.
    for (let i = 0; i < result.length; i++) {
      if (result[i].label !== 'Build Up') continue;
      let next = i + 1;
      while (next < result.length && (result[next].label === 'Build Up' || result[next].label === 'Chorus' ||
        result[next].group === '?' && !result[next].endCue)) next++;
      if (result[next]?.label === 'Drop') set(i, 'Chorus');
    }
    // A sung opening is a Verse, even when its energy resembles an Intro.
    // Keep instrumental/sparse-vocal openings and structural gaps unchanged.
    const firstChorus = result.findIndex(s => s.label === 'Chorus');
    for (let i = 0; i < firstChorus; i++) {
      const s = result[i], m = s.naming;
      if (!s.endCue && s.group !== '?' && ['Intro', 'Section', 'Verse'].includes(s.label) && m &&
        m.vocalCoverage >= .75 && m.longestVocalBeats >= 4 && m.lowMidCoverage >= .6 &&
        m.midCoverage >= .75 && (m.trebleCoverage ?? 0) >= .25) set(i, 'Verse');
    }
  }
  if (kind === 'song') {
    const voiced = result.filter(s => s.naming && s.naming.vocalCoverage >= .6 && !s.endCue);
    const energy = (s: AudioSection) => (s.naming?.midRms ?? 0) + (s.naming?.lowRms ?? 0) * .5;
    const peak = Math.max(0, ...voiced.map(energy));
    const choruses = voiced.filter(s => energy(s) >= peak * .85 && voiced.some(other => other !== s &&
      Math.abs(other.startSeconds - s.startSeconds) > (s.endSeconds - s.startSeconds) * 1.5 && energy(other) >= peak * .85));
    for (let i = 0; i < result.length; i++) {
      const s = result[i], m = s.naming;
      if (!m || s.endCue || s.group === '?') continue;
      if (m.vocalCoverage >= .6) set(i, choruses.includes(s) ? 'Chorus' : 'Verse');
      else set(i, i === 0 ? 'Intro' : result.slice(i + 1).every(x => x.endCue || x.group === '?') ? 'Outro' : 'Instrumental (Interlude)');
    }
    for (let i = 1; i < result.length; i++) if (result[i].label === 'Chorus' && result[i - 1].label === 'Verse' &&
      energy(result[i - 1]) < energy(result[i]) * .85 && energy(result[i - 1]) > energy(result[i - 2] ?? result[i - 1]) * 1.15) set(i - 1, 'Pre-Chorus');
  }
  return result;
}
