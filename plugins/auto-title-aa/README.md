# Auto Title AA

Keep the title that still fits. Auto Title AA rechecks a BB thread after its first human message and then every ten by default. It renames the thread only when the title no longer describes the work, and leaves hand-written titles alone when it can distinguish them. Checks run on the thread's own provider with a model you pick per provider, and with [Claude Profiles AA](../claude-profiles-aa) on the Claude account the thread itself uses.

A fork of [Auto Title](https://github.com/steveafrost/bb-plugin-auto-title) by Steve Frost (MIT), 0.4.0 at `1d29268`. What differs:

- **Preferred model per provider.** Settings list every available provider with its models. **Auto** recognizes haiku, luna, mini, flash, nano and small, preferring models that can turn reasoning off. A model the thread's machine does not list falls back to Auto.
- **Thread provider first.** In Automatic, title checks try the thread's provider before BB Cloud and AI plugins. The helper is an ordinary hidden thread, so a profiles plugin gives it the thread's account. First titles keep the original order.
- **No custom endpoint.** The OpenAI-compatible endpoint route and its URL, model and API key settings are gone; providers, BB Cloud and AI plugins cover it.
- **First check after the first message.** Checks run at 1, 10, 20… human messages instead of 10, 20…, so bb's quick first title is soon replaced by one from the thread's provider. The check waits up to ten seconds for bb's first title so it does not race it. Threads that existed before the plugin loaded are baselined as before.

## Set up

1. Install Auto Title AA and open **Settings → Plugins → Auto Title [AA]**. Under **Configuration**, keep **Model source** on Automatic or pick one, set how many human messages pass between checks, and pick a **Preferred model** per provider if Auto is not what you want.
2. To let Auto Title AA recognize BB’s machine-written titles, choose it under **Settings → AI services → Thread titles**. Leave commit messages and voice on their existing services.

```sh
bb settings ai-services set thread-title auto-title --plugin auto-title-aa
bb auto-title-aa sources
bb auto-title-aa source <source-id>
bb auto-title-aa interval [count]
bb auto-title-aa models
bb auto-title-aa model <provider-id> <model-id|auto>
bb auto-title-aa retitle <thread-id>
```

The last command explicitly replaces a title, even a protected one, and resumes automatic checks. Reloads catch up from the saved cursor; a gap spanning several milestones triggers at most one check.

## Model sources

**Automatic** tries these routes in order. Unavailable routes, errors, and unusable verdicts fall through. Choose a specific source to use only that route. For milestones, CLI retitles and matched regenerations, the thread provider (3) comes first. A new thread’s first title uses 1–2 only.

1. **BB Cloud**: uses your signed-in BB account with Cloud AI enabled and consumes its AI budget.
2. **Installed AI plugins**: discovers compatible RPCs, skips Auto Title AA itself, and uses BB’s Automatic order for providers with a registered title service. Other compatible providers are sorted by plugin ID. The picker displays readiness reported by BB; RPC-only providers are listed when their methods are discoverable.
3. **Thread provider**: uses the preferred model, or Auto's small model, in a short hidden helper on the thread’s provider and host. The helper is linked to the thread as its lifecycle owner, so Claude Profiles AA runs it on the thread's Claude account. It needs a host-backed target and a listed small model. The helper has no parent notifications and is stopped and deleted afterward. Providers can bill this like any other session. Automatic only starts a helper when the provider offers automatic permissions. Explicitly choosing Thread provider allows its normal permission mode; a provider can still expose tools.

BB passes no thread ID to the title service. First titles have a 3.8-second budget and use a short opening sentence or a temporary title if inference fails. The first automatic check can then improve that title using the thread’s provider, including Codex Luna.

For **Regenerate title**, the plugin matches the exact title and the opening task preview across active and archived threads. A unique match lets it use the thread’s provider. When generation needs more than 7.5 seconds, the plugin returns the current title before BB’s eight-second deadline and finishes in the background. It checks the title and thread identity again before writing. Incomplete or ambiguous search results skip the provider. If no source succeeds, the title stays unchanged. Use `bb auto-title-aa retitle <thread-id>` to bypass the search and allow more time.

### Title length

The model writes one complete sentence in the user’s language. The plugin counts up to 40 visible characters including spaces and the final period. It removes that period and checks that BB can show the title within 48 display columns. This second check matters for wide characters.

If the final period is missing, the draft ends in an ellipsis, or either limit is exceeded, the model gets the full draft and a request to rewrite it more concisely. The first valid sentence wins. Each title check or regeneration allows at most three model requests across all sources. If no draft fits, the current title stays unchanged.

### Publish a compatible completion RPC

A plugin can opt in by exposing both methods through discoverable plugin RPCs. No AI-service registration is necessary for discovery.

| RPC | Input Auto Title AA sends | Output Auto Title AA reads |
| --- | --- | --- |
| `models.list` | `{ scope: "fast_chat" }` | `{ models: [{ id: string, deprecated?: boolean, reasoning?: { supported: boolean, canDisable: boolean } }] }` |
| `chat.complete` | `{ model: string, scope: "fast_chat", prompt: string, maxTokens: 384, timeoutMs: 8000, reasoningEffort?: "none" }` | `{ text: string }` |

The completion handler must accept plugin callers. A prompt contains bounded human text and asks for one JSON verdict: `{"verdict":"keep","title":null}` or `{"verdict":"replace","title":"A complete sentence."}`. Return only these fields. A wrapped JSON object is accepted, but a malformed or ambiguous response never updates a title.

## Title protection and inputs

Auto Title AA keeps up to 256 service-written titles for up to seven days. BB does not provide a thread ID to its AI service, so a hand title identical to a recent generated one can collide. Unattributed titles are otherwise protected, including existing titles on upgrade. A changed result from BB’s **Regenerate title** can clear protection at the next milestone. Auto Title AA rechecks the title before writing, but BB has no conditional update to eliminate the final read/write race.

Fit checks send the current title and up to 32 short excerpts from the opening, middle, and recent human messages to the selected model. Attachments and agent-only text are excluded. Agent and plugin sends, marked retries, and acceptance events don’t count. An unattributed script using the human send path can count as human.

## Develop locally

```sh
npm ci
npm run typecheck
npm test
npm run build
bb plugin install . --yes
bb plugin reload auto-title-aa
```

Requires BB 0.50.1 with host Plugin SDK 0.6.157 or newer. Released under MIT; see [LICENSE](LICENSE).
