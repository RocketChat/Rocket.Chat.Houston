---
"@rocket.chat/houston": patch
---

`houston up --runtime kubernetes --chart-version <version>` installs that Rocket.Chat Helm chart instead of the one houston picks. A re-up keeps the pin, `upgrade` drops it, and an upgrade or re-up that fails keeps it; a chart that does not exist or is older than 3.0.0 is refused before any cluster is built, and one made for a newer Rocket.Chat warns.
