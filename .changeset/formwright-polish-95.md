---
'@ember-marquetry/formwright': patch
---

`rulesSchema` makes an own property for a path such as `toString.x` or `__proto__.x`. Before, it wrote to an object that each object of the page shares.
