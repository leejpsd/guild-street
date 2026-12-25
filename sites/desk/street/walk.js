// Walking in (p44): a house pressed on the street, and the street's camera on its way to the door
// while the browser opens the house's own site. The numbers only, no DOM: street.js moves the
// picture, and the member's page (members/street/walk-in.js) opens on the same crop of the same
// house and settles from there. tools/gen-member.mjs works out where the door is in each member's
// street.png with doorstep(), so both sites mean the same door.
//
// At the door one art pixel is a whole number of device pixels again, as everywhere on the street.

/** What the address says after a plain press on a house, so the page knows it was walked to. */
export const MARK = '#walk-in';

/**
 * The window at the door is this many art pixels high: no more than the band of street a member's
 * page has and the roof's edge under it (members/template/styles.css, --street-rows, --eave-rows).
 */
export const ROWS = 132;

/** Where a sign's iron is in street.png, in art pixels (tools/gen-member.mjs StreetView.MOUNT). */
export const MOUNT = Object.freeze({ x: 480, y: 68 });

/** How long the camera takes to the door; and after this long the street is whole again, whatever became of the page. */
export const TIME = 520;
export const BACK = 6000;

/**
 * Where a house's door is, from the iron its sign hangs on.
 *
 * :param P: The picture's projector (world.js projector().P).
 * :param house: The house, from layoutFor().
 * :param sign: Its sign, from layoutFor(); the iron is on the corner it names, or on the door's.
 * :return: {x, top}: the door's middle, and the row street.png starts at, in the projector's art pixels.
 */
export function doorstep(P, house, sign) {
  const { x, y, w, d, door, signZ } = house;
  const left = (sign?.corner || (door.face === 'L' ? 'L' : 'R')) === 'L';
  const iron = P(...(left ? [x, y + d] : [x + w, y]));
  const at = P(...(door.face === 'R' ? [x + w, y + door.at[1]] : [x + door.at[0], y + d]));
  return { x: Math.round(at[0]), top: Math.round(iron[1] - signZ) - MOUNT.y };
}

/**
 * One art pixel at the door, in CSS pixels: a whole number of device pixels, the least at which
 * ROWS of them are the window's height (members/street/walk-in.js has the same line).
 */
export const near = (height, ratio) => Math.ceil((height * ratio) / ROWS) / ratio;

/**
 * Where the picture goes for the door to stand in the middle of the window.
 *
 * :param o: {vw, vh, dpr, k, left, top, W, H, step}: the window in CSS pixels and its device pixel
 *   ratio; one art pixel in CSS pixels; the picture's corner in the window; its size in art pixels;
 *   and doorstep().
 * :return: {x, y, scale}: how far it moves, in CSS pixels, and how much larger it is, from its
 *   top left corner. The window is never past the picture's edge where the picture has more.
 */
export function camera({ vw, vh, dpr, k, left, top, W, H, step }) {
  const a = near(vh, dpr);
  const kept = (at, size, room) => Math.round(Math.min(0, Math.max(room - size * a, at)) * dpr) / dpr;
  return { x: kept(vw / 2 - step.x * a, W, vw) - left, y: kept(-step.top * a, H, vh) - top, scale: a / k };
}
