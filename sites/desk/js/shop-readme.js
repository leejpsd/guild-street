// README.txt in the zip of "Move to my own address" (js/shop-move.js): the whole way from the
// folder to being asked from the street, for a person who can't ask us anything (p48).
//
// What it says of each host comes from that host's own documentation, read on the date the
// text gives (HOSTS; the pages are listed there): change the date with the text. What it says
// of the person comes from the shop's data, as the page writes it.
// Pure: the text only. Plain ASCII but for the person's own words, at most WIDTH characters a
// line, so it reads the same in every editor.
import { MemberRules } from "./member-rules.js";
import { ShopData } from "./shop-data.js";

/**
 * Writes the moved shop's README.txt.
 */
export class ShopReadme {
  /**
   * The longest line, in characters.
   */
  static WIDTH = 88;

  /**
   * The day the hosts' documentation was read.
   */
  static READ_ON = "December 25, 2026";

  /**
   * Tally House's seal page, in public (sites/arbiter/seal.html): a moved shop is on the public
   * web, and the page seals to the key the public arbiter holds.
   */
  static SEAL_PAGE = "https://arbiter.guildstreet.site/seal.html";

  /**
   * How to publish the folder on each host, at most three lines each:
   * - Vercel: vercel.com/docs/drop; vercel.com/docs/deployment-protection (every deployment's
   *   own address asks for a sign-in, the project's production domain does not);
   * - Netlify: docs.netlify.com/deploy/create-deploys (Netlify Drop);
   *   docs.netlify.com/manage/security/project-visibility (teams made on or after July 28, 2026
   *   start their projects private);
   * - Cloudflare Pages: developers.cloudflare.com/pages/get-started/direct-upload;
   * - GitHub Pages: docs.github.com, "Adding a file to a repository" (100 files at a time) and
   *   "Configuring a publishing source for your GitHub Pages site".
   */
  static HOSTS = [
    "Vercel: sign in, open https://vercel.com/drop and drop the folder there. The address to give people is the project's own (your-project.vercel.app, under Settings, Domains): a deployment's longer address can ask them to sign in.",
    "Netlify: sign in, open https://app.netlify.com/drop and drop the folder there. If the address asks people to sign in, open the project and select \"Make public\".",
    "Cloudflare Pages: in the dashboard, Workers & Pages, Create application, Get started, Drag and drop your files. The address is your-project.pages.dev.",
    "GitHub Pages: in a new public repository, Add file, Upload files, and drag in everything inside the folder. Then Settings, Pages, Deploy from a branch, main, / (root), Save. The address is https://your-name.github.io/your-repository/.",
  ];

  /**
   * Fold a paragraph at WIDTH. Words are never cut: a longer one gets a line of its own.
   *
   * :param text: The paragraph, on one line.
   * :param first: What the first line begins with, such as "- ".
   * :param rest: What every other line begins with.
   * :return: The lines, joined.
   */
  static fold(text, first = "", rest = "") {
    const lines = [];
    let line = first;
    let empty = true;
    for (const word of String(text).split(/\s+/).filter(Boolean)) {
      if (!empty && line.length + 1 + word.length > ShopReadme.WIDTH) {
        lines.push(line);
        line = rest;
        empty = true;
      }
      line += empty ? word : ` ${word}`;
      empty = false;
    }
    lines.push(line);
    return lines.join("\n");
  }

  /**
   * Fold list items, each under its own mark.
   *
   * :param items: The items.
   * :param mark: "- ", or "" to number them.
   * :return: The lines, joined.
   */
  static list(items, mark = "- ") {
    return items.map((item, index) => {
      const first = mark || `${index + 1}. `;
      return ShopReadme.fold(item, first, " ".repeat(first.length));
    }).join("\n");
  }

  /**
   * What the page says of the person that they typed themselves: each with the name of its
   * field in the shop's form, and its name in member.json.
   *
   * :param data: The shop's member data.
   * :return: A list of lines.
   */
  static typed(data) {
    const work = data.packages.map((item) => `${item.label}: ${MemberRules.SIZES.map((size) => `${size} ${MemberRules.hoursText(item.hours[size])}`).join(", ")} ("The work you take"; ${ShopData.onBoard(item.id) ? "packages" : "alsoTakes"})`);
    const shown = data.portfolio.map((item) => `Work you have done: ${item.title}${item.url ? `, ${item.url}` : ""} ("Work you have done"; portfolio)`);
    const rules = data.workingRules.map((rule) => `Your rule: ${rule} ("A working rule"; workingRules)`);
    return [
      `Your name: ${data.name} ("Your name"; name)`,
      `What you do: ${data.headline} ("What you do, in one line"; headline)`,
      `Where you work: ${data.location} ("Where you work"; location)`,
      ...work,
      `Your public rate: ${MemberRules.rateText(data)} ("Public rate"; rate)`,
      `Hours a week: ${data.weeklyHours} ("Hours a week"; weeklyHours)`,
      ...(rules.length ? rules : ["No working rules (\"A working rule\"; workingRules)"]),
      ...(shown.length ? shown : ["No work you have done (\"Work you have done\"; portfolio)"]),
    ];
  }

