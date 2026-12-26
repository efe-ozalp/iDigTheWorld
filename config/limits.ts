/** How much one player, or one network, may do. A classroom often shares one network. */
export const limits = {
  digsPer10Min: 30,
  digsPerDay: 300,
  newCardsPerHour: 30,
  newCardsPerHourPerNetwork: 300,
  /** Generous, because a whole school can share one address. */
  newPlayersPerDayPerNetwork: 1000,
  /** Cards that one "unkind" report each may take down in a day, worldwide. After that a card needs three players. */
  cardsDownByOneReportPerDay: 20,
  wikimediaPerMinute: 120,
} as const;
