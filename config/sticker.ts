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
  /**
   * Never pick these: countries where a war is being fought, or that are under
   * attack in one. A treasure hunt there would be in poor taste. Anyone can
   * still dig there. Land that no single country holds is never picked either
   * (pick.ts), and data/left-out.tsv leaves out more places, by region.
   *
   * Checked on 2026-12-27 against Wikipedia's list of ongoing armed conflicts.
   * Read it again before launch and every few months. Names as in
   * server/places/countries.ts.
   */
  excludeCountries: [
    // Russia's war on Ukraine.
    'Russia', 'Ukraine',
    // Israel, Gaza and Lebanon, the Iran war, and what is left of the war in Syria.
    'Israel', 'Palestinian Territory', 'Lebanon', 'Syria', 'Iran', 'Iraq', 'Yemen',
    // Hit by missiles and drones in the Iran war.
    'Saudi Arabia', 'United Arab Emirates', 'Kuwait', 'Bahrain', 'Qatar',
    // Afghanistan and Pakistan, against each other and at home.
    'Afghanistan', 'Pakistan',
    'Myanmar',
    // Sudan, the Horn, the Congo and the Sahel.
    'Sudan', 'South Sudan', 'Ethiopia', 'Somalia', 'Democratic Republic of the Congo', 'Central African Republic',
    'Mali', 'Burkina Faso', 'Niger', 'Nigeria', 'Cameroon', 'Libya',
    'Haiti',
  ] as string[],
  excludePlaces: [] as string[],
} as const;
