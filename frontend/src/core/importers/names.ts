/**
 * Fallback display names. Everyone is called by name in the analytics and in Wrapped, including the
 * person who made the export: never "You", since anyone in the group may be reading it.
 */
export const UNKNOWN_NAME = 'Unknown';
/** Only when a source really doesn't carry the owner's own name; renameable in the Wrapped builder. */
export const OWNER_FALLBACK_NAME = 'Export owner';
/** Names a later source may replace with a real one ('You' is what older versions wrote). */
export const PLACEHOLDER_NAMES = [UNKNOWN_NAME, OWNER_FALLBACK_NAME, 'You'];
/** SQL list literal for PLACEHOLDER_NAMES (constants only, no user data). */
export const PLACEHOLDER_SQL = `(${PLACEHOLDER_NAMES.map((n) => `'${n}'`).join(', ')})`;
