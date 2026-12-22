import { nameSections } from './sectionNaming';
import { classifyMusicType } from './musicType';

self.onmessage = event => {
  try {
    const { sections, grid, low, mid, vocal, rate, treble, activity } = event.data;
    const named = nameSections(sections, grid, low, mid, vocal, rate, treble, activity);
    self.postMessage({ sections: named, musicType: { ...classifyMusicType(named, grid), voiceSource: activity ? 'activity' : 'stem' } });
  } catch (error) { self.postMessage({ error: String(error) }); }
};
