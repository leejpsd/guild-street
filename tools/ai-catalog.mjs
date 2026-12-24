// The desk's AI Catalog, sites/desk/.well-known/ai-catalog.json: one entry for each of Guild
// Street's agentic sites, so a catalog reader such as the NANDA Index finds them from the
// desk's domain. tools/gen-directory.mjs collects the sites and writes the file, so
// "npm run build" keeps it and "npm run check" catches an older one.
//
// The shape is the AI Catalog specification, v0.9 release candidate
// (https://github.com/Agent-Card/ai-catalog, specification/ai-catalog.md, at 579333f):
// "specVersion", "host" and "entries", each with "identifier", "type" and "url". The NANDA
// Index's reader (projnanda/nanda-index-v2, server/src/services/remoteEntry.ts, at 7d6b466)
// still asks for the field's older name, "mediaType", and drops an entry without it, so each
// entry carries both; the specification allows members it does not define. The identifiers
// follow the NANDA Index's published form, urn:air:<domain>:agent:<short-name>.
//
// An entry points at the site's agent-manifest.json. Its type is what that file is served as,
// application/json: the sites have no A2A or MCP endpoint, so no card type is claimed. The
// network's name and address are under "extensions". Every sentence is one the manifests or
// the members' data already hold.

/**
 * Builds the AI Catalog document from the sites it is given.
 */
export class AiCatalog {
  /**
   * The specification's version string.
   */
  static SPEC_VERSION = "0.9";

  /**
   * What each entry's "url" is served as.
   */
  static TYPE = "application/json";

  /**
   * The key of each entry's extension: the desk's domain, reversed.
   */
  static EXTENSION = "site.guildstreet.agent";

  /**
   * The tag of a member who is a sample profile.
   */
  static SAMPLE_TAG = "sample-profile";

  /**
   * Build the document.
   *
   * :param domain: The publisher's domain, which the identifiers are anchored to.
   * :param host: The catalog operator's name.
   * :param sites: One {id, name, siteUrl, network, description, tags, sample} for each
   *   site, in order. network is the manifest's networks[0].
   * :return: The document.
   */
  static document({domain, host, sites}) {
    return {
      specVersion: AiCatalog.SPEC_VERSION,
      host: {displayName: host, identifier: domain},
      entries: sites.map((site) => AiCatalog.entry(domain, site)),
    };
  }

  /**
   * Describe one site.
   *
   * :param domain: The publisher's domain.
   * :param site: As in document().
   * :return: The entry.
   */
  static entry(domain, {id, name, siteUrl, network, description, tags = [], sample = false}) {
    const extension = {
      network: network.name,
      networkUrl: new URL(network.name, siteUrl).href,
    };
    if (sample) {
      extension.sampleProfile = true;
    }
    return {
      identifier: `urn:air:${domain}:agent:${id}`,
      displayName: name,
      type: AiCatalog.TYPE,
      mediaType: AiCatalog.TYPE,
      url: new URL("agent-manifest.json", siteUrl).href,
      description: description,
      tags: [...new Set([...(network.tags || []), ...tags, ...(sample ? [AiCatalog.SAMPLE_TAG] : [])])],
      extensions: {[AiCatalog.EXTENSION]: extension},
    };
  }

  /**
   * Write the file's text.
   *
   * :param document: The document.
   * :return: The JSON, ending in a line break.
   */
  static text(document) {
    return `${JSON.stringify(document, null, 2)}\n`;
  }
}
