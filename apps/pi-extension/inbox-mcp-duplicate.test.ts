/**
 * The Plannotator Inbox reached as an MCP server (`plannotator inbox mcp` through pi-mcp-adapter) next to
 * the `plannotator_inbox` tool: that path files nothing under the session and never wakes it on a reply,
 * and a model that picks it loses both. The failures this catches: another MCP server taken for the Inbox,
 * the Inbox one left visible or callable while the tool is active, and the extension touching anything
 * while the tool is not active.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { InboxAgentConnection } from "./generated/inbox/agent-link.ts";
import { callsToolThrough, inboxMcpNamespaces, isInboxMcpCall, registerPiInbox } from "./inbox.ts";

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
		// Another server's namespace stub aimed at the Inbox by `server` (a local model did this).
		expect(isInboxMcpCall(namespaces, "mcp__local_mcp", { server: "plannotator-inbox", tool: "send_message" })).toBe(true);
	});

	test("the mcp proxy with no server reaches the Inbox by a prefixed or bare tool name", () => {
		for (const tool of ["plannotator-inbox_send_message", "mcp__plannotator_inbox__read_thread", "submit_guide"]) {
			expect(isInboxMcpCall(namespaces, "mcp", { tool })).toBe(true);
		}
		expect(isInboxMcpCall(namespaces, "mcp", { tool: "basic-memory_send_message" })).toBe(false);
		expect(isInboxMcpCall(namespaces, "mcp", { tool: "write_note" })).toBe(false);
	});

	test("with no Inbox namespace nothing is an Inbox call", () => {
		expect(isInboxMcpCall([], "mcp", { tool: "send_message" })).toBe(false);
	});

	test("another server, a proxy search with no server, and the plannotator_inbox tool itself are not", () => {
		expect(isInboxMcpCall(namespaces, "mcp__basic_memory__send_message", {})).toBe(false);
		// Another server's namespace stub aimed at its own server is not the Inbox.
		expect(isInboxMcpCall(namespaces, "mcp__local_mcp", { server: "local-mcp", tool: "send_message" })).toBe(false);
		expect(isInboxMcpCall(namespaces, "mcp__plannotator_inbox_other", {})).toBe(false);
		expect(isInboxMcpCall(namespaces, "mcp", { server: "basic-memory", tool: "send_message" })).toBe(false);
		expect(isInboxMcpCall(namespaces, "mcp", { search: "inbox" })).toBe(false);
		expect(isInboxMcpCall(namespaces, "plannotator_inbox", { action: "send_message" })).toBe(false);
	});
});

const cleanup: (() => void)[] = [];
afterEach(() => {
	for (const undo of cleanup.splice(0)) undo();
});

/** One Pi session with pi-mcp-adapter serving the Inbox as `plannotator-inbox` and basic-memory beside it. */
function session(hasUI: boolean) {
	const dataDir = mkdtempSync(join(tmpdir(), "plannotator-pi-mcp-dup-"));
	const savedDataDir = process.env.PLANNOTATOR_DATA_DIR;
	process.env.PLANNOTATOR_DATA_DIR = dataDir;
	const handlers = new Map<string, ((event: unknown, ctx?: unknown) => unknown)[]>();
	const emit = (event: string, payload: unknown) => (handlers.get(event) ?? []).map((handler) => handler(payload, ctx));
	let active = ["read", "bash", "mcp", "mcp__plannotator_inbox", "mcp__basic_memory"];
	const setActive: string[][] = [];
	const all = [{ name: "read" }, { name: "bash" }, { name: "mcp" }, { name: "plannotator_inbox" }, ...mcpServer("mcp__plannotator_inbox", INBOX_ACTIONS), ...mcpServer("mcp__basic_memory", MEMORY_ACTIONS)];
	const pi = {
		on: (event: string, handler: (event: unknown, ctx?: unknown) => unknown) => handlers.set(event, [...(handlers.get(event) ?? []), handler]),
		registerTool: () => {},
		sendUserMessage: () => {},
		getActiveTools: () => [...active],
		setActiveTools: (tools: string[]) => {
			active = [...tools];
			setActive.push([...tools]);
		},
		getAllTools: () => all,
	};
	const tools = INBOX_ACTIONS.map((name) => ({ name, description: name, inputSchema: { type: "object", properties: {} } }));
	const connection = {
		dataDir,
		host: "pi",
		tools,
		options: { dataDir, host: "pi", agentName: "Pi", tools, env: {} },
		callTool: async () => ({ text: "", isError: false }),
	} as unknown as InboxAgentConnection;
	const ctx = { hasUI, cwd: "/tmp", sessionManager: { getSessionId: () => "s1", getBranch: () => [], getSessionFile: () => undefined } };
	registerPiInbox(pi as never, connection, { isAskActive: () => false, reminder: null });
	emit("session_start", {});
	cleanup.push(() => {
		emit("session_shutdown", {});
		if (savedDataDir === undefined) delete process.env.PLANNOTATOR_DATA_DIR;
		else process.env.PLANNOTATOR_DATA_DIR = savedDataDir;
		rmSync(dataDir, { recursive: true, force: true });
	});
	const call = (toolName: string, input: unknown) => emit("tool_call", { toolName, input }).find((result) => result !== undefined) as { block?: boolean; reason?: string } | undefined;
	// The person changing the active tools (/tools), not the extension.
	const setTools = (tools: string[]) => {
		active = [...tools];
	};
	return { emit, call, active: () => active, setActive, setTools };
}

