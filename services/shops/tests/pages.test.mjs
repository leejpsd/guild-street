// What a shop that is online is made of: its files, their headers, that nothing typed can become
// markup or script, and what the page says of itself.
// Run from the repository root: node --test "services/shops/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { MemberAddress } from "../../../sites/desk/js/member-address.js";
import { ShopPages } from "../src/pages.mjs";
import { FOLDERS, HOSTS, service, shop } from "./helpers.mjs";

const PAGES = new ShopPages();

/**
 * The nastiest texts the generator's rules take: quotes, ampersands, the template's own marks.
 */
const HOSTILE = {
  name: `Zoë "@@GS_name@@" O'Brien & Sons`,
  headline: `" onload="alert(1)" x="' onfocus='alert(1)' & &lt;script&gt;`,
  location: `javascript:alert(1)//"'&`,
  roles: `Web designer, " autofocus="`,
  skills: `$& $1 $\u0060, \\u003cscript\\u003e`.replaceAll("\u0060", "'"),
  rules: [`I won't work for "free" & I start after a brief. */ alert(1) /*`, `//--! ]]&gt; \\n \\" \\'`],
  shown: [{title: `"&'`, url: `https://example.com/?a="b"&c='d'`}],
};

test("nothing typed becomes markup, an attribute or script, in any file", () => {
  const files = PAGES.files(shop("noor", HOSTILE));
  const page = files.get("index.html");
  // Only the template's own scripts, each a file of this site; no handler, no inline script.
  const plain = PAGES.files(shop("noor")).get("index.html");
  // Every tag as the browser would read it, its attributes' values left out.
  const tags = (html) => html.replace(/<!--[\s\S]*?-->/g, "").match(/<[a-z](?:[^>"]|"[^"]*")*>/gi).map((tag) => tag.replace(/"[^"]*"/g, '""'));
  assert.deepEqual([...page.matchAll(/<script[^>]*>/g)].map((match) => match[0]), [...plain.matchAll(/<script[^>]*>/g)].map((match) => match[0]));
  assert.deepEqual([...new Set(tags(page))].sort(), [...new Set(tags(plain))].sort(), "The same tags with the same attributes as any shop's.");
  assert.ok(tags(page).every((tag) => !/\son[a-z]+\s*=/i.test(tag)));
  assert.ok(page.includes("&quot; onload=&quot;alert(1)&quot; x=&quot;&#39; onfocus=&#39;alert(1)&#39; &amp; &amp;lt;script&amp;gt;"));
  assert.ok(page.includes('href="https://example.com/?a=%22b%22&amp;c=%27d%27"'), "The link stays one attribute.");
  // The files that are data are still data.
  for (const [file, text] of files) {
    if (file.endsWith(".json")) {
      assert.doesNotThrow(() => JSON.parse(text), file);
    }
  }
  assert.equal(JSON.parse(files.get("member.json")).headline, HOSTILE.headline);
  // The one script with the shop's words in it holds one JSON value and nothing that runs.
  const script = files.get("member-data.js");
  const value = /export const MEMBER = (\{[\s\S]*?\n\});/.exec(script) || /=\s*(\{[\s\S]*\});?\s*$/.exec(script);
  assert.ok(value, "member-data.js holds one object");
  assert.equal(JSON.parse(value[1]).headline, HOSTILE.headline);
});

test("the page says once that a visitor made it and nobody checked, with a way to report it, and no address of a person", () => {
  const page = PAGES.files(shop("noor")).get("index.html");
  const line = '<p class="maker-note">A visitor made this page. Guild Street has not checked who they are. <a href="https://github.com/leejpsd/guild-street/issues/new?title=Report%20a%20shop%3A%20noor">Report this page</a></p>';
  assert.equal(page.split(line).length, 2);
  assert.equal(page.split("maker-note").length, 2);
  // Under the name, in the page's own part, not in a fold or at the foot.
  assert.ok(page.indexOf(line) > page.indexOf('id="member-name"') && page.indexOf(line) < page.indexOf("</header>") || page.indexOf(line) < page.indexOf('id="quote'));
  for (const [file, text] of PAGES.files(shop("noor"))) {
    assert.doesNotMatch(text, /[\w.+-]+@[\w-]+\.[a-z]{2,}/i, file);
  }
});

test("no file names Guild Street's relay or says who pays; the chat is for the visitor's own key", () => {
  const files = PAGES.files(shop("noor"));
  for (const [file, text] of files) {
    assert.ok(!/\/llm\/v1/.test(text), `${file} names the relay`);
    assert.ok(!/publisher_funded/.test(text) || file.endsWith(".js"), `${file} says publisher_funded`);
  }
  const router = JSON.parse(files.get("agent-manifest.json")).llm_router;
  assert.ok(!router || (!/guildstreet/.test(JSON.stringify(router)) && router.access_mode !== "publisher_funded"), JSON.stringify(router));
  assert.ok(files.get("index.html").includes("To chat with this agent, connect your own AI account in the settings below."));
});

test("every file has the member sites' own headers: the page policy, noindex, nosniff", async (t) => {
  for (const places of [HOSTS, FOLDERS]) {
    const there = await service(t, places);
    await there.save("noor");
    const files = [...PAGES.files(shop("noor")).keys(), ...PAGES.runtime().map((entry) => entry.path)];
    assert.ok(files.length > 40);
    for (const file of files.concat("")) {
      const {status, headers} = await there.page("noor", file);
      assert.equal(status, 200, file);
      assert.equal(headers["x-robots-tag"], "noindex, nofollow", file);
      assert.equal(headers["x-content-type-options"], "nosniff", file);
      assert.equal(headers["cache-control"], "public, max-age=0, must-revalidate", file);
      assert.equal(headers["set-cookie"], undefined, file);
      const policy = headers["content-security-policy"];
      assert.match(policy, file === "runtime/sandbox-worker.js" ? /^default-src 'none'; script-src blob:/ : /^default-src 'none'; script-src 'self'; /, file);
      if (file !== "runtime/sandbox-worker.js") {
        assert.doesNotMatch(/script-src ([^;]*)/.exec(policy)[1], /unsafe|https?:|data:|\*/, file);
        assert.match(policy, /base-uri 'none'; form-action 'self'/, file);
      }
      // Only what other sites read may be read by them.
      const shared = file === "agent-manifest.json" || file === "member.json" || file === "agent-mcp.json" || file === "ai-catalog.json" || file.endsWith(".network.json") || file.startsWith(".well-known/");
      if (headers["access-control-allow-origin"] !== undefined) {
        assert.ok(shared || /\.(json|txt|md)$/.test(file) || file.startsWith("bridge/"), `${file} is readable from anywhere`);
        assert.equal(headers["access-control-allow-origin"], "*", file);
      }
      assert.equal(headers["access-control-allow-credentials"], undefined, file);
    }
    const missing = await there.page("nobody");
    assert.deepEqual([missing.status, missing.headers["x-robots-tag"], missing.headers["content-security-policy"].startsWith("default-src 'none'; style-src")], [404, "noindex, nofollow", true]);
    assert.ok(!missing.text.includes("nobody"), "The page repeats nothing of the request.");
  }
  // They are the template's: a change there is a change here.
  const template = JSON.parse((await readFile(new URL("../../../members/template/vercel.json", import.meta.url), "utf8")).replaceAll("{{handle}}", "placeholder"));
  const everywhere = template.headers.find((rule) => rule.source === "/(.*)").headers;
  for (const {key, value} of everywhere) {
    assert.equal(PAGES.headers("index.html")[key], value, key);
  }
});

test("the scripts and styles are the same for every shop, and hold nothing of any", () => {
  const [one, two] = [PAGES.files(shop("noor", HOSTILE)), PAGES.files(shop("ada", {name: "Ada", headline: "Copy", location: "Oslo"}))];
  assert.ok(PAGES.shared().size >= 10);
  for (const [file, text] of PAGES.shared()) {
    assert.equal(one.get(file), text, file);
    assert.equal(two.get(file), text, file);
    assert.doesNotMatch(text, /placeholder_agent|"Placeholder"/, file);
  }
  // Each file of a shop's own is found by its path, and only those are.
  for (const name of ["noor", "ada"]) {
    for (const file of PAGES.files(shop(name)).keys()) {
      assert.equal(PAGES.ownFile(name, file), PAGES.shared().has(file) ? null : file, file);
    }
  }
  for (const file of ["../register.json", "register.json", "shops/noor.json", "ada_agent.network.json", "vercel.json", "README.txt", "sealed-terms.json", "constructor", "index.html/"]) {
    assert.equal(PAGES.ownFile("noor", file), null, file);
  }
});

test("a desk reads a shop by its address like any member, in both forms", async (t) => {
  for (const places of [HOSTS, FOLDERS]) {
    const there = await service(t, places);
    await there.save("noor");
    const address = places.address.replace("{name}", "noor");
    const found = await MemberAddress.read(address, {
      pageUrl: "https://guildstreet.site/",
      fetch: async (url) => {
        const {status, headers, text} = await there.ask("GET", String(url), {origin: "https://guildstreet.site"});
        assert.equal(headers["access-control-allow-origin"], "*", String(url));
        return new Response(text, {status: status, headers: {"content-type": headers["content-type"]}});
      },
    });
    assert.equal(found.ok, true, JSON.stringify(found));
    assert.equal(JSON.stringify(found).includes("Noor Haddad"), true);
  }
});
