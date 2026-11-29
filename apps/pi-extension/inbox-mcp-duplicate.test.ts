/**
 * The Plannotator Inbox reached as an MCP server (`plannotator inbox mcp` through pi-mcp-adapter) next to
 * the `plannotator_inbox` tool: that path files nothing under the session and never wakes it on a reply,
 * and a model that picks it loses both. The failures this catches: another MCP server taken for the Inbox,
 * the Inbox one left visible or callable while the tool is active, and the extension touching anything
 * while the tool is not active.
 */
import { describe, expect, test } from "bun:test";
import { inboxMcpNamespaces, isInboxMcpCall } from "./inbox.ts";

/** What pi-mcp-adapter puts in `pi.getAllTools()` for one server: its stub and its deferred tools. */
function mcpServer(namespace: string, actions: string[]) {
	return [{ name: namespace }, ...actions.map((action) => ({ name: `${namespace}__${action}`, namespace: { name: namespace } }))];
}

const INBOX_ACTIONS = ["send_message", "read_thread", "search", "resolve_message", "submit_guide", "get_guide_brief", "card"];
const MEMORY_ACTIONS = ["write_note", "read_note", "search_notes", "send_message", "read_thread"];

describe("inboxMcpNamespaces", () => {
	test("finds the Inbox's namespace and not another server's", () => {
		const tools = [{ name: "bash" }, { name: "mcp" }, ...mcpServer("mcp__plannotator_inbox", INBOX_ACTIONS), ...mcpServer("mcp__basic_memory", MEMORY_ACTIONS)];
		expect(inboxMcpNamespaces(tools)).toEqual(["mcp__plannotator_inbox"]);
	});

	test("a server missing one of the Inbox's tools is not the Inbox", () => {
		const tools = mcpServer("mcp__plannotator_inbox", INBOX_ACTIONS.filter((action) => action !== "get_guide_brief"));
		expect(inboxMcpNamespaces(tools)).toEqual([]);
	});

	test("tools without a namespace (an older Pi) find nothing", () => {
		expect(inboxMcpNamespaces(INBOX_ACTIONS.map((action) => ({ name: `mcp__plannotator_inbox__${action}` })))).toEqual([]);
	});
});

describe("isInboxMcpCall", () => {
	const namespaces = ["mcp__plannotator_inbox"];
	test("the stub, a tool of it, and the mcp proxy aimed at its server are Inbox calls", () => {
		expect(isInboxMcpCall(namespaces, "mcp__plannotator_inbox", {})).toBe(true);
		expect(isInboxMcpCall(namespaces, "mcp__plannotator_inbox__send_message", { body: "Hi" })).toBe(true);
		expect(isInboxMcpCall(namespaces, "mcp", { server: "plannotator-inbox", tool: "send_message" })).toBe(true);
	});

	test("another server, a proxy search with no server, and the plannotator_inbox tool itself are not", () => {
		expect(isInboxMcpCall(namespaces, "mcp__basic_memory__send_message", {})).toBe(false);
		expect(isInboxMcpCall(namespaces, "mcp__plannotator_inbox_other", {})).toBe(false);
		expect(isInboxMcpCall(namespaces, "mcp", { server: "basic-memory", tool: "send_message" })).toBe(false);
		expect(isInboxMcpCall(namespaces, "mcp", { search: "inbox" })).toBe(false);
		expect(isInboxMcpCall(namespaces, "plannotator_inbox", { action: "send_message" })).toBe(false);
	});
});
