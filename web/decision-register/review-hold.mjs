// Separate conservative workflow gate; the statutory scope classifier is unchanged.
import { CASES } from './register.mjs';

export function reviewHoldReason(caseId, assumptions, classification) {
  const selected = CASES.find((item) => item.id === caseId);
  if (!selected) return 'Choose a matching fictional scenario before review.';
  const unknown = Object.keys(assumptions).filter((key) => assumptions[key] === 'unknown');
  const reasons = [];
  if (unknown.length)
    reasons.push('Resolve unknown assumptions before review: ' + unknown.join(', '));
  if (classification.status === 'DISCLOSURE_REVIEW') {
    if (assumptions.role !== selected.assumptions.role) {
      reasons.push('Changed program role leaves the actual decision kind unconfirmed.');
    }
    if (assumptions.personal === 'yes' && selected.assumptions.personal !== 'yes') {
      reasons.push('New personal information categories are not established.');
    }
    if (reasons.length)
      reasons.push('Choose a matching fictional scenario or obtain qualified review.');
  }
  if (!reasons.length && classification.status === 'HOLD')
    reasons.push('Clarify scope before review.');
  return reasons.length ? reasons.join(' ') : null;
}
