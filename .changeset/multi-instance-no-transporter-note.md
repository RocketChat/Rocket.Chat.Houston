---
"@rocket.chat/houston": patch
---

A multi-instance workspace made with `--set transport=none` says what it shows: Rocket.Chat falls back to its own TCP transporter with discovery off, so even with a license a message reaches the other instances only after a reload. The guide names both new options.
