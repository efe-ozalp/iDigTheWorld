/**
 * The places the evaluation writes cards for: every continent, land and sea,
 * famous and obscure. `articles` are English Wikipedia pages, best first, and
 * `sections` picks the headings worth keeping for the card in question. The
 * texts themselves are saved in cases/, by fetch-sources.js.
 */

const place = (slug, placeId, name, region, country, countryCode, lat, lon, topicPath, articles, sections) => ({
  slug,
  place: { placeId, name, region, country, countryCode, lat, lon, isOcean: false },
  topicPath,
  articles,
  sections,
});
const sea = (slug, name, lat, lon, topicPath, articles, sections) => ({
  slug,
  place: { placeId: `sea:${slug}`, name, region: '', country: '', lat, lon, isOcean: true, oceanName: name },
  topicPath,
  articles,
  sections,
});

const HISTORY = /history|founding|origins|settlement|empire|century|gold rush|war|colonial/i;
const FOOD = /cuisine|food|gastronomy|dish|drink/i;
const CULTURE = /culture|art|music|festival|religio|architecture|people|demograph|life/i;
const NATURE = /climate|geography|flora|fauna|wildlife|ecology|biodiversity|environment|marine|biology|life|nature/i;

export const PLACES = [
  // Africa
  place('timbuktu', 'gn:2449067', 'Timbuktu', 'Tombouctou', 'Mali', 'ML', 16.7735, -3.0074, ['history'], ['Timbuktu', 'Timbuktu Manuscripts'], HISTORY),
  place('zanzibar-city', 'gn:148730', 'Zanzibar', 'Zanzibar Urban/West', 'Tanzania', 'TZ', -6.1639, 39.1979, ['culture'], ['Stone Town'], CULTURE),
  place('lalibela', 'gn:331180', 'Lalibela', 'Amhara', 'Ethiopia', 'ET', 12.0317, 39.0476, ['culture'], ['Lalibela', 'Rock-Hewn Churches, Lalibela'], /church|culture|history/i),
  place('luderitz', 'gn:3355672', 'Lüderitz', 'Karas', 'Namibia', 'NA', -26.6481, 15.1594, ['history'], ['Lüderitz', 'Kolmanskop'], HISTORY),
  place('edinburgh-seven-seas', 'gn:3370684', 'Edinburgh of the Seven Seas', 'Tristan da Cunha', 'Saint Helena', 'SH', -37.0674, -12.3112, ['history'], ['Edinburgh of the Seven Seas', 'Tristan da Cunha'], HISTORY),
  // Asia
  place('samarkand', 'gn:1216265', 'Samarkand', 'Samarqand', 'Uzbekistan', 'UZ', 39.6542, 66.9597, ['history'], ['Samarkand', 'Registan'], HISTORY),
  place('varanasi', 'gn:1253405', 'Varanasi', 'Uttar Pradesh', 'India', 'IN', 25.3167, 83.0104, ['culture', 'Ghats'], ['Ghats in Varanasi', 'Varanasi'], /ghat|culture|festival/i),
  place('ulaanbaatar', 'gn:2028462', 'Ulan Bator', 'Ulaanbaatar', 'Mongolia', 'MN', 47.9077, 106.8832, ['culture'], ['Ulaanbaatar'], /culture|ger|festival|sport|museum/i),
  place('luang-prabang', 'gn:1655559', 'Luang Prabang', 'Luangphabang', 'Laos', 'LA', 19.8856, 102.1347, ['history'], ['Luang Prabang'], HISTORY),
  place('shibam', 'gn:69824', 'Shibam', 'Hadramawt', 'Yemen', 'YE', 15.9267, 48.6267, ['culture'], ['Shibam'], /architecture|history|culture/i),
  place('verkhoyansk', 'gn:2013465', 'Verkhoyansk', 'Sakha', 'Russia', 'RU', 67.55, 133.3833, ['biosphere'], ['Verkhoyansk'], NATURE),
  place('kanazawa', 'gn:1860243', 'Kanazawa', 'Ishikawa', 'Japan', 'JP', 36.6, 136.6167, ['culture'], ['Kanazawa'], /culture|craft|cuisine|gold/i),
  // Europe
  place('madrid', 'gn:3117735', 'Madrid', 'Madrid', 'Spain', 'ES', 40.4165, -3.7026, ['cuisine'], ['Cuisine of the Community of Madrid', 'Cocido madrileño'], FOOD),
  place('madrid-cocido', 'gn:3117735', 'Madrid', 'Madrid', 'Spain', 'ES', 40.4165, -3.7026, ['cuisine', 'Cocido madrileño'], ['Cocido madrileño'], /./),
  place('matera', 'gn:3173615', 'Matera', 'Basilicate', 'Italy', 'IT', 40.6667, 16.6, ['history'], ['Matera', 'Sassi di Matera'], HISTORY),
  place('tromso', 'gn:3133895', 'Tromsø', 'Troms', 'Norway', 'NO', 69.6489, 18.9551, ['biosphere'], ['Tromsø'], NATURE),
  place('torshavn', 'gn:2611396', 'Tórshavn', 'Streymoy', 'Faroe Islands', 'FO', 62.0097, -6.7716, ['history'], ['Tórshavn'], HISTORY),
  // North America
  place('madison', 'gn:5261457', 'Madison', 'Wisconsin', 'United States', 'US', 43.0731, -89.4012, ['history'], ['Madison, Wisconsin'], HISTORY),
  place('oaxaca', 'gn:3522507', 'Oaxaca', 'Oaxaca', 'Mexico', 'MX', 17.0606, -96.7254, ['cuisine'], ['Cuisine of Oaxaca', 'Oaxaca City'], FOOD),
  place('iqaluit', 'gn:5983720', 'Iqaluit', 'Nunavut', 'Canada', 'CA', 63.7506, -68.5145, ['biosphere'], ['Iqaluit'], NATURE),
  place('dawson-city', 'gn:5935277', 'Dawson City', 'Yukon', 'Canada', 'CA', 64.0601, -139.4333, ['history'], ['Dawson City'], HISTORY),
  // South America
  place('cusco', 'gn:3941584', 'Cusco', 'Cuzco', 'Peru', 'PE', -13.5226, -71.9673, ['history'], ['Cusco', 'Sacsayhuamán'], HISTORY),
  place('ushuaia', 'gn:3833367', 'Ushuaia', 'Tierra del Fuego', 'Argentina', 'AR', -54.8, -68.3, ['history'], ['Ushuaia'], HISTORY),
  place('iquitos', 'gn:3696183', 'Iquitos', 'Loreto', 'Peru', 'PE', -3.7491, -73.2538, ['history'], ['Iquitos'], HISTORY),
  place('potosi', 'gn:3907584', 'Potosí', 'Potosi', 'Bolivia', 'BO', -19.5836, -65.7531, ['history'], ['Potosí', 'Cerro Rico'], HISTORY),
  // Oceania
  place('coober-pedy', 'gn:2170403', 'Coober Pedy', 'South Australia', 'Australia', 'AU', -29.0139, 134.7533, ['culture'], ['Coober Pedy'], /history|culture|living|opal|attraction|sport/i),
  place('rotorua', 'gn:6241325', 'Rotorua', 'Bay of Plenty', 'New Zealand', 'NZ', -38.1387, 176.2453, ['biosphere'], ['Rotorua', 'Pōhutu Geyser'], /geotherm|geography|climate|lake/i),
  place('nukualofa', 'gn:4032402', 'Nuku‘alofa', 'Tongatapu', 'Tonga', 'TO', -21.1394, -175.2018, ['history'], ['Nukuʻalofa'], HISTORY),
  // Antarctica. Nothing is said about food there, so the honest answer is no card.
  place('mcmurdo', 'gn:6696480', 'McMurdo Station', '', 'Antarctica', 'AQ', -77.8463, 166.6682, ['cuisine'], ['McMurdo Station'], /history|life|media|sport|climate|description/i),
  // Open water
  sea('sargasso-sea', 'Sargasso Sea', 28, -66, ['biosphere'], ['Sargasso Sea'], NATURE),
  sea('weddell-sea', 'Weddell Sea', -73, -45, ['biosphere'], ['Weddell Sea'], /geology|ecology|exploration|climate|history|oceanography/i),
  sea('indian-ocean', 'Indian Ocean', -30, 80, ['biosphere', 'Coelacanth'], ['Coelacanth', 'Indian Ocean'], NATURE),
];
