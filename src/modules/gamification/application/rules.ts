import type { GamificationSettings } from '../../identity/index.js';
import type { ValidDayRules } from '../domain/valid-training-day.js';

export const validDayRulesOf = (settings: GamificationSettings): ValidDayRules => ({
  minCompletedSetsPercent: settings.validDayMinCompletedSetsPercent,
  minDurationMinutes: settings.validDayMinDurationMinutes,
});
