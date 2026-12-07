---
"@rocket.chat/houston": patch
---

Multi-instance workspaces take `--set transport=nats|none` and `--set sticky=on|off`. `transport=none` runs the instances with no NATS and no `TRANSPORTER`, and `sticky=off` drops the sticky cookie on the load balancer and on the HTTPS edge, so a setup that runs without NATS or stickiness can be reproduced next to the working one.
