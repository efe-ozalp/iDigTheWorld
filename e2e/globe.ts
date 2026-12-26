import { expect, type Page } from '@playwright/test';

/**
 * Clicking a chosen spot on the globe. The globe is a picture with nothing in
 * it to select, so the place on screen is worked out from where the camera is.
 */
export interface Spot {
  lat: number;
  lon: number;
}

const RAD = Math.PI / 180;
/** Half the camera's field of view, and its distance from the centre in globe radii once it has pulled back. */
const HALF_VIEW = 25 * RAD;
const DISTANCE = 3;
/** The furthest a single click may reach, well inside the visible edge. */
const REACH = 50 * RAD;

function angleBetween(a: Spot, b: Spot): number {
  const h = Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** A point part of the way along the great circle from one spot to another. */
function along(a: Spot, b: Spot, share: number): Spot {
  const whole = angleBetween(a, b);
  const vector = ({ lat, lon }: Spot) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
  const [from, to] = [vector(a), vector(b)];
  const [p, q] = [Math.sin((1 - share) * whole) / Math.sin(whole), Math.sin(share * whole) / Math.sin(whole)];
  const [x, y, z] = from.map((value, i) => value * p + to[i] * q);
  return { lat: Math.asin(z) / RAD, lon: Math.atan2(y, x) / RAD };
}

/** Where a spot is on screen while the camera looks straight down at another. */
function offsetFrom(centre: Spot, spot: Spot, height: number): { x: number; y: number } {
  const dLon = (spot.lon - centre.lon) * RAD;
  const [cs, ss, cc, sc] = [Math.cos(spot.lat * RAD), Math.sin(spot.lat * RAD), Math.cos(centre.lat * RAD), Math.sin(centre.lat * RAD)];
  const x = cs * Math.sin(dLon);
  const y = ss * cc - cs * sc * Math.cos(dLon);
  const z = ss * sc + cs * cc * Math.cos(dLon);
  const scale = height / 2 / Math.tan(HALF_VIEW) / (DISTANCE - z);
  return { x: x * scale, y: -y * scale };
}

async function clickAt(page: Page, dx: number, dy: number): Promise<Spot> {
  const box = (await page.locator('.globe canvas').boundingBox())!;
  const [x, y] = [box.x + box.width / 2 + dx, box.y + box.height / 2 + dy];
  const waiting = page.getByText('Click anywhere on the globe to set down your explorer');
  // The globe looks for the mouse a few times a second, and takes a click only where it has seen the mouse resting.
  // A person rests there without trying. On a busy machine it can still miss one, and then the page goes on waiting.
  for (let tries = 0; tries < 3; tries++) {
    await page.mouse.move(x, y);
    await page.waitForTimeout(300);
    await page.mouse.click(x, y);
    if (await waiting.waitFor({ state: 'hidden', timeout: 3000 }).then(() => true, () => false)) break;
  }
  await expect(page.getByRole('button', { name: 'Dig!' })).toBeVisible({ timeout: 25_000 });
  // The field notes give the spot's coordinates, rolled up or not.
  const notes = page.getByRole('region', { name: 'Field notes', includeHidden: true });
  await expect(notes).toContainText(/[\d.]+° [NS], [\d.]+° [EW]/);
  const [, lat, ns, lon, ew] = /Coordinates\D*([\d.]+)° ([NS]), ([\d.]+)° ([EW])/.exec((await notes.textContent())!)!;
  return { lat: Number(lat) * (ns === 'N' ? 1 : -1), lon: Number(lon) * (ew === 'E' ? 1 : -1) };
}

/** Drops the explorer in the middle of whatever the globe is showing, and says where that was. */
export async function dropInTheMiddle(page: Page): Promise<Spot> {
  await expect(page.locator('.globe canvas')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500); // The globe's first pictures and camera move.
  return clickAt(page, 0, 0);
}

/** Back to the globe, with the camera pulled out and still over the same spot. */
export async function backToGlobe(page: Page): Promise<void> {
  await page.getByRole('button', { name: /Return to world view|Dig somewhere else/ }).click();
  await page.waitForTimeout(1600); // The camera takes 1.1 seconds.
}

/** Drops the explorer on a chosen spot, in as many hops as it takes to turn the globe there. */
export async function dropAt(page: Page, from: Spot, target: Spot): Promise<void> {
  let centre = from;
  for (let hop = 0; hop < 8; hop++) {
    const angle = angleBetween(centre, target);
    const next = angle <= REACH ? target : along(centre, target, REACH / angle);
    const { height } = (await page.locator('.globe canvas').boundingBox())!;
    const { x, y } = offsetFrom(centre, next, height);
    const landed = await clickAt(page, x, y);
    // A hundred kilometres is close enough to be well inside the sticker's radius.
    if (angleBetween(landed, target) < 1 * RAD) return;
    centre = landed;
    // The camera goes on closing in behind the page, and only a finished move leaves it over the spot.
    await page.waitForTimeout(3800);
    await backToGlobe(page);
  }
  throw new Error('Could not reach the spot on the globe');
}
