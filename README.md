# Kakake Plugin Repository

Official public plugin catalog and distribution repository for Kakake clients.

- **Repository visibility:** Public
- **Distribution:** GitHub repository index + GitHub Releases
- **Catalog:** `index/plugins.json`
- **Repository metadata:** `repository.json`
- **Plugin packages:** versioned ZIP assets attached to GitHub Releases

This repository is a plugin distribution service, not the Kakake application source repository.

## How clients use this repository

1. Fetch `repository.json` to discover the catalog URL and protocol version.
2. Fetch `index/plugins.json` to list available plugins.
3. Read each plugin's `manifest.json` for metadata, compatibility, permissions and checksums.
4. Download the versioned ZIP from its GitHub Release asset URL.
5. Verify SHA-256 before installing.
6. Compare semantic versions to discover updates.

Raw index URL:

```text
https://raw.githubusercontent.com/123451554566666/kakake-plugin-repository/main/repository.json
https://raw.githubusercontent.com/123451554566666/kakake-plugin-repository/main/index/plugins.json
```

## Publish a plugin

### First-time setup

1. Create a **Public** GitHub repository, for example `kakake-plugin-repository`.
2. Upload this project to the repository's `main` branch.
3. No personal access token is required for the included workflow when using the repository's built-in `GITHUB_TOKEN`.
4. Ensure Actions are enabled. In **Settings → Actions → General**, allow workflows to create and approve pull requests only if your policies require it; this workflow only needs repository contents write permission to update the catalog.

### Add a plugin

Create a directory under `plugins/` whose name exactly matches the plugin `id`:

```text
plugins/
  my-plugin/
    manifest.json
    README.md
    src/
      index.js
```

Edit `manifest.json` using `schemas/plugin.schema.json` as the contract. Run locally:

```bash
npm install
npm run validate
npm run index
```

Commit and push the plugin source. This makes its metadata visible in the catalog; it does not publish a downloadable release package.

### Publish a version

In GitHub, open **Actions → Publish Plugin**, choose **Run workflow**, then enter:

- `plugin_id`: exact directory and manifest ID, e.g. `my-plugin`
- `version`: exact version in the manifest, e.g. `1.2.0`

The workflow validates the plugin, creates `my-plugin-1.2.0.zip`, calculates SHA-256, creates a GitHub Release tagged `plugin/my-plugin/v1.2.0`, attaches the ZIP and checksum, then regenerates and commits the catalog.

The release ZIP contains the plugin directory contents at its root (not an extra enclosing folder).

## Versioning and compatibility

- Plugin versions use SemVer (`MAJOR.MINOR.PATCH`).
- `apiVersion` identifies the Kakake Plugin API contract.
- `kakake.minVersion` and `kakake.maxVersion` define supported host versions.
- Increment the plugin version for every published package. Do not replace an existing version tag or release asset.
- A published version is immutable. Publish a new version to fix or update a package.

## Security expectations

- Never commit API keys, passwords, access tokens, signing keys, private certificates or user data.
- Plugins are executable code. A valid manifest and checksum do not prove a plugin is safe.
- Clients should show requested permissions and require user approval before installation or enabling.
- Verify SHA-256 before extracting; reject path traversal entries and unexpected symlinks.
- Treat plugin README text and metadata as untrusted display content.
- Do not automatically execute a plugin just because it appears in the catalog.

## Repository layout

```text
.
├── .github/workflows/
│   ├── validate.yml
│   └── publish-plugin.yml
├── index/
│   ├── plugins.json
│   └── categories.json
├── plugins/
│   └── com.kakake.example.hello/
│       ├── manifest.json
│       ├── README.md
│       └── src/index.js
├── schemas/
│   ├── plugin.schema.json
│   └── repository.schema.json
├── scripts/
│   ├── validate.mjs
│   └── generate-index.mjs
├── docs/
│   ├── PLUGIN_SPEC.md
│   ├── CLIENT_UPDATE_PROTOCOL.md
│   └── PUBLISHING.md
├── repository.json
└── package.json
```
