import { describe, expect, it } from 'vitest';
import { ADULT, FILTER } from '../scripts/seed.ts';

describe('discovery filters', () => {
  it('blocks explicit pages but not place names that contain the letters', () => {
    for (const t of ['Sex', 'XXXX', 'Pornhub', 'OnlyFans', 'Hentai']) expect(ADULT.test(t), t).toBe(true);
    for (const t of ['Essex', 'Sussex', 'Middlesex', 'Dune', 'Taylor_Swift']) expect(ADULT.test(t), t).toBe(false);
  });
  it('blocks list, year and date pages', () => {
    for (const t of ['Main_Page', 'List_of_Marvel_films', 'Lists_of_deaths', '2026', '2026_in_film', 'December_10', '10_December']) expect(FILTER.test(t), t).toBe(true);
    for (const t of ['2026_FIFA_World_Cup', 'Dune:_Part_Three', 'May_(film)']) expect(FILTER.test(t), t).toBe(false);
  });
});
