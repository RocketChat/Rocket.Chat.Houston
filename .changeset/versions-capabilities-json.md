---
"@rocket.chat/houston": patch
---

`houston versions --json` prints the pairing as one JSON envelope, and `houston capabilities --json` is accepted (it always prints JSON). Both exited 2 on `--json` before, which failed scripts that pass it to every command.
