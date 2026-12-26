/** Owner: data. A place, its field notes and its topics. Every key starts with "common.". */
export const places = {
  'common.km': '{km} km',
  'common.degrees.north': '{degrees}° N',
  'common.degrees.south': '{degrees}° S',
  'common.degrees.east': '{degrees}° E',
  'common.degrees.west': '{degrees}° W',
  'common.coordinates': '{latitude}, {longitude}',

  'common.notes': 'Field notes',
  'common.notes.source': 'Source:',
  'common.notes.about': 'About {place}',
  'common.notes.about.spot': 'About this spot',
  'common.notes.unwritten': 'Nobody has written this place up yet, so the numbers below are all the notes there are.',
  'common.notes.unknown': 'Nothing could be looked up for this spot, so the numbers below are all the notes there are.',
  'common.notes.facts': 'Did you know?',
  'common.notes.numbers': 'By the numbers',
  'common.notes.travelled': 'Distance travelled',
  'common.notes.ahead': 'Tunnel ahead',
  'common.notes.swim': 'Swim to shore',
  'common.notes.time': 'Local time',
  'common.notes.coordinates': 'Coordinates',

  'common.place.nophoto': 'No photograph on file',
  'common.place.water': 'Open water',
  'common.place.land': 'Dry land',
  'common.place.time': 'Local time: {time}',

  'common.topic.cuisine': 'Cuisine',
  'common.topic.culture': 'Culture',
  'common.topic.history': 'History',
  'common.topic.biosphere': 'Biosphere',
  'common.topic.cuisine.label': 'cuisine',
  'common.topic.culture.label': 'culture',
  'common.topic.history.label': 'history',
  'common.topic.biosphere.label': 'biosphere',
} as const;

/**
 * A name as it reads inside an English sentence: "the Indian Ocean" and "the
 * Netherlands", but "Lake Superior", "Hudson Bay" and "Peru". Other languages
 * need a rule of their own.
 */
export function inSentence(name: string, isWater: boolean): string {
  if (/^the /i.test(name)) return name.replace(/^The /, 'the ');
  const takesThe = isWater
    ? /\b(ocean|seas?|channel|passage|straits?|gulf|canal|trench)$|^(bay|bight|gulf|seas?|straits?|mouth) (of|de)\b/i
    : /^(united|philippines|netherlands|bahamas|maldives|gambia|seychelles|comoros|democratic republic|dominican republic|central african|french southern)|\b(islands|republic|territory|territories)$/i;
  return takesThe.test(name) ? `the ${name}` : name;
}
