# Matrix + WhatsApp bridge + auto-responder on ZimaOS

Synapse, PostgreSQL 17 and mautrix-whatsapp, plus a bot that answers WhatsApp
strangers with Claude about every 2 minutes.

| | |
|---|---|
| Install folder | `/DATA/AppData/matrix-whatsapp/` |
| Homeserver URL (LAN) | `http://192.168.100.236:25002` |
| Server name (permanent) | `matrix.n8nbot.bid` |
| Your account | `@jassem:matrix.n8nbot.bid` |
| Extra account | `@claude_bot:matrix.n8nbot.bid` |

`matrix.n8nbot.bid` is only the name inside your Matrix IDs. No DNS record is
needed for this LAN setup, and nothing here exposes the server to the internet.

**Risk:** WhatsApp does not allow unofficial clients or automated replies. Your
number can be banned. The slow polling and reply caps lower the risk, they do
not remove it. Strangers' messages are also sent to Anthropic to write replies.

## 1. Set up and start

Copy this folder to the server (any location), then on ZimaOS:

```bash
cd /path/to/matrix-whatsapp
sudo bash setup.sh
cd /DATA/AppData/matrix-whatsapp
sudo docker compose up -d
sudo docker compose ps
```

`setup.sh` creates folders, secrets and configs and starts nothing. It can be
run again: secrets are kept, but the settings it manages in `homeserver.yaml`
and the bridge `config.yaml` are re-applied, and `docker-compose.yml` is
replaced.

All commands below are run in `/DATA/AppData/matrix-whatsapp`.

ZimaOS/CasaOS "import custom app": the compose file reads `POSTGRES_PASSWORD`
from `.env`. The import screen may not read that file, so prefer the command
above. Run `setup.sh` first in any case.

## 2. Create the two Matrix users

Each command asks for a password.

```bash
sudo docker compose exec synapse register_new_matrix_user -u jassem -a -c /data/homeserver.yaml http://localhost:8008
sudo docker compose exec synapse register_new_matrix_user -u claude_bot --no-admin -c /data/homeserver.yaml http://localhost:8008
```

## 3. Get access tokens

```bash
curl -s -X POST http://192.168.100.236:25002/_matrix/client/v3/login \
  -d '{"type":"m.login.password","identifier":{"type":"m.id.user","user":"claude_bot"},"password":"CLAUDE_BOT_PASSWORD","initial_device_display_name":"claude_bot"}'

curl -s -X POST http://192.168.100.236:25002/_matrix/client/v3/login \
  -d '{"type":"m.login.password","identifier":{"type":"m.id.user","user":"jassem"},"password":"JASSEM_PASSWORD","initial_device_display_name":"wa-bot"}'
```

The token is the `access_token` value. Put a space before each command, or run
`history -d`, so the password does not stay in your shell history.

**The bot uses the token of `jassem`, not of `claude_bot`.** WhatsApp is logged
in under your account, and without relay mode only your account's messages reach
WhatsApp; `claude_bot` is never invited to the chats. The `claude_bot` account
and token are there if you want them for something else. Your token gives full
access to your Matrix account, so keep `bot/.env` private.

## 4. Log in to WhatsApp

1. Open Element (desktop or mobile), choose "edit homeserver", enter
   `http://192.168.100.236:25002` and sign in as `jassem`. Element on the web
   (https) may refuse a plain http server, so use the desktop or mobile app.
2. Start a chat with `@whatsappbot:matrix.n8nbot.bid` and send `login qr`.
3. On your phone: WhatsApp > Linked devices > Link a device, scan the QR code.
4. Send `list-logins` to the bridge bot. It shows your own WhatsApp number.

Encryption is off in this bridge. If your client creates the chat with the bot
encrypted, make a new one with encryption turned off.

## 5. Configure the bot

`sudo nano bot/.env`, no quotes around values:

