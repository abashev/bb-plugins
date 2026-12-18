import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import { afterEach, expect, it, vi } from "vitest";
import { createTitleService } from "../title-service";
import { parseDecision } from "../model";
import { autoModel, createRoutes, helperEffort, type ModelSettings } from "../routes";

const replace = '{"verdict":"replace","title":"A new goal."}';
const signal = () => new AbortController().signal;
const input = '{"title":"Old title","force":true,"messages":["A new goal"]}';
const target = makeThreadResponse({ id: "target", providerId: "codex", environmentId: "environment", title: "Work on GitHub issue", titleFallback: "Fix Unicode line..." });
afterEach(() => vi.unstubAllGlobals());

function fixture(settings: Partial<ModelSettings> = {}, options: { modes?: string[]; preferred?: string; models?: string[] } = {}) {
  const calls: string[] = [];
  const service = (pluginId: string, rank: number, ready = true) => ({ pluginId, id: pluginId, tasks: ["thread-title"], automaticRank: rank, status: { ready } });
  const aiServices = vi.fn(async () => ({ services: [service("bb-ai", 0), service("auto-title", 1), service("not-ready", 2, false), service("faster", 3), service("slower", 4)] }));
  const plugins = ["slower", "auto-title", "faster", "not-ready"];
  const callRpc = vi.fn(async ({ pluginId, method }: { pluginId: string; method: string }) => {
    calls.push(`${pluginId}/${method}`);
    if (pluginId === "bb-account") return { status: 200, body: { text: replace } };
    if (method === "models.list") return { models: [{ id: "tiny" }] };
    return { text: replace };
  });
  const spawn = vi.fn(async (_args: unknown) => { calls.push("provider"); return { id: "helper" }; });
  const stop = vi.fn(async (_args: unknown) => {});
  const remove = vi.fn(async (_args: unknown) => {});
  type Group = { total: number; totalCapped: boolean; results: { thread: typeof target }[] };
  const search = vi.fn(async (): Promise<{ active: Group; archived: Group }> => ({
    active: { total: 1, totalCapped: false, results: [{ thread: target }] },
    archived: { total: 0, totalCapped: false, results: [] },
  }));
  const output = vi.fn(async () => ({ output: replace }));
  const update = vi.fn(async ({ title }: { title: string }) => ({ ...target, title }));
  const sdk = {
    plugins: { experimental_discoverRpc: async () => plugins.flatMap((pluginId) => ["chat.complete", "models.list"].map((method) => ({ pluginId, method, displayName: pluginId }))), callRpc },
    system: { aiServices }, environments: { get: async () => ({ hostId: "host" }) }, providers: { list: async () => [{ id: target.providerId, available: true, capabilities: { permissionModes: options.modes ?? ["full"] } }], models: async () => ({ models: (options.models ?? ["large", "test-mini"]).map((id) => ({ id })) }) },
    threads: { spawn, stop, search, delete: remove, get: async ({ threadId }: { threadId: string }) => threadId === target.id ? target : { status: "idle", deletedAt: null }, output, update },
  };
  const api = { storage: { kv: { get: vi.fn(), set: vi.fn() } }, pluginId: "auto-title", sdk, log: { info: vi.fn(), warn: vi.fn() } } as unknown as BbPluginApi;
  const routes = createRoutes(api, async () => ({ modelSource: "automatic", ...settings }), async () => options.preferred);
  const titleService = createTitleService(api, signal(), routes.complete);
  const regenerate = (task = "Fix Unicode line endings") => titleService.declaration.complete!(
    `You create concise titles for coding tasks.\n\nTask:\n${task}\n\nThe thread is currently titled "Work on GitHub issue". If that title still describes the task as it stands, reply with it unchanged.`,
    { signal: signal() },
  );
  return { routes, calls, callRpc, spawn, stop, remove, search, regenerate, output, update, titleService };
}

it("tries Cloud and ranked ready plugins in order, skipping self and failures", async () => {
  const f = fixture();
  f.callRpc.mockImplementation(async ({ pluginId, method }) => {
    f.calls.push(`${pluginId}/${method}`);
    if (pluginId === "bb-account") return { status: 503, body: { text: "" } };
    if (method === "models.list") return { models: [{ id: "model" }] };
    return { text: pluginId === "faster" ? "bad verdict" : replace };
  });
  expect(await f.routes.complete(input, signal(), target)).toMatchObject({ verdict: "replace" });
  expect(f.calls).toEqual(["bb-account/bb-account.v1.fetch", "faster/models.list", "faster/chat.complete", "slower/models.list", "slower/chat.complete"]);
  expect((await f.routes.choices(signal())).map(({ id }) => id)).not.toContain("plugin:auto-title");
  expect(f.spawn).not.toHaveBeenCalled();
});

