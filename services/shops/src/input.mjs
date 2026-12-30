// What a maker's browser sends to put a shop online, checked before anything is kept. Everything
// in it is taken as hostile: whoever sends it may never have opened the form, and it is shown on
// Guild Street's own domain.
//
// The shop is its member data and nothing else: no file, no markup, no script. It is taken only
// when all of this holds:
// - it passes the generator's own rules (MemberData.problems(), the code that checks every
//   member's data file): known fields only, every text short, without angle brackets, braces,
//   backticks or line breaks, every number in its range, dates, days and currencies that exist;
// - it is exactly what the shop form makes. The data is turned back into the form and made again
//   with the form's own code (js/shop-data.js), and any difference refuses it. So what only a
//   member's file in this repository may have (labelRules, shortName, http links, a kind of work
//   under another name) is refused, a link is https without a user name or password, and what is
//   kept is what this code made, never what was sent;
// - no text has a hidden character that could turn the line around or hide part of it, none is
//   without anything to see, and no link is longer than MAX_LINK. The form refuses these too, with
//   the same code (ShopData.offline()), so a maker is told on the field.
// The page then escapes every value where it goes (js/shop-site.js).
import { MemberData } from "../../../sites/desk/js/member-data.js";
import { ShopData } from "../../../sites/desk/js/shop-data.js";
import { MAX_LINK } from "./limits.mjs";

/**
 * Write a JSON value with its objects' keys in order, to compare two.
 *
 * :param value: The value.
 * :return: The text.
 */
export function sorted(value) {
  return JSON.stringify(value, (key, node) => {
    if (node === null || typeof node !== "object" || Array.isArray(node)) {
      return node;
    }
    return Object.fromEntries(Object.keys(node).sort().map((name) => [name, node[name]]));
  });
}

/**
 * Check what was sent for a shop.
 *
 * :param sent: The request's body, parsed.
 * :param name: The name in the address, which must be the shop's handle.
 * :return: {ok: true, data}, the shop's member data as this code makes it, or {ok: false, why}: a
 *   sentence for whoever sent it. It never repeats what was sent.
 */
export function readShop(sent, name) {
  const refuse = (why) => ({ok: false, why: why});
  if (sent === null || typeof sent !== "object" || Array.isArray(sent) || Object.keys(sent).join() !== "data") {
    return refuse("Send one JSON object with \"data\" and nothing else.");
  }
  const data = sent.data;
  let made;
  try {
    const problems = ShopData.MEMBER_DATA.problems(data, name);
    if (problems.length) {
      const field = problems[0].field.split(/[.[]/)[0];
      return refuse(`The shop's data does not pass the checks${Object.hasOwn(MemberData.FIELDS, field) ? ` ("${field}")` : ""}.`);
    }
    made = ShopData.toData(ShopData.formFrom(data), name);
  } catch (error) {
    return refuse("The shop's data is not what the shop form makes.");
  }
  if (sorted(made) !== sorted(data) || made.sample !== false
    || made.workingRules.length > ShopData.MAX_RULES || made.portfolio.length > ShopData.MAX_SHOWN) {
    return refuse("The shop's data is not what the shop form makes.");
  }
  const [unfit] = ShopData.offline(made);
  if (unfit) {
    return refuse(unfit.kind === "longlink" ? `A link is at most ${MAX_LINK} characters.`
      : `The shop's data has a hidden character in it, or a text with nothing to see ("${unfit.field.split("[")[0]}").`);
  }
  return {ok: true, data: made};
}