  /**
   * How people find the shop. The board asks a member only about the kinds of work it has, so a
   * kind only shops take (shared/shop-kinds.json) is asked about on the shop's own page.
   *
   * :param data: The shop's member data.
   * :return: The text.
   */
  static found(data) {
    const {fold, list} = ShopReadme;
    const name = data.name;
    const listed = (on) => MemberRules.listText(data.packages.filter((item) => ShopData.onBoard(item.id) === on).map((item) => item.label.toLowerCase()))
      .replace(/ and ([^,]*)$/, " or $1");
    const [kinds, own] = [listed(true), listed(false)];
    const nowhere = "Your shop is not listed anywhere. Hosting it does not list it on Guild Street, Guild Street does not know its address, and the page asks search engines not to index it.";
    if (!kinds) {
      return fold(`${nowhere} Guild Street's board has no ${own} jobs, so nobody can add you there. Send people the address: they can work out a price on your page, and ask your agent there.`);
    }
    return [
      fold(`${nowhere} Only people who have the address can add you. Try it yourself first, then send them the address and these steps:`),
      list([
        `Open https://guildstreet.site, write a job that needs ${kinds} work under "What needs doing?" and select "Pin it".`,
        "When the work packages are on the board, select \"Find members for each package\" if the members are not there yet.",
        "Under the members, in \"Add a member by address\", paste your address and select \"Add member\".",
        `"Found ${name}" means that page read your files, checked them and put you on that board, in that browser only. "Ticked for" names the packages you will be asked about. If you are not ticked, the line says why.`,
        "Ask. Your agent answers there from your files, by your rules. If they choose a team with you in it and settle, Tally House (Guild Street's arbiter) reads member.json from your address and works out your price from the rate and the hours in it.",
      ], ""),
      ...(own ? [fold(`Guild Street's board has no ${own} jobs. People ask you about that on your own page.`)] : []),
      fold("Nobody tells you when someone asks or settles: there is no server behind this site to do it. The signed sheet is the client's until they send it to you."),
    ].join("\n\n");
  }

  /**
   * How to set a lowest price Tally House alone can read.
   *
   * :return: The section.
   */
  static lowest() {
    const {fold, list} = ShopReadme;
    return `A LOWEST PRICE ONLY YOU KNOW

${fold("You can skip this. Without this step every team with you in it settles at its public quotes as they are, and when the client's cap is lower there is no deal. With it, Tally House can settle lower, down to the limits you typed, and shows them to nobody.")}

${list([
    `Open ${ShopReadme.SEAL_PAGE}, choose member.json from this folder and select "Read my file".`,
    "Type the lowest hourly rate you would accept and any discounts you would give on top of it, and select \"Seal\". Nothing you type leaves that page.",
    "Save sealed-terms.json in this folder, next to member.json, and publish the folder again. Only Tally House can open it.",
  ], "")}

${fold("The sealed file belongs to this exact member.json. After any change to member.json, and after a new download, seal again or delete sealed-terms.json: with an old one, Tally House refuses every team you are on.")}`;
  }