it("does not call self even if selected directly and does not fall through a pinned route", async () => {
  const f = fixture({ modelSource: "plugin:auto-title" });
  await expect(f.routes.complete(input, signal(), target)).rejects.toThrow("No title model");
  expect(f.calls).toEqual([]);
  const pinned = fixture({ modelSource: "plugin:faster" });
  expect(await pinned.routes.complete(input, signal())).toMatchObject({ verdict: "replace" });
  expect(pinned.calls).toEqual(["faster/models.list", "faster/chat.complete"]);
});

it("uses an explicitly selected Cloud route without changing BB's selection", async () => {
  const f = fixture({ modelSource: "cloud" });
  expect(await f.routes.complete(input, signal())).toMatchObject({ verdict: "replace" });
  expect(f.calls).toEqual(["bb-account/bb-account.v1.fetch"]);
});

it("does not start a helper on first-title calls; otherwise isolates and removes it", async () => {
  const f = fixture({ modelSource: "provider" });
  await expect(f.routes.complete(input, signal())).rejects.toThrow("No title model");
  expect(f.spawn).not.toHaveBeenCalled();
  expect(await f.routes.complete(input, signal(), target)).toMatchObject({ verdict: "replace" });
  expect(f.spawn).toHaveBeenCalledWith(expect.objectContaining({ model: "test-mini", originPluginId: "auto-title", visibility: "hidden", title: "Auto Title helper", parentNotifications: "off", pluginMetadata: { helper: true } }));
  expect(f.stop).toHaveBeenCalledWith({ threadId: "helper" });
  expect(f.remove).toHaveBeenCalledWith({ threadId: "helper", childThreadsConfirmed: true });
});

it("does not elevate a helper to full permissions in Automatic", async () => {
  const f = fixture();
  f.callRpc.mockRejectedValue(new Error("Fast sources unavailable"));
  await expect(f.routes.complete(input, signal(), target)).rejects.toThrow("No title model");
  expect(f.spawn).not.toHaveBeenCalled();
});

it("accepts one wrapped verdict but not multiple objects or loose prose", () => {
  expect(parseDecision(`Result:\n\`\`\`json\n${replace}\n\`\`\``)).toMatchObject({ verdict: "replace" });
  for (const raw of ["Looks fine", `${replace}\n${replace}`, '{"verdict":"replace"}', '{"verdict":"replace","title":""}']) expect(() => parseDecision(raw)).toThrow();
});

it("sends milestone checks to the thread's provider first in Automatic, and first titles never", async () => {
  const f = fixture({}, { modes: ["auto"] });
  expect(await f.routes.complete(input, signal(), target)).toMatchObject({ verdict: "replace" });
  expect(f.calls).toEqual(["provider"]);
  expect(f.spawn).toHaveBeenCalledWith(expect.objectContaining({ model: "test-mini", permissionMode: "auto", reasoningLevel: "low" }));

  // A first title has no thread: the old order, no helper.
  f.calls.length = 0;
  expect(await f.routes.complete(input, signal())).toMatchObject({ verdict: "replace" });
  expect(f.calls).toEqual(["bb-account/bb-account.v1.fetch"]);

  // A helper that cannot start falls through to the other routes.
  f.spawn.mockRejectedValueOnce(new Error("no session"));
  f.calls.length = 0;
  expect(await f.routes.complete(input, signal(), target)).toMatchObject({ verdict: "replace" });
  expect(f.calls).toEqual(["bb-account/bb-account.v1.fetch"]);
});

it("runs the preferred model when the thread's machine lists it, else Auto", async () => {
  const preferred = fixture({ modelSource: "provider" }, { preferred: "large" });
  await preferred.routes.complete(input, signal(), target);
  expect(preferred.spawn).toHaveBeenLastCalledWith(expect.objectContaining({ model: "large" }));
  const missing = fixture({ modelSource: "provider" }, { preferred: "gone" });
  await missing.routes.complete(input, signal(), target);
  expect(missing.spawn).toHaveBeenLastCalledWith(expect.objectContaining({ model: "test-mini" }));
});

it("picks Auto's small model and the lightest reasoning a model accepts", () => {
  const efforts = (...levels: string[]) => levels.map((reasoningEffort) => ({ reasoningEffort }));
  expect(autoModel([{ id: "claude-opus-5-5" }, { id: "claude-haiku-5-5" }, { id: "gpt-mini" }])?.id).toBe("claude-haiku-5-5");
  expect(autoModel([{ id: "a-mini" }, { id: "b-nano", supportedReasoningEfforts: efforts("none", "low") }])?.id).toBe("b-nano");
  expect(autoModel([{ id: "opus" }])).toBeUndefined();
  expect(helperEffort({ id: "m", supportedReasoningEfforts: efforts("none", "low") })).toBe("none");
  expect(helperEffort({ id: "m", supportedReasoningEfforts: efforts("low", "high") })).toBe("low");
  expect(helperEffort({ id: "m", supportedReasoningEfforts: efforts("medium", "high") })).toBe("medium");
  expect(helperEffort({ id: "m" })).toBe("low");
});

