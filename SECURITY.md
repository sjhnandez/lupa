# Security policy

## Reporting a vulnerability

Please report security issues privately through GitHub:
[Report a vulnerability](https://github.com/sjhnandez/lupa/security/advisories/new). Don't open a
public issue.

Include what you found, how to reproduce it, and what an attacker could do with it. You'll get
an answer within a week. Lupa is a personal portfolio project with no bug bounty.

## Supported versions

Only the latest release on `main`, deployed at https://lupa.superseb.xyz (from v1.0.0).

## Scope

In scope: the app and its API routes, prompt injection that makes Lupa do something other than
answer questions about its synthetic data, ways around the bot check, rate limits or AI budget,
and anything that exposes a secret.

Out of scope: the synthetic data itself (it isn't real), denial of service by volume, and
reports from automated scanners without a demonstrated impact.

## What's in place

The [threat model](docs/threat-model.md) says what could go wrong, what stops it and what is
accepted. Highlights: a question becomes only a schema-checked query spec, and the AI never
writes SQL; pages run only scripts with a nonce of their own; data queries run as a SELECT-only role with a 2-second timeout; live AI calls
pass a bot check, per-IP and global limits and a budget ledger; secrets live only in Vercel and
GitHub; gitleaks, CodeQL, Dependabot and OpenSSF Scorecard run in CI.
