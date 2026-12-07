---
"@rocket.chat/houston": patch
---

`up --force` on Docker, on the same Rocket.Chat version, keeps the MongoDB the workspace was built with and says so, instead of starting the version's default MongoDB on the old data (which then refused to start); `--mongo` still changes it.
