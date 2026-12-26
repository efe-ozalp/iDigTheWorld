/** The daily sticker: how it is picked and how it is found. Safe to edit; see docs/CONTRACTS.md. */
export const sticker = {
  /** A dig that surfaces within this distance finds the sticker. */
  radiusKm: 250,
  /** The dig can be skipped, so this only stops instant scripts. */
  minDigMs: 1000,
  /** How far ahead picks are kept ready. */
  reserveDays: 7,
  /** With fewer of the coming days ready than this, the staff health page warns. */
  lowReserveDays: 3,

  noRepeatDays: 90,
  /** No two stickers in the same UN subregion within this many days. */
  regionGapDays: 7,
  /** Share of days that are ocean stickers, found by swimming ashore. */
  oceanShare: 0.12,
  /** Relative chance of each continent, before quality is considered. */
  continentWeights: { AF: 1, AN: 0.1, AS: 1.2, EU: 0.9, NA: 1, OC: 0.8, SA: 1 },
  /** 0 to 100, from article length, sections, photo and languages. */
  minQuality: 60,
  /** Never pick these. For places in crisis, or where a treasure hunt would be in poor taste. */
  excludeCountries: [] as string[],
  excludePlaces: [] as string[],
} as const;
