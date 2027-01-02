# Running Cadent on the home server

One Docker container runs the app and the Garmin sync. Tailscale gives the phone private HTTPS;
nothing is exposed to the internet, unless you turn on the Claude connector (step 9), which opens
only its own paths.

1. **Install Docker and Tailscale** on the home PC ([Docker](https://docs.docker.com/engine/install/),
   [Tailscale](https://tailscale.com/download)), then `sudo tailscale up` and sign in.
   On Windows use Docker Desktop and run the commands below in WSL or PowerShell.

2. **Clone and configure:**

   ```bash
   git clone https://github.com/JoeyRudd/cadent.git && cd cadent
   cp .env.example .env   # set BETTER_AUTH_SECRET (openssl rand -base64 32) and BETTER_AUTH_URL
   ```

   `BETTER_AUTH_URL` is the address you open Cadent at (step 4's `https://<machine-name>.<tailnet>.ts.net`).
   Set `CADENT_SIGNUP=open` only if others should be able to create accounts; by default the first
   account is open and then sign-ups close.

   Leave `CADENT_DB` and `GARMINTOKENS` empty: they default to `/app/data/cadent.db` and
   `/app/data/garmin-tokens` on the `cadent-data` volume, so they survive rebuilds.

3. **Start it:**

   ```bash
   docker compose up -d --build
   ```

   The app is now on `http://localhost:3000` (this machine only) and restarts with the machine.

   **Upgrading from before accounts?** Back up first (step 7). The first start rebuilds the tables per
   user, and the first account you create adopts your existing runs, check-ins and Garmin connection.

4. **HTTPS on the tailnet:**

   ```bash
   sudo tailscale serve --bg 3000
   ```

   Open `https://<machine-name>.<tailnet>.ts.net` on the phone (`tailscale serve status` prints it).

5. **Create your account** at the address from step 4, then **connect Garmin** on the phone:
   Settings › Garmin, sign in, and enter Garmin's code if it asks. A first account made on an install
   that already had runs keeps the plan that came with the app; anyone else imports theirs in
   Settings › Training plan (a `cadent.plan/v1` JSON file: `data/plan.json` is an example).
   Only Garmin's token is saved, on the volume; the password isn't kept anywhere. Then tap Sync
   on Today for the first pull.

6. **Sync hourly from 6am to noon** with host cron (`crontab -e`; adjust the path). Later runs
   pick up the overnight data the watch uploads after 6am:

   ```cron
   0 6-12 * * * cd /home/joey/cadent && docker compose exec -T cadent uv run --no-dev --project sync python sync/cadent_sync.py >> sync.log 2>&1
   ```

   With no `--user` the script syncs everyone who has connected Garmin. Cron fires by the host's clock, so set the 6am-to-noon window for the zone you want it in; each person's "today" comes from their own time zone in Settings. On Windows, use Task Scheduler
   with the same `docker compose exec -T ...` command: start at 6am, repeat hourly for 7 hours.

7. **Back up every night**, outside the sync window, with cron or launchd. A good job:

   - Takes the snapshot with SQLite's own backup (`backup` in `node:sqlite`, already in the container),
     because copying the file during a write can give a broken copy. Then runs `PRAGMA integrity_check` on it.
   - Includes the `garmin-tokens` folder, so a restore doesn't need everyone to reconnect Garmin.
   - Encrypts to a public key, so the server never holds the key that opens the backups:

     ```bash
     # Once, on another computer. Copy only backup-cert.pem to the server, and keep a second copy of backup-key.pem.
     openssl req -x509 -newkey rsa:3072 -nodes -days 36500 -subj "/CN=cadent-backup" -keyout backup-key.pem -out backup-cert.pem
     # In the job, with the snapshot and tokens in a tar archive:
     openssl cms -encrypt -binary -aes256 -outform DER -out backup.tar.cms backup-cert.pem < backup.tar
     ```

   - Keeps the files readable only by you, deletes old ones (30 nights is plenty), and tells you when it
     fails or the disk is nearly full. A full disk stops the app and the syncs.

   Without the private key a backup can't be opened. A backup on the same machine doesn't survive losing
   that machine, so keep a copy elsewhere too.

   **Test a restore** into an empty folder, never over the live data:

   ```bash
   mkdir restore-test && openssl cms -decrypt -binary -inform DER -in backup.tar.cms -inkey backup-key.pem | tar -xf - -C restore-test
   sqlite3 restore-test/cadent.db 'PRAGMA integrity_check'
   ```

   For a one-off copy by hand (not while a sync may be running):

   ```bash
   docker compose cp cadent:/app/data/cadent.db ./cadent-$(date +%F).db
   ```

8. **Update** to the latest code by hand:

   ```bash
   git pull && docker compose up -d --build
   ```

   Or let the server **deploy itself**: CI moves the `deploy` branch to each `main` commit once its
   checks pass, and `scripts/deploy.sh` follows it. It fast-forwards, backs up the database to
   `backups/` (keeping the 10 newest) and rebuilds; it needs `git` and `flock` on the host. Once CI has
   run on `main` (that creates the branch), add it to cron at :15 and :45, clear of the syncs on the hour:

   ```cron
   15,45 * * * * cd /home/joey/cadent && scripts/deploy.sh >> deploy.log 2>&1
   ```

   `deploy.log` gets a line for each deploy. A build that fails is tried again on the next run. A change
   made by hand to a tracked file in the server's checkout stops the deploy rather than being merged:
   `git status` shows it. With cron set up, leave `git pull` to the script: a pull by hand gets ahead
   of what CI has passed.

9. **Connect Claude (optional).** Claude reads your plan, runs and sleep, and can move runs or change
   their distance, using your own Claude plan. Claude.ai calls Cadent from Anthropic's servers, so the
   connector's paths go on the internet through [Tailscale Funnel](https://tailscale.com/kb/1223/funnel)
   on port 8443. The rest of the app stays tailnet-only on 443, and you approve Claude on the tailnet.

   Turn on Funnel for the tailnet in the Tailscale admin console (it asks the first time), then:

   ```bash
   sudo tailscale funnel --bg --https=8443 --set-path=/mcp http://127.0.0.1:3000/mcp
   sudo tailscale funnel --bg --https=8443 --set-path=/oauth http://127.0.0.1:3000/oauth
   sudo tailscale funnel --bg --https=8443 --set-path=/.well-known/oauth-protected-resource http://127.0.0.1:3000/.well-known/oauth-protected-resource
   sudo tailscale funnel --bg --https=8443 --set-path=/.well-known/oauth-authorization-server http://127.0.0.1:3000/.well-known/oauth-authorization-server
   ```

   In `.env`, set `CADENT_URL=https://<machine-name>.<tailnet>.ts.net` and
   `CADENT_PUBLIC_URL=https://<machine-name>.<tailnet>.ts.net:8443`, then `docker compose up -d`.
   Check from a phone off Wi-Fi with Tailscale off: the first should print JSON and the second should not load.

   ```bash
   curl https://<machine-name>.<tailnet>.ts.net:8443/.well-known/oauth-protected-resource
   curl https://<machine-name>.<tailnet>.ts.net:8443/
   ```

   In Claude (claude.ai › Settings › Connectors › Add custom connector), add
   `https://<machine-name>.<tailnet>.ts.net:8443/mcp`. Claude opens Cadent's Connect page: sign in and allow it
   from a device on the tailnet. Claude then reads and edits only your data. Settings › Claude in Cadent shows the connection and disconnects it.
   To close the paths again: `sudo tailscale funnel --https=8443 off`.
