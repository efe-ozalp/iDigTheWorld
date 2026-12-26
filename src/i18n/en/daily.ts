/** Owner: sticker. Every key starts with "daily.". */
export const daily = {
  // The tag on the globe
  'daily.tag': 'Today’s sticker',
  'daily.tagLeft': '{time} left',
  'daily.tagFound': 'found',
  'daily.tagPeel': 'ready to peel',
  'daily.tagNone': 'none today',

  // The note it opens
  'daily.noteTitle': 'Field telegram',
  'daily.noteTo': 'To every explorer on Earth',
  'daily.lede': 'A sticker is hidden somewhere in the world, in the same place for everybody. Work out where, then where to dig from so that you come up there.',
  'daily.loading': 'Waiting for the telegraph…',
  'daily.down': 'The line to headquarters is down, so there is no news of today’s sticker. You can still dig wherever you like.',
  'daily.none': 'No sticker has been hidden today. The next one is due at {clock} your time.',
  'daily.ends': 'Gone for good at {clock} your time, which is midnight UTC.',
  'daily.left': '{time} left',
  'daily.hours': '{hours} h {minutes} min',
  'daily.minutes': '{minutes} min',
  'daily.lastMinute': 'under a minute',

  'daily.hints': 'Hints',
  'daily.hintsNote': 'Free. Open as many as you like.',
  'daily.hint1': 'The region',
  'daily.hint2': 'The people and their past',
  'daily.hint3': 'The giveaway',
  'daily.hint4': 'Where to start digging',
  'daily.open': 'Open',
  'daily.opening': 'Opening…',
  'daily.openLabel': 'Open the hint: {hint}',
  'daily.sealed': 'sealed until you open number {number}',
  'daily.giveawayAsk': 'This one nearly tells you the answer.',
  'daily.giveawayYes': 'Open it anyway',
  'daily.giveawayNo': 'Keep it sealed',
  'daily.hintBusy': 'The telegraph is busy. Try again in a minute.',
  'daily.hintFailed': 'That hint did not come through. Try again.',

  'daily.misses': 'Where you have looked today',
  'daily.missAway': '{km} km away',
  'daily.missesMore': 'and {count} more',

  'daily.yesterday': 'Yesterday’s sticker was in {place}.',
  'daily.yesterdaySea': 'Yesterday’s sticker was in the {place}.',

  'daily.foundTitle': 'You found it!',
  'daily.foundWaiting': 'Your sticker from {place} is still waiting to be peeled off.',
  'daily.foundWaitingMany': 'Your stickers from {places} are still waiting to be peeled off.',
  'daily.claimedTitle': 'Today’s sticker is in your passport.',
  'daily.claimedNext': 'The next one is hidden at {clock} your time.',

  // On the arrival page
  'daily.missed': 'You surfaced {km} km from today’s sticker.',
  'daily.warmer': 'Warmer.',
  'daily.colder': 'Colder.',
  'daily.same': 'No nearer, no further.',
  'daily.ashore': 'Today’s sticker came up here too, but the current has carried it ashore. Swim to the nearest coast to find it.',
  'daily.ashoreSwimming': 'Swimming after today’s sticker…',
  'daily.alreadyHeld': 'Today’s sticker is already in your passport.',

  // The sticker itself
  'daily.stickerLabel': 'today’s sticker!',
  'daily.peelHint': 'click to peel it off',
  'daily.peelButton': 'Peel off today’s sticker, from {place}',
  'daily.peeled': 'Peeled! It is in your passport. Open the passport from the globe, at the bottom right, and stick it wherever you like.',
  'daily.stuck': 'It will not come off just yet. Give it another try.',
  'daily.keepsakePeel': 'Peel off the {place} sticker',
  'daily.keepsakePeeled': 'Sticker peeled!',
  'daily.keepsakePeeledNote': 'It is in your passport. Open the passport from the globe, at the bottom right, and stick it wherever you like.',
  'daily.keepsakeFound': 'Something is stuck to the bedrock.',
  'daily.keepsakeFoundNote': 'Peel it off for your passport!',
} as const;
