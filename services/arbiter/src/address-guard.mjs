// Which addresses the arbiter may read from. It fetches addresses its callers give it, so
// without these checks anyone could make it read a private network service (server-side
// request forgery). Node-only (node:net), and pure: no network here.
//
// Refused unless the local-development setting allows private networks: loopback,
// private, link-local, carrier-grade NAT, unique-local, multicast, unspecified,
// documentation and other special-purpose ranges, IPv4 addresses inside IPv6 forms
// (mapped, NAT64, 6to4, Teredo) that are themselves refused, the host name "localhost",
// and every port but 80 and 443. Always refused: schemes other than http and https, and
// user names or passwords in the address.
//
// Also what every per-address limit counts as one caller: callerNetwork().
import { isIP } from "node:net";

/**
 * IPv4 ranges that are not public, as [first octets as a number, prefix length].
 */
const IPV4_BLOCKED = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

/**
 * Turn a dotted IPv4 address into a 32-bit number.
 *
 * :param address: Such as "10.1.2.3".
 * :return: The number.
 */
function ipv4Number(address) {
  return address.split(".").reduce((value, part) => value * 256 + Number(part), 0);
}

/**
 * Say whether an IPv4 address is public.
 *
 * :param address: A dotted IPv4 address.
 * :return: True when it is in no blocked range.
 */
export function isPublicIPv4(address) {
  const value = ipv4Number(address);
  for (const [base, bits] of IPV4_BLOCKED) {
    const size = 2 ** (32 - bits);
    const start = ipv4Number(base);
    if (value >= start && value < start + size) {
      return false;
    }
  }
  return true;
}

/**
 * Expand an IPv6 address into its eight 16-bit groups.
 *
 * :param address: An IPv6 address, possibly with "::" or a dotted IPv4 tail, without
 *   brackets or a zone.
 * :return: Eight numbers.
 */
export function ipv6Groups(address) {
  let text = address.toLowerCase();
  const tail = text.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (tail) {
    const value = ipv4Number(tail[1]);
    text = `${text.slice(0, -tail[1].length)}${(value >>> 16).toString(16)}:${(value & 0xffff).toString(16)}`;
  }
  const [head, rest] = text.split("::");
  const left = head ? head.split(":") : [];
  const right = rest === undefined ? [] : (rest ? rest.split(":") : []);
  const missing = 8 - left.length - right.length;
  const groups = left.concat(rest === undefined ? [] : new Array(missing).fill("0"), right);
  return groups.map((group) => parseInt(group, 16));
}

/**
 * Write the IPv4 address held in two IPv6 groups.
 *
 * :param high: The first group.
 * :param low: The second group.
 * :return: The dotted address.
 */
function ipv4From(high, low) {
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}

/**
 * What every per-address limit counts as one address, the settlement service's (server.mjs)
 * and the model relay's (llm-relay.mjs) alike: an IPv4 address, or the first 64 bits of an
 * IPv6 one, which is what one home or one server is given. Its other 64 bits are the
 * holder's to change with every request. An IPv4 address inside IPv6 (::ffff:1.2.3.4,
 * however it is written) is that IPv4 address.
 *
 * :param address: The caller's address (server.mjs, callerAddress).
 * :return: The address or the network, as text. Anything that is no address comes back as is.
 */
export function callerNetwork(address) {
  const bare = String(address).split("%")[0];
  if (isIP(bare) !== 6) {
    return String(address);
  }
  const g = ipv6Groups(bare);
  if (g.slice(0, 5).every((group) => group === 0) && g[5] === 0xffff) {
    return ipv4From(g[6], g[7]);
  }
  return `${g.slice(0, 4).map((group) => group.toString(16)).join(":")}::/64`;
}

/**
 * Say whether an IPv6 address is public: global unicast (2000::/3), outside the special
 * ranges, and with any IPv4 address inside it public too.
 *
 * :param address: An IPv6 address without brackets or a zone.
 * :return: True when it is public.
 */
export function isPublicIPv6(address) {
  const g = ipv6Groups(address.split("%")[0]);
  // IPv4-mapped ::ffff:a.b.c.d and IPv4-compatible ::a.b.c.d.
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && (g[5] === 0xffff || g[5] === 0)) {
    return g[5] === 0xffff && isPublicIPv4(ipv4From(g[6], g[7]));
  }
  // NAT64 64:ff9b::/96 carries an IPv4 address.
  if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
    return isPublicIPv4(ipv4From(g[6], g[7]));
  }
  // 6to4 2002::/16 carries an IPv4 address in groups 1 and 2.
  if (g[0] === 0x2002) {
    return isPublicIPv4(ipv4From(g[1], g[2]));
  }
  // Only global unicast, 2000::/3.
  if ((g[0] & 0xe000) !== 0x2000) {
    return false;
  }
  // 2001::/23 (IETF protocol assignments, Teredo 2001::/32 included) and 2001:db8::/32
  // (documentation).
  if (g[0] === 0x2001 && (g[1] < 0x200 || g[1] === 0xdb8)) {
    return false;
  }
  return true;
}

/**
 * Say whether an IP address is public.
 *
 * :param address: An IPv4 or IPv6 address.
 * :return: True when it is public, false for anything else, including non-addresses.
 */
export function isPublicIP(address) {
  const bare = String(address).replace(/^\[|\]$/g, "");
  const kind = isIP(bare.split("%")[0]);
  if (kind === 4) {
    return isPublicIPv4(bare);
  }
  if (kind === 6) {
    return isPublicIPv6(bare);
  }
  return false;
}

/**
 * The ports read outside local development, as URL.port gives them: "" is the scheme's
 * own (80 for http, 443 for https).
 */
const PORTS = ["", "80", "443"];

/**
 * A refusal to read an address. Its code is "refused".
 */
export class AddressRefused extends Error {
  /**
   * :param message: Why.
   */
  constructor(message) {
    super(message);
    this.name = "AddressRefused";
    this.code = "refused";
  }
}

/**
 * Check an address before any network use.
 *
 * :param text: The address.
 * :param options: {allowPrivate, anyPort}. allowPrivate: true to allow private network
 *   addresses and any port, for local development only. anyPort: true to allow any port
 *   on a public address, for tests.
 * :return: The parsed URL.
 * :raises AddressRefused: When the arbiter must not read it.
 */
export function checkAddress(text, options = {}) {
  let url;
  try {
    url = new URL(text);
  } catch (error) {
    throw new AddressRefused("it is not a full address.");
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new AddressRefused("only http and https addresses are read.");
  }
  if (url.username || url.password) {
    throw new AddressRefused("addresses with a user name or password are not read.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!host) {
    throw new AddressRefused("the address has no host.");
  }
  if (!options.allowPrivate) {
    if (host === "localhost" || host.endsWith(".localhost")) {
      throw new AddressRefused("it is this machine (localhost), and private network addresses are refused.");
    }
    if (isIP(host) && !isPublicIP(host)) {
      throw new AddressRefused("it is a private network address.");
    }
    if (!options.anyPort && !PORTS.includes(url.port)) {
      throw new AddressRefused("only ports 80 and 443 are read.");
    }
  }
  return url;
}
