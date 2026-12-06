# `wstack up`

Start WrongStack's personal AI server (HQ control plane + WebUI workspace) in one command, or inspect running local services.

## Usage

```bash
wstack up [start] [options]
wstack up status [options]
```

## Subcommands

- `start` (default): starts the HQ control plane (`127.0.0.1:3848`) and the standalone WebUI workspace server (`127.0.0.1:3847`), rolling back cleanly if any service fails to bind and tearing down both on `SIGINT`/`SIGTERM`.
- `status`: probes the local WebUI (`/api/health`) and HQ (`/health`) endpoints and exits `0` when at least one service is reachable (`1` otherwise).

## Options

- `--host <host>`: bind or probe host (default `127.0.0.1`).
- `--port <n>`: WebUI HTTP port (default `3847`).
- `--hq-port <n>`: HQ control-plane port (default `3848`).
- `--no-hq`: run WebUI without starting the HQ control plane.
- `--no-open`: do not launch a browser automatically.
- `--json`: emit machine-readable JSON output.
- `--help`: show command usage.
