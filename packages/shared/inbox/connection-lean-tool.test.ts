/**
 * The lean `plannotator_inbox` tool (opt-in `inboxToolLean`) and its `fields`
 * answer. The failures this guards: an action the Inbox offers missing from the
 * lean tool (uncallable, or called blind), `fields` colliding with an Inbox
 * action, and a described field reading differently from the full tool's (its
 * own short words, Bro mode's line) so a lean session writes a different message.
 */
import { describe, expect, test } from "bun:test";
import { INBOX_DEFAULT_TOOLS } from "../../../apps/hook/hooks/mod/inbox-default-tools";
import {
  INBOX_BRO_LINE,
  INBOX_DESCRIBE_ACTION,
  INBOX_TOOL_ACTIONS,
  INBOX_TOOL_WAKE_NOTE,
  inboxActionDetail,
  inboxAgentTool,
  inboxBodyWithBro,
  inboxLeanAgentTool,
  type InboxToolInfo,
} from "./connection";

/** The bundled list as an Inbox with Bro mode on serves it: the line in send_message's `body`. */
function withBro(tools: readonly InboxToolInfo[]): InboxToolInfo[] {
  return tools.map((tool) => {
    if (tool.name !== "send_message") return tool;
    const properties = tool.inputSchema.properties as Record<string, { description: string }>;
    const body = { ...properties.body!, description: inboxBodyWithBro(properties.body!.description) };
    return { ...tool, inputSchema: { ...tool.inputSchema, properties: { ...properties, body } } };
  });
}

/** A field's line as the full tool gives it: its schema and its description, without the `(actions) ` prefix. */
function fullField(tools: readonly InboxToolInfo[], field: string): string {
  const properties = inboxAgentTool(tools)!.inputSchema.properties as Record<string, { description: string }>;
  const { description, ...schema } = properties[field]!;
  return `${JSON.stringify(schema)}: ${description.replace(/^\([^)]*\) /, "")}`;
}

describe("inboxLeanAgentTool", () => {
  test("names every action the Inbox offers, plus fields, under the same tool name, with the wake note", () => {
    const lean = inboxLeanAgentTool(INBOX_DEFAULT_TOOLS)!;
    const names = INBOX_DEFAULT_TOOLS.map((tool) => tool.name);
    expect(lean.name).toBe(inboxAgentTool(INBOX_DEFAULT_TOOLS)!.name);
    const properties = lean.inputSchema.properties as Record<string, { enum?: string[] }>;
    expect(properties.action!.enum).toEqual([...names, INBOX_DESCRIBE_ACTION]);
    expect(properties.of!.enum).toEqual(names);
    for (const name of names) expect(lean.description).toContain(`- ${name}(`);
    expect(lean.description).toContain(INBOX_TOOL_WAKE_NOTE);
    expect(inboxLeanAgentTool(INBOX_DEFAULT_TOOLS, { wakes: false })!.description).not.toContain(INBOX_TOOL_WAKE_NOTE);
    expect(inboxLeanAgentTool([])).toBeNull();
  });

  test("fields is no Inbox action, so the host can always answer it itself", () => {
    expect(INBOX_TOOL_ACTIONS as readonly string[]).not.toContain(INBOX_DESCRIBE_ACTION);
  });

  test("an action's line marks its optional fields and leaves out the ones the connection fills", () => {
    const line = inboxLeanAgentTool(INBOX_DEFAULT_TOOLS)!.description.split("\n").find((one) => one.startsWith("- send_message("))!;
    expect(line).toContain("(body,");
    expect(line).toContain("project_path?");
    for (const filled of ["agent_session", "agent_host", "agent_name"]) expect(line).not.toContain(filled);
  });
});

describe("inboxActionDetail", () => {
  test("send_message's body reads exactly as in the full tool, with Bro mode off and on", () => {
    for (const tools of [INBOX_DEFAULT_TOOLS, withBro(INBOX_DEFAULT_TOOLS)]) {
      expect(inboxActionDetail(tools, "send_message")).toContain(`- body (required) ${fullField(tools, "body")}\n`);
    }
    expect(inboxActionDetail(INBOX_DEFAULT_TOOLS, "send_message")).not.toContain(INBOX_BRO_LINE);
    expect(inboxActionDetail(withBro(INBOX_DEFAULT_TOOLS), "send_message")).toContain(INBOX_BRO_LINE);
  });

  test("every field of every action reads as in the full tool, a shared field with the full tool's one wording, Bro mode off and on", () => {
    for (const tools of [INBOX_DEFAULT_TOOLS, withBro(INBOX_DEFAULT_TOOLS)]) {
      const properties = inboxAgentTool(tools)!.inputSchema.properties as Record<string, { description: string }>;
      for (const tool of tools) {
        const detail = inboxActionDetail(tools, tool.name)!;
        for (const field of Object.keys((tool.inputSchema.properties ?? {}) as object)) {
          if (!properties[field]) continue;
          const description = properties[field]!.description.replace(/^\([^)]*\) ?/, "");
          if (description) expect(detail).toContain(`: ${description}`);
        }
      }
    }
    expect(inboxActionDetail(withBro(INBOX_DEFAULT_TOOLS), "submit_guide")).toContain(INBOX_BRO_LINE);
  });

  test("every field an agent may set on an action is described, none the connection fills", () => {
    for (const tool of INBOX_DEFAULT_TOOLS) {
      const detail = inboxActionDetail(INBOX_DEFAULT_TOOLS, tool.name)!;
      for (const field of Object.keys((tool.inputSchema.properties ?? {}) as object)) {
        if (["agent_session", "agent_host", "agent_name"].includes(field)) expect(detail).not.toContain(`- ${field} (`);
        else expect(detail).toContain(`- ${field} (`);
      }
    }
  });

  test("an action the Inbox does not offer has no detail", () => {
    expect(inboxActionDetail(INBOX_DEFAULT_TOOLS, "no_such_action")).toBeNull();
    expect(inboxActionDetail(INBOX_DEFAULT_TOOLS, INBOX_DESCRIBE_ACTION)).toBeNull();
  });
});

describe("the lean tool's question line", () => {
  test("a model that skips `fields` still sees how to ask a decision as a card", () => {
    const lean = inboxLeanAgentTool(INBOX_DEFAULT_TOOLS)!
    for (const part of [":::question", "- [ ] <choice>", "Recommended: <choice>", "`:::`"]) expect(lean.description).toContain(part)
  })
})
