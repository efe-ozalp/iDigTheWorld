/** Owner: AI. Every key starts with "cards.". */
export const cards = {
  'cards.label': '{topic} card',
  'cards.layer': '{topic} · layer {depth} of {max}',
  'cards.back': 'Back up',
  'cards.close': 'Close',
  'cards.deeper': 'Dig deeper:',
  'cards.bedrock': 'You’ve hit bedrock.',
  'cards.bedrockText': 'This is as deep as the digging goes here.',
  'cards.toTop': 'Back to the top',

  'cards.writing': 'The explorer is reading up on {subject}…',
  'cards.writingLong': 'Nobody has dug here before, so this card is being written now. It will be kept for everyone who comes after you.',

  'cards.writtenBy': 'Written by AI from {sites}, {date}.',
  'cards.and': '{first} and {second}',
  'cards.wikipedia': 'Wikipedia',
  'cards.wikivoyage': 'Wikivoyage',
  'cards.sources': 'Sources:',
  'cards.licence': 'CC BY-SA 4.0',
  'cards.textUnder': 'text under',

  'cards.extract': 'From the encyclopedia',
  'cards.extractNote': 'No card could be written for this one, so these are {site}’s own words.',
  'cards.summaryNote': 'The card could not be fetched, so these are the encyclopedia’s own words about {place}. Close the card and open it again to retry.',
  'cards.source': 'Source:',

  'cards.report': 'Something wrong with this card?',
  'cards.reportAsk': 'What is wrong with it?',
  'cards.reportWrong': 'It isn’t true',
  'cards.reportUnkind': 'It’s unkind',
  'cards.reportBroken': 'It looks broken',
  'cards.reportOther': 'Something else',
  'cards.reportCancel': 'Never mind',
  'cards.reportSending': 'Sending your note…',
  'cards.reportSent': 'Thank you. The note has been sent, and the card will be looked at.',
  'cards.reportNoPlayer': 'Notes can be sent once you have dug your first tunnel.',
  'cards.reportFailed': 'The note could not be sent. Please try again in a little while.',
} as const;
