---
'@rocket.chat/houston': patch
---

Fix browser sign-in for directly connected workspaces on the 2026-12-04 Rocket.Chat security releases (8.5.6, 8.6.5, 8.7.3, 8.8.3, 8.9.2 and 9.0.1). Default `HTTP_FORWARDED_COUNT` to zero while preserving explicit proxy counts and keeping the variable unset on Docker upgrades if the user removed it.
