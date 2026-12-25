/** Card and hint writing. AI_DAILY_CAP_USD in the environment overrides dailyCapUsd. */
export const ai = {
  /** Hard stop, in US dollars per UTC day. */
  dailyCapUsd: 1,
  /** Cards are written ahead of a click only while spending is below this share of the cap. */
  aheadShare: 0.5,
  /** The last part of the cap, kept back from cards so the daily hints can always be written. */
  hintReserveShare: 0.2,
  /** Changing this rewrites cards as they are next asked for. */
  cardPromptVersion: 1,
  hintPromptVersion: 1,
  modelTimeoutMs: 20_000,
} as const;
