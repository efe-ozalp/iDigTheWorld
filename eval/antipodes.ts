import type { AntipodeFacts } from '../ai/write-hints.js';

/**
 * Where a hole must start to come out at each place that hints are written
 * for. The server works these out from its own map of the world; here they are
 * written down, so the evaluation needs no database.
 */
const atSea = (ocean: string, where: string, ...anchors: string[]): AntipodeFacts => ({
  facts: `The hole must start in open water, in the ${ocean}, ${where}.`,
  plain: `Start your hole at sea, in the ${ocean}, ${where}.`,
  anchors: [ocean, ...anchors],
});
const onLand = (where: string, ...anchors: string[]): AntipodeFacts => ({
  facts: `The hole must start on land, ${where}.`,
  plain: `Start your hole ${where}, and you will come out in the right place.`,
  anchors,
});

export const ANTIPODES: Record<string, AntipodeFacts> = {
  timbuktu: atSea('Pacific Ocean', 'about 110 km north-west of Lautoka, Fiji', 'Lautoka', 'Fiji'),
  lalibela: atSea('Pacific Ocean', 'about 360 km south of Taiohae, French Polynesia', 'Taiohae', 'French Polynesia'),
  samarkand: atSea('Pacific Ocean', 'about 1400 km south of Hanga Roa, Chile', 'Hanga Roa', 'Chile'),
  kanazawa: atSea('Atlantic Ocean', 'south of the Equator'),
  matera: atSea('Pacific Ocean', 'south of the Equator'),
  tromso: atSea('Southern Ocean', 'south of the Equator'),
  torshavn: atSea('Southern Ocean', 'south of the Equator'),
  cusco: onLand('about 51 km south of Pleiku, Vietnam', 'Pleiku', 'Vietnam'),
  ushuaia: onLand('about 130 km west of Bagdarin, Russia', 'Bagdarin', 'Russia'),
  'coober-pedy': atSea('Atlantic Ocean', 'north of the Equator'),
  rotorua: onLand('at Linares, Spain', 'Linares', 'Spain'),
  'sargasso-sea': atSea('Indian Ocean', 'about 36 km south-west of Kalbarri, Australia', 'Kalbarri', 'Australia'),
};
