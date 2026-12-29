/** Fictional review clarification categories only; never a person-level decision or free-text note. */
export const RETURN_REASONS = Object.freeze({
  SCOPE_EVIDENCE: 'Confirm coverage or significant-effect assumptions',
  PROGRAM_ROLE: 'Clarify the program role and human reliance',
  DATA_CATEGORIES: 'Clarify personal information categories',
  VERSION_EVIDENCE: 'Confirm vendor, data or rules version evidence',
  SOURCE_RATIONALE: 'Clarify source evidence and disclosure rationale',
});

export const isReturnReason = (value) =>
  typeof value === 'string' && Object.hasOwn(RETURN_REASONS, value);
