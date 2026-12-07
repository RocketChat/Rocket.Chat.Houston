---
"@rocket.chat/houston": patch
---

On a multi-instance workspace, `env --set` now recreates every Rocket.Chat instance instead of only the first, and a stopped, crash-looping or out-of-date instance other than the first now shows in `list`, the panel and `env`, instead of the workspace looking healthy. A load test counts a restart of any instance, and instances still waiting for the first one read as starting, not degraded.
