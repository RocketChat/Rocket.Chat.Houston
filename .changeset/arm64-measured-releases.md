---
"@rocket.chat/houston": patch
---

On an arm64 machine such as an Apple-silicon Mac, a Docker workspace on a Rocket.Chat release published for amd64 only (before 7.13.0, 7.13.3 and later 7.13, 8.1.0, 8.1.1, 8.2.0) now runs under emulation with a note, where 8.1.0-8.2.0 failed to pull, and `upgrade` sets or drops that pin for the release it moves to; Kubernetes on arm64 refuses exactly those releases and no longer refuses 7.13.0-7.13.2.
