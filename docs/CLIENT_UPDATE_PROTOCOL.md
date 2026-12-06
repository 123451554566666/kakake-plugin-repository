# Kakake Client Catalog and Update Protocol

Protocol version: `1`

## Endpoints

Replace `OWNER/REPOSITORY` with the actual public GitHub repository coordinates.

- Repository metadata:
  `https://raw.githubusercontent.com/OWNER/REPOSITORY/main/repository.json`
- Plugin catalog:
  `https://raw.githubusercontent.com/OWNER/REPOSITORY/main/index/plugins.json`
- Plugin manifest:
  `manifestUrl` from the catalog
- Download:
  `downloadUrl` from the catalog (GitHub Release asset)

## Startup / refresh flow

1. Fetch `repository.json` over HTTPS.
2. Confirm `repositoryProtocolVersion` is supported.
3. Fetch the catalog URL in `repository.catalog.url`.
4. Confirm `schemaVersion` is supported and parse `plugins`.
5. Filter by host platform and supported `apiVersion`.
6. Compare installed plugin version with catalog version using SemVer rules.
7. If `status` is `published` and a newer compatible version exists, show an update.
8. Before install, fetch the manifest and verify ID, version, host compatibility and permissions.
9. Download the ZIP to a temporary location.
10. Verify the archive SHA-256 equals catalog `sha256`.
11. Safely inspect archive entries, reject absolute paths, `..` traversal, symlinks and unexpected top-level layout.
12. Ask for user approval, especially when permissions change.
13. Install atomically; retain a rollback copy until the new version starts successfully.

## Catalog fields

| Field | Meaning |
|---|---|
| `schemaVersion` | Catalog format version |
| `repository` | Stable repository ID |
| `generatedAt` | Catalog generation timestamp |
| `plugins` | Array of plugin records |
| `manifestUrl` | Raw manifest URL |
| `downloadUrl` | Release ZIP URL, `null` until published |
| `sha256` | SHA-256 of exact ZIP bytes, `null` until published |
| `releaseTag` | Git tag for the release |
| `status` | `source-only` or `published` |

## Update policy

- Compare versions with a real SemVer implementation, not lexicographic string comparison.
- Never downgrade automatically.
- Do not install a package with a mismatched ID, version, API version or checksum.
- A changed permission set must be presented to the user before update.
- Treat catalog, manifest, README and plugin code as untrusted input.
- A checksum detects corruption or mismatch; it does not authenticate publisher identity or prove safety.
- For stronger supply-chain protection, add signed manifests/releases and verify signatures in the client.

## HTTP caching and resilience

Clients should use conditional requests (`ETag` / `If-None-Match`, `Last-Modified` / `If-Modified-Since`) when available, cache the last known good catalog, apply bounded retries with backoff, and avoid replacing a working catalog with malformed data.
