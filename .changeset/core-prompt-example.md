---
'@ember-marquetry/core': patch
---

The example in `catalog.prompt()` has a value for each required prop, so `catalog.validate` accepts it. Before, each element of the example had empty props, and a catalog with a required prop refused it.