  /**
   * Write the file.
   *
   * :param data: The shop's member data.
   * :return: The text.
   */
  static text(data) {
    const {fold, list} = ShopReadme;
    const name = data.name;
    const short = MemberRules.shortName(data);
    const network = `${data.handle}_agent`;
    const asked = data.packages.filter((item) => ShopData.onBoard(item.id));
    const filled = ShopData.facts(data).map((fact) => `${fact.label}: ${fact.value} (${fact.key})`);
    return `${name}'s shop: a website with its own agent
Made with Guild Street (https://guildstreet.site) from your shop's data.

THE WHOLE WAY

1. Put this folder on a web host. See HOW TO HOST IT.
2. Open its address in a private window. See CHECK IT.
3. Read what it says about you. See WHAT YOUR PAGE SAYS ABOUT YOU.
4. Give the address to the people who should find you. See HOW TO BE FOUND.

WHAT THIS IS

${fold(`This folder is a complete website: ${name}'s page (index.html) and its agent, the network ${network}, with the browser runtime that runs the agent (runtime/). It is the same kind of site as a Guild Street member's, made in your browser from your shop's data. Nothing was uploaded to make it.`)}

${fold(`The page shows ${short}'s public rate, availability, kinds of work and working rules, and its quote form works out a price in the page itself. The agent answers from the same data with three reads (get_profile, get_availability, quote_work). It cannot book work or take payments.`)}

HOW TO HOST IT

${fold(`Unzip the download first. Publish everything in the folder ${data.handle}-shop as a site of its own, with index.html at the top. There is nothing to build and nothing to set. Any host of static files with https will do; the steps below follow each host's own documentation, read on ${ShopReadme.READ_ON}.`)}

${list(ShopReadme.HOSTS)}

${fold("Names that start with a dot (.well-known, .nojekyll) belong to the site. A Mac's Finder hides them until you press Command, Shift and the full stop together. Guild Street finds you without them; other agent sites look in .well-known.")}

${fold("Vercel reads vercel.json, and Netlify and Cloudflare Pages read _headers, only at the top of a site. That is why the shop needs a project of its own there. On GitHub Pages it can also stand in a folder of a site you have.")}

On any other host, three things have to be true:

${list([
    "It sends the header Access-Control-Allow-Origin: * with these files. Without it Guild Street cannot read them and nobody can add you.",
    "It sends the .mjs files in runtime/ as JavaScript (Content-Type: text/javascript), or the agent does not start.",
    "It does not forbid frames (X-Frame-Options, frame-ancestors) on bridge/: agent sites that call this one load bridge/action-bridge.html in a hidden frame.",
  ])}

CHECK IT

${list([
    "Open the address in a private window, where you are signed in nowhere. You should see your page, and its quote form should work out a price. If you see a sign-in page, so does everyone else: the site is not public yet.",
    "Open the address with /member.json at the end. You should see your data as plain text.",
  ], "")}

${fold("Opening index.html from your disk does not work: browsers do not run the page's scripts from file:// addresses.")}

HOW TO BE FOUND

${ShopReadme.found(data)}

WHOSE AI KEY

${asked.length ? `${fold("Questions from Guild Street need no key of yours: they run on the AI in use on that page.")}

` : ""}${fold(`${asked.length ? "The chat on your own page is different. " : ""}Each visitor connects their own AI account in "AI model settings" on the page (Connect with Otari, or a key from another provider). The key is saved in that person's browser, and their messages go from there to the provider they choose. This site does not use Guild Street's AI relay, which serves Guild Street's own pages only. "llm_router" in agent-manifest.json names the default router. The page and its quote form work without a key.`)}

WHAT YOUR PAGE SAYS ABOUT YOU

${fold("Read every line: the page and the agent state them as facts about you. In brackets: the field in your shop's form on Guild Street, and the name in member.json.")}

${list(ShopReadme.typed(data))}

${fold("You may not have typed the next ones: they were filled in for you from your browser and your kinds of work. Change them in the form under \"Filled in for you\".")}

${list(filled)}

${asked.length ? `${ShopReadme.lowest()}

` : ""}HOW TO UPDATE IT

${fold("The easiest way: change your shop on Guild Street, in the same browser, then select \"Move to my own address\" again and replace the files on your host.")}

${fold(`By hand: the same data is in index.html (the page's text), member-data.js (what the agent reads), member.json (the same data as plain JSON) and ${network}.network.json (the agent's instructions; ${network}.hocon is its source). Change each of them the same way, or the page and the agent will say different things. The comment at the top of each of these files says the same: they are yours to edit by hand. The files in runtime/ are the agentify runtime's own: leave them as they are.`)}

ONLY ITS OWN SCRIPTS RUN

${fold("A visitor's key is in the browser for this address, so any script on the page could read it. So the policy in index.html, in the <meta> line near the top, lets only this folder's own script files run, on any host. If you add a script from elsewhere, such as a visit counter, or write one into the page, the browser refuses it.")}

FILES

- index.html, styles.css, assistant.css, page.js: the page and its quote form
- early-press.js: keeps a press on the quote form that comes before the page has loaded
- fonts/: the lettering on the quote form's button, each font with its licence beside it
- site.js, site-actions.js, member-actions.js: the agent on the page and its three reads
- member-rules.js, package-kinds.js: the rules for profiles, dates and quotes
- member-data.js, member.json: ${short}'s public data
- ${network}.hocon, ${network}.network.json: the agent's network
- agent-manifest.json, links.json: the agent's public bundle files
- agent-mcp.json, .well-known/: discovery files
- bridge/: the reads other agent sites use, in a hidden frame
- vercel.json: the site's headers, for Vercel
- _headers: the site's headers, for Netlify and Cloudflare Pages
- 404.html: the page for an address that is not there
- .nojekyll: tells GitHub Pages to publish the .well-known folder
- runtime/: the agentify browser runtime (runtime/README.md, runtime/LICENSE.txt)
`;
  }
}
