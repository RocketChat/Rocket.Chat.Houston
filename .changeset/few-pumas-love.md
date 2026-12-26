---
'@rocket.chat/houston': patch
---

Fix browser sign-in for directly connected Rocket.Chat workspaces by defaulting HTTP_FORWARDED_COUNT to zero while preserving explicitly configured proxy counts.
