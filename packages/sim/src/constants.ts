/**
 * Bump SIM_VERSION whenever a change alters how any run plays out (physics,
 * timing, world layout). Runs are stored with the version they were recorded in,
 * and the server only matches chases against runs from the same version.
 */
export const SIM_VERSION = 2;

/** Fixed physics step: 60 ticks per second. */
export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;
/** Getaway time limit: the city seals after 70 s. */
export const TIME_LIMIT_TICKS = 70 * TICK_HZ;
/** The robber's head start in a chase. */
export const HEAD_START_TICKS = 2 * TICK_HZ;
/** Distance in metres at which the cop catches the robber. */
export const CATCH_DIST = 5.5;
/** Display conversion from sim units per second to km/h. */
export const KMH = 3.6 * 1.25;
