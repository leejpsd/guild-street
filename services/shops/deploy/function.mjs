// The publishing service as one Vercel Function: src/handler.mjs with Vercel's store, cache and
// headers. pack.mjs writes the few lines of api/shops.mjs that hand it the two npm packages.
import { SHOPS } from "../../../sites/desk/js/shops-config.js";
import { Handler } from "../src/handler.mjs";
import { ShopPages } from "../src/pages.mjs";
import { Shops } from "../src/shops.mjs";
import { BlobStore } from "./blob-store.mjs";

/**
 * The tag the CDN keeps a shop's pages under.
 *
 * :param name: The shop's name.
 * :return: The tag.
 */
function tagOf(name) {
  return `shop-${name}`;
}

/**
 * Make the function.
 *
 * :param parts: {blob, functions, env, places, now, log}: the packages @vercel/blob and
 *   @vercel/functions, the environment (SHOPS_SECRET, SHOPS_OPERATOR_TOKEN, CRON_SECRET), and what
 *   the tests set.
 * :return: {fetch}, as Vercel's Node.js runtime takes it.
 */
export function createFunction({blob, functions, env, places = SHOPS, now, log}) {
  const pages = new ShopPages();
  const shops = new Shops({
    store: new BlobStore({blob: blob, cache: functions.getCache()}),
    pages: pages,
    kept: places.kept,
    secret: env.SHOPS_SECRET,
    now: now,
    // Removes the CDN's copies. invalidateByTag() would go on showing them once more.
    forget: (name) => functions.dangerouslyDeleteByTag(tagOf(name)),
  });
  const handler = new Handler({
    shops: shops,
    pages: pages,
    places: places,
    cronSecret: env.CRON_SECRET,
    operatorToken: env.SHOPS_OPERATOR_TOKEN,
    cacheHeaders: (seconds, name) => ({"Vercel-CDN-Cache-Control": `max-age=${seconds}`, "Vercel-Cache-Tag": tagOf(name)}),
    log: log,
  });
  // Vercel writes x-real-ip itself, over anything a visitor sends
  // (https://vercel.com/docs/headers/request-headers). Without it, everyone is one network.
  return {fetch: (request) => handler.handle(request, request.headers.get("x-real-ip") || "unknown")};
}
