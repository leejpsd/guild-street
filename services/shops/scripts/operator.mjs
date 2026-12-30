// The operator's command for the shops visitors put online.
//
// Usage, from the repository root:
//   SHOPS_OPERATOR_TOKEN=… node services/shops/scripts/operator.mjs status
//   SHOPS_OPERATOR_TOKEN=… node services/shops/scripts/operator.mjs delete <name>
//   SHOPS_OPERATOR_TOKEN=… node services/shops/scripts/operator.mjs close | open
//   Add --service https://shops.guildstreet.site/ for the public service; without it the command
//   goes to the one the last build names (sites/desk/js/shops-config.js), this machine's.
//
// - status: the shops that are online and until when, the names taken down, today's saves, and the
//   writes used this month out of the service's own limit.
// - delete: takes one shop offline, removes everything kept of it, and keeps its name from being
//   taken again for 60 days, by its maker too.
// - close: nobody can put a shop online or save one. Shops that are online stay, and their makers
//   can still take them offline. open: as before.
// The token is the service's SHOPS_OPERATOR_TOKEN. It is read from the environment only and never
// shown.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SHOPS } from "../../../sites/desk/js/shops-config.js";
import { WRITES_PER_MONTH } from "../src/limits.mjs";

/**
 * Read the command line.
 *
 * :param argv: The arguments after the script's name.
 * :return: {order, service}, or null when it is not one of the above.
 */
export function readCommand(argv) {
  const rest = [...argv];
  let service = SHOPS.service;
  const at = rest.indexOf("--service");
  if (at >= 0) {
    service = rest[at + 1];
    rest.splice(at, 2);
  }
  const [what, name, ...more] = rest;
  const named = what === "delete";
  if (!["status", "delete", "close", "open"].includes(what) || more.length || Boolean(name) !== named || !/^https?:\/\/[^/]+\/$/.test(service || "")) {
    return null;
  }
  return {order: named ? {do: what, name: name} : {do: what}, service: service};
}

/**
 * Say what the service answered.
 *
 * :param order: The order.
 * :param answer: The parsed answer.
 * :return: The lines.
 */
export function report(order, answer) {
  if (order.do === "status") {
    return [
      `Saving is ${answer.closed ? "closed" : "open"}. ${answer.savesToday} saves today, ${answer.writesThisMonth} of ${WRITES_PER_MONTH} writes in the last 31 days.`,
      `${answer.shops.length} online:`,
      ...answer.shops.map((shop) => `  ${shop.name}  until ${shop.until.slice(0, 10)}`),
      ...(answer.barred.length ? [`Taken down, name kept: ${answer.barred.join(", ")}`] : []),
    ];
  }
  if (order.do === "delete") {
    return [`${order.name}: ${answer.wasOnline ? "taken offline, and what was kept of it is removed" : "was not online"}. Its name is kept for 60 days. A copy may show for up to 5 minutes.`];
  }
  return [`Saving is ${answer.closed ? "closed" : "open"}.`];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const command = readCommand(process.argv.slice(2));
  const token = process.env.SHOPS_OPERATOR_TOKEN || "";
  if (!command || !token) {
    console.error(command ? "Set SHOPS_OPERATOR_TOKEN." : "Usage: operator.mjs status | delete <name> | close | open [--service <url>]");
    process.exitCode = 2;
  } else {
    const response = await fetch(new URL("v1/operator", command.service), {
      method: "POST",
      headers: {authorization: `Bearer ${token}`, "content-type": "application/json"},
      body: JSON.stringify(command.order),
    });
    const answer = await response.json();
    if (answer.ok) {
      console.log(report(command.order, answer).join("\n"));
    } else {
      console.error(`ERROR: ${response.status === 404 ? "the service does not know this token, or has none" : answer.error.message}`);
      process.exitCode = 1;
    }
  }
}
