# Install WrongStack

The [README](../README.md#install) has the one-line installers. This page covers
what they do, how to verify a download yourself, and the limits of the binary.
To update or migrate from npm, see [Updating](cli-reference.md#updating).

## What the installer does

It downloads the build for your operating system and CPU, verifies it against
the release `SHA256SUMS`, and installs `wstack` plus a `wrongstack` alias into
`~/.wrongstack/bin`. Builds exist for Windows, macOS and Linux on x64 and arm64.

On Linux it detects musl. The musl builds need the C++ runtime; on Alpine run
`apk add libstdc++ libgcc`.

| Variable | Effect |
|---|---|
| `WSTACK_VERSION` | Install this release instead of the latest, for example `1.7.1` |
| `WSTACK_INSTALL_DIR` | Install into another folder |

## Download and verify before running

To avoid running a downloaded installer, choose a specific version on the
[releases page](https://github.com/WrongStack/WrongStack/releases). Save the
binary for your OS and CPU and the same release's `SHA256SUMS` in an empty
folder. Keep the original filename. For example, on Windows x64:

```powershell
Get-FileHash -Algorithm SHA256 .\wstack-windows-x64.exe
Get-Content .\SHA256SUMS
```

On macOS use `shasum -a 256 <filename>`; on Linux use `sha256sum <filename>`,
substituting the downloaded filename. Compare the entire hash with the entry
for that exact file. If the entry is missing or differs, stop. Only after a
match, put the binary on your `PATH` as `wstack` (`wstack.exe` on Windows) and
make it executable on Unix. A checksum from the same release detects download
errors; it does not independently authenticate the publisher or the installer.

## First run

The binary unpacks its assets (prompts, skills, design kits, grammars and the
browser frontends) once into `~/.wrongstack/runtime/<version>-<packId>/`.

The browser tool installs Playwright on first use into
`~/.wrongstack/runtime/playwright/`.

## Limits of the binary

- The WebUI terminal panel is not available. It needs the native `node-pty`
  addon.
- `wstack hq service install` does not support the binary. Run `wstack hq` under
  your own service manager; see [HQ service](hq-service.md).

## Desktop app

`wstack desktop install` downloads and verifies the native app for this release.
See [`wstack desktop`](subcommands/desktop.md).

## From source

Use the [contributor setup](../CONTRIBUTING.md#setup), then start the built CLI
with `bun run start:bun`. `bun run smoke:bun` checks the SQLite-backed SAGE path,
the heap watchdog, the WebUI server modules and the CLI entry point. The
[Bun workflow](bun.md) has the details.
