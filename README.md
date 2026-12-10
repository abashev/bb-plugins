# bb-plugins

Alex Abashev's bb plugins. Each plugin lives in `plugins/<name>/` with its own
`package.json`, and `.bb/plugins.json` indexes them.

| Plugin | What it does |
| --- | --- |
| [claude-profiles-aa](plugins/claude-profiles-aa) | Several Claude Code accounts (config dirs, setup-tokens, Console API keys): a default per project, an override per thread, and each account in bb's Provider usage card. |

This repository started as a fork of
[YasserRabee/bb-plugins](https://github.com/YasserRabee/bb-plugins).
`claude-profiles-aa` continues Yasser Rabee's `claude-profiles` plugin under a
new id. It conflicts with the original: enable only one of them.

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
cd plugins && bb plugin new <name> && mv bb-plugin-<name> <name>
```

Then add `{ "name": "<name>", "source": "./plugins/<name>" }` to
`.bb/plugins.json` and a row to the table above.

## Install

```sh
bb plugin install git:https://github.com/abashev/bb-plugins.git@master --plugin claude-profiles-aa
```

## License

[MIT](LICENSE)
