// The developers' page's own code (developers.html): the arbiter's address, keys and limits filled
// in from js/arbiter-config.js, the snippets other teams copy, and "Check my folder". Public facts
// only: it never loads the private limits form (js/settle-form.js). The visitor's page is
// index.html (js/landing.js), and js/old-places.js brings its old addresses here.
import { ArbiterActions } from "./arbiter-actions.js";
import {
  ARBITER_SIGNING_KEYS,
  ARBITER_SEALING_KEY,
  ARBITER_URL,
  NETWORK_URL,
  RULES,
  SAMPLE_SELLERS,
  SITE_URL,
  VERIFY_JS_SHA256,
} from "./arbiter-config.js";
import { Dom } from "./dom.js";

/**
 * Runs the developers' page.
 */
export class Developers {
  /**
   * The label other sites give the arbiter on their consent card, as suggested.
   */
  static LABEL = "Guild Street Arbiter";

  /**
   * The values the page shows from js/arbiter-config.js, by the name in data-config.
   *
   * :return: The values.
   */
  static configValues() {
    return {
      apiUrl: ARBITER_URL,
      siteUrl: SITE_URL,
      networkUrl: NETWORK_URL,
      signingKid: ARBITER_SIGNING_KEYS.keys.map((key) => key.kid).join(", "),
      sealingKid: ARBITER_SEALING_KEY.kid,
      verifySha256: VERIFY_JS_SHA256,
    };
  }

  /**
   * Give the tool name another site's runtime makes from the arbiter's network URL: the
   * URL's whole path, with "/" as "_".
   *
   * :param networkUrl: The network URL.
   * :return: The tool name, such as "guild_arbiter".
   */
  static toolName(networkUrl) {
    return new URL(networkUrl).pathname.replace(/^\/+/, "").replaceAll("/", "_");
  }

  /**
   * Write the snippets another team copies, with this arbiter's addresses and key.
   *
   * :return: {hocon, manifest, line, check, page}.
   */
  static snippets() {
    const origin = new URL(SITE_URL).origin;
    const tool = Developers.toolName(NETWORK_URL);
    return {
      hocon: `"link_labels": {
    ${JSON.stringify(NETWORK_URL)}: ${JSON.stringify(Developers.LABEL)}
},
...
"tools": [${JSON.stringify(NETWORK_URL)}]`,
      manifest: `"allowed_peers": [${JSON.stringify(origin)}]`,
      line: `- To settle a fair price with sellers that publish an offer, ask ${tool} with the sellers' folder addresses, the items and quantities, and any deadline. Never put a budget or limit in the request: the visitor types it in the arbiter's own window. Pass on its summary lines exactly.`,
      check: `node SKILL_DIR/scripts/build_network.mjs <your network>.hocon --manifest agent-manifest.json
node SKILL_DIR/scripts/check_partner.mjs ${NETWORK_URL} --origin <your site's origin>`,
      page: `import { verifyReceipt } from "./verify.js";   // a copy, next to your page

const ARBITER = ${JSON.stringify(ARBITER_URL)};
const PINNED_KEYS = ${JSON.stringify(ARBITER_SIGNING_KEYS)};

const response = await fetch(\`\${ARBITER}deal\`, {
  method: "POST",
  headers: {"Content-Type": "application/json"},
  body: JSON.stringify(request),   // sellers, items, nonce and mandate, built by your page code
});
const signed = await response.json();
const result = await verifyReceipt(signed, PINNED_KEYS);   // then check issuer, format, request and nonce`,
    };
  }

  /**
   * Fill the page from js/arbiter-config.js and start its form.
   */
  static start() {
    const values = Developers.configValues();
    for (const element of document.querySelectorAll("[data-config]")) {
      element.textContent = values[element.dataset.config] || "";
    }
    for (const element of document.querySelectorAll("[data-rule]")) {
      element.textContent = String(RULES[element.dataset.rule]);
    }
    for (const link of document.querySelectorAll("[data-api-href]")) {
      link.href = new URL(link.dataset.apiHref, ARBITER_URL).href;
    }
    for (const link of document.querySelectorAll("[data-seller-href]")) {
      const seller = SAMPLE_SELLERS.find((candidate) => candidate.id === link.dataset.sellerHref);
      link.href = seller ? new URL("offer.json", seller.site).href : "#";
    }
    const snippets = Developers.snippets();
    for (const [name, text] of Object.entries(snippets)) {
      document.querySelector(`#snippet-${name}`).textContent = text;
    }
    document.querySelector("#pinned-key").textContent = JSON.stringify(ARBITER_SIGNING_KEYS, null, 2);
    const check = document.querySelector("#check-form");
    check.addEventListener("submit", Developers.checkFolder);
    if (Dom.takeHeld(check)) {
      Developers.checkFolder({preventDefault: () => {}});
    }
  }

  /**
   * Check the folder the visitor typed, through the arbiter.
   *
   * :param event: The form's submit event.
   */
  static async checkFolder(event) {
    event.preventDefault();
    const field = document.querySelector("#check-site");
    const button = document.querySelector("#check-button");
    const out = document.querySelector("#check-result");
    const site = field.value.trim();
    if (!/^https?:\/\/\S+$/.test(site)) {
      field.setAttribute("aria-invalid", "true");
      out.replaceChildren(Dom.element("p", "Type the full address of your folder, starting with https://.", "form-error"));
      field.focus();
      return;
    }
    field.setAttribute("aria-invalid", "false");
    button.disabled = true;
    out.replaceChildren(Dom.element("p", "Asking the arbiter…", "status"));
    const result = await ArbiterActions.check({site: site});
    button.disabled = false;
    out.replaceChildren(...Developers.checkResult(result));
  }

  /**
   * Show a folder check.
   *
   * :param result: From ArbiterActions.check().
   * :return: The elements to show.
   */
  static checkResult(result) {
    if (!result.ok) {
      return [Dom.element("p", result.reason, "problem")];
    }
    const shown = [Dom.element("p", result.text, result.ready ? "sheet-check" : "problem")];
    const problems = result.publicFile ? result.publicFile.problems : [];
    if (problems.length > 1) {
      const list = Dom.element("ul");
      for (const problem of problems) {
        list.append(Dom.element("li", problem));
      }
      shown.push(list);
    }
    if (result.sealedTerms && result.publicFile && result.publicFile.ok) {
      shown.push(Dom.element("p", `Sealed terms: ${result.sealedTerms.text}`, "field-note"));
    }
    return shown;
  }
}

// Start only on the developers' page, not when a test imports this module.
if (typeof window !== "undefined" && document.querySelector("#check-form")) {
  Developers.start();
}
