# caffeine manager

Your [caffeine](https://getcaffeine.dev) runs in a browser: live and read-only. One image, one mount.

```sh
docker run -d --name caffeine-manager \
  -v ~/.caffeine:/data:ro -v caffeine-manager:/state \
  -p 127.0.0.1:7878:7878 getcaffeine/manager
docker logs caffeine-manager     # open the link it prints
```

The same image is on GitHub: `ghcr.io/getcaffeine/manager`.

![The morning page](docs/today.png)

## What it shows

- **Today**: what ran since last evening, what failed or had nothing to do, what is running, what waits in the inbox, and the budget spent against the `daily_usd` and `monthly_usd` caps.
- **Runs**: two weeks at a glance, the pipelines by cost, every run with a filter. Running runs move on their own.
- **A run**: its steps and model ladders (`cheap ✗ verify → mid ✓`), three lanes in time (the model, the tools, the ladder), every event with a filter (messages, tools, files, commands, errors), followed live while the run goes on. The diff sits beside the review, each issue on its line. The run's logs are there too.
- **Inbox**: what waits for a decision, its actions and report. The manager does not decide: it shows the `caffeine approve` and `caffeine reject` commands.
- **Search**: every log, event, diff and report of the last five weeks.

![A run: its ladder, its lanes, its diff beside the review](docs/run.png)

## How it works

It reads the files caffeine writes under `~/.caffeine` ([the formats](https://doc.getcaffeine.dev/docs/runs)) and never writes there: mount it `:ro`. It follows `events.jsonl` as it grows and pushes each new line to the browser over server-sent events. A run is running while its `status.json` beats; with no heartbeat for 30 s it shows as dead.

It is one static binary of about 2 MB with the web app inside, on an empty image (about 3 MB).

## Access

Every call needs the access token. The manager makes one at its first start, keeps it in `/state` and prints a link with it: open the link once and the browser keeps a cookie for a year. Without a volume on `/state`, each start makes a new token. To pick your own, set `MANAGER_TOKEN` (16 characters or more).

Publish the port on `127.0.0.1` only, as above. To reach it from elsewhere, go through SSH (`ssh -L 7878:127.0.0.1:7878 host`) or a reverse proxy with TLS: the token alone is not meant to face the internet.

The container runs as user `65532`. If your `~/.caffeine` files are not readable by others, add `--user $(id -u):$(id -g)`.

| Variable | Default | |
| --- | --- | --- |
| `MANAGER_DATA` | `/data` (else `~/.caffeine`) | the caffeine home it reads |
| `MANAGER_ADDR` | `0.0.0.0:7878` in the image, `127.0.0.1:7878` outside | where it listens |
| `MANAGER_TOKEN` | made at first start | the access token |
| `MANAGER_STATE` | `/state` (else `~/.config/caffeine-manager`) | where the token is kept |
| `MANAGER_URL` | `http://127.0.0.1:7878` | the address in the printed link |

## Without Docker

```sh
cd web && npm ci && npm run build && cd ..
cargo build --release
./target/release/caffeine-manager
```

## Develop

```sh
MANAGER_TOKEN=dev-token-0123456789 cargo run   # the API on :7878
cd web && npm run dev                          # the app on :5173, /api proxied
```

`cargo test` checks the readers. A tag `v*` publishes the image for amd64 and arm64 to Docker Hub and GHCR ([release.yml](.github/workflows/release.yml)).
