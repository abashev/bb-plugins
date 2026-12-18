---
name: auto-title-aa
description: Configure Auto Title AA's title checks, preferred model per provider, title protection, and model sources in BB.
---

Auto Title AA checks whether a title still fits after the first human message
and then every ten by default (1, 10, 20…). It keeps fitting or unattributed
titles and repairs unfinished machine titles. A check uses up to three
model requests. It accepts the first sentence that fits in 40 characters
including its final period and removes the period before saving the title.
The saved title must also fit within BB’s 48 display columns.
A matched regeneration can finish in the background after BB stops waiting.

- `bb auto-title-aa sources` lists live model sources and readiness.
- `bb auto-title-aa source <source-id>` selects one. For a title check,
  Automatic starts with a hidden helper on the thread's own provider, then
  tries BB Cloud and compatible installed plugin RPCs. A new thread's
  first title skips the helper. Regenerate title can use it when the title
  and opening task preview identify one thread. For ambiguous matches or
  timeouts, use the CLI retitle command with the thread ID.
- `bb auto-title-aa models` lists each available provider's model for title
  checks; `bb auto-title-aa model <provider-id> <model-id|auto>` sets one.
  Auto recognizes haiku, luna, mini, flash, nano and small. A model the
  thread's machine does not list falls back to Auto.
- `bb auto-title-aa retitle <thread-id>` explicitly replaces a protected title and
  resumes automatic checks.
- `bb auto-title-aa interval [count]` shows or changes how many human messages
  pass between checks after the first one.

The helper is a hidden thread owned by the thread it checks, so Claude
Profiles AA runs it on that thread's Claude account. Use BB’s AI services
settings to select Auto Title AA for thread titles. Built-in Regenerate title
can clear title protection when its changed result is observed at the next
milestone.
