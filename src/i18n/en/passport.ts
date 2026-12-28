/** Owner: passport. Every key starts with "passport.". */
export const passport = {
  'passport.dialog': 'Your passport',
  'passport.title': 'Passport',

  // Finding the way around
  'passport.sections': 'Parts of the passport',
  'passport.tab.stickers': 'Stickers',
  'passport.tab.travels': 'Travels',
  'passport.tab.safe': 'Safekeeping',
  'passport.back': 'Turn back',
  'passport.forward': 'Turn the page',
  'passport.where': '{section}, {n} of {count}',
  'passport.behind': 'This is the last saved copy. It will catch up when our records can be reached.',

  // Stickers
  'passport.sticker': '{place} sticker. Drag it, or use the arrow keys, to move it.',
  'passport.entries.more': 'and {count} more',
  'passport.stickers.empty.title': 'Your first sticker goes here',
  'passport.stickers.empty.text':
    'One is hidden somewhere on Earth every day. Dig until you surface close to it, then peel it off and stick it wherever you like.',

  // Visas
  'passport.visas': 'Visas',
  'passport.visas.empty.title': 'Room for your first visa',
  'passport.visas.empty.text': 'Dig anywhere on Earth. Every country you surface in, and every sea, will stamp its visa here in ink.',
  'passport.visas.loading': 'Finding the rest of your stamps…',
  'passport.visas.behind': 'The rest of your stamps will appear when our records can be reached.',
  'passport.stamp': 'Visa: {place}. First visited {date}.',
  'passport.stamp.again': 'Visa: {place}. First visited {date}, and more than once since.',
  'passport.stamp.visa': 'visa',
  'passport.stamp.admitted': 'admitted',
  'passport.stamp.entry': 'entry',
  'passport.stamp.arrived': 'arrived',
  'passport.stamp.sea': 'at sea',

  // The record page
  'passport.record': 'Explorer’s record',
  'passport.record.bearer': 'Bearer',
  'passport.record.bearer.value': 'The explorer',
  'passport.record.issued': 'Issued',
  'passport.record.issued.never': 'On your first dig',
  'passport.record.digs': 'Digs',
  'passport.record.places': 'Countries and seas',
  'passport.record.stickers': 'Stickers',

  // The passport key
  'passport.key': 'Passport key',
  'passport.key.about':
    'Six words that open this passport on another computer, tablet or phone. They also bring it back if this browser ever forgets it.',
  'passport.key.none': 'Dig a hole or peel a sticker first, so that there is something to keep safe.',
  'passport.key.make': 'Make a passport key',
  'passport.key.making': 'Making a key…',
  'passport.key.has': 'This passport already has a key. If you have lost it, make a new one.',
  'passport.key.new': 'Make a new key',
  'passport.key.new.sure': 'The key you wrote down before will stop working.',
  'passport.key.new.no': 'Keep the old one',
  'passport.key.words': 'Your passport key',
  'passport.key.once': 'Write these words down now. They are shown only once. Anyone who has them can open your passport.',
  'passport.key.unsure':
    'We couldn’t reach our records, so we can’t tell whether a new key was made. A key you wrote down before may have stopped working. Make another one in a little while, and write that one down.',
  'passport.key.copy': 'Copy the words',
  'passport.key.copied': 'Copied',

  'passport.use': 'Use a key on this device',
  'passport.use.label': 'The six words',
  'passport.use.go': 'Use this key',
  'passport.use.count.0': 'Type the six words of your passport key.',
  'passport.use.count': 'A passport key has six words. That was {count}.',
  'passport.use.meant': '“{word}” isn’t one of our words. Did you mean “{meant}”?',
  'passport.use.unknown': '“{word}” isn’t one of our words. Check how it is spelled.',
  'passport.use.sure.title': 'Join the two passports?',
  'passport.use.sure':
    'The passport on this device will be joined to the one that key opens. All the stickers and stamps are kept, together in one passport. This can’t be undone, and any key made for the passport on this device will stop working.',
  'passport.use.sure.yes': 'Join them for good',
  'passport.use.sure.no': 'Leave them apart',
  'passport.use.joining': 'Opening the passport…',
  'passport.use.wrong': 'That key doesn’t open a passport. Check each word and try again.',
  'passport.use.wait': 'That’s a lot of tries from here. Wait {minutes} minutes, then try again.',
  'passport.use.unsure':
    'We couldn’t reach our records, so we can’t tell whether the passports were joined. Use the same key again in a little while. Using it twice does no harm.',
  'passport.use.done': 'Your passport is open on this device.',
  'passport.use.done.added': 'Your passport is open on this device, with everything this device had collected added to it.',

  // Copy and delete
  'passport.save': 'Keep a copy',
  'passport.save.about': 'A file listing every sticker and stamp, to keep for yourself.',
  'passport.save.go': 'Save a copy',
  'passport.save.none': 'There is nothing in the passport to save yet.',
  'passport.save.done': 'Saved. Look in your downloads.',
  'passport.delete': 'Delete this passport',
  'passport.delete.about': 'Removes everything we keep about you. We never had your name, only this passport.',
  'passport.delete.go': 'Delete everything…',
  'passport.delete.sure':
    'Every sticker, stamp and dig will be gone, on every device that shares this passport, and you can’t get them back. We keep safety copies of our records for 30 days. Yours will be gone from those within 30 days too.',
  'passport.delete.type': 'Type the word “{word}” to go ahead',
  'passport.delete.word': 'delete',
  'passport.delete.yes': 'Delete it for good',
  'passport.delete.no': 'Keep my passport',
  'passport.delete.unsure':
    'We couldn’t reach our records, so we can’t tell whether your passport was deleted. Try again in a little while.',
  'passport.delete.done': 'Your passport has been deleted. It will be gone from our safety copies within 30 days.',

  'passport.figure.key': 'A brass key, and a label for its six words',
  'passport.figure.disk': 'A floppy disk, for keeping copies',

  'passport.unreachable': 'Our records can’t be reached right now. Nothing was changed. Try again in a little while.',

  // A passport the server no longer has
  'passport.lost':
    'Our records no longer have this passport. It may have been deleted on another device, or this browser may have forgotten which one was yours. What you see here is the last copy.',
  'passport.lost.key': 'I have a passport key',
  'passport.lost.new': 'Start a new passport',
  'passport.lost.new.sure': 'This last copy will be thrown away.',
  'passport.lost.new.no': 'Not yet',
} as const;
