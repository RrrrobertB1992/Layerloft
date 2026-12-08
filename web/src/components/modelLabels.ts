import type { Model } from '@layerloft/shared';
import { formatShortDate } from '../format';

/** "Missing since Dec 5" for a missing model, or null for a present one. */
export function missingLabel(model: Model): string | null {
  if (model.status !== 'missing') {
    return null;
  }
  return `Missing since ${formatShortDate(model.missingSince ?? model.lastSeenAt)}`;
}
