# `wstack update` — Self-Update

## What it does

Updates exclusively from GitHub Releases. A legacy npm, pnpm, yarn or Bun
installation prints a warning and migrates to the standalone binary, even when
the package version is already current. Package-manager updates are disabled.

## Behavior

```
wstack update
  → Fetch latest GitHub Release
  → Standalone: if newer, verify and replace the executable in place
  → Legacy package: warn, run the bundled platform installer
  → Verify SHA-256, install the binary and check that it runs
  → Set up PATH, then uninstall old global wrongstack / @wrongstack/cli packages
  → If uninstall fails: report incomplete migration and the commands to retry
  → If error: "Update check failed — check your internet connection"
  → Standalone, on a terminal: an installed WrongStack Desktop is brought to the
    same release (`wstack desktop update`, run by the new binary)
```

When WrongStack Desktop is installed (not a portable checkout build and not a
`WRONGSTACK_DESKTOP_APP` override), `wstack update` updates it as well, both after
a CLI update and when the CLI is already current. The new binary runs
`wstack desktop update --from-update`, so "up to date" means the new release. Windows
runs the per-user setup without its wizard when Desktop is closed, and with the wizard
(which asks before closing the app) when it is open; Linux hands the package to
`sudo apt-get`/`dnf` (sudo asks for the password); macOS copies the app into place.
A copy whose version or engine cannot be read is not reinstalled on every update; it
gets a `wstack desktop update` hint instead. A Desktop failure is reported but does
not fail the CLI update. Pass `--no-desktop` to skip it. Without a terminal (scripts,
HQ) Desktop is left alone.

Use `wstack update --check-only` (or `-c`) to report versions and migration
guidance without installing or uninstalling anything.

Legacy options `--pm`, `--package-manager`, `--npm`, `--pnpm`, `--yarn`, `--bun`,
`--allow-scripts` and `--lifecycle-scripts` are ignored with a warning. They
cannot enable a package-manager update.

```text
wstack update
wstack update --check-only
wstack update --no-desktop
```

Open a new terminal after migration so it picks up the binary's PATH. On Windows,
other running WrongStack WebUI or background processes can lock old
package files. Stop them and retry the printed uninstall commands if needed.

Manual binary installation:

```bash
curl -fsSL https://wrongstack.com/install.sh | sh
```

On Windows: `irm https://wrongstack.com/install.ps1 | iex`.

## Code reference

- `packages/cli/src/subcommands/handlers/update.ts`
