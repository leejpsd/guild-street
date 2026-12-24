// The Content-Security-Policy of Guild Street's pages, one source for every site: Tally House
// sends it from static-site.mjs, tools/gen-arbiter-site.mjs writes it into the two sellers'
// vercel.json, and the desk's and the members' vercel.json, the members' page and the desk's
// my-shop-sw.js carry the same text (services/arbiter/tests/page-policy.test.mjs fails when one
// of them differs).
//
// What it is for: a visitor who connects their own AI account has a key in this browser's
// storage for the page's origin, and any script on the page could read it. So only the site's
// own script files run ('self'): nothing written into the page as script, an on... attribute or
// a string, and nothing from another host.
//
// Nothing these pages load makes code from strings. The runtime's other agent loop
// (runtime/generated/agent-runner.bundle.js) would try once, but it is never loaded on a site whose
// manifest says "deployment": {"mode": "static"}, as all of these do.

/**
 * Write a page's policy. Every kind of content is refused unless a line here allows it.
 *
 * What stays open, and why:
 * - connect-src https: the visitor chooses the AI provider or router, on any host, and the page
 *   calls it directly. localhost and 127.0.0.1 are for a model on the visitor's own computer,
 *   which the runtime supports, and for running the sites locally; a policy cannot name an IPv6
 *   address, so a model on [::1] has to be given as localhost.
 * - style-src 'unsafe-inline': the agentify runtime's interface (runtime/ui.js) writes a <style>
 *   and style attributes, and so do parts of these pages. An injected style cannot read the key.
 * - img-src and font-src data: the pages' pictures and lettering are partly inside their styles.
 *
 * Nothing about who may frame the page (frame-ancestors, X-Frame-Options): other agent sites
 * load bridge/action-bridge.html in a hidden frame.
 *
 * :param options: {frames: what the page may load in a frame, scripts: what may run,
 *   connect: what it may call}, each a source list.
 * :return: The policy, one line.
 */
export function pagePolicy({frames = "'none'", scripts = "'self'", connect = "'self' https: http://localhost:* http://127.0.0.1:*"} = {}) {
  return [
    "default-src 'none'",
    `script-src ${scripts}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    `connect-src ${connect}`,
    `frame-src ${frames}`,
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; ");
}

/**
 * The members' pages, a visitor's shop and Tally House: they call no other site's agents, so
 * they frame nothing.
 */
export const PAGE_POLICY = pagePolicy();

/**
 * The desk: it asks each freelancer's agent through the bridge of their own site, in a hidden
 * frame. A visitor may bring a shop from any https address, and their own shop is under
 * my-shop/ here.
 */
export const DESK_POLICY = pagePolicy({frames: "'self' https:"});

/**
 * The two sample sellers: one page each, with its styles and pictures inside it and no script,
 * form or request.
 */
export const SELLER_POLICY = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; object-src 'none'; base-uri 'none'; form-action 'none'";

/**
 * The policy for a page that keeps its script inside it: the page's own, plus the SHA-256 of
 * each inline script, so exactly those run and a changed or added one does not.
 *
 * :param html: The page.
 * :param digest: (text) => the text's SHA-256 in base64.
 * :return: The policy.
 */
export function policyWithInlineScripts(html, digest) {
  const inline = [...html.replaceAll("\r\n", "\n").matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter(([, attributes]) => !/\bsrc\s*=/i.test(attributes))
    .map(([, , text]) => `'sha256-${digest(text)}'`);
  return pagePolicy({scripts: ["'self'", ...inline].join(" ")});
}
