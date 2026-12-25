// The short listing files other sites' directories read from Guild Street's own hosts.
// tools/gen-directory.mjs collects the facts and writes them, so "npm run build" keeps them and
// "npm run check" catches an older one:
//
// - sites/desk/.well-known/agent-phonebook.json and sites/arbiter/.well-known/agent-phonebook.json,
//   the Agent Phonebook's listing file: {agents: [{name, description, endpoint, protocol,
//   homepage, tags}]}. Each host lists its own agent and no other. The format's optional fields
//   for a public contact, a report key and a paid job board are left out.
// - sites/desk/sidereal-domain.json, the Sidereal Domain's file, which puts the desk on a map of
//   agent sites: {mineral, colour, about}, about in at most 140 characters.
//
// Publishing them registers nothing anywhere.
//
// How many members are samples is counted from their data, not typed.

/**
 * Builds the listing files' documents.
 */
export class SiteListings {
  /**
   * What the Agent Phonebook calls a site whose agents run in the visitor's browser.
   */
  static PROTOCOL = "nsweb";

  /**
   * The tag every listing starts with.
   */
  static TAG = "open-agentic-web";

  /**
   * The desk's tags after TAG.
   */
  static DESK_TAGS = ["freelance", "teams"];

  /**
   * Tally House's tags after TAG.
   */
  static ARBITER_TAGS = ["arbiter", "signed-receipts"];

  /**
   * What the desk does, before the sentence that counts the sample profiles.
   */
  static DESK_ABOUT = "Describe a project in one sentence. Guild Street splits it into work packages and, after you approve each one, asks independent members' own sites; code turns their answers into team options.";

  /**
   * What another site may call on the desk.
   */
  static DESK_READ = "Other sites can call one read, find_members.";

  /**
   * What Tally House's assistant does, after the sentence on Tally House itself.
   */
  static ARBITER_ASSISTANT = "Its assistant quotes sellers' public prices and checks whether a seller's folder is ready.";

  /**
   * The desk's star in the Sidereal Domain: a mineral and one of its colours, from its list.
   */
  static STAR = {mineral: "topaz", colour: "sherry"};

  /**
   * What the desk is, in the Sidereal Domain, before the sentence that counts the sample profiles.
   */
  static STAR_ABOUT = "A street, not a mall: one sentence of work, answered by each member's own site.";

  /**
   * Small numbers in words.
   */
  static WORDS = ["none", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

  /**
   * Say how many members are sample profiles.
   *
   * :param members: The directory's members, each with "sample".
   * :return: Such as "Three of the four members are sample profiles.", or "" when none is.
   */
  static samples(members) {
    const count = members.filter((member) => member.sample).length;
    if (!count) {
      return "";
    }
    const word = (number) => SiteListings.WORDS[number] || String(number);
    const start = word(count);
    return `${start[0].toUpperCase()}${start.slice(1)} of the ${word(members.length)} members ${count === 1 ? "is a sample profile" : "are sample profiles"}.`;
  }

  /**
   * An Agent Phonebook file for one host's one agent.
   *
   * :param site: {name, siteUrl, network, description, tags}: network is the network's name.
   * :return: The document.
   */
  static phonebook({name, siteUrl, network, description, tags}) {
    return {
      agents: [{
        name: name,
        description: description,
        endpoint: new URL(`${network}.network.json`, siteUrl).href,
        protocol: SiteListings.PROTOCOL,
        homepage: siteUrl,
        tags: [SiteListings.TAG, ...tags],
      }],
    };
  }

  /**
   * The desk's Agent Phonebook file.
   *
   * :param desk: {url, brand, entry}: entry is the manifest's networks[0].
   * :param members: The directory's members.
   * :return: The document.
   */
  static deskPhonebook(desk, members) {
    return SiteListings.phonebook({
      name: desk.brand,
      siteUrl: desk.url,
      network: desk.entry.name,
      description: [SiteListings.DESK_ABOUT, SiteListings.samples(members), SiteListings.DESK_READ].filter(Boolean).join(" "),
      tags: SiteListings.DESK_TAGS,
    });
  }

  /**
   * Tally House's Agent Phonebook file. It says nothing of the desk's members.
   *
   * :param arbiter: {url, network, name, about}: about is the sentence "partner_sites" has.
   * :return: The document.
   */
  static arbiterPhonebook({url, network, name, about}) {
    return SiteListings.phonebook({
      name: name,
      siteUrl: url,
      network: network,
      description: `${about} ${SiteListings.ARBITER_ASSISTANT}`,
      tags: SiteListings.ARBITER_TAGS,
    });
  }

  /**
   * The desk's Sidereal Domain file.
   *
   * :param members: The directory's members.
   * :return: The document.
   */
  static siderealDomain(members) {
    return {...SiteListings.STAR, about: [SiteListings.STAR_ABOUT, SiteListings.samples(members)].filter(Boolean).join(" ")};
  }

  /**
   * Write a file's text.
   *
   * :param document: The document.
   * :return: The JSON, ending in a line break.
   */
  static text(document) {
    return `${JSON.stringify(document, null, 2)}\n`;
  }
}
