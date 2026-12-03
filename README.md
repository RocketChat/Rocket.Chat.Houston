# houston

houston runs any Rocket.Chat version on your machine in minutes. One command boots
that version with a compatible MongoDB, and can add LDAP, SAML, OIDC, email, S3 or
sample data. When you are done, one command removes it.

What it starts is for testing, not for serving real users.

## Before you start

You need:

- **Docker**, with Compose v2 and the daemon running. `docker compose version` should
  print a version.
- **Node.js 24.10 or newer**. Check with `node --version`.
- **Internet access**, to pull images and look up which MongoDB a version needs.
- **Free memory.** A workspace uses about 1.1 GB, and `houston up` refuses to start one
  when the machine does not have room.

Kubernetes is optional. The [Kubernetes guide](data/docs/kubernetes.md) covers it.

## Install

```bash
npm install -g @rocket.chat/houston
houston doctor
```

`houston doctor` checks Docker, Compose, disk, memory and ports, and names anything
that would stop a workspace from starting.

Used houston 1.x or rc-repro before? Read [Upgrading](data/docs/upgrading.md) first.
Your workspaces are kept.

## Your first workspace

Start Rocket.Chat 8.5.1:

```bash
houston up --version 8.5.1 --name <name> --wait
```

- `--version` is the Rocket.Chat version to run. Give the full version, such as
  `8.5.1`.
- `--name` is whatever you want to call the workspace. Names are lowercased, and
  houston says so when it changes one.
- `--wait` returns once Rocket.Chat is serving and its setup wizard is done. The first
  run downloads images and can take several minutes. Later runs are faster.

Find its address and login:

```bash
houston info --name <name>
```

Open the URL it prints in your browser and sign in with the admin login it shows. For
a workspace on your own machine that is `admin` / `admin123`.

When you are finished:

```bash
houston down --name <name> --volumes
```

`--volumes` deletes the workspace's data as well, after asking you to confirm. Without
it, `down` keeps the data, and running the same `up` again brings the workspace back.

A workspace only listens on `127.0.0.1`, so nobody else on your network can reach it.
Keep it that way: every workspace uses the same well-known passwords.

## Day to day

| To | Run |
|---|---|
| see your workspaces | `houston list` |
| see a workspace's URL, login and details | `houston info --name <name>` |
| read its logs | `houston logs --name <name> --tail 100` (add `-f` to follow) |
| pause it, then resume it | `houston stop --name <name>`, then `houston start --name <name>` |
| start one with LDAP, SAML, email and so on | `houston up --version 8.5.1 --name <name> --preset ldap --wait` |
| test an integration or a webhook | `houston up --version 8.5.1 --name <name> --preset webhooks --wait` |
| fill it with conversations, files and profiles | `houston seed --name <name> --verify-seed` |
| back it up | `houston backup --name <name>` |
| upgrade it to another version | `houston upgrade --name <name> --to 8.6.1` |
| remove it and keep its data | `houston down --name <name>` |
| remove it and delete its data | `houston down --name <name> --volumes` |
| use a browser instead of the terminal | `houston serve` |
| check the machine | `houston doctor` |

Every command explains itself with `--help`, for example `houston up --help`.

## Where next

| Guide | Read it when |
|---|---|
| [User guide](data/docs/guide.md) | you need a preset, sample data, settings exported from another server, backups and upgrades, HTTPS, monitoring or the REST API |
| [Encrypted conversations (E2EE)](data/docs/e2ee.md) | you work with encrypted DMs, rooms or files |
| [Voice calls](data/docs/voice.md) | you work with Voice calls or the SIP integration |
| [Load testing and capacity](data/docs/loadtest.md) | you look into slowness under load, or how much load a server takes |
| [Kubernetes](data/docs/kubernetes.md) | you need Kubernetes, or Rocket.Chat as microservices |
| [Rocket.Chat on EKS](data/docs/eks.md) | you need a real cloud cluster. A cluster costs money by the hour, so read the guide before you create one. `houston cluster guide` prints it, and `houston cluster overview` shows what is billing |
| [Web GUI](data/docs/gui.md) | you prefer a browser, or you share one machine with your team, signing in with Okta or a password |
| [Scripts and agents](data/docs/automation.md) | a script or a coding agent drives houston: `--json`, exit codes, the agent skill |
| [Troubleshooting](data/docs/troubleshooting.md) | something does not work |
| [Upgrading](data/docs/upgrading.md) | you used houston 1.x or rc-repro before |
| [Contributing](CONTRIBUTING.md) and [Architecture](data/docs/ARCHITECTURE.md) | you want to change houston itself |

The guides ship with the package, so they are on every machine houston is installed on.
`houston cluster guide --path` prints where.

## About

houston is maintained by the Rocket.Chat support team and is released under the
[MIT licence](LICENSE). Report problems at
[github.com/RocketChat/Rocket.Chat.Houston/issues](https://github.com/RocketChat/Rocket.Chat.Houston/issues).

The 1.x source is in the repository's history, in `legacy/` at the
[v2.1.1 tag](https://github.com/RocketChat/Rocket.Chat.Houston/tree/v2.1.1/legacy).
