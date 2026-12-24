---
'@ember-marquetry/sse': patch
---

`streamFrom` with a `Request` can make more than one request, and it reads an SSE content type in upper case. `parseSse` gives the name `message` to an event with an empty name, and removes a byte order mark that comes after an empty chunk. `jsonlTransport` uses the `method` option.
