/**
 * Everything the app is made from that somebody else made, for the credits
 * page. docs/LICENCES.md holds the evidence for each line; keep the two in step.
 */
export interface Credit {
  what: string;
  who: string;
  licence: string;
  url?: string;
  licenceUrl?: string;
}

const CC_BY = 'https://creativecommons.org/licenses/by/4.0/';
const CC_BY_SA = 'https://creativecommons.org/licenses/by-sa/4.0/';
const commons = (file: string) => `https://commons.wikimedia.org/wiki/File:${file}`;

export const CREDITS: readonly { heading: 'places' | 'words' | 'pictures' | 'globe' | 'software'; items: readonly Credit[] }[] = [
  {
    heading: 'places',
    items: [
      { what: 'Towns, regions and time zones, cut down and rearranged', who: 'GeoNames', licence: 'CC BY 4.0', url: 'https://www.geonames.org/', licenceUrl: CC_BY },
      { what: 'Seas, lakes, coasts and borders, simplified', who: 'Natural Earth', licence: 'public domain', url: 'https://www.naturalearthdata.com/' },
      { what: 'Links between places and articles', who: 'Wikidata', licence: 'CC0', url: 'https://www.wikidata.org/' },
    ],
  },
  {
    heading: 'words',
    items: [
      { what: 'Field notes, and what the cards are written from', who: 'the authors of Wikipedia', licence: 'CC BY-SA 4.0', url: 'https://www.wikipedia.org/', licenceUrl: CC_BY_SA },
      { what: 'Travel notes the cards are written from', who: 'the authors of Wikivoyage', licence: 'CC BY-SA 4.0', url: 'https://en.wikivoyage.org/', licenceUrl: CC_BY_SA },
    ],
  },
  {
    heading: 'pictures',
    items: [
      { what: 'The Madrid skyline', who: 'Zarateman', licence: 'CC0', url: commons('Madrid_-_Sky_Bar_360%C2%BA_(Hotel_Riu_Plaza_Espa%C3%B1a),_vistas_19.jpg') },
      { what: 'Downtown Madison', who: 'Wikideas1', licence: 'CC0', url: commons('Madison,_Wisconsin_skyline.jpg') },
      { what: 'Waihi Falls', who: 'Pseudopanax', licence: 'public domain', url: commons('Waihi_Falls_from_lookout.jpg') },
      { what: 'The open ocean, from the International Space Station', who: 'NASA', licence: 'public domain', url: commons('ISS006-E-44031_-_View_of_the_Indian_Ocean.jpg') },
    ],
  },
  {
    heading: 'globe',
    items: [
      { what: 'The face of the Earth: Blue Marble, with land relief and the sea floor', who: 'NASA Earth Observatory', licence: 'public domain', url: 'https://visibleearth.nasa.gov/collection/1484/blue-marble' },
      { what: 'The height of the land', who: 'NASA Earth Observatory', licence: 'public domain', url: 'https://visibleearth.nasa.gov/images/73934/topography' },
      { what: 'Both pictures, sized for a globe, and the globe itself', who: 'three-globe and react-globe.gl, by Vasco Asturiano', licence: 'MIT', url: 'https://github.com/vasturiano/three-globe' },
    ],
  },
  {
    heading: 'software',
    items: [
      { what: 'Drawing the page', who: 'React', licence: 'MIT', url: 'https://react.dev/' },
      { what: 'Drawing in three dimensions', who: 'three.js', licence: 'MIT', url: 'https://threejs.org/' },
      { what: 'Finding the time zone of a point', who: 'tz-lookup', licence: 'CC0', url: 'https://www.npmjs.com/package/tz-lookup' },
    ],
  },
];

/** Shown on the privacy page. To be replaced with a shared address before launch, never a personal one. */
export const CONTACT_ADDRESS = 'CONTACT';
