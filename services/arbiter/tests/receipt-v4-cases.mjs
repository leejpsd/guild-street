// The fixed requests whose POST /deal answers fixtures/receipt-v4-pinned.json pins byte
// for byte (deal.test.mjs, "receipt /4, byte for byte"). The helpers are passed in, so the
// same cases can be run against the arbiter's code at another commit to make the file.

/**
 * Build the cases.
 *
 * :param h: The test helpers (helpers.mjs).
 * :param keys: The arbiter keys.
 * :return: {name: [web, now, request]}, in a fixed order.
 */
export async function receiptV4Cases(h, keys) {
  const {web: sellers} = await h.sellerWeb(keys);
  const {web: unsealed} = await h.sellerWeb(keys, {"lantern-walks": {offer: {sample: false}, terms: null}});
  const scene = await h.sceneWeb(keys);
  const members = (cap) => ({
    sellers: [
      {site: h.SCENE_SITES.mina, items: [{id: "design", size: "standard", label: h.SCENE_LABELS.design}]},
      {site: h.SCENE_SITES.jp, items: [{id: "frontend", size: "standard", label: h.SCENE_LABELS.frontend}]},
    ],
    deadline: "2027-02-15",
    mandate: {budgetCap: {amount: cap, currency: "USD"}, canGive: {}},
  });
  return {
    "worked-example": [sellers, h.NOW, h.exampleDeal(305, {upfront: {upToPct: 100}})],
    "halfway": [sellers, h.NOW, h.exampleDeal(330)],
    "budget-shared": [sellers, h.NOW, h.exampleDeal(300, {upfront: {upToPct: 100}})],
    "no-deal": [sellers, h.NOW, h.exampleDeal(305, {upfront: {upToPct: 50}})],
    "nonce": [sellers, h.NOW, h.exampleDeal(330, {}, {nonce: "first-nonce-1"})],
    "unsealed-real": [unsealed, h.NOW, h.exampleDeal(356)],
    "members": [scene, h.SCENE_NOW, members(4000)],
    "members-no-deal": [scene, h.SCENE_NOW, members(1000)],
    "bad-request": [sellers, h.NOW, h.exampleDeal(330, {}, {deadline: "soon"})],
  };
}