const codex = { modes: ["auto"], models: ["gpt-6.3-astra", "gpt-6-luna", "gpt-5.6-luna"] };

it("checks a Codex milestone using Luna when the catalog has no mini model", async () => {
  const f = fixture({}, codex);
  await f.routes.complete(input, signal(), target);
  expect(f.calls).toEqual(["provider"]);
  expect(f.spawn).toHaveBeenCalledWith(expect.objectContaining({ providerId: "codex", model: "gpt-6-luna", reasoningLevel: "low" }));
});

it("regenerates through the matching Codex thread when two issues have the same title", async () => {
  const f = fixture({}, codex);
  f.search.mockResolvedValue({
    active: { total: 2, totalCapped: false, results: [
      { thread: { ...target, id: "different", titleFallback: "Fix another issue" } }, { thread: target },
    ] },
    archived: { total: 0, totalCapped: false, results: [] },
  });
  f.callRpc.mockRejectedValue(new Error("offline"));
  expect(await f.regenerate()).toBe("A new goal");
  expect(f.spawn).toHaveBeenCalledWith(expect.objectContaining({ lifecycleOwnerThreadId: target.id, model: "gpt-6-luna" }));
  expect(f.remove).toHaveBeenCalledOnce();
});

it("does not guess a provider for duplicate or incomplete matches", async () => {
  const f = fixture({ modelSource: "provider" }, codex);
  for (const archived of [
    { total: 1, totalCapped: false, results: [{ thread: { ...target, id: "other" } }] },
    { total: 51, totalCapped: true, results: [] },
  ]) {
    f.search.mockResolvedValue({ active: { total: 1, totalCapped: false, results: [{ thread: target }] }, archived });
    await expect(f.regenerate()).rejects.toThrow("current title was kept");
  }
  expect(f.spawn).not.toHaveBeenCalled();
});

it("does not search or launch helpers when regeneration is pinned to Cloud", async () => {
  const f = fixture({ modelSource: "cloud" }, codex);
  expect(await f.regenerate()).toBe("A new goal");
  expect(f.search).not.toHaveBeenCalled();
  expect(f.spawn).not.toHaveBeenCalled();
});

it("rejects a title-only match and still allows other automatic sources", async () => {
  const f = fixture({}, codex);
  expect(await f.regenerate("A different task")).toBe("A new goal");
  expect(f.calls).toEqual(["bb-account/bb-account.v1.fetch"]);
  expect(f.spawn).not.toHaveBeenCalled();
});

it("respects the chosen Codex model on a matched regeneration", async () => {
  const f = fixture({ modelSource: "provider" }, { ...codex, preferred: "gpt-6.3-astra" });
  expect(await f.regenerate()).toBe("A new goal");
  expect(f.spawn).toHaveBeenCalledWith(expect.objectContaining({ model: "gpt-6.3-astra" }));
});

const reply = (title: string) => ({ output: JSON.stringify({ verdict: "replace", title }) });
const long = "Replace the formatter across all Maven modules.";

it("accepts a period in position 40 and removes only that period", async () => {
  const f = fixture({}, codex);
  const title = "Node.js " + "x".repeat(31);
  f.output.mockResolvedValue(reply(title + "."));
  expect(await f.regenerate()).toBe(title);
  expect(f.output).toHaveBeenCalledOnce();
});

it("asks to shorten the full draft when the period is in position 41", async () => {
  const f = fixture({}, codex);
  const draft = "x".repeat(40) + ".";
  f.output.mockResolvedValueOnce(reply(draft)).mockResolvedValueOnce(reply("Fix Node.js setup."));
  expect(await f.regenerate()).toBe("Fix Node.js setup");
  expect(f.spawn).toHaveBeenCalledTimes(2);
  expect(f.spawn.mock.calls[1]?.[0]).toMatchObject({ prompt: expect.stringContaining(draft) });
});

it("rewrites a missing full stop and an ellipsis, then accepts a complete third answer", async () => {
  const f = fixture({}, codex);
  f.output.mockResolvedValueOnce(reply("Switch Maven to")).mockResolvedValueOnce(reply("Switch Maven..."))
    .mockResolvedValueOnce(reply("Switch to open-java-format."));
  expect(await f.routes.complete(input, signal(), target)).toEqual({ verdict: "replace", title: "Switch to open-java-format" });
  expect(f.remove).toHaveBeenCalledTimes(3);
});

