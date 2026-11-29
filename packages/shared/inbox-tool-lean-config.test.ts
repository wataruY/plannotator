/**
 * The lean `plannotator_inbox` switch: PLANNOTATOR_INBOX_TOOL_LEAN over
 * config.json `inboxToolLean` (one boolean, or one per host), off when neither
 * says. The failures this guards: the full tool swapped for the lean one with
 * nothing set, the env var not overriding the file, and one host's entry
 * deciding another's.
 */
import { expect, test } from "bun:test";
import { resolveInboxToolLean } from "./config";

test("off with nothing set, or with unrecognized values", () => {
  expect(resolveInboxToolLean({}, {}, "pi")).toBe(false);
  expect(resolveInboxToolLean({ inboxToolLean: "maybe" as never }, { PLANNOTATOR_INBOX_TOOL_LEAN: "" }, "pi")).toBe(false);
});

test("config.json: one boolean for every host, or the host's own entry only", () => {
  expect(resolveInboxToolLean({ inboxToolLean: true }, {}, "pi")).toBe(true);
  expect(resolveInboxToolLean({ inboxToolLean: true }, {}, "opencode")).toBe(true);
  expect(resolveInboxToolLean({ inboxToolLean: { pi: true } }, {}, "pi")).toBe(true);
  expect(resolveInboxToolLean({ inboxToolLean: { pi: true } }, {}, "opencode")).toBe(false);
  expect(resolveInboxToolLean({ inboxToolLean: { pi: "1" as never } }, {}, "pi")).toBe(true);
});

test("the env var wins over config.json both ways, with PLANNOTATOR_INBOX_TOOL's words", () => {
  for (const on of ["1", "true", "on", " TRUE "]) expect(resolveInboxToolLean({ inboxToolLean: { pi: false } }, { PLANNOTATOR_INBOX_TOOL_LEAN: on }, "pi")).toBe(true);
  for (const off of ["0", "false", "off", "disabled"]) expect(resolveInboxToolLean({ inboxToolLean: true }, { PLANNOTATOR_INBOX_TOOL_LEAN: off }, "pi")).toBe(false);
  expect(resolveInboxToolLean({ inboxToolLean: true }, { PLANNOTATOR_INBOX_TOOL_LEAN: "nope" }, "pi")).toBe(true);
});
