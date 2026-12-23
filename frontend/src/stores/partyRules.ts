export interface Combo { value: number; multiplier: number }

export type AchievementId = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19;

type Levels = readonly (readonly [score: number, intensity: number])[];
export const TYPING_LEVELS: Levels = [[1, .001], [25, .5], [50, 1], [100, 2], [250, 4], [500, 8], [1000, 12], [9001, 16]];
export const MENTION_LEVELS: Levels = [[1, .25], [25, .75], [50, 1], [100, 2], [250, 4], [500, 8], [1000, 20], [9001, 50]];

export const comboScore = ({ value, multiplier }: Combo) => value * multiplier;

export function interpolate(score: number, levels: Levels): number {
  const next = levels.findIndex(([at]) => at >= score);
  if (next === 0) return score > 0 ? levels[0][1] : 0;
  if (next < 0) return levels.at(-1)?.[1] ?? 0;
  const [low, from] = levels[next - 1];
  const [high, to] = levels[next];
  return from + (to - from) * (score - low) / (high - low);
}

const multipliers: Partial<Record<AchievementId, number>> = { 4: 2, 5: 4, 6: 5, 7: 7 };
const scores: Partial<Record<AchievementId, number>> = { 8: 430, 9: 555, 10: 898, 11: 1337, 12: 2048 };
const values: Partial<Record<AchievementId, number>> = { 16: 64, 17: 88, 18: 99, 19: 113 };

export function comboAchievements(combo: Combo): AchievementId[] {
  const earned = (goals: Partial<Record<AchievementId, number>>, met: (goal: number) => boolean) =>
    (Object.entries(goals).filter(([, goal]) => met(goal)).map(([id]) => Number(id) as AchievementId));
  return [
    ...earned(multipliers, (goal) => combo.multiplier >= goal),
    ...earned(scores, (goal) => comboScore(combo) === goal),
    ...earned(values, (goal) => combo.value === goal),
  ];
}
