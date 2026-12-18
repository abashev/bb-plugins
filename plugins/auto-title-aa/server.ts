import { cliCommand, defineCli, PluginCliError, type BbPluginApi } from "@get-bb/plugin-sdk";
import { checkpoint, DEFAULT_INTERVAL, humanMessages, intervalSchema, stateSchema, type State } from "./counting";
import { autoModel, createRoutes } from "./routes";
import { preferenceContract, sourceContract, sourceId, type ProviderPreference } from "./contracts";
import { incomplete, placeholder, TARGET_WIDTH, titleWidth } from "./format-title";
import { createTitleService } from "./title-service";
import { createTitleContext, titleMessages } from "./title-context";

const PAGE_SIZE = 100;
const THREAD_PREFIX = "thread:";
/** kv: { [providerId]: modelId } for milestone checks; a missing key means Auto. */
const PREFERRED_KEY = "preferredModels";
const SOURCE_KEY = "modelSource";
const INTERVAL_KEY = "interval";
/** How long the first check waits for bb's first title. */
const FIRST_TITLE_WAIT_MS = 10_000;

export default function plugin(bb: BbPluginApi) {
  const pluginId = bb.pluginId;
  const controller = new AbortController();
  const { signal } = controller;
  const pending = new Map<string, Promise<unknown>>();
  const kv = bb.storage.kv;
  const { threads } = bb.sdk;
  const loadedAt = Date.now();
  const isNew = (thread: { createdAt: number }) => thread.createdAt >= loadedAt;
  const readPreferred = async () => (await kv.get<Record<string, string>>(PREFERRED_KEY)) ?? {};
  const readSource = async () => {
    const stored = sourceId.safeParse(await kv.get(SOURCE_KEY));
    return stored.success ? stored.data : "automatic";
  };
  const readInterval = async () => {
    const stored = intervalSchema.safeParse(await kv.get(INTERVAL_KEY));
    return stored.success ? stored.data : DEFAULT_INTERVAL;
  };
  const routes = createRoutes(bb, async () => ({ modelSource: await readSource() }), async (providerId) => (await readPreferred())[providerId]);
  const titleService = createTitleService(bb, signal, routes.complete);
  bb.experimental_aiServices.register(titleService.declaration);

  async function observeTitle(current: Awaited<ReturnType<typeof threads.get>>, previous?: State["title"]) {
    if (previous && !previous.protected && current.title === previous.lastMachineTitle) return previous;
    if (current.title !== null && await titleService.wrote(current.title, Math.max(current.createdAt, previous?.protectedAt ?? 0), !previous?.protected && previous?.lastMachineTitle == null)) {
      bb.log.info(`Auto Title adopted service title for ${current.id}`);
      return { lastMachineTitle: current.title, protected: false };
    }
    if (previous?.protected) return previous;
    const protectedTitle = current.title !== null || previous?.lastMachineTitle != null;
    return {
      lastMachineTitle: previous?.lastMachineTitle ?? null,
      protected: protectedTitle,
      ...(protectedTitle ? { protectedAt: Date.now() } : {}),
    };
  }

  function serialize<T>(threadId: string, work: () => Promise<T>): Promise<T> {
    const task = (pending.get(threadId) ?? Promise.resolve()).catch(() => {}).then(() => {
      signal.throwIfAborted();
      return work();
    }).finally(() => {
      if (pending.get(threadId) === task) pending.delete(threadId);
    });
    pending.set(threadId, task);
    return task;
  }

  async function* requests(threadId: string, after: number, through?: number) {
    for (;;) {
      const rows = await threads.events.list({
        threadId,
        types: ["client/turn/requested"],
        afterSeq: String(after),
        ...(through === undefined ? {} : { beforeSeq: String(through + 1) }),
        limit: String(PAGE_SIZE),
        order: "asc",
        signal,
      });
      signal.throwIfAborted();
      for (const row of rows) {
        if (row.seq <= after) continue;
        after = row.seq;
        yield row;
      }
      if (rows.length < PAGE_SIZE) return;
    }
  }

  async function checkTitle(threadId: string, state: State, force: boolean): Promise<string | null> {
    const key = THREAD_PREFIX + threadId;
    let current = await threads.get({ threadId, signal });
    // bb writes a new thread's first title a few seconds after its first message.
    // Checking before it lands would race it and protect it as hand-written.
    const deadline = Date.now() + FIRST_TITLE_WAIT_MS;
    while (!force && current.title === null && isNew(current) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      signal.throwIfAborted();
      current = await threads.get({ threadId, signal });
    }
    if (!force) {
      const title = await observeTitle(current, state.title);
      if (title !== state.title) {
        state = { ...state, title };
        await kv.set(key, state);
      }
      if (title.protected) {
        bb.log.info(`Auto Title protected changed or unattributed title for ${threadId}: milestone ${state.milestone}`);
        return null;
      }
    }

    const context = createTitleContext();
    for await (const row of requests(threadId, 0, state.sequence)) {
      for (const text of titleMessages(row)) context.add(text);
    }
    const needsReplacement = current.title === null || placeholder(current.title)
      || incomplete(current.title) || titleWidth(current.title) > TARGET_WIDTH;
    const input = context.payload(current.title ?? current.titleFallback, force || needsReplacement);
    if (!input) return null;
    const decision = await routes.complete(input, signal, current);
    if (decision.verdict === "keep") {
      bb.log.info(`Auto Title kept title for ${threadId}: milestone ${state.milestone}`);
      return null;
    }

    const latest = await threads.get({ threadId, signal });
    signal.throwIfAborted();
    if (latest.title !== current.title) {
      await kv.set(key, { ...state, title: { lastMachineTitle: state.title?.lastMachineTitle ?? null, protected: true, protectedAt: Date.now() } });
      bb.log.info(`Auto Title skipped changed title for ${threadId} while checking fit`);
      return null;
    }
    const title = decision.title === latest.title ? latest.title : (await threads.update({ threadId, title: decision.title })).title;
    await kv.set(key, { ...state, title: { lastMachineTitle: title, protected: false } });
    bb.log.info(`Auto Title accepted replacement for ${threadId}: milestone ${state.milestone}`);
    return title;
  }

  async function processThread(threadId: string, through?: number, force = false) {
    const key = THREAD_PREFIX + threadId;
    const value = await kv.get(key);
    const stored = value === undefined ? undefined : stateSchema.parse(value);
    if (!force && stored?.titlePolicy === 3 && through !== undefined && through <= stored.sequence) return null;
    const current = await threads.get({ threadId, signal });
    if (current.originPluginId === pluginId) return null;
    const interval = await readInterval();
    // A thread started after this load is counted from zero, so its first
    // message is a milestone; older threads are baselined without a check.
    const previous: State | undefined = stored ?? (isNew(current) ? { sequence: 0, count: 0, milestone: 0, interval, titlePolicy: 3 } : undefined);
    const migrated = previous?.titlePolicy === 3;
    let sequence = previous?.sequence ?? 0;
    let count = previous?.count ?? 0;
    for await (const row of requests(threadId, sequence, through)) {
      count += humanMessages(row);
      sequence = row.seq;
    }
    sequence = Math.max(sequence, through ?? 0);
    const { state: counts, regenerate } = checkpoint(previous, sequence, count, interval);
    if (!force && migrated && previous.sequence === sequence && previous.interval === interval) return null;
    // Baseline old counters without replacing the current title. Unknown
    // nonempty titles on upgrade remain protected.
    const title = previous?.title ?? await observeTitle(current);
    const state = { ...counts, title, titlePolicy: 3 as const };
    signal.throwIfAborted();
    // Claim before checking fit so failed calls and reloads don't loop.
    await kv.set(key, state);
    if (!force && (!regenerate || !migrated)) return null;
    return checkTitle(threadId, state, force);
  }

  function catchUp(threadId: string, through?: number) {
    return serialize(threadId, () => processThread(threadId, through)).catch((error: unknown) => {
      if (!signal.aborted) bb.log.warn(`Auto Title kept title for ${threadId} after error: ${String(error)}`);
    });
  }

  async function listSources() {
    return routes.choices(AbortSignal.any([signal, AbortSignal.timeout(3000)]));
  }
  async function selectSource(source: string) {
    if (!(await listSources()).some(({ id }) => id === source)) throw new PluginCliError("Unknown model source; refresh the list of sources");
    await kv.set(SOURCE_KEY, source);
    return { selected: source };
  }
  async function saveInterval(interval: number) {
    const parsed = intervalSchema.max(1000).safeParse(interval);
    if (!parsed.success) throw new PluginCliError("The interval must be a whole number of messages from 1 to 1000");
    await kv.set(INTERVAL_KEY, parsed.data);
    return { interval: parsed.data };
  }
  /** Each available provider with its catalog, what Auto picks, and the preference. */
  async function listPreferences(): Promise<ProviderPreference[]> {
    const listSignal = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
    const [preferred, providers] = await Promise.all([readPreferred(), bb.sdk.providers.list({ signal: listSignal })]);
    return Promise.all(providers.filter((provider) => provider.available).map(async (provider) => {
      const base = { id: provider.id, name: provider.displayName, preferred: preferred[provider.id] ?? null };
      try {
        const { models } = await bb.sdk.providers.models({ providerId: provider.id, preferCached: true, signal: listSignal });
        return { ...base, models: models.map((model) => ({ id: model.id, name: model.displayName })), auto: autoModel(models)?.id ?? null };
      } catch {
        return { ...base, models: [], auto: null, error: "Could not load this provider's models" };
      }
    }));
  }
  async function setPreference(providerId: string, modelId: string | null) {
    if (modelId !== null) {
      const provider = (await listPreferences()).find((entry) => entry.id === providerId);
      if (!provider) throw new PluginCliError(`Unknown or unavailable provider "${providerId}"; run bb auto-title-aa models`);
      if (!provider.models.some((model) => model.id === modelId)) throw new PluginCliError(`${provider.name} does not list model "${modelId}"; run bb auto-title-aa models`);
    }
    const next = { ...(await readPreferred()) };
    if (modelId === null) delete next[providerId];
    else next[providerId] = modelId;
    await kv.set(PREFERRED_KEY, next);
    return { preferred: modelId };
  }
  bb.rpc.register(preferenceContract, {
    "preferences.list": async () => ({ providers: await listPreferences() }),
    "preferences.set": ({ providerId, modelId }) => setPreference(providerId, modelId),
  });

  bb.rpc.register(sourceContract, {
    "sources.list": async () => ({ selected: await readSource(), choices: await listSources() }),
    "sources.set": ({ source }) => selectSource(source),
    "interval.get": async () => ({ interval: await readInterval() }),
    "interval.set": ({ interval }) => saveInterval(interval),
  });

  bb.cli.register(defineCli({
    name: "auto-title-aa",
    summary: "Check and replace BB thread titles",
    commands: {
      sources: cliCommand({
        summary: "List available model sources and readiness",
        async run() {
          const modelSource = await readSource();
          const choices = await listSources();
          return { exitCode: 0, stdout: choices.map(({ id, name, status }) => `${id === modelSource ? "*" : " "} ${id} — ${name}${status.ready ? "" : " (not ready)"}${"message" in status && status.message ? `: ${status.message}` : ""}`).join("\n") + "\n" };
        },
      }),
      source: cliCommand({
        summary: "Select a model source from the live list",
        positionals: [{ name: "source", description: "Source id from bb auto-title-aa sources", required: true }],
        async run(input) {
          const modelSource = input.positionals.source;
          await selectSource(modelSource);
          return { exitCode: 0, stdout: `Model source: ${modelSource}\n` };
        },
      }),
      interval: cliCommand({
        summary: "Show or set how many human messages pass between title checks",
        positionals: [{ name: "count", description: "Messages per check after the first one (1–1000)", required: false }],
        async run(input) {
          const count = input.positionals.count;
          if (count === undefined) return { exitCode: 0, stdout: `${await readInterval()}\n` };
          const { interval } = await saveInterval(Number(count));
          return { exitCode: 0, stdout: `Interval: ${interval}\n` };
        },
      }),
      models: cliCommand({
        summary: "List each provider's preferred model for title checks",
        async run() {
          const lines = (await listPreferences()).map(({ id, preferred, auto, error }) =>
            `${id}\t${preferred ?? `auto (${auto ?? "no small model"})`}${error ? `\t${error}` : ""}`);
          return { exitCode: 0, stdout: `${lines.join("\n")}\n` };
        },
      }),
      model: cliCommand({
        summary: "Set the model title checks use on a provider, or auto",
        positionals: [
          { name: "provider", description: "Provider id from bb auto-title-aa models", required: true },
          { name: "model", description: "Model id, or auto for the first small model", required: true },
        ],
        async run(input) {
          const { provider, model } = input.positionals;
          await setPreference(provider, model === "auto" ? null : model);
          return { exitCode: 0, stdout: `${provider}: ${model}\n` };
        },
      }),
      retitle: cliCommand({
        summary: "Replace a title from the thread's human messages and resume automatic checks",
        positionals: [{ name: "thread", description: "Thread id", required: true }],
        async run(input) {
          const threadId = input.positionals.thread;
          const title = await serialize(threadId, () => processThread(threadId, undefined, true));
          if (title === null) throw new PluginCliError("No replacement written; the existing title was kept");
          return { exitCode: 0, stdout: `${threadId}: ${title}\n` };
        },
      }),
    },
  }));
  bb.events.on("experimental_thread.events", ({ thread, sequence }) => {
    if (thread.deletedAt == null && thread.originPluginId !== pluginId) return catchUp(thread.id, sequence).then(() => {});
  });
  bb.events.on("thread.deleted", ({ thread }) => serialize(thread.id, () => kv.delete(THREAD_PREFIX + thread.id)));
  bb.background.service("reconcile", {
    async start(startupSignal) {
      // Snapshot IDs before processing: retitling can reorder the list.
      const ids = new Set<string>();
      for (let offset = 0; !startupSignal.aborted; offset += PAGE_SIZE) {
        const page = await threads.list({ includeHidden: true, limit: PAGE_SIZE, offset, signal: startupSignal });
        for (const thread of page) if (thread.deletedAt == null && thread.originPluginId !== pluginId) ids.add(thread.id);
        if (page.length < PAGE_SIZE) break;
      }
      for (const id of ids) {
        if (startupSignal.aborted) return;
        await catchUp(id);
      }
      if (!startupSignal.aborted) bb.log.info(`Auto Title startup reconciliation complete: ${ids.size} threads`);
    },
  });
  bb.onDispose(() => { controller.abort(); });
}
