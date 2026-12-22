import type { VoiceActivity } from '../types';

// Bridge only brief, bounded pauses between detected sung syllables; never
// extend a positive region into a long instrumental passage.
export function voicePresence(activity: VoiceActivity): boolean[] {
  const mask=activity.scores.map(score=>score>=activity.threshold);
  for(let i=0;i<mask.length;) {
    if(mask[i]){i++;continue;}
    const start=i;while(i<mask.length&&!mask[i])i++;
    if(start>0&&i<mask.length&&(i-start)*activity.hopSeconds<=1)for(let j=start;j<i;j++)mask[j]=true;
  }
  return mask;
}
