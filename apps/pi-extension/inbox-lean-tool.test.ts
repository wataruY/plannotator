/**
 * The lean `plannotator_inbox` tool on Pi (`inboxToolLean`), with a fake Pi and
 * a fake connection: the failures this guards are a `describe` call reaching the
 * Inbox (which has no such action) or answering nothing useful, and the lean
 * switch changing what an ordinary call does. The real Pi and Inbox proof is in
 * inbox.test.ts ("inboxToolLean").
 */
import { describe, expect, test } from "bun:test";
import type { InboxAgentConnection } from "./generated/inbox/agent-link.ts";
import { inboxAgentTool, inboxLeanAgentTool } from "./generated/inbox/connection.ts";
import { registerPiInbox } from "./inbox.ts";

const TOOLS = [
	{
		name: "send_message",
		description: "Send a message.",
		inputSchema: { type: "object", properties: { body: { type: "string", description: "The message, markdown." }, agent_session: { type: "string" } }, required: ["body"] },
	},
	{ name: "read_thread", description: "Read a thread.", inputSchema: { type: "object", properties: { thread_id: { type: "string", description: "A thread id." } } } },
];

type Execute = (id: string, params: unknown, signal: undefined, onUpdate: undefined, ctx: unknown) => Promise<{ content: { text: string }[] }>;

function registered(lean: boolean) {
	const calls: unknown[] = [];
	let tool: { parameters: unknown; description: string; execute: Execute } | undefined;
	const pi = {
		on: () => {},
		registerTool: (definition: typeof tool) => {
			tool = definition;
		},
		sendUserMessage: () => {},
		getActiveTools: () => [],
		setActiveTools: () => {},
	};
	const connection = {
		dataDir: "/nonexistent",
		host: "pi",
		tools: TOOLS,
		options: { dataDir: "/nonexistent", host: "pi", agentName: "Pi", tools: TOOLS, env: {} },
		async callTool(params: unknown) {
			calls.push(params);
			return { text: "sent", isError: false };
		},
	} as unknown as InboxAgentConnection;
	registerPiInbox(pi as never, connection, { isAskActive: () => false, reminder: null, lean });
	const ctx = { cwd: "/tmp", sessionManager: { getSessionId: () => "s1" } };
	const call = (params: unknown) => tool!.execute("t1", params, undefined, undefined, ctx);
	return { tool: tool!, calls, call };
}

describe("registerPiInbox with the lean tool", () => {
	test("registers the lean schema with the switch on, the full tool with it off", () => {
		expect(registered(true).tool.parameters).toEqual(inboxLeanAgentTool(TOOLS)!.inputSchema);
		expect(registered(false).tool.parameters).toEqual(inboxAgentTool(TOOLS)!.inputSchema);
	});

	test("describe answers the action's fields from Pi and never calls the Inbox", async () => {
		const { calls, call } = registered(true);
		const result = await call({ action: "describe", of: "send_message" });
		expect(result.content[0]!.text).toContain("- body (required) ");
		expect(result.content[0]!.text).toContain("The message, markdown.");
		expect(calls).toEqual([]);
	});

	test("describe with no or an unknown `of` is an error that lists the actions, and still calls nothing", async () => {
		const { calls, call } = registered(true);
		for (const params of [{ action: "describe" }, { action: "describe", of: "nope" }]) {
			await expect(call(params)).rejects.toThrow("send_message, read_thread");
		}
		expect(calls).toEqual([]);
	});

	test("an ordinary action goes to the connection unchanged", async () => {
		const { calls, call } = registered(true);
		const result = await call({ action: "send_message", body: "Hi" });
		expect(result.content[0]!.text).toBe("sent");
		expect(calls).toEqual([{ action: "send_message", body: "Hi" }]);
	});
});
