# Extension manifest specification (SDK 1.x)

Every extension repository must contain a manifest. ReelForge looks for the first of
these paths:

```
reelforge.json
manifest.json
extension.json
.reelforge/manifest.json
```

If none is found at the repository root, ReelForge scans
`extensions/examples/*/` to support monorepos. A manifest is rejected when it is not valid
JSON, fails the schema, or declares an incompatible SDK major version.

The machine-readable schema is [extensions/schemas/manifest.schema.json](../../extensions/schemas/manifest.schema.json).

## Fields

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `id` | string | yes | Lowercase, dots and dashes, 3–64 chars. Must be globally unique. Reverse-domain is recommended. |
| `name` | string | yes | 2–60 chars, shown in the catalogue. |
| `description` | string | yes | 10–500 chars, shown before installation. |
| `version` | string | yes | Semantic version (`1.2.3`, optional pre-release). A bump marks an update. |
| `author` | string | yes | Person or organisation. |
| `license` | string | yes | SPDX identifier of the extension code. |
| `repository` | URL | no | Project URL. |
| `homepage` | URL | no | Provider or documentation URL. |
| `icon` | URL | no | Square https image. |
| `entry` | string | no | Relative `.js` path. Defaults to `extension.js`. `..` is rejected. |
| `sdkVersion` | string | yes | `MAJOR.MINOR`; this build accepts `1.x`. |
| `categories` | string[] | yes | `movie`, `series`, `anime`, `documentary`, `short`, `other`. |
| `capabilities` | string[] | yes | `browse`, `search`, `details`, `sources`, `subtitles`. |
| `permissions` | string[] | yes | Capabilities the user must accept. Missing capabilities are added automatically. |
| `allowedHosts` | string[] | yes | Hostnames the sandbox may contact, e.g. `archive.org`, `*.archive.org`. Max 12. |

## Example

```json
{
  "id": "org.example.public-domain",
  "name": "Public Domain Films",
  "description": "Feature films hosted by a public-domain archive with an open API.",
  "version": "1.0.0",
  "author": "Example Collective",
  "license": "MIT",
  "repository": "https://github.com/example/reelforge-public-domain",
  "entry": "extension.js",
  "sdkVersion": "1.0",
  "categories": ["movie", "documentary"],
  "capabilities": ["browse", "search", "details", "sources"],
  "permissions": ["browse", "search", "details", "sources"],
  "allowedHosts": ["archive.example.org"]
}
```

## Validation behaviour

- Unknown fields fail validation (`additionalProperties: false` in the schema).
- `entry` must be a relative `.js` file and must not contain `..`.
- `allowedHosts` accepts a hostname or a `*.` wildcard, never a bare `*`.
- A manifest with `sources` in `capabilities` but no `allowedHosts` is accepted with a
  warning: its sources will be blocked.
- A manifest without `search` is accepted with a warning: it will not appear in search.
- SDK major version mismatches are rejected with a clear installation error.

## Versions and updates

ReelForge stores the installed version in `rf_installations`. When a repository sync finds
a higher `version`, the extension shows an **Update** badge. Users choose when to update
from the Extensions page.
