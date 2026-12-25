// Changed for Guild Street: the page can give its agents names, and the line then says who is working, not an agent's or a tool's id. See shared/runtime-fixes/README.md.
// turn-status.js — user-facing projection of detailed execution events.
//
// The trace and stream APIs retain every event for developer consumers. This
// controller deliberately reduces them to one transient, non-technical status
// line for the chat UI.

function humanize(value, fallback) {
  const text = String(value || "")
    .replace(/^mcp_/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return fallback;
  return text.replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function concise(value, limit = 120) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

// Guild Street: the tools that are another service's. Any other is the page's own work.
const SERVICES = new Set(["MCP", "REST (backend)", "remote network", "linked network"]);

export function statusTextForEvent(event, nameOf = () => "") {
  // Guild Street: with a name for the agent, a step of its own (a tool of this page, or another agent
  // that the visitor knows by the same name) is that agent at work: the step's id says nothing to them.
  const named = nameOf(event.source?.agent);
  const other = event.tool?.kind === "agent" ? nameOf(event.tool.name) : "";
  if (named && event.type.startsWith("tool.") && !SERVICES.has(event.tool?.kind) && (!other || other === named)) {
    return concise(event.message || event.progress?.message) || `${named} is working…`;
  }
  if (named && event.type === "agent.completed") return `${named} is putting the answer together…`;
  const agent = named || humanize(event.source?.agent, "An agent");
  const tool = other || humanize(event.tool?.name, "A service");
  switch (event.type) {
    case "turn.started": return "Planning your request…";
    case "turn.steering.received": return "Update received; adjusting the plan…";
    case "turn.steering.applied": return "Applying your latest guidance…";
    case "agent.started": return `${agent} is working…`;
    case "agent.completed": return `${agent} finished; bringing the answer together…`;
    case "agent.failed": return `${agent} could not complete; continuing with available results…`;
    case "tool.started": {
      if (event.tool?.kind === "agent") return `Asking ${tool}…`;
      if (event.tool?.kind === "remote network" || event.tool?.kind === "linked network") return `Contacting ${tool}…`;
      if (event.tool?.kind === "MCP") return `Checking ${tool}…`;
      return `Running ${tool}…`;
    }
    case "tool.progress":
      return concise(event.message || event.progress?.message) || `${tool} is still working…`;
    case "tool.completed": return `${tool} finished; reviewing the result…`;
    case "tool.failed": return `${tool} could not complete; continuing with available results…`;
    default: return "";
  }
}

export function createTurnStatusController({ show, hide, nameOf }) {
  let visible = false;
  const clear = () => {
    if (visible) hide();
    visible = false;
  };
  return {
    handle(event) {
      if (event.type === "turn.completed" || event.type === "turn.failed") {
        clear();
        return;
      }
      const text = statusTextForEvent(event, nameOf);
      if (!text) return;
      visible = true;
      show(text, event);
    },
    finalAnswerStarted: clear,
    clear,
    get visible() { return visible; },
  };
}