describe("registerPiInbox with the Inbox also served over MCP", () => {
	test("with the tool active, the Inbox's MCP stub leaves the active tools once, and other servers stay", () => {
		const pi = session(true);
		pi.setActive.length = 0;
		pi.emit("before_agent_start", {});
		pi.emit("before_agent_start", {});
		expect(pi.active()).toEqual(["read", "bash", "mcp", "mcp__basic_memory", "plannotator_inbox"]);
		expect(pi.setActive).toHaveLength(1);
	});

	test("with the tool active, a call to the Inbox over MCP is turned back to plannotator_inbox; other calls pass", () => {
		const pi = session(true);
		for (const [toolName, input] of [
			["mcp__plannotator_inbox__send_message", { body: "Hi" }],
			["mcp", { server: "plannotator-inbox", tool: "send_message" }],
		] as const) {
			const result = pi.call(toolName, input);
			expect(result?.block).toBe(true);
			expect(result?.reason).toContain("plannotator_inbox");
		}
		expect(pi.call("mcp", { server: "basic-memory", tool: "write_note" })).toBeUndefined();
		expect(pi.call("mcp", { search: "inbox" })).toBeUndefined();
		expect(pi.call("plannotator_inbox", { action: "send_message", body: "Hi" })).toBeUndefined();
	});

	test("once plannotator_inbox leaves the active tools (/tools), the Inbox's MCP server is left alone", () => {
		const pi = session(true);
		pi.setTools(["read", "bash", "mcp", "mcp__plannotator_inbox"]);
		pi.emit("before_agent_start", {});
		expect(pi.active()).toEqual(["read", "bash", "mcp", "mcp__plannotator_inbox"]);
		expect(pi.call("mcp__plannotator_inbox__send_message", { body: "Hi" })).toBeUndefined();
	});

	test("without a UI the tool is not active, and the Inbox's MCP server is left alone", () => {
		const pi = session(false);
		pi.emit("before_agent_start", {});
		expect(pi.setActive).toEqual([]);
		expect(pi.active()).toContain("mcp__plannotator_inbox");
		expect(pi.call("mcp__plannotator_inbox__send_message", { body: "Hi" })).toBeUndefined();
		expect(pi.call("mcp", { server: "plannotator-inbox", tool: "send_message" })).toBeUndefined();
	});
});

describe("callsToolThrough", () => {
	test("another tool asked to run plannotator_inbox by name is a misrouted call; the tool itself and other names are not", () => {
		expect(callsToolThrough("plannotator_inbox", "mcp__local_mcp", { server: "local-mcp", tool: "plannotator_inbox", args: {} })).toBe(true);
		expect(callsToolThrough("plannotator_inbox", "mcp", { tool: "plannotator_inbox" })).toBe(true);
		expect(callsToolThrough("plannotator_inbox", "plannotator_inbox", { action: "send_message", tool: "plannotator_inbox" })).toBe(false);
		expect(callsToolThrough("plannotator_inbox", "mcp", { tool: "write_note" })).toBe(false);
	});
});
