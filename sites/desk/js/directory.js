// Guild Street's member directory: who takes which kind of work, and where their own site is.
// The members come from directory-data.js, which tools/gen-directory.mjs generates from
// members/data/*.json and shared/site-addresses.json, so no member fact is copied by hand.
// Every value is public: each member's own site shows it too.
// This file has no page code, so the action bridge (bridge/bridge-actions.js) can load it.
//
// Members added by address (js/add-member.js) are kept in Directory.added, set by page code
// from the visitor's own browser: each one's entry is made from the member.json their own site
// serves, after the generator's checks (js/member-address.js). They are listed, asked and
// settled as members are; nothing about them is in directory-data.js, and the action bridge,
// which runs in a frame of its own, never has any.
import { MEMBERS } from "./directory-data.js";
import { Packages } from "./packages.js";

/**
 * The known members and the code that matches them to a kind of work.
 *
 * Matching is done here, by code, from each member's public list of kinds and, when the
 * package's size is known, their own hours for that size and their minimum hours. No
 * model decides who matches.
 *
 * A member whose own site would refuse the package at that size (their hours for it are
 * below their minimum, the same rule their site applies) is still shown, after the
 * members who take it, marked takesThisSize false with the reason. The desk never asks
 * them about that package.
 */
export class Directory {
  /**
   * The known members, from the generated directory-data.js. Sample profiles are marked
   * sample and show a "Sample" mark wherever they appear. siteUrl is the member's own site,
   * and networkUrl its agent network (the folder that holds its agent-manifest.json, then
   * the network name).
   */
  static MEMBERS = MEMBERS;

  /**
   * The most members returned for one package. A client message can ask at most four
   * partner sites, so more candidates could not all be asked at once.
   */
  static MAX_CANDIDATES = 4;

  /**
   * The board's handle for the visitor's shop (T28 part C), which no member can have
   * (js/shop-data.js reserves it). Its own handle names only its network.
   */
  static YOURS = "yours";

  /**
   * Where a member card shows a site's address, the shop says where the board asks it: here,
   * whether or not its page is online too.
   */
  static YOURS_ADDRESS = "in this browser";

  /**
   * The visitor's shop as one more entry, set by page code (js/front-door.js) while it can
   * be asked, or null: {name, roles, skills, kinds, hours, minHours, rate, networkUrl}, from
   * the shop's own member data (sample false). Only the board's own lists name it
   * (findMembers() with {yours: true}); the assistant's reads and the action bridge never do,
   * so nothing about the shop reaches a model except through its own agent's answer.
   */
  static yours = null;

  /**
   * Set or clear the visitor's shop.
   *
   * :param entry: As Directory.yours, or null.
   */
  static setYours(entry) {
    Directory.yours = entry ? {...entry, handle: Directory.YOURS, sample: false, yours: true} : null;
  }

  /**
   * The shop's directory entry from its member data: its kinds, its own hours for each size,
   * its minimum and its public rate, as a member's entry has them (tools/gen-directory.mjs).
   * A kind only shops take (shared/shop-kinds.json) is left out: the board has no such work.
   *
   * :param data: The shop's member data.
   * :param networkUrl: Its network address (js/shop-site.js).
   * :return: The entry, for setYours(), or null when it takes nothing the board has work of.
   */
  static yoursFrom(data, networkUrl) {
    const hours = {};
    const packages = data.packages.filter((item) => Packages.kind(item.id) !== null);
    if (!packages.length) {
      return null;
    }
    for (const item of packages) {
      hours[item.id] = {...item.hours};
    }
    return {
      name: data.name,
      roles: [...data.roles],
      skills: [...data.skills],
      kinds: packages.map((item) => item.id),
      hours: hours,
      minHours: data.minHours,
      rate: {amount: data.rate.amount, currency: data.rate.currency},
      networkUrl: networkUrl,
    };
  }

  /**
   * The members the visitor added by their site's address, in the order added, set by page
   * code (js/add-member.js) from what this browser keeps (js/added-members.js). Each entry is
   * a directory entry made by addedFrom(), marked added.
   */
  static added = [];

