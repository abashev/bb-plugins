# Auto Title AA

Auto Title AA rechecks each thread after its first human message and then every ten. If the title still fits, it stays. If the conversation has moved to a different goal, Auto Title AA writes a new one. It leaves titles you set by hand alone when BB can distinguish them from generated titles.

A fork of Steve Frost's Auto Title. Title checks run on the thread's own provider, with the model you prefer for that provider, and with Claude Profiles AA on the Claude account the thread itself uses.

## Getting started

1. Open **Settings → Plugins → Auto Title AA**. Keep the model source on **Automatic**, pick a **Preferred model** for each provider if Auto is not what you want, and optionally change the ten-message interval.
2. Under **Settings → AI services**, choose **Auto Title AA** for thread titles. This lets the plugin recognize first titles and new titles written by BB’s **Regenerate title** action.

For a title check, Automatic starts with a short hidden helper on the thread's own provider, then tries your custom OpenAI-compatible endpoint, BB Cloud, and installed plugins that publish compatible completion RPCs. A new thread's first title skips the helper. Auto picks the provider's first small model (haiku, mini, flash, nano or small). Model calls use that source's billing or quota.

## What gets renamed

The plugin looks at the conversation’s overall goal, not just the last request. A debugging detour or a more specific follow-up doesn’t need a new title. If a source doesn’t answer, Auto Title AA leaves the current title in place. The first check waits a few seconds for BB's quick first title, then replaces it if the thread's provider writes a better one.

Existing titles are not changed on install. To replace a protected title on purpose, use BB’s **Regenerate title** action or run `bb auto-title-aa retitle <thread-id>`. BB does not identify the thread in AI service calls, so a hand title identical to a recent generated title cannot always be distinguished.
