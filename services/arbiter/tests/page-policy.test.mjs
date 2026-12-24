// The pages' Content-Security-Policy (src/page-policy.mjs): what it lets in, that every copy of it
// is the same text, and that no page or script of ours needs what it refuses. Which headers
// each host sends is in deploy.test.mjs (Vercel) and one-origin.test.mjs (Tally House).
// Run from the repository root: node --test "services/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { DESK_POLICY, PAGE_POLICY, SELLER_POLICY, policyWithInlineScripts } from "../src/page-policy.mjs";
import { INLINE_SCRIPT_PAGES } from "../src/static-site.mjs";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const SITES = ["sites/desk", "sites/arbiter", "sites/members/mina", "sites/members/tomas", "sites/members/aiko", "sites/members/jp", "sites/arbiter-sellers/harbor-inn", "sites/arbiter-sellers/lantern-walks"];

/**
 * A policy as {directive: source list}.
 *
 * :param policy: The policy.
 * :return: The directives.
 */
function parts(policy) {
  return Object.fromEntries(policy.split("; ").map((part) => [part.split(" ")[0], part.split(" ").slice(1).join(" ")]));
}

/**
 * Every file of a site that a visitor can load, by extension, without its tests and the
 * runtime's bundle.
 *
 * :param extensions: Such as [".html"].
 * :return: Paths from the repository root.
 */
async function served(extensions) {
  const files = [];
  for (const site of SITES) {
    for (const entry of await readdir(path.join(ROOT, site), {recursive: true, withFileTypes: true})) {
      const file = path.relative(ROOT, path.join(entry.parentPath, entry.name));
      if (entry.isFile() && extensions.includes(path.extname(entry.name)) && !/\/tests\/|\/runtime\/generated\//.test(file)) {
        files.push(file);
      }
    }
  }
  return files;
}

test("only the site's own script files run, on every page; styles alone may be inline", () => {
  for (const policy of [PAGE_POLICY, DESK_POLICY]) {
    const allowed = parts(policy);
    assert.equal(allowed["default-src"], "'none'");
    assert.equal(allowed["script-src"], "'self'");
    assert.equal(allowed["worker-src"], "'self'");
    assert.equal(allowed["object-src"], "'none'");
    assert.equal(allowed["base-uri"], "'none'");
    assert.equal(allowed["form-action"], "'self'");
    assert.doesNotMatch(policy, /unsafe-eval|wasm|\*(?!; |\s|$)|blob:|report-/);
    assert.equal(policy.match(/'unsafe-inline'/g).length, 1);
    assert.equal(allowed["style-src"], "'self' 'unsafe-inline'");
    // The visitor's provider is on any https host, or on their own computer.
    assert.equal(allowed["connect-src"], "'self' https: http://localhost:* http://127.0.0.1:*");
    // Other agent sites frame the bridge.
    assert.equal(allowed["frame-ancestors"], undefined);
  }
  assert.equal(parts(PAGE_POLICY)["frame-src"], "'none'");
  assert.equal(parts(DESK_POLICY)["frame-src"], "'self' https:");
  assert.equal(parts(SELLER_POLICY)["script-src"], "'none'");
});

test("every copy of the policy is the same text", async () => {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${PAGE_POLICY}">`;
  for (const file of ["members/template/index.html", ...SITES.filter((site) => site.includes("members")).map((site) => `${site}/index.html`)]) {
    const page = await readFile(path.join(ROOT, file), "utf8");
    assert.equal(page.split("Content-Security-Policy").length, 2, file);
    assert.ok(page.includes(meta), file);
    // Before anything the page loads, and within the first 1,024 bytes after the charset.
    assert.ok(page.indexOf(meta) < page.search(/<link|<script/), file);
  }
  const worker = await readFile(path.join(ROOT, "sites/desk/my-shop-sw.js"), "utf8");
  assert.ok(worker.includes(`POLICY: "${PAGE_POLICY}; frame-ancestors 'self'"`));
});

test("no page has a script, a handler or a link the policy would refuse", async () => {
  const pages = await served([".html"]);
  assert.ok(pages.length >= 15, pages.join(" "));
  for (const file of pages) {
    const html = (await readFile(path.join(ROOT, file), "utf8")).replace(/<!--[\s\S]*?-->/g, "");
    const inline = [...html.matchAll(/<script\b([^>]*)>/gi)].filter(([, attributes]) => !/\bsrc=/.test(attributes)).length;
    assert.equal(inline, INLINE_SCRIPT_PAGES.has(file.replace("sites/arbiter", "")) ? 1 : 0, `${file}: put the script in a file`);
    assert.doesNotMatch(html, /<[a-z][^>]*\son[a-z]+\s*=/i, `${file}: an on... attribute`);
    assert.doesNotMatch(html, /javascript:|<base\b|<object\b|<embed\b/i, file);
    for (const [, url] of html.matchAll(/<(?:script|link|img|iframe)\b[^>]*\s(?:src|href)="([^"]*)"/gi)) {
      assert.doesNotMatch(url, /^(?:https?:)?\/\//, `${file} loads ${url}`);
    }
  }
});

test("no script of ours makes code from strings, and no site loads the runtime's bundle that would", async () => {
  for (const file of await served([".js", ".mjs"])) {
    const code = await readFile(path.join(ROOT, file), "utf8");
    assert.doesNotMatch(code, /\bnew Function\(|(?<![\w.$])eval\(|document\.write\(|setAttribute\(\s*["'`]on[a-z]+["'`]/, file);
  }
  for (const site of SITES.filter((name) => !name.includes("sellers"))) {
    const manifest = JSON.parse(await readFile(path.join(ROOT, site, "agent-manifest.json"), "utf8"));
    assert.equal(manifest.deployment.mode, "static", `${site}: ?runner=langchain would load runtime/generated/agent-runner.bundle.js, which tries new Function("")`);
  }
});

test("a page's inline scripts are named by their hash, each one, and only those", () => {
  const digest = (text) => createHash("sha256").update(text).digest("base64");
  const page = "<script src=\"a.js\"></script>\n<script>one()</script>\r\n<script type=\"module\">\r\n  two();\r\n</script>";
  // A browser reads the page with \n line ends, and hashes that.
  assert.equal(policyWithInlineScripts(page, digest), PAGE_POLICY.replace("script-src 'self'", `script-src 'self' 'sha256-${digest("one()")}' 'sha256-${digest("\n  two();\n")}'`));
  assert.equal(policyWithInlineScripts("<p>No script</p>", digest), PAGE_POLICY);
});
