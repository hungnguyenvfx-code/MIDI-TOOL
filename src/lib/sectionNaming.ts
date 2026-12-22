import type { AudioAnalysis, AudioSection, VoiceActivity } from '../types';
import { kickEnvelope } from './phraseRefinement';
import { normalizeEndSections } from './endCue';
import { prepareTrackSections } from './trackStructure';
import { selectSectionVocabulary } from './musicType';
import { voicePresence } from './voiceActivity';

const quantile = (values: number[], q: number) => {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
};

// Measurements use channel power, independent of display colors, mutes and Solo.
export function nameSections(sections: AudioSection[], grid: AudioAnalysis,
  low: Float32Array[], mid: Float32Array[], vocal: Float32Array[], rate: number, treble: Float32Array[] = [], activity?: VoiceActivity): AudioSection[] {
  const beat = 60 / grid.bpm * 4 / (grid.beatUnit ?? 4);
  const presence = activity ? voicePresence(activity) : undefined;
  if (!Number.isFinite(beat) || beat <= 0 || !low.length || !mid.length || (!vocal.length && !activity)) return sections;
  sections = grid.trackPipelineVersion ? prepareTrackSections(sections, grid, low, rate, treble, mid) : normalizeEndSections(sections, grid);
  const hop = Math.max(1, Math.round(rate * beat / 4));
  const step = hop / rate;
  const rms = (channels: Float32Array[]) => {
    const result: number[] = [];
    for (let at = 0; at < channels[0].length; at += hop) {
      const end = Math.min(channels[0].length, at + hop);
      let power = 0;
      for (const channel of channels) for (let i = at; i < end; i += 4) power += channel[i] ** 2;
      result.push(Math.sqrt(power / (Math.ceil((end - at) / 4) * channels.length)));
    }
    return result;
  };
  const lows = rms(low), mids = rms(mid), vocals = vocal.length ? rms(vocal) : [], highs = treble.length ? rms(treble) : [];
  const lowFloor = Math.max(.0003, quantile(lows, .75) * .3);
  const midFloor = Math.max(.0003, quantile(mids, .75) * .3);
  const highFloor = Math.max(.0003, quantile(highs, .75) * .3);
  const vocalFloor = Math.max(.001, quantile(vocals, .85) * .22);
  // Naming counts softer kicks too; Cue detection keeps its stricter default.
  const { events } = kickEnvelope(low, rate, .3);
  const metrics = sections.map(section => {
    const activityFrames = activity?.scores.slice(Math.max(0,Math.floor(section.startSeconds/activity.hopSeconds)),Math.ceil(section.endSeconds/activity.hopSeconds)) ?? [];
    const bridgeVoicePauses = activityFrames.length > 0 && activityFrames.filter(s=>s>=activity!.threshold).length/activityFrames.length>=.5;
    let total = 0, dense = 0, midDense = 0, highDense = 0, voice = 0, run = 0, longest = 0, lowPower = 0, midPower = 0, highPower = 0;
    for (let i = Math.max(0, Math.floor(section.startSeconds / step)); i < Math.ceil(section.endSeconds / step); i++) {
      const weight = Math.max(0, Math.min(section.endSeconds, (i + 1) * step) - Math.max(section.startSeconds, i * step));
      if (!weight) continue;
      total += weight;
      lowPower += (lows[i] ?? 0) ** 2 * weight;
      midPower += (mids[i] ?? 0) ** 2 * weight; highPower += (highs[i] ?? 0) ** 2 * weight;
      if (mids[i] >= midFloor) midDense += weight;
      if (highs[i] >= highFloor) highDense += weight;
      // Average within each beat below allows the normal gaps between kicks.
      const activityIndex = activity ? Math.floor((i+.5)*step/activity.hopSeconds) : 0;
      const hasVocal = activity ? (activity.scores[activityIndex]??0)>=activity.threshold :
        vocals[i] >= vocalFloor && vocals[i] >= (mids[i] ?? 0) * .12;
      if (hasVocal) voice += weight;
      if (hasVocal || bridgeVoicePauses && presence?.[activityIndex]) { run += weight; longest = Math.max(longest, run); } else run = 0;
    }
    let hits = 0, beatTotal = 0;
    const powers: number[] = [];
    for (let at = section.startSeconds; at < section.endSeconds - .05 * beat; at += beat) {
      const end = Math.min(section.endSeconds, at + beat), weight = (end - at) / beat;
      let lp = 0, mp = 0, frames = 0;
      for (let i = Math.max(0, Math.floor(at / step)); i < Math.ceil(end / step); i++) {
        lp += (lows[i] ?? 0) ** 2; mp += (mids[i] ?? 0) ** 2; frames++;
      }
      const l = Math.sqrt(lp / Math.max(1, frames)), m = Math.sqrt(mp / Math.max(1, frames));
      if (l >= lowFloor && m >= midFloor) dense += end - at;
      beatTotal += weight;
      if (events.some(t => t >= section.startSeconds - beat * .22 && t < section.endSeconds && Math.abs(t - at) <= beat * .22)) {
        hits += weight; powers.push(l);
      }
    }
    const mean = powers.reduce((a, b) => a + b, 0) / Math.max(1, powers.length);
    const variation = mean > 0 ? Math.sqrt(powers.reduce((sum, p) => sum + (p - mean) ** 2, 0) / powers.length) / mean : 1;
    return { lowMidCoverage: dense / Math.max(total, 1e-9), midCoverage: midDense / Math.max(total, 1e-9), trebleCoverage: highDense / Math.max(total, 1e-9),
      vocalCoverage: voice / Math.max(total, 1e-9), longestVocalBeats: longest / beat,
      lowRms: Math.sqrt(lowPower / Math.max(total, 1e-9)),
      midRms: Math.sqrt(midPower / Math.max(total, 1e-9)), trebleRms: Math.sqrt(highPower / Math.max(total, 1e-9)),
      kickCoverage: hits / Math.max(beatTotal, 1e-9), kickVariation: variation };
  });
  const unknown = (s: AudioSection) => !!s.endCue || s.group === '?' || /^unknown$/i.test(s.label);
  const maxBass = Math.max(0, ...metrics.filter((_, i) => !unknown(sections[i])).map(m => m.lowRms));
  const firstMusical = sections.findIndex(s => !unknown(s));
  let musicalIndex = -1;
  const labels: (string | undefined)[] = sections.map((s, i) => {
    const m = metrics[i];
    if (!unknown(s)) musicalIndex++;
    const opening = musicalIndex === 0 || musicalIndex === 1 && metrics[firstMusical]?.vocalCoverage < .25 && metrics[firstMusical]?.lowRms > maxBass * .6;
    if (s.outroCandidate) return m.vocalCoverage >= .8 || m.vocalCoverage >= .5 && m.longestVocalBeats >= 8 ? 'Verse' : 'Outro';
    return s.endCue ? 'End' : s.label === 'Build Up' && (s.buildUpRhythm?.score || s.buildUpAnchor && !grid.manualCues) ? 'Build Up' : i === 0 && unknown(s) && m.kickCoverage <= .25 && (s.endSeconds - s.startSeconds) / beat < 16 ? 'Offset' : !opening && !unknown(s) && !s.outroCandidate && (s.dropAnchor && m.longestVocalBeats < 4 && m.vocalCoverage < .5 ||
      m.lowMidCoverage > .75 && m.lowRms >= maxBass * .6 && m.kickCoverage >= .625 && m.vocalCoverage < .25 && m.longestVocalBeats < 4) ? 'Drop' : undefined;
  });
  const hasVoice = (i: number) => metrics[i].vocalCoverage >= .25 || metrics[i].longestVocalBeats >= 4;
  // Inspect the preceding phrase of each Drop, skipping Unknown gaps. Do not
  // swallow earlier verses into an arbitrarily long build-up chain.
  for (let i = 0; i < sections.length; i++) if (labels[i] === 'Drop') {
    for (let j = i - 1; j >= 0; j--) {
      if (unknown(sections[j])) continue;
      const beats = (sections[j].endSeconds - sections[j].startSeconds) / beat;
      if (labels[j] === 'Build Up' || labels[j] === 'Drop' || Math.abs(beats - 32) > .25 || metrics[j].midCoverage <= .75) break;
      labels[j] = 'Build Up';
      break;
    }
  }
  // Instrumental breakdowns are defined by a whole-phrase bass collapse, not
  // by Vocal presence. Limit them to low-energy regions after an established
  // opening or Drop/Verse, never a short fill.
  const assignBreakdowns = () => { for (let i = 1; i < sections.length; i++) {
    if (unknown(sections[i]) || labels[i]) continue;
    const m = metrics[i], previous = metrics[i - 1];
    if (m.lowRms < maxBass * .3 && m.lowRms < previous.lowRms * .6 && m.midCoverage > .4 &&
      m.kickCoverage < .65) labels[i] = 'Break Down';
    else if (labels[i - 1] === 'Break Down' && m.lowRms < maxBass * .3 && m.midCoverage > .4 && m.kickCoverage < .65) labels[i] = 'Break Down';
  } };
  // A bridge occupies the one/two measured phrases between a breakdown/verse
  // and the next Build Up, with bass below the confirmed Drop level.
  const assignBridges = () => { for (let i = 0; i < sections.length; i++) if (labels[i] === 'Build Up') {
    for (let j = i - 1; j >= Math.max(0, i - 3); j--) {
      if (unknown(sections[j])) continue;
      if (labels[j] === 'Break Down' || labels[j] === 'Verse') {
        for (let k = j + 1; k < i; k++) if (!unknown(sections[k]) && !labels[k] && metrics[k].lowRms < maxBass * .65) labels[k] = 'Bridge';
        break;
      }
      if (labels[j]) break;
    }
  } };
  const quietBass = quantile(metrics.filter((_, i) => !unknown(sections[i])).map(m => m.lowRms), .25) * 1.25;
  let afterDrop = false, previousDrop: number | undefined, previousVerse: number | undefined, previousBreak: number | undefined;
  for (let i = 0; i < sections.length; i++) {
    if (unknown(sections[i])) continue;
    const m = metrics[i];
    if (labels[i] === 'Drop') {
      afterDrop = true; previousDrop = i; previousVerse = undefined; previousBreak = undefined; continue;
    }
    if (labels[i] === 'Break Down' || labels[i] === 'Bridge') { afterDrop = false; previousBreak = labels[i] === 'Break Down' ? i : undefined; previousVerse = undefined; continue; }
    if (labels[i] === 'Build Up') { afterDrop = false; previousVerse = undefined; previousBreak = undefined; continue; }
    if (labels[i] === 'Outro') { afterDrop = false; previousVerse = undefined; previousBreak = undefined; continue; }
    if (previousVerse !== undefined && hasVoice(i) && m.midCoverage > .4 && m.kickCoverage < .65 &&
      m.lowRms <= metrics[previousVerse].lowRms * .6 && m.lowRms <= quietBass) {
      labels[i] = 'Break Down'; afterDrop = false; previousBreak = i; previousVerse = undefined; continue;
    }
    const similarVerseEnergy = previousVerse === undefined || (m.lowRms >= metrics[previousVerse].lowRms * .7 &&
      m.lowRms <= metrics[previousVerse].lowRms * 1.4);
    const reference = previousVerse ?? previousDrop;
    const similarBandEnergy = reference === undefined || [
      [m.lowRms, metrics[reference].lowRms], [m.midRms, metrics[reference].midRms], [m.trebleRms, metrics[reference].trebleRms]
    ].every(([current, prior]) => prior < .0003 || current >= prior * .4 && current <= prior * 2.5);
    const clearNewVoice = previousVerse !== undefined || previousDrop === undefined ||
      m.vocalCoverage >= Math.max(.5, metrics[previousDrop].vocalCoverage + .25);
    if (afterDrop && previousBreak === undefined && hasVoice(i) && m.kickCoverage >= .8 &&
      m.kickVariation <= .45 && similarVerseEnergy && similarBandEnergy && clearNewVoice) {
      labels[i] = 'Verse'; previousVerse = i; continue;
    }
    if (previousBreak !== undefined && hasVoice(i) && m.midCoverage > .75 &&
      Math.abs((sections[i].endSeconds - sections[i].startSeconds) / beat - 32) <= .25 &&
      m.lowRms >= metrics[previousBreak].lowRms * 1.5) labels[i] = 'Build Up';
    afterDrop = false; previousVerse = undefined; previousBreak = undefined;
  }
  const firstBuild = labels.indexOf('Build Up') >= 0 ? labels.indexOf('Build Up') : labels.indexOf('Drop') >= 0 ? labels.indexOf('Drop') : sections.length;
  const dropBass = metrics.filter((_, i) => labels[i] === 'Drop').map(m => m.lowRms);
  const breakBass = metrics.filter((_, i) => labels[i] === 'Break Down').map(m => m.lowRms);
  const introCeiling = breakBass.length ? quantile(breakBass, .5) * 1.5 : quantile(dropBass, .5) * .65;
  let introPhrases = 0, versePhrases = 0;
  for (let i = 0; i < firstBuild; i++) {
    if (unknown(sections[i]) || sections[i].endCue) continue;
    if (labels[i]) break;
    const m = metrics[i];
    if (introPhrases < 2 && versePhrases === 0 &&
      ((m.lowRms <= introCeiling && (m.vocalCoverage >= .6 || m.vocalCoverage < .5 && m.longestVocalBeats <= 4)) || !hasVoice(i))) {
      labels[i] = 'Intro'; introPhrases++;
    } else if (versePhrases < 2 && m.vocalCoverage >= .6 && m.midCoverage > .75) {
      labels[i] = 'Verse'; versePhrases++;
    } else break;
  }
  const lastDrop = labels.lastIndexOf('Drop');
  for (let i = lastDrop + 1; lastDrop >= 0 && i < sections.length; i++) {
    if (!unknown(sections[i]) && !labels[i] && metrics[i].kickCoverage >= .8 && metrics[i].lowRms >= maxBass * .55)
      labels[i] = hasVoice(i) ? 'Verse' : 'Outro';
  }
  assignBreakdowns();
  assignBridges();
  const named = normalizeEndSections(sections.map((section, i) => {
    const m = metrics[i];
    const label = labels[i];
    const originalLabel = section.naming?.originalLabel ?? (section.dropAnchor || section.buildUpRhythm?.score ? 'Section' : section.label);
    return { ...section, label: label ?? originalLabel,
      naming: { version: 4, originalLabel, ...m, rule: label as NonNullable<AudioSection['naming']>['rule'] } };
  }), grid);
  return grid.trackPipelineVersion ? selectSectionVocabulary(named, grid) : named;
}
