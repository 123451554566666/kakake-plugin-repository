# Publishing a Plugin

## Add or update source

1. Create/update `plugins/<id>/`.
2. Update `manifest.json` with the new SemVer version.
3. Update `README.md` and source files.
4. Open a Pull Request or push to `main`.
5. The Validate Plugin Repository workflow checks structure and regenerates the catalog in CI.

## Publish package

1. Merge validated plugin source to `main`.
2. Open Actions → Publish Plugin → Run workflow.
3. Enter the exact manifest `id` and `version`.
4. Review workflow logs and the GitHub Release.
5. Confirm `index/plugins.json` lists `status: published`, `downloadUrl` and `sha256`.

The workflow refuses an already-existing release tag. Never overwrite a published version; increment the version and publish again.

## Public distribution

Because this is a public repository, catalog and source metadata are public. GitHub Release assets are publicly downloadable. Do not place private or licensed-for-private-use plugins here unless their distribution terms permit public access.
