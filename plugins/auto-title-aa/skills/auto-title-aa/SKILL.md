---
name: auto-title-aa
description: Configure Auto Title AA's title checks, preferred model per provider, title protection, and model sources in BB.
---

Auto Title AA checks whether a title still fits after the first human message
and then every ten by default (1, 10, 20…). It keeps fitting or unattributed
titles and changes only stale titles.

- `bb auto-title-aa sources` lists live model sources and readiness.
- `bb auto-title-aa source <source-id>` selects one. For a title check,
  Automatic starts with a hidden helper on the thread's own provider, then
  tries custom, BB Cloud and compatible installed plugin RPCs. A new thread's
  first title skips the helper.
- `bb auto-title-aa models` lists each available provider's model for title
  checks; `bb auto-title-aa model <provider-id> <model-id|auto>` sets one.
  Auto is the first model named haiku, mini, flash, nano or small; a model the
  thread's machine does not list falls back to Auto.
- `bb auto-title-aa retitle <thread-id>` explicitly replaces a protected title and
  resumes automatic checks.
- `bb plugin config auto-title-aa set interval <positive-integer>` changes the
  future interval.

The helper is a hidden thread owned by the thread it checks, so Claude
Profiles AA runs it on that thread's Claude account. Use BB’s AI services
settings to select Auto Title AA for thread titles. Built-in Regenerate title
can clear title protection when its changed result is observed at the next
milestone. Set custom endpoint credentials through the secret field in Auto
Title AA’s plugin settings; don’t put them in chat or shell history.
