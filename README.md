# bb-plugins

**getBB with AA** — unofficial plugins for [bb](https://getbb.app) by Alex
Abashev. Not made or reviewed by bb.

Each plugin lives in `plugins/<name>/` with its own `package.json`, and
`.bb/plugins.json` indexes them. Every plugin id ends in `-aa`, so it never
collides with the plugin it started from.

| Plugin | What it does |
| --- | --- |
| [claude-profiles-aa](plugins/claude-profiles-aa) | Several Claude Code accounts (config dirs, setup-tokens, Console API keys): a default per project, an override per thread, each account in bb's Provider usage card, and helper threads on their owner thread's account. |
| [auto-title-aa](plugins/auto-title-aa) | Rechecks thread titles after the first message and every ten, on the thread's own provider with a preferred model per provider, and renames only when the title no longer fits. |

## Where they come from

Both start from other authors' MIT plugins; their notices stay in each
plugin's `LICENSE`.

- `claude-profiles-aa` continues Yasser Rabee's `claude-profiles`
  ([YasserRabee/bb-plugins](https://github.com/YasserRabee/bb-plugins), which
  this repository was forked from). It conflicts with the original: enable
  only one of them.
- `auto-title-aa` is a fork of Steve Frost's
  [Auto Title](https://github.com/steveafrost/bb-plugin-auto-title).

## Work on a plugin

```sh
cd plugins/<name>
npm install
npm test
bb plugin build
bb plugin install .     # path install; re-run after moving the directory
```

## Add a plugin

```sh
cd plugins && bb plugin new <name>-aa && mv bb-plugin-<name>-aa <name>-aa
```

Then add `{ "name": "<name>-aa", "source": "./plugins/<name>-aa" }` to
`.bb/plugins.json` and a row to the table above.

## Install

```sh
bb plugin install git:https://github.com/abashev/bb-plugins.git@master --plugin claude-profiles-aa
bb plugin install git:https://github.com/abashev/bb-plugins.git@master --plugin auto-title-aa
```

## License

[MIT](LICENSE). Each plugin's `LICENSE` keeps the notices of the authors it
builds on.
