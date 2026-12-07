---
"@rocket.chat/houston": patch
---

A new voice workspace with `--set sip_integration=on` now has Rocket.Chat connected to Drachtio, so SIP calls (the 123 echo, the PBX lab) work without a restart. Rocket.Chat connects once, the first time its call service is configured with SIP on, and on a new workspace that first time did not connect; houston now writes SIP integration on again once the test users have their extensions, which configures it again.
