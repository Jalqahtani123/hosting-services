# Matrix + WhatsApp bridge + auto-responder on ZimaOS

Continuwuity (Matrix homeserver with its built-in database) and mautrix-whatsapp
(SQLite), plus a bot that answers WhatsApp strangers about every 2 minutes: two
fixed greetings first, then Claude.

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

`mautrix-whatsapp` keeps restarting with `as_token was not accepted` until you
finish section 3. That is expected.

`setup.sh` creates folders, secrets and configs and starts nothing. It can be
run again: secrets are kept, but the settings it manages in the bridge
`config.yaml` are re-applied, and `docker-compose.yml` is replaced.

All commands below are run in `/DATA/AppData/matrix-whatsapp`.

ZimaOS/CasaOS "import custom app": the compose file reads
`CONTINUWUITY_REGISTRATION_TOKEN` from `.env`. The import screen may not read
that file, so prefer the command above. Run `setup.sh` first in any case.

### Upgrading from the Synapse version of this folder

Before running the new `setup.sh`, stop the old stack with
`cd /DATA/AppData/matrix-whatsapp && sudo docker compose down`, and remove an old
bot container with `sudo docker rm -f wa-claude-bot`. Nothing is migrated: create
the users again, log in to WhatsApp again, and put the new access token in
`bot/.env` (also set `CLAUDE_MODEL` there). `setup.sh` renames the old
`bot/state.json`. The old `synapse/`, `postgres/` and `initdb/` folders are not
touched; delete them yourself once you no longer need them.

## 2. Create the two Matrix users

**`jassem` must be first.** The first account can only be created with a
one-time token that Continuwuity prints in its log. The token in `.env` does not
work until that account exists. The first account automatically joins
`#admins:matrix.n8nbot.bid` and is the server admin.

```bash
sudo docker compose logs continuwuity | grep "registration token"
```

Use the token after "using the registration token", from the latest start.
Choose passwords without `"` or `\`, and start each `curl` line with a space so
it stays out of your shell history.

```bash
 curl -s -X POST http://192.168.100.236:25002/_matrix/client/v3/register -d '{"username":"jassem","password":"JASSEM_PASSWORD","auth":{"type":"m.login.registration_token","token":"ONE_TIME_TOKEN_FROM_LOG"}}'
```

Then `claude_bot`, with the token from `.env`:

```bash
sudo grep CONTINUWUITY_REGISTRATION_TOKEN .env
 curl -s -X POST http://192.168.100.236:25002/_matrix/client/v3/register -d '{"username":"claude_bot","password":"CLAUDE_BOT_PASSWORD","auth":{"type":"m.login.registration_token","token":"TOKEN_FROM_ENV"}}'
```

Success returns JSON with `user_id` and `access_token`. You can also register in
Element (it asks for the registration token). Anyone who has the `.env` token
and can reach port 25002 can create accounts, so keep it private.

## 3. Register the bridge in the admin room

Open Element (desktop or mobile), choose "edit homeserver", enter
`http://192.168.100.236:25002` and sign in as `jassem`. Element on the web
(https) may refuse a plain http server, so use the desktop or mobile app.

Print the registration:

```bash
sudo cat mautrix-whatsapp/registration.yaml
```

In the `#admins` room send **one message**: the command, then the file contents
in a fenced code block (Shift+Enter makes a new line):

````text
!admin appservices register
```
<contents of mautrix-whatsapp/registration.yaml>
```
````

Send a second message the same way with `sudo cat mautrix-whatsapp/doublepuppet.yaml`.
It lets the bridge act as you, so you join chats automatically and messages sent
from your phone show as `@jassem`. Then check and restart the bridge:

```text
!admin appservices list
```

The list must show `whatsapp` and `doublepuppet`.

```bash
sudo docker compose restart mautrix-whatsapp
sudo docker compose logs --tail 20 mautrix-whatsapp   # expect "Bridge started"
```

These files contain secrets and stay in the admin room history. Only `jassem`
is in that room; do not invite anyone.

## 4. Log in to WhatsApp

1. In Element, start a chat with `@whatsappbot:matrix.n8nbot.bid` and send
   `login qr`.
