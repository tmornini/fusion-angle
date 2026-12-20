# Fusion Angle

Enterprise innovation management platform for capturing ideas,
defining business cases, and tracking projects through approval
and execution.

## Production

Production is always https://fusionangle.com.
`fusionangle.ai` serves the same site, and both
`www.` hosts redirect (301) to their apex. The Render
`onrender.com` subdomain is blocked and answers 404 on
every path; never use it as the production origin.
`./bin/deploy --render` probes these hosts after a deploy.

## Modules

- **Ideas** — submit, review, and promote innovation ideas
- **Flow** — process documentation, flow management, and per-node
  throughput heat map (`flows/stats`)
- **Projects** — track approved ideas through execution
- **Records** — named data shapes bound to flows and work
  orders
- **Workbox** — claim and transition work orders through
  a flow
- **Identities** — people and service identities, their external
  provider links, and access tokens
- **Account** — organization settings, members, and billing;
  members join by email invitation (accept writes the
  membership; it does not write a seat; an admin may
  revoke a pending invite)

The demo is multi-organization: loading mock data seeds two
orgs (Stark Industries and Wayne Enterprises) with a sidebar
org-switcher for the multi-org user. Operator seed prints
sign-in credentials once on stdout from
`./bin/postgres-seed --postgres local --mock-data`.

**Demo-grade security.** `./bin/build` emits one artifact:
`fusion-angle-${SHA}.zip` (the `fusion-angle` executable,
Deno + Postgres, pages and API on one origin,
`FA_JWT_HMAC_SIGNING_KEY` and the mail names
`FA_MAIL_TRANSPORT`, `FA_MAIL_FROM`, and
`FA_PUBLIC_ORIGIN`, with `FA_MAIL_API_KEY`,
`FA_MAIL_STREAM_SIGN_UP`, `FA_MAIL_STREAM_INVITATION`,
and `FA_MAIL_STREAM_PASSWORD_RESET` under Postmark, from
the environment). See
[ARCHITECTURE.md](ARCHITECTURE.md)
`## One origin, one ZIP`.

## Getting Started

```sh
curl -fsSL https://deno.land/install.sh | sh -s v2.9.9
git clone <repo-url>
cd fusion-angle
```

[Deno](https://deno.com) 2.9.9 runs `./bin/test`,
`./bin/test validate`, `./bin/build`, `./bin/test browser`,
`./bin/measure`, and both generators, resolving its
own dependencies from `deno.json` and `deno.lock`.
The `Dockerfile`'s `FROM` lines pin that version, and
every script that runs `deno` refuses another, naming
the `deno upgrade` that installs this one.
`./bin/deploy` composes the walk origin, and runs
`deno` for its Render steps and its `/status` probe;
`./bin/serve` execs the `deno compile` binary and
never calls `deno` itself.

## Docs

| Doc | What |
|---|---|
| AGENTS.md | commands, gates, invariants |
| ARCHITECTURE.md | layers, tenancy, KNOWN seams |
| SCHEMA.md | the one table |
| API.md | dispatch and compositions |
| DESIGN-SYSTEM.md | tokens and CSS |
| FLOW-CANVAS.md | designer canvas |
| AUDIT-PLAN.md | doctrine audit |
| COST-ESTIMATION.md | pre-AI replacement-cost runbook |
| TEST-PLAN.md | three layers; the serial walk |
| TODO.md | current, next, eventually, sequencing |

## Tech Stack

- TypeScript on ES2024, strict mode
- Build-time HTML composition (shared layout + per-page content)
- CSS custom properties for one dark palette
- SVG charts and ~70 inline SVG icons
- Command palette (Cmd+K) with keyboard navigation
- Self-hosted IBM Plex Sans, Inter, and IBM Plex Mono fonts

## Development

All code adheres to the
[`church-of-code`](https://github.com/The-Church-of-Code/church-of-code)
doctrine. Install the plugin into Claude Code:

```
/plugin marketplace add The-Church-of-Code/church-of-code
/plugin install church-of-code@church-of-code-marketplace
```

The maintainer starts every Claude Code session with:

```
claude --effort max 'Go to Church!'
```

Full reasoning effort, doctrine loaded first, then work. The
master reads the Full scroll; dispatched subagents read the
Medium scroll (`Go to Medium Church!`) — see AGENTS.md
§ Subagents.

## How we got here

This file used to narrate how the product grew. It is now
the front door: product, modules, clone path, and pointers.
