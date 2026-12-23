# Matrix + WhatsApp bridge + auto-responder on ZimaOS

Continuwuity (Matrix homeserver with its built-in database) and mautrix-whatsapp
(SQLite), plus a triage bot that checks WhatsApp about every 2 minutes: it greets
people once, alerts you about meeting requests and messages for you, and sends
your approved answers.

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
not remove it. A message that raises an alert is
also sent to Anthropic, so Claude can write its "why" line.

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
BOT_TZ=Asia/Qatar
ADMIN_ROOM_ID=!GQCdai6kaaMAkrGN0VKC8BOK9b1_ZkFWWbmdG5w4awU
DRY_RUN=1
```

- `claude setup-token` needs a Claude subscription. Run it on any computer with
  Claude Code. Alternatively set `ANTHROPIC_API_KEY=...`.
- The bot does not use an existing `claude` login on purpose: that login puts
  your account email into the prompt, where a stranger could ask for it.
- Set `CLAUDE_MODEL` to the cheapest model your account offers. If it is empty,
  the CLI default is used, which can be expensive (the bot logs a warning).
- `ADMIN_ROOM_ID` is where alerts go and where your commands are read. It must
  be a private, unencrypted room that `jassem` is in (in Element: room settings >
  Advanced > Internal room ID). Change it if you recreate the server.
- Optional: `ROOM_DAILY_CAP` (default 5 greetings per chat per day),
  `GLOBAL_HOURLY_CAP` (default 20), `ALERT_ROOM_DAILY_CAP` (default 5) and
  `ALERT_HOURLY_CAP` (default 20).

`sudo nano bot/known_contacts.json` lists people you know. Two kinds of entry:

```json
[
  {"name": "Sara", "id": "+974 5555 1234"},
  "+49 151 23456789",
  "lid-123456789012345"
]
```

- With a name: greeted by name, at most once a day.
- A plain string: never gets an automatic reply.

An id is a phone number with country code (no leading single 0), a `lid-...` id
or a full `@whatsapp_...` Matrix ID. **Everyone not listed is a stranger.** A
`lid-...` entry only matches chats that the bridge identifies by that LID. A
chat known only by a `lid-...` id that is not listed gets no greeting, because it
could be one of your contacts; you still get its alerts.

`bot/RULES.md` and `CLAUDE.md` are the instructions Claude gets when it
summarises a request. The behaviour below is built into the bot; editing those
two files does not change it. Restart the bot after editing them.

## 6. Run the bot

### In a container (recommended, restarts after reboot)

```bash
sudo docker build -t wa-claude-bot bot
sudo docker run -d --name wa-claude-bot --restart unless-stopped \
  --network matrix-net --env-file bot/.env \
  -v /dev/null:/app/.env:ro \
  -e MATRIX_HOMESERVER=http://192.168.100.236:25002 \
  -v /DATA/AppData/matrix-whatsapp/bot:/app \
  -v /DATA/AppData/matrix-whatsapp/CLAUDE.md:/CLAUDE.md:ro wa-claude-bot
sudo docker logs -f wa-claude-bot
```

The `/dev/null` mount hides `bot/.env` inside the container; the settings reach
the bot through `--env-file`.

With `DRY_RUN=1` the bot prints the greetings and alerts it would send and sends
nothing, to contacts or to the admin room (it still joins new WhatsApp rooms).
Test from a number that is not in your contacts list. Dry runs keep their own
`dry_*.json` files, so they do not use up the live greeting; mute words are
honoured in both. Approval commands only work on live alerts. When the drafts
look right, set `DRY_RUN=0`, then **recreate** the container, because
`--env-file` is only read on creation:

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

**Greetings** (language of their message: Arabic script gives Arabic, otherwise
English), each ending with the footer that explains `AI stop` and `AI never`:

- A stranger gets one greeting, ever. It offers to pass a message on, and to
  switch language (`عربي` / `English`). Switching sends nothing; it changes the
  language of later messages.
- A named contact gets one greeting a day.
- Nothing is sent in a chat where you wrote something in the last 24 hours.

**Alerts** in the admin room, for anyone who writes to you one-to-one:

- `[TO CLAUDE DUET] MEET REQUEST <id>` when they ask to meet.
- `[TO CLAUDE DUET] RELAY FOR JASSEM <id>` when they ask to pass something on.

Detection is a fixed list of English and Arabic phrasings, so unusual wording can
be missed. A message that is both counts as a meeting request. Claude only writes
the "why" line, without tools; if that fails it says "not said".

**Your commands**, typed by you in the admin room (each id works once, for up to
7 days):

| Command | Effect |
|---|---|
| `yes <id>` | Sends a fixed acknowledgement with the footer. Refused if they muted the assistant. |
| `send <id>: <text>` | Sends your text exactly, without footer, even if they muted the assistant. |
| `skip <id>` | Closes the request. |

The bot never proposes or confirms a time or place.

**Their commands** (the whole message, no reply is sent): `AI stop` / `توقف`
(until midnight), `AI never` / `لا ترد أبداً` (permanent), `AI come back` /
`ارجع` (resume). Muted people can still raise alerts.

**Limits:** checks every 100-140 seconds; the first run only records the
position; messages older than 15 minutes get no greeting (alerts are still raised
for up to 24 hours, so an outage does not lose them). If a chat cannot be read
because of server errors, it is retried for about an hour and then skipped with
an error in the log; `AI stop` and `AI never` in it are still recorded. Only 1:1
chats, never groups, newsletters or status updates. If one of the state files
(`muted_*.json`, `replied_strangers.json`, `pending_approvals.json`) is damaged,
the bot sends nothing until you fix or delete it. Deleting a mute file forgets
those mutes.

## Troubleshooting

```bash
sudo docker compose logs -f continuwuity mautrix-whatsapp
```

- `known_contacts.json unusable`: fix the JSON or the number format.
- `state unusable`: the log names the damaged file.
- `claude exited with status`: check the token, API key or `CLAUDE_MODEL`.

Back up `.env`, `continuwuity/`, `mautrix-whatsapp/` and `bot/` with the stack
stopped. The archive contains secrets, so it is readable by root only:

```bash
sudo docker compose stop
sudo sh -c 'umask 077; tar czf /DATA/matrix-whatsapp-backup.tar.gz .env continuwuity mautrix-whatsapp bot CLAUDE.md'
sudo docker compose start
```