```ini
MATRIX_HOMESERVER=http://127.0.0.1:25002
MY_MXID=@jassem:matrix.n8nbot.bid
MATRIX_ACCESS_TOKEN=<jassem's token>
OWN_WHATSAPP_IDS=+<country code><your number>
CLAUDE_CODE_OAUTH_TOKEN=<from `claude setup-token`>
DRY_RUN=1
```

- `claude setup-token` needs a Claude subscription. Run it on any computer with
  Claude Code. Alternatively set `ANTHROPIC_API_KEY=...`.
- The bot does not use an existing `claude` login on purpose: that login puts
  your account email into the prompt, where a stranger could ask for it.
- Optional: `CLAUDE_MODEL` (default `haiku`, the cheap model alias),
  `ROOM_DAILY_CAP` (default 5 replies per chat per day), `GLOBAL_HOURLY_CAP`
  (default 20).

`sudo nano bot/known_contacts.json` lists people the bot must never answer.
Use international format with country code (no leading single 0), `lid-...`
ids, or full Matrix IDs:

```json
["+49 151 23456789", "lid-123456789012345", "@whatsapp_4915123456789:matrix.n8nbot.bid"]
```

**Everyone not in this list counts as a stranger**, including friends. Fill it
before turning `DRY_RUN` off, and list people by **phone number**. A `lid-...`
entry only matches chats that the bridge identifies by that LID.

Some chats are identified only by a `lid-...` id. If the bridge does not expose
the phone number of such a chat, the bot never answers it.

## 6. Run the bot

### In a container (recommended, restarts after reboot)

```bash
sudo docker build -t wa-claude-bot bot
sudo docker run -d --name wa-claude-bot --restart unless-stopped \
  --network matrix-net --env-file bot/.env \
  -v /dev/null:/app/.env:ro \
  -e MATRIX_HOMESERVER=http://synapse:8008 \
  -v /DATA/AppData/matrix-whatsapp/bot:/app wa-claude-bot
sudo docker logs -f wa-claude-bot
```

The `/dev/null` mount hides `bot/.env` inside the container; the settings reach
the bot through `--env-file`.

With `DRY_RUN=1` the bot prints draft replies to the log and sends nothing (it
still joins new WhatsApp rooms). When the drafts look right, set `DRY_RUN=0`,
then **recreate** the container, because `--env-file` is only read on creation:

```bash
sudo docker rm -f wa-claude-bot
# run the "docker run" command above again
```

### Directly on the host (alternative)

Needs `python3` with `venv`/`pip` and Claude Code (`claude` on `PATH`, or set
`CLAUDE_BIN`). ZimaOS may not ship these.

```bash
sudo python3 -m venv bot/venv
sudo bot/venv/bin/pip install -r bot/requirements.txt
sudo bot/venv/bin/python bot/wa_claude_bot.py          # foreground test
sudo sh -c 'umask 077; nohup bot/venv/bin/python -u bot/wa_claude_bot.py >>bot/bot.log 2>&1 &'
```

`nohup` does **not** survive a reboot.

## What the bot does

- Checks every 100-140 seconds. The first run only records the position, and
  messages older than 15 minutes are never answered.
- Answers only 1:1 WhatsApp chats: no groups, newsletters or status updates.
- Stays silent in a chat where you wrote something in the last 24 hours.
- Runs Claude without tools, MCP servers, settings or project files.
- State is in `bot/state.json`. Delete it only while the bot is stopped.

## Troubleshooting

```bash
sudo docker compose logs -f synapse mautrix-whatsapp
```

- `known_contacts.json unusable`: fix the JSON or the number format.
- `claude exited with status`: check the token or API key.
- Changed the Postgres password in `.env`? PostgreSQL only reads it when the
  data folder is first created; keep the original value.

Back up `.env`, `synapse/`, `mautrix-whatsapp/` and the database
(the dump contains private data, so it is created readable by root only):

```bash
sudo sh -c 'umask 077; docker compose exec -T postgres pg_dumpall -U matrix > backup.sql'
```