  /**
   * The most members a visitor can add by address.
   */
  static MAX_ADDED = 4;

  /**
   * Put the members added by address in place of those there were.
   *
   * :param list: Entries from addedFrom().
   */
  static setAdded(list) {
    Directory.added = list.map((entry) => ({...entry, added: true}));
  }

  /**
   * A member's directory entry from the member data their own site serves (member.json),
   * as tools/gen-directory.mjs makes one from members/data/<handle>.json: their kinds, their
   * own hours for each size, their minimum and their public rate, and their site's and
   * network's addresses. Call it only with data that passed the generator's checks.
   *
   * :param data: The member's checked public data.
   * :param siteUrl: Their site's address, the folder that holds member.json, ending in "/".
   * :return: The entry, marked added.
   */
  static addedFrom(data, siteUrl) {
    const kinds = [];
    const hours = {};
    for (const item of data.packages) {
      kinds.push(item.id);
      hours[item.id] = {...item.hours};
    }
    return {
      handle: data.handle,
      name: data.name,
      sample: data.sample,
      roles: [...data.roles],
      skills: [...data.skills],
      kinds: kinds,
      hours: hours,
      minHours: data.minHours,
      rate: {amount: data.rate.amount, currency: data.rate.currency},
      siteUrl: siteUrl,
      networkUrl: new URL(`${data.handle}_agent`, siteUrl).href,
      added: true,
    };
  }

  /**
   * Say whether a handle is a member the visitor added by address.
   *
   * :param handle: The handle.
   * :return: True when it is.
   */
  static isAdded(handle) {
    return Directory.added.some((member) => member.handle === handle);
  }

  /**
   * Write a site's address as the board shows it: the host and, for a site in a folder, the
   * folder, such as "noor-shop.vercel.app" or "example.com/shops/noor".
   *
   * :param siteUrl: The site's address, ending in "/".
   * :return: The text.
   */
  static addressText(siteUrl) {
    const url = new URL(siteUrl);
    const path = url.pathname.replace(/\/$/, "");
    return `${url.host}${path}`;
  }

  /**
   * Find a member, the visitor's shop, or a member added by address, by handle.
   *
   * :param handle: The handle.
   * :return: The entry, or null.
   */
  static entry(handle) {
    if (handle === Directory.YOURS) {
      return Directory.yours;
    }
    return Directory.MEMBERS.find((member) => member.handle === handle)
      || Directory.added.find((member) => member.handle === handle)
      || null;
  }

  /**
   * Describe one member with only public directory facts, and the site's address as the
   * page shows it, such as "localhost:8081".
   *
   * :param member: A member from MEMBERS.
   * :return: A copy with handle, name, sample, roles, skills, kinds, siteUrl, siteAddress
   *   and networkUrl.
   */
  static publicMember(member) {
    if (member.yours) {
      return {
        handle: Directory.YOURS,
        name: member.name,
        sample: false,
        roles: [...member.roles],
        skills: [...member.skills],
        kinds: [...member.kinds],
        siteUrl: null,
        siteAddress: Directory.YOURS_ADDRESS,
        networkUrl: member.networkUrl,
        yours: true,
      };
    }
    const facts = {
      handle: member.handle,
      name: member.name,
      sample: member.sample,
      roles: [...member.roles],
      skills: [...member.skills],
      kinds: [...member.kinds],
      siteUrl: member.siteUrl,
      siteAddress: Directory.addressText(member.siteUrl),
      networkUrl: member.networkUrl,
    };
    if (member.added) {
      facts.added = true;
    }
    return facts;
  }

