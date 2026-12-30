// The names no visitor's shop may take. Each would read as Guild Street's own, or as a page that
// may ask for a password or money. The one list of them: the publishing service refuses these
// (services/shops/), and the desk never offers one (js/online-shop.js). Checked in this order,
// without reading the store:
// - the names of Guild Street's own addresses (shops-config.js "kept", made from
//   shared/site-addresses.json, so a new site's name is kept from the day it has one);
// - the street's other buildings, which no shop's handle may be (js/shop-data.js, RESERVED);
// - the words below: the service's own paths and what hosts are usually called, brands, and
//   sign-in and payment words;
// - any name with one of WITHIN inside it.
// Nothing here looks for names that only look like another ("rnina" for "mina"). A name has the
// letters a to z and digits only (js/shop-address.js), so no other script's letters can stand in
// for these; what is left is told by the line on every shop's page, that Guild Street has not
// checked who made it, and by its "Report this page".
// No DOM, no storage, no network.
import { ShopData } from "./shop-data.js";

/**
 * The publishing service's own paths, and what hosts are usually called.
 */
const HOSTS = [
  "v1", "v2", "api", "app", "apps", "web", "www", "www1", "www2", "ww", "m", "mobile", "wap", "root", "host", "hosts",
  "localhost", "local", "server", "servers", "ns", "ns1", "ns2", "ns3", "ns4", "dns", "dns1", "dns2", "mx", "mx1", "mx2",
  "mail", "email", "webmail", "smtp", "imap", "pop", "pop3", "autodiscover", "autoconfig", "postmaster", "hostmaster",
  "webmaster", "abuse", "noreply", "ftp", "sftp", "ssh", "vpn", "proxy", "gateway", "router", "cdn", "static", "assets",
  "asset", "img", "image", "images", "media", "files", "file", "upload", "uploads", "download", "downloads", "fonts",
  "runtime", "bridge", "public", "private", "internal", "intranet", "cache", "db", "database", "sql", "backup", "blob",
  "store", "storage", "config", "cron", "sweep", "operator", "ops", "dev", "devs", "develop", "development", "stage",
  "staging", "stg", "test", "tests", "testing", "qa", "beta", "alpha", "demo", "preview", "sandbox", "prod",
  "production", "live", "status", "health", "monitor", "metrics", "stats", "analytics", "log", "logs", "git", "github",
  "ci", "wellknown", "robots", "sitemap", "favicon", "index", "home", "sample", "samples", "example", "examples",
  "null", "undefined", "none", "anonymous", "void",
];

/**
 * Who a page could be taken for: Guild Street, the people who run a site, and the brands its
 * visitors connect accounts of.
 */
const BRANDS = [
  "guild", "guilds", "guildmaster", "street", "streets", "thestreet", "tally", "tallies", "relay", "board", "noticeboard",
  "square", "member", "members", "maker", "makers", "visitor", "visitors", "seller", "sellers", "agent", "agents",
  "admin", "admins", "administrator", "mod", "mods", "moderator", "owner", "staff", "team", "teams", "official",
  "support", "help", "helpdesk", "helpcenter", "service", "services", "contact", "about", "info", "news", "blog",
  "press", "jobs", "careers", "legal", "terms", "privacy", "policy", "security", "trust", "safety", "report", "reports",
  "docs", "doc", "documentation", "faq", "forum", "community", "shop", "eddy", "eddylee", "jungpyo", "jungpyolee",
  "anthropic", "claude", "openai", "chatgpt", "gpt", "gemini", "google", "gmail", "youtube", "apple", "icloud",
  "microsoft", "outlook", "azure", "amazon", "aws", "meta", "facebook", "instagram", "whatsapp", "twitter", "linkedin",
  "slack", "discord", "reddit", "vercel", "netlify", "cloudflare", "gitlab", "otari", "openrouter", "mozilla",
  "mistral", "groq", "deepseek", "devpost", "neuro", "neurosan", "cognizant", "agentify",
];

/**
 * Words of pages that ask for a password or money.
 */
const SIGN_IN = [
  "login", "logins", "logon", "logout", "signin", "signup", "signout", "signon", "register", "registration", "join",
  "account", "accounts", "myaccount", "profile", "user", "users", "auth", "oauth", "oauth2", "sso", "saml", "openid",
  "id", "identity", "key", "keys", "apikey", "token", "tokens", "password", "passwords", "passkey", "passcode", "reset",
  "recover", "recovery", "verify", "verified", "verification", "confirm", "confirmation", "validate", "secure",
  "session", "sessions", "connect", "invite", "unlock", "update", "alert", "alerts", "notice", "notices", "pay",
  "pays", "payment", "payments", "payout", "payouts", "paypal", "stripe", "wise", "visa", "mastercard", "billing",
  "bill", "bills", "invoice", "invoices", "receipt", "receipts", "checkout", "cart", "order", "orders", "buy", "sell",
  "refund", "refunds", "deposit", "deposits", "escrow", "bank", "banks", "banking", "wallet", "wallets", "crypto",
  "money", "cash", "card", "cards", "credit", "finance", "gift", "gifts", "prize", "winner",
];

/**
 * What no name may have anywhere in it.
 */
const WITHIN = ["guildstreet", "tallyhouse"];

/**
 * Every name that is kept.
 *
 * :param kept: The names of Guild Street's own addresses (shops-config.js).
 * :return: The names, as a Set.
 */
export function keptNames(kept) {
  return new Set([...kept, ...ShopData.RESERVED, ...HOSTS, ...BRANDS, ...SIGN_IN]);
}

/**
 * Say whether a name is kept.
 *
 * :param name: The name, one ShopAddress.isName() takes.
 * :param names: keptNames().
 * :return: True when no shop may take it.
 */
export function isKept(name, names) {
  return names.has(name) || WITHIN.some((part) => name.includes(part));
}
