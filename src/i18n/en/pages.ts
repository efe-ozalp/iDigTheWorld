/** Owner: data. The credits and privacy pages. Every key starts with "common.". */
export const pages = {
  'common.pages': 'About this site',
  'common.credits': 'Credits',
  'common.privacy': 'Privacy',

  'common.credits.title': 'Credits',
  'common.credits.lead': 'This atlas was put together from the work of thousands of people who gave it away for others to use. These are the ones it leans on most.',
  'common.credits.places': 'Places',
  'common.credits.words': 'Words',
  'common.credits.pictures': 'Photographs',
  'common.credits.globe': 'The globe',
  'common.credits.software': 'Software',
  'common.credits.by': 'by {who}',
  'common.credits.words.note':
    'The topic cards are written by an AI model, Claude, from the articles named at the foot of each card. It can make mistakes, so follow the links when something matters.',
  'common.credits.pictures.note':
    'Nearly every place opens on a photograph from Wikimedia Commons. Who took it and how it may be used is written in the corner of the picture. These four come with the app:',
  'common.credits.team': 'The horse, the fish, the teacup, the book, the hands, the soil, the drops of water and the stickers were supplied by the team.',
  'common.credits.names':
    'Names of places follow GeoNames, and names of seas follow Natural Earth. Some places are claimed by more than one country, and others have more than one name. The name you see here is not a judgement about who is right.',
  'common.credits.built': 'Built at MadHacks 2026, where it won 1st place.',

  'common.privacy.title': 'Privacy',
  'common.privacy.draft': 'Draft. This page has not been checked by a lawyer yet.',
  'common.privacy.kids': 'The short version',
  'common.privacy.kids.1': 'You can play without telling us who you are. We never ask for your name, your age, your email or where you live.',
  'common.privacy.kids.2':
    'Your passport has to remember which stickers are yours. To do that, we keep a secret number in your browser. The number is random. It says nothing about you.',
  'common.privacy.kids.3': 'Nobody else can see your passport, and you cannot write to other players or read about them.',
  'common.privacy.kids.4': 'You can delete your passport whenever you like, and nobody can bring it back for you.',
  'common.privacy.parents': 'For parents and teachers',
  'common.privacy.parents.lead': 'iDigTheWorld has no accounts, no advertising and no trackers. This is everything it stores.',
  'common.privacy.cookie': 'One cookie',
  'common.privacy.cookie.text':
    'It holds a random identifier that keeps a passport together from one visit to the next. Scripts on the page cannot read it, it is never used for advertising, and it is not shared with anyone.',
  'common.privacy.kept': 'What a passport holds',
  'common.privacy.kept.text':
    'The places a player has visited, the digs that led there, the stickers found and where they were put. A dig is a spot clicked on the globe. We never ask a browser where it is.',
  'common.privacy.key': 'The passport key',
  'common.privacy.key.text':
    'To move a passport to another device, a player can ask for six random words and write them down. No email address is needed. Whoever has the words can open the passport, so keep them somewhere safe.',
  'common.privacy.network': 'Network addresses',
  'common.privacy.network.text':
    'To stop abuse, we count requests from each network under a scrambled code that changes every day. The address itself is not stored.',
  'common.privacy.others': 'Other services',
  'common.privacy.others.text':
    'The site runs on Cloudflare, which handles every visit on our behalf. Photographs load from Wikimedia, and text sometimes does too, so Wikimedia sees the network address that asks for them. The topic cards are written by an AI service that is sent the name of a place and articles about it, and nothing about the player.',
  'common.privacy.rights': 'Seeing it and deleting it',
  'common.privacy.rights.text':
    'The passport has a button that saves everything it holds as a file, and another that deletes it from our server and from the browser. We keep safety copies of the database in case something breaks, so what you delete can stay in those for up to 30 days. After that it is gone from them too.',
  'common.privacy.contact': 'Questions',
  'common.privacy.contact.text': 'Write to {contact}.',
} as const;
