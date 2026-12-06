# Kakake Plugin Manifest Specification

Every plugin lives in `plugins/<plugin-id>/` and must contain `manifest.json`, `README.md`, and the declared entry file.

## Required fields

| Field | Meaning |
|---|---|
| `schemaVersion` | Manifest schema version; currently `1` |
| `id` | Stable lowercase ID; must match directory name |
| `name` | Display name |
| `version` | Semantic Versioning version |
| `description` | Short description |
| `author.name` | Author or publisher |
| `license` | License identifier or clear license name |
| `category` | One of the repository categories |
| `platforms` | Supported host platforms |
| `apiVersion` | Kakake Plugin API version |
| `kakake.minVersion` | Minimum compatible Kakake version |
| `entry` | Relative entry file path |
| `permissions` | Explicit requested permission identifiers |

## Optional fields

- `tags`: searchable labels
- `author.url`: author page
- `kakake.maxVersion`: maximum supported host version, or `null`
- `homepage`, `repository`: project links
- `changelog`: short release notes
- `icon`: relative path to plugin icon

## Permission identifiers

Permission strings are declared by the plugin and interpreted by the Kakake host. The host must maintain its own allowlist and user-facing descriptions. Unknown permissions should not be silently granted.

Example identifiers: `network.http`, `storage.local`, `system.notifications`, `filesystem.read.user-selected`.

These names are illustrative. They are not proof that a given Kakake runtime implements those capabilities.

## Package requirements

- ZIP root must contain `manifest.json`, `README.md` and entry path.
- Do not include `.env`, credentials, private keys, caches, dependency folders or unrelated build output.
- Entry paths must be relative and must not traverse outside the plugin directory.
- A published version is immutable.