it.each([
  ["更新构建配置。", "更新构建配置"],
  ["Переход на open-java-format.", "Переход на open-java-format"],
  ["Build with C++.", "Build with C++"],
  ["Enable .NET 9.", "Enable .NET 9"],
  ["e\u0301".repeat(39) + ".", "e\u0301".repeat(39)],
  ["界".repeat(24) + "。", "界".repeat(24)],
])("handles full stops without word lists (%s)", async (draft, expected) => {
  const f = fixture({}, codex);
  f.output.mockResolvedValue(reply(draft));
  expect(await f.regenerate()).toBe(expected);
  expect(f.output).toHaveBeenCalledOnce();
});

it("never saves a clipped title after three failures, even with other providers available", async () => {
  const f = fixture({}, codex);
  f.output.mockResolvedValue(reply(long));
  await expect(f.regenerate()).rejects.toThrow("current title was kept");
  expect(f.calls).toEqual(["provider", "provider", "provider"]);
  expect(f.update).not.toHaveBeenCalled();
});

it("asks for a shorter sentence when BB would clip the displayed title", async () => {
  const f = fixture({}, codex);
  f.output.mockResolvedValueOnce(reply("界".repeat(25) + "。")).mockResolvedValueOnce(reply("修复构建。"));
  expect(await f.regenerate()).toBe("修复构建");
  expect(f.output).toHaveBeenCalledTimes(2);
});

it("avoids copying an unfinished sentence when first-title inference is offline", async () => {
  const f = fixture({ modelSource: "provider" }, codex);
  const title = await f.titleService.declaration.complete!(
    "You create concise titles for coding tasks.\n\nTask:\nя вот для треда сделал перегенерить заголовок, а мне выдало ошибку и не могу понять что делать",
    { signal: signal() });
  expect(title).toBe("New thread");
});

it.each([false, true])("finishes slow rewrites only while the original title still matches (renamed: %s)", async (renamed) => {
  const f = fixture({}, codex);
  const timeout = new AbortController();
  const nativeTimeout = AbortSignal.timeout.bind(AbortSignal);
  const clock = vi.spyOn(AbortSignal, "timeout").mockImplementation(ms => ms === 7500 ? timeout.signal : nativeTimeout(ms));
  try {
    let finish!: (result: { output: string }) => void;
    const pending = new Promise<{ output: string }>(resolve => { finish = resolve; });
    f.output.mockResolvedValueOnce(reply(long)).mockReturnValueOnce(pending);
    const title = f.regenerate();
    await vi.waitFor(() => expect(f.output).toHaveBeenCalledTimes(2));
    timeout.abort();
    expect(await title).toBe(target.title);
    expect(f.update).not.toHaveBeenCalled();
    if (renamed) f.search.mockResolvedValue({
      active: { total: 0, totalCapped: false, results: [] },
      archived: { total: 0, totalCapped: false, results: [] },
    });
    finish(reply("Maven formatting."));
    await vi.waitFor(() => expect(f.search).toHaveBeenCalledTimes(2));
    if (renamed) expect(f.update).not.toHaveBeenCalled();
    else expect(f.update).toHaveBeenCalledWith(expect.objectContaining({ threadId: target.id, title: "Maven formatting" }));
  } finally {
    clock.mockRestore();
  }
});

it("shares three requests across model failures, fallback sources and rewrites", async () => {
  const f = fixture({}, codex);
  f.output.mockRejectedValueOnce(new Error("provider unavailable")).mockResolvedValueOnce(reply("Maven setup."));
  f.callRpc.mockResolvedValueOnce({ status: 200, body: { text: reply(long).output } });
  expect(await f.regenerate()).toBe("Maven setup");
  expect(f.output).toHaveBeenCalledTimes(2);
  expect(f.callRpc).toHaveBeenCalledTimes(1);
});

it("rejects all three drafts if none has a full stop", async () => {
  const f = fixture({ modelSource: "provider" }, codex);
  f.output.mockResolvedValue(reply("Incomplete"));
  await expect(f.regenerate()).rejects.toThrow("current title was kept");
  expect(f.output).toHaveBeenCalledTimes(3);
});

it.each([
  ["更新构建配置。保留现有设置。", "更新构建配置"],
  ["Update Node.js dependencies. Keep the lockfile.", "Update Node.js dependencies"],
  ["A draft without a full stop", "New thread"],
  ["A".repeat(40) + ".", "New thread"],
])("also applies the sentence rule to the opening task when inference is offline (%s)", async (task, expected) => {
  const f = fixture({ modelSource: "provider" }, codex);
  expect(await f.titleService.declaration.complete!(
    `You create concise titles for coding tasks.\n\nTask:\n${task}`, { signal: signal() },
  )).toBe(expected);
});
