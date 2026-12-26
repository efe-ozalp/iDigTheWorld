import { describe, expect, it } from 'vitest';
import { COUNTRIES, countryForms } from './countries.js';
import { bannedFor, leaksIn } from './leaks.js';
import { words } from './text.js';

/** Every officially assigned ISO 3166-1 alpha-2 code, and XK, which GeoNames uses for Kosovo. */
const ISO = (
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR ' +
  'CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ' +
  'ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ ' +
  'MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI ' +
  'SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW XK'
).split(' ');

/** Uninhabited, or without a town that counts as a capital. */
const NO_CAPITAL = ['AQ', 'BV', 'HM', 'UM'];

describe('the country table', () => {
  it('has every ISO country, each with a name, an adjective and a capital', () => {
    expect(ISO).toHaveLength(250);
    expect([...COUNTRIES.keys()].sort()).toEqual([...ISO].sort());
    for (const [code, { names, people, capitals }] of COUNTRIES) {
      expect(names.length, code).toBeGreaterThan(0);
      expect(people.length, code).toBeGreaterThan(0);
      if (!NO_CAPITAL.includes(code)) expect(capitals.length, code).toBeGreaterThan(0);
    }
  });

  it("knows each country by the name the runtime's own language data gives it", () => {
    const official = new Intl.DisplayNames(['en'], { type: 'region' });
    for (const [code, { names }] of COUNTRIES) {
      const name = words(official.of(code)!).replace(/ sar china$/, '').replace(/\bst\b/g, 'saint');
      const ours = names.map((n) => words(n).replace(/\bst\b/g, 'saint'));
      expect(ours.some((n) => name.includes(n) || n.includes(name)), `${code}: ${name}`).toBe(true);
    }
  });

  it('catches the name, adjective and capital of every country in a sentence', () => {
    for (const [code, country] of COUNTRIES) {
      const place = { name: 'Xyzzy', country: country.names[0], countryCode: code, isOcean: false, lat: 0, lon: 0, summary: '', photoUrl: '', photoCredit: '' };
      const banned = bannedFor(place, []);
      for (const form of [...country.names, ...country.people, ...country.capitals]) {
        for (const said of [form, form.toUpperCase(), words(form)]) {
          // Two letters only count with their capitals: "US" but not "us".
          if (words(form).replace(/ /g, '').length <= 3 && said === words(form)) continue;
          expect(leaksIn(`People call it ${said}, you know.`, banned), `${code}: ${said}`).not.toEqual([]);
        }
      }
    }
  });

  it('joins the forms of one country', () => {
    expect(countryForms('Spanish')).toContain('Spain');
    expect(countryForms('Spaniards')).toContain('Spain');
    expect(countryForms('Swiss')).toContain('Switzerland');
    expect(countryForms('table')).toEqual([]);
  });
});
