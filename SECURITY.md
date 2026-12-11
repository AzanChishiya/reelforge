# Security policy

## Reporting a vulnerability

Do not open a public issue for a security problem. Use GitHub's private
vulnerability reporting on the repository (Security → Report a vulnerability) or
contact the maintainers listed in `package.json`. Include reproduction steps, the
affected endpoint or component, and the impact you observed.

Expected response: acknowledgement within 72 hours, a remediation plan within 7 days.

## Threat model

| Asset | Threat | Control |
| --- | --- | --- |
| Account credentials | Offline cracking | scrypt (N=16384, r=8, p=1) with a per-user salt |
| Session cookies | Theft, replay, CSRF | httpOnly, SameSite=Lax, Secure, SHA-256 hashed tokens, `x-reelforge-csrf` header + origin check |
| User library and history | Horizontal privilege escalation | Every query filters by the authenticated user id; admin endpoints verify the DB role |
| Third-party extension code | Arbitrary code execution in the app | Sandboxed iframe, opaque origin, no DOM/storage access, message schema validation, capability checks, timeouts |
| Extension network access | Exfiltration to unreviewed hosts | Per-extension CSP `connect-src` limited to manifest `allowedHosts` |
| Database | Direct access from the browser | Service-role key is server-only; RLS enabled with no policies; the anon key is never shipped |
| User data export | Malicious import files | Imports accept only `reelforge.export` JSON; no executable content is imported |
| Abuse | Credential stuffing, API flooding | Postgres-backed fixed-window rate limits on auth, repositories, progress, reports and diagnostics |
| Error disclosure | Stack traces in responses | All handlers map errors to `{ code, message }`; internals are logged server-side only |

## Hardening notes

- Content-Security-Policy is set in `vercel.json` for the app shell and per extension in
  `/api/extensions/sandbox`.
- Request bodies are limited to 256 KB; JSON is validated with Zod.
- GitHub repository validation only accepts public repositories and known manifest
  filenames, and rejects path traversal in `entry`.
- The extension source endpoint serves code with `nosniff` and a short private cache;
  it never returns credentials.
- Passwords, tokens and service keys are never logged.

## Out of scope

- Content rights disputes. ReelForge is a client; rights are handled by the providers and
  extensions that users choose.
- Vulnerabilities in third-party extensions themselves. Report them to the extension
  author and use the in-app report button so moderators can disable it.
