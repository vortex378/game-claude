/** Bounty on a getaway: starts at $300 and rises $100 for every cop it escapes. */
export const bountyFor = (escapes: number): number => 300 + 100 * escapes;
/** Paid to a getaway's driver each time a cop fails to catch it. */
export const ESCAPE_ROYALTY = 50;