2. On your phone: WhatsApp > Linked devices > Link a device, scan the QR code.
3. Send `list-logins` to the bridge bot. It shows your own WhatsApp number.

Encryption is off in this bridge. If your client creates the chat with the bot
encrypted, make a new one with encryption turned off.

## 5. Configure the bot

Get an access token for `jassem`:

```bash
 curl -s -X POST http://192.168.100.236:25002/_matrix/client/v3/login -d '{"type":"m.login.password","identifier":{"type":"m.id.user","user":"jassem"},"password":"JASSEM_PASSWORD","initial_device_display_name":"wa-bot"}'
```

**The bot uses the token of `jassem`, not of `claude_bot`.** WhatsApp is logged
in under your account, and without relay mode only your account's messages reach
WhatsApp; `claude_bot` is never invited to the chats. If you want a token for
`claude_bot` anyway, run the same command with its name and password. Your token
gives full access to your account, including the admin room, so keep `bot/.env`
private.

`sudo nano bot/.env`, no quotes around values:

```ini
MATRIX_HOMESERVER=http://192.168.100.236:25002
MY_MXID=@jassem:matrix.n8nbot.bid
MATRIX_ACCESS_TOKEN=<jassem's access_token>
OWN_WHATSAPP_IDS=+<country code><your number>
CLAUDE_CODE_OAUTH_TOKEN=<from `claude setup-token`>
CLAUDE_MODEL=<the cheapest model your account offers>
DRY_RUN=1
```

- `claude setup-token` needs a Claude subscription. Run it on any computer with
  Claude Code. Alternatively set `ANTHROPIC_API_KEY=...`.
- The bot does not use an existing `claude` login on purpose: that login puts
  your account email into the prompt, where a stranger could ask for it.
- Set `CLAUDE_MODEL` to the cheapest model your account offers. If it is empty,
  the CLI default is used, which can be expensive (the bot logs a warning).
- Optional: `ROOM_DAILY_CAP` (default 5 replies per chat per day, greetings
  included) and `GLOBAL_HOURLY_CAP` (default 20).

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
  -e MATRIX_HOMESERVER=http://192.168.100.236:25002 \
  -v /DATA/AppData/matrix-whatsapp/bot:/app wa-claude-bot
sudo docker logs -f wa-claude-bot
```

The `/dev/null` mount hides `bot/.env` inside the container; the settings reach
the bot through `--env-file`.

With `DRY_RUN=1` the bot prints draft replies to the log and sends nothing (it
still joins new WhatsApp rooms). Send a few messages from a number that is not
in your contacts list, at least 3 minutes apart: the log shows turn 1, 2 and 3.
Dry runs do not advance the live conversation. When the drafts look right, set `DRY_RUN=0`,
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

For each stranger (anyone not in `known_contacts.json`):

1. First message: "Claude Duet AI here—why are you messaging my owner? Is there
   something you need?"
2. Their next message: "Do you want my owner to talk to you, or me?"
3. After that: a short reply written by Claude.

Several messages within one check count once. A stranger moves to the next step
only when a reply was actually sent. Progress is kept in `bot/state.json`.

- Checks every 100-140 seconds. The first run only records the position, and
  messages older than 15 minutes are never answered.
- Answers only 1:1 WhatsApp chats: no groups, newsletters or status updates.
- Stays silent in a chat where you wrote something in the last 24 hours.
- Runs Claude without tools, MCP servers, settings or project files.
- State is in `bot/state.json`. Delete it only while the bot is stopped.

## Troubleshooting

```bash
sudo docker compose logs -f continuwuity mautrix-whatsapp
```

- `known_contacts.json unusable`: fix the JSON or the number format.
- `claude exited with status`: check the token, API key or `CLAUDE_MODEL`.

Back up `.env`, `continuwuity/`, `mautrix-whatsapp/` and `bot/` with the stack
stopped. The archive contains secrets, so it is readable by root only:

```bash
sudo docker compose stop
sudo sh -c 'umask 077; tar czf /DATA/matrix-whatsapp-backup.tar.gz .env continuwuity mautrix-whatsapp bot'
sudo docker compose start
```
