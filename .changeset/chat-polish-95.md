---
'@ember-marquetry/chat': patch
---

A part of a message keeps its element while the reply streams, so an MCP App does not load again when the result of its tool arrives, and an open reasoning region stays open. `McpApp` starts again only for another tool call, tool, resource or proxy page. It stops the app before, and the new app gets nothing from it.
