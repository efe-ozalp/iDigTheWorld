/** How much one player, or one network, may do. A classroom often shares one network. */
export const limits = {
  digsPer10Min: 30,
  digsPerDay: 300,
  newCardsPerHour: 30,
  newCardsPerHourPerNetwork: 300,
  /** Generous, because a whole school can share one address. */
  newPlayersPerDayPerNetwork: 1000,
  wikimediaPerMinute: 120,
} as const;
