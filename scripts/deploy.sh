#!/bin/sh
# Deploys the home server to the `deploy` branch, which CI moves to each main commit once it passes
# (.github/workflows/ci.yml): backs up the database, fast-forwards, and rebuilds the container. Cron runs
# it on the server (docs/home-server.md); while nothing new has passed it does nothing and prints nothing.
# Needs git, flock and Docker on the server.

set -eu
cd "$(dirname "$0")/.."

# One run at a time, so a slow build can't overlap the next cron run.
exec 9>.deploy.lock
flock -n 9 || exit 0

log() { echo "$(date '+%F %T') $*"; }

# Everything in a function, so the merge below can rewrite this file without upsetting the shell reading it.
main() {
  git fetch --quiet origin deploy
  target=$(git rev-parse origin/deploy)
  # What's running, written only once a build succeeds, so a failed build is tried again next time.
  [ "$(cat .deployed 2>/dev/null)" = "$target" ] && exit 0

  # Fast-forward only: a change made by hand on the server stops the deploy instead of being merged.
  running=$(git rev-parse --short "$(cat .deployed 2>/dev/null || git rev-parse HEAD)")
  git merge --ff-only --quiet origin/deploy

  # A copy of the database before the new code first opens it, keeping the 10 newest. One per deploy: a
  # failed build retried every half hour mustn't push the older backups out.
  backup="backups/cadent-$running-before-$(git rev-parse --short "$target").db"
  if [ -n "$(docker compose ps -q cadent)" ] && [ ! -e "$backup" ]; then
    mkdir -p backups
    # Sign-ins and health data: only this user may read them.
    chmod 700 backups
    docker compose cp cadent:/app/data/cadent.db "$backup"
    ls -t backups/cadent-*.db | tail -n +11 | xargs -r rm --
  fi

  docker compose up -d --build
  echo "$target" > .deployed
  log "deployed $(git rev-parse --short "$target")"
}

main
