---
'ember-marquetry': patch
---

The CLI finds the lockfile of a monorepo in a folder above the app. `--path` and `--cwd` do not take the next option as their value. `--path` works with a `marquetry.json` that has no path.
