---
'@ember-marquetry/joinery': patch
---

`validateGridAreas` and `repairGridAreas` do not throw for a breakpoint whose areas are not rows. They skip it: the catalog reports it.
