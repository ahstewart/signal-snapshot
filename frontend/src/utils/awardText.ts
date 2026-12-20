/** "930 messages", but "27.8% of messages" (no space before a percent sign). */
export const awardAmount = (count: number, suffix = '') =>
  `${count.toLocaleString()}${suffix.startsWith('%') ? '' : suffix ? ' ' : ''}${suffix}`;
