// Every limit of the publishing service, in one place, with the amounts they protect.
//
// Vercel's Hobby plan stops Blob for 30 days when one of its monthly amounts is used up
// (https://vercel.com/docs/vercel-blob/usage-and-pricing, read 2026-12-30): 2,000 advanced
// operations (each write of a file is one; removing one is free), 10,000 simple ones (each read
// the CDN has no copy for), 1 GB kept, 10 GB sent. So the service counts its own writes and stops
// taking new shops long before the plan would stop everything: a shop that is online stays online,
// and can be taken offline, whatever anyone sends. tests/limits.test.mjs does the sums.
import { KEEP_DAYS, OFFLINE_MINUTES } from "../../../sites/desk/js/shop-address.js";
import { ShopData } from "../../../sites/desk/js/shop-data.js";

/**
 * A day, in milliseconds.
 */
export const DAY = 24 * 60 * 60 * 1000;

/**
 * What one publish may send, in bytes. The longest shop the form can make is about 12 KB.
 */
export const MAX_BODY = 16 * 1024;

/**
 * The longest link on a shop's page. The form's own number, so its maker is told there.
 */
export const { MAX_LINK } = ShopData;

/**
 * How many shops may be online at once.
 */
export const MAX_LIVE = 200;

/**
 * New shops, and saves of any kind, that one network (an IPv4 address, or an IPv6 /64) may make
 * in a day (UTC).
 */
export const NEW_PER_NETWORK = 3;
export const SAVES_PER_NETWORK = 20;

/**
 * Saves of any kind that everyone together may make in a day (UTC).
 */
export const SAVES_PER_DAY = 60;

/**
 * Writes of a file the service may use in any 31 days, out of the plan's 2,000. The rest is for
 * what it cannot count: a write another one made void, and someone looking at the store in Vercel's
 * dashboard, which counts as well.
 */
export const WRITES_PER_MONTH = 1900;
export const MONTH_DAYS = 31;

/**
 * The writes each act costs: a save writes the shop's file and the list of shops; taking one
 * offline writes the list (removing the file is free).
 */
export const SAVE_WRITES = 2;
export const REMOVE_WRITES = 1;

/**
 * How old, in seconds, what a visitor sees may be, step by step. A page is made from the store and
 * kept by the CDN for PAGE_SECONDS; a missing page for MISSING_SECONDS, so that a new shop shows
 * soon. This process keeps what it read for MEMO_SECONDS. The store may give the file before last
 * for STORE_SECONDS after a write (Vercel Blob says up to 60).
 */
export const PAGE_SECONDS = 180;
export const MISSING_SECONDS = 30;
export const MEMO_SECONDS = 20;
export const STORE_SECONDS = 60;

export { KEEP_DAYS, OFFLINE_MINUTES };
