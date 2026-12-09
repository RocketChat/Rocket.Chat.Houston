---
"@rocket.chat/houston": patch
---

`houston serve` runs on ws 8.23.1, which fixes a denial of service: a WebSocket client that flooded Ping frames while not reading could exhaust the server's memory.