  /**
   * Say why a member's own site would refuse a package of one kind at one size, with the
   * same rule the member's site applies: their hours for that size below their minimum.
   *
   * :param member: A member from MEMBERS who takes the kind.
   * :param kind: A kind id.
   * :param size: A size id.
   * :return: The reason, with the member's own numbers, or null when they take it.
   */
  static sizeRefusal(member, kind, size) {
    const hours = member.hours[kind][size];
    if (hours >= member.minHours) {
      return null;
    }
    // The visitor's shop is spoken of as theirs.
    const [takes, their] = member.yours ? ["Your shop takes", "Its"] : ["Takes", "Their"];
    return `${takes} work of ${Directory.hoursText(member.minHours)} or more. ${their} ${size} ${Packages.kind(kind).label.toLowerCase()} package is ${Directory.hoursText(hours)}.`;
  }

  /**
   * Write a number of hours, such as "1 hour" or "14 hours".
   *
   * :param hours: The number of hours.
   * :return: The text.
   */
  static hoursText(hours) {
    return hours === 1 ? "1 hour" : `${hours} hours`;
  }

  /**
   * Find the members who take one kind of work. With a size, the members whose own site
   * would take a package of that size come first, in directory order, each marked
   * takesThisSize true; then the others, marked false with the reason.
   *
   * The visitor's shop comes first, marked yours, when asked for and it takes the kind:
   * among those who take the size, or first among those who do not. It is one more entry,
   * not one of the MAX_CANDIDATES members.
   *
   * The members the visitor added by address who take the kind come next, marked added, in
   * the order added, the same way: before the directory's members who take the size, or
   * before those who do not. They are more entries, not among the MAX_CANDIDATES: the
   * visitor chose them. Listed unless options.added is false.
   *
   * :param kind: A kind id from Packages.KINDS.
   * :param size: A size id, or null when no package of that kind is on the board.
   * :param options: {yours, added}: yours true to list the visitor's shop too (the board's
   *   own cards); added false to leave out the members added by address (the board's
   *   default ticks).
   * :return: {ok: true, kind, kindLabel, size, members} with at most MAX_CANDIDATES
   *   members of the directory, or a refusal for an unknown kind.
   */
  static findMembers(kind, size = null, options = {}) {
    const known = Packages.kind(kind);
    if (known === null) {
      return Packages.refusal(`There is no package kind "${kind}". Use one of: ${Packages.ids().join(", ")}.`, "kind");
    }
    const taking = [];
    const notTaking = [];
    for (const member of Directory.MEMBERS) {
      if (!member.kinds.includes(kind)) {
        continue;
      }
      const found = Directory.publicMember(member);
      if (size === null) {
        taking.push(found);
        continue;
      }
      const reason = Directory.sizeRefusal(member, kind, size);
      if (reason === null) {
        taking.push({...found, takesThisSize: true});
      } else {
        notTaking.push({...found, takesThisSize: false, reason: reason});
      }
    }
    const members = [...taking, ...notTaking].slice(0, Directory.MAX_CANDIDATES);
    if (options.added !== false) {
      const addedTaking = [];
      const addedNot = [];
      for (const member of Directory.added) {
        if (!member.kinds.includes(kind)) {
          continue;
        }
        const found = Directory.publicMember(member);
        const reason = size === null ? null : Directory.sizeRefusal(member, kind, size);
        if (size === null) {
          addedTaking.push(found);
        } else if (reason === null) {
          addedTaking.push({...found, takesThisSize: true});
        } else {
          addedNot.push({...found, takesThisSize: false, reason: reason});
        }
      }
      members.unshift(...addedTaking);
      const at = members.findIndex((member) => member.takesThisSize === false);
      members.splice(at < 0 ? members.length : at, 0, ...addedNot);
    }
    const shop = options.yours ? Directory.yours : null;
    if (shop && shop.kinds.includes(kind)) {
      const found = Directory.publicMember(shop);
      const reason = size === null ? null : Directory.sizeRefusal(shop, kind, size);
      if (size === null) {
        members.unshift(found);
      } else if (reason === null) {
        members.unshift({...found, takesThisSize: true});
      } else {
        const at = members.findIndex((member) => member.takesThisSize === false);
        members.splice(at < 0 ? members.length : at, 0, {...found, takesThisSize: false, reason: reason});
      }
    }
    return {
      ok: true,
      kind: kind,
      kindLabel: known.label,
      size: size,
      members: members,
    };
  }
}
