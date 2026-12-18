# Auto Title AA

Auto Title AA rechecks each thread after its first human message and then every ten. If the title still fits, it stays. If the conversation has moved to a different goal, Auto Title AA writes a new one. It leaves titles you set by hand alone when BB can distinguish them from generated titles.

A fork of Steve Frost's Auto Title. Title checks run on the thread's own provider, with the model you prefer for that provider, and with Claude Profiles AA on the Claude account the thread itself uses.

## Getting started

1. Open **Settings → Plugins → Auto Title [AA]**. Under **Configuration**, keep the model source on **Automatic**, optionally change the ten-message interval, and pick a **Preferred model** for each provider if Auto is not what you want.
2. Under **Settings → AI services**, choose **Auto Title AA** for thread titles. This lets the plugin recognize first titles and new titles written by BB’s **Regenerate title** action.

For a title check, Automatic starts with a short hidden helper on the thread's own provider, then tries BB Cloud and installed plugins that publish compatible completion RPCs. Regeneration can use the same helper when the title and opening task preview identify one thread. A new thread’s first title skips the helper. Auto recognizes small models including Codex Luna and Claude Haiku. Model calls use that source's billing or quota.

## What gets renamed

The plugin looks at the conversation’s overall goal, not just the last request. A debugging detour or a more specific follow-up doesn’t need a new title. If a source doesn’t answer, Auto Title AA leaves the current title in place. The first check waits a few seconds for BB's quick first title, then replaces it if the thread's provider writes a better one.

The model gets up to three attempts to write a complete sentence in 40 characters, including the final period. The plugin removes the period before saving the first result that fits. A slow regeneration may finish after the button stops spinning.

Existing titles are not changed on install. To replace a protected title on purpose, use BB’s **Regenerate title** action or run `bb auto-title-aa retitle <thread-id>`. BB does not identify the thread in AI service calls, so a hand title identical to a recent generated title cannot always be distinguished.
