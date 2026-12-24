"""Pull recent Garmin activities (runs with their laps and samples, lifts and the rest), and overnight
wellness (HRV, sleep, resting HR, and how each ran through the night) into Cadent's SQLite database."""

import argparse
import json
import os
import re
import sqlite3
import sys
from collections.abc import Iterable
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

REPO_ROOT = Path(__file__).resolve().parent.parent

# Every row belongs to one user (user_id). The app (src/lib/scope.ts) rebuilds the old one-user tables
# into these shapes, and owns that migration; keep the five tables here in step with it.
SCHEMA = """
CREATE TABLE IF NOT EXISTS activities (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  date TEXT NOT NULL,
  type TEXT NOT NULL,
  distance_m INTEGER NOT NULL,
  duration_s INTEGER NOT NULL,
  avg_hr INTEGER,
  PRIMARY KEY (user_id, id)
)
"""

UPSERT = """
INSERT INTO activities (user_id, id, date, type, distance_m, duration_s, avg_hr)
VALUES (:user_id, :id, :date, :type, :distance_m, :duration_s, :avg_hr)
ON CONFLICT(user_id, id) DO UPDATE SET
  date = excluded.date,
  type = excluded.type,
  distance_m = excluded.distance_m,
  duration_s = excluded.duration_s,
  avg_hr = excluded.avg_hr
"""

# One row per calendar day. Any column can be null: no watch overnight, or Garmin still building a baseline.
# A re-sync that comes back empty keeps what an earlier sync stored.
WELLNESS_SCHEMA = """
CREATE TABLE IF NOT EXISTS wellness (
  user_id TEXT NOT NULL,
  date TEXT NOT NULL,
  hrv_ms INTEGER,
  hrv_week_ms INTEGER,
  hrv_status TEXT,
  sleep_s INTEGER,
  rhr INTEGER,
  hrv_low_ms INTEGER,
  hrv_high_ms INTEGER,
  PRIMARY KEY (user_id, date)
)
"""

# Columns added since the table was first made: a table from before gets them on the next sync, or when
# the app opens it (ADDED in src/lib/scope.ts).
WELLNESS_ADDED = ("hrv_low_ms", "hrv_high_ms")

WELLNESS_UPSERT = """
INSERT INTO wellness (user_id, date, hrv_ms, hrv_week_ms, hrv_status, sleep_s, rhr, hrv_low_ms, hrv_high_ms)
VALUES (:user_id, :date, :hrv_ms, :hrv_week_ms, :hrv_status, :sleep_s, :rhr, :hrv_low_ms, :hrv_high_ms)
ON CONFLICT(user_id, date) DO UPDATE SET
  hrv_ms = COALESCE(excluded.hrv_ms, hrv_ms),
  hrv_week_ms = COALESCE(excluded.hrv_week_ms, hrv_week_ms),
  hrv_status = COALESCE(excluded.hrv_status, hrv_status),
  sleep_s = COALESCE(excluded.sleep_s, sleep_s),
  rhr = COALESCE(excluded.rhr, rhr),
  hrv_low_ms = COALESCE(excluded.hrv_low_ms, hrv_low_ms),
  hrv_high_ms = COALESCE(excluded.hrv_high_ms, hrv_high_ms)
"""

# One row per night: when sleep started and ended, and how it went in between, each a JSON array of arrays
# (see to_night_row). A re-sync that comes back without one an earlier sync
# stored leaves the night as it was, so its times and readings always belong together.
NIGHTS_SCHEMA = """
CREATE TABLE IF NOT EXISTS nights (
  user_id TEXT NOT NULL,
  date TEXT NOT NULL,
  start_s INTEGER NOT NULL,
  end_s INTEGER NOT NULL,
  stages TEXT NOT NULL,
  hr TEXT NOT NULL,
  hrv TEXT NOT NULL,
  PRIMARY KEY (user_id, date)
)
"""

NIGHTS_UPSERT = """
INSERT INTO nights (user_id, date, start_s, end_s, stages, hr, hrv)
VALUES (:user_id, :date, :start_s, :end_s, :stages, :hr, :hrv)
ON CONFLICT(user_id, date) DO UPDATE SET
  start_s = excluded.start_s,
  end_s = excluded.end_s,
  stages = excluded.stages,
  hr = excluded.hr,
  hrv = excluded.hrv
WHERE (excluded.stages != '[]' OR nights.stages = '[]')
  AND (excluded.hr != '[]' OR nights.hr = '[]')
  AND (excluded.hrv != '[]' OR nights.hrv = '[]')
"""

# Garmin's activityLevel for a stretch of sleep.
STAGES = {0: "deep", 1: "light", 2: "rem", 3: "awake"}

# One row per run: its Garmin laps, its samples and its route, each a JSON array of arrays (see to_details_row).
# Fetched once per run: the run detail screen only needs them as Garmin first recorded them. A null route is
# a run from before routes were kept: it's fetched once more, for the route alone.
DETAILS_SCHEMA = """
CREATE TABLE IF NOT EXISTS details (
  user_id TEXT NOT NULL,
  activity_id TEXT NOT NULL,
  laps TEXT NOT NULL,
  points TEXT NOT NULL,
  route TEXT,
  PRIMARY KEY (user_id, activity_id)
)
"""

DETAILS_UPSERT = """
INSERT INTO details (user_id, activity_id, laps, points, route)
VALUES (:user_id, :activity_id, :laps, :points, :route)
ON CONFLICT(user_id, activity_id) DO UPDATE SET route = excluded.route
"""

# Samples per run: enough for a phone-width chart; Garmin downsamples to this.
DETAIL_POINTS = 500

# Places along a run's route: enough to follow the streets zoomed in on a long run.
ROUTE_POINTS = 2000

# Readiness compares last night with the 7 nights before it, so older wellness is never read.
WELLNESS_DAYS = 7

# When the user's last sync finished: the app shows it beside the Sync button.
SYNCS_SCHEMA = """
CREATE TABLE IF NOT EXISTS syncs (
  user_id TEXT PRIMARY KEY,
  synced_at TEXT NOT NULL
)
"""

# How far back a sync reaches when there's a gap since the last stored activity, or nothing stored yet:
# enough for a training block. Listing costs a request per 20 activities; it's the details that cost more.
BACKFILL_DAYS = 120

# Runs to fetch laps and samples for in one sync (two requests each), newest first, so a backfill stays
# within the app's time limit. Later syncs fetch the rest.
DETAILS_PER_SYNC = 15


def round_or_none(value: float | None) -> int | None:
    return round(value) if value is not None else None


def is_run(activity: dict) -> bool:
    # Every Garmin running type ends in "running": running, trail_running, track_running, ...
    return "running" in activity.get("activityType", {}).get("typeKey", "")


def to_row(activity: dict) -> dict:
    duration = activity.get("movingDuration") or activity["duration"]
    return {
        "id": str(activity["activityId"]),
        "date": activity["startTimeLocal"][:10],
        "type": activity["activityType"]["typeKey"],
        "distance_m": round(activity.get("distance") or 0),
        "duration_s": round(duration),
        "avg_hr": round_or_none(activity.get("averageHR")),
    }


def to_details_row(activity_id: str, splits: dict | None, details: dict | None) -> dict:
    """Laps as [distance_m, duration_s, avg_hr, max_hr, elev_gain_m, cadence_spm] and samples as
    [elapsed_s, distance_m, hr, speed_m_s, elevation_m]. Any value but the first two can be null.
    The route as [longitude, latitude], empty for a run without GPS."""
    from garminconnect.activity_details import parse_activity_detail_metrics

    laps = [
        [
            round(lap.get("distance") or 0),
            round(lap.get("movingDuration") or lap.get("duration") or 0),
            round_or_none(lap.get("averageHR")),
            round_or_none(lap.get("maxHR")),
            round_or_none(lap.get("elevationGain")),
            round_or_none(lap.get("averageRunCadence")),
        ]
        for lap in (splits or {}).get("lapDTOs") or []
    ]
    samples = parse_activity_detail_metrics(details or {})
    points = [
        [
            round(sample["sumDuration"]),
            round(sample["sumDistance"]),
            round_or_none(sample.get("directHeartRate")),
            round(sample["directSpeed"], 2) if sample.get("directSpeed") is not None else None,
            round(sample["directElevation"], 1)
            if sample.get("directElevation") is not None
            else None,
        ]
        for sample in samples
        # A sample before the GPS locks has no distance yet; it can't sit on a distance axis.
        if sample.get("sumDuration") is not None and sample.get("sumDistance") is not None
    ]
    line = ((details or {}).get("geoPolylineDTO") or {}).get("polyline") or []
    route = to_route((place.get("lon"), place.get("lat")) for place in line) or to_route(
        (sample.get("directLongitude"), sample.get("directLatitude")) for sample in samples
    )
    return {
        "activity_id": activity_id,
        "laps": json.dumps(laps),
        "points": json.dumps(points),
        "route": json.dumps(route),
    }


def to_route(places: Iterable[tuple[float | None, float | None]]) -> list[list[float]]:
    """Places to about a metre, without those from before the GPS locked (missing, or 0, 0)."""
    return [[round(lon, 5), round(lat, 5)] for lon, lat in places if lon and lat]


def to_wellness_row(day: str, hrv: dict | None, sleep: dict | None, stats: dict | None) -> dict:
    summary = (hrv or {}).get("hrvSummary") or {}
    # Garmin's balanced range for the 7-night average: its verdict is BALANCED inside it.
    baseline = summary.get("baseline") or {}
    return {
        "date": day,
        "hrv_ms": round_or_none(summary.get("lastNightAvg")),
        "hrv_week_ms": round_or_none(summary.get("weeklyAvg")),
        "hrv_status": summary.get("status"),
        # Garmin reports 0 for a night the watch wasn't worn.
        "sleep_s": ((sleep or {}).get("dailySleepDTO") or {}).get("sleepTimeSeconds") or None,
        "rhr": (stats or {}).get("restingHeartRate"),
        "hrv_low_ms": round_or_none(baseline.get("balancedLow")),
        "hrv_high_ms": round_or_none(baseline.get("balancedUpper")),
    }


def epoch_s(stamp: float | str) -> int:
    """Garmin's GMT times come as epoch milliseconds or as "2026-10-29T03:12:00.0"."""
    if isinstance(stamp, str):
        return round(datetime.fromisoformat(stamp).replace(tzinfo=UTC).timestamp())
    return round(stamp / 1000)


def to_night_row(day: str, hrv: dict | None, sleep: dict | None) -> dict | None:
    """Stages as [start_s, end_s, stage], heart rate as [time_s, bpm] and HRV as [time_s, ms], between falling
    asleep and waking, all in epoch seconds. None for a night Garmin has no sleep for."""
    sleep = sleep or {}
    summary = sleep.get("dailySleepDTO") or {}
    if not summary.get("sleepStartTimestampGMT") or not summary.get("sleepEndTimestampGMT"):
        return None
    start = epoch_s(summary["sleepStartTimestampGMT"])
    end = epoch_s(summary["sleepEndTimestampGMT"])

    def samples(readings: list[dict] | None, time: str, value: str) -> list[list[int]]:
        # Garmin pads the night with an hour either side, and has no value where the watch lost contact.
        points = [[epoch_s(r[time]), round(r[value])] for r in readings or [] if r.get(value)]
        return sorted(p for p in points if start <= p[0] <= end)

    stages = [
        [
            max(start, epoch_s(s["startGMT"])),
            min(end, epoch_s(s["endGMT"])),
            STAGES[s["activityLevel"]],
        ]
        for s in sleep.get("sleepLevels") or []
        if s.get("activityLevel") in STAGES
    ]
    return {
        "date": day,
        "start_s": start,
        "end_s": end,
        "stages": json.dumps(sorted(s for s in stages if s[0] < s[1])),
        "hr": json.dumps(samples(sleep.get("sleepHeartRate"), "startGMT", "value")),
        "hrv": json.dumps(samples((hrv or {}).get("hrvReadings"), "readingTimeGMT", "hrvValue")),
    }


def check_scoped(conn: sqlite3.Connection) -> None:
    """Refuses to write into tables the app hasn't yet rebuilt per user: the app does that when it starts."""
    for table in ("activities", "wellness", "details"):
        columns = [row[1] for row in conn.execute(f"PRAGMA table_info({table})")]
        if columns and "user_id" not in columns:
            sys.exit(
                f"The {table} table predates accounts. Start Cadent once, then run the sync again."
            )


def save(conn: sqlite3.Connection, user_id: str, activities: list[dict]) -> int:
    """Every activity, not just runs: the app shows lifts done, and only ever reads runs where it means runs."""
    rows = [{**to_row(a), "user_id": user_id} for a in activities]
    with conn:
        conn.execute(SCHEMA)
        conn.executemany(UPSERT, rows)
    return len(rows)


def add_route(conn: sqlite3.Connection) -> None:
    """Gives a details table from before routes were kept its column."""
    if "route" not in {column[1] for column in conn.execute("PRAGMA table_info(details)")}:
        conn.execute("ALTER TABLE details ADD COLUMN route TEXT")


def missing_details(conn: sqlite3.Connection, user_id: str) -> list[str]:
    """Ids of the user's stored runs with no details row yet, or one from before routes were kept, newest
    first, at most DETAILS_PER_SYNC. From every stored run, not just this sync's, so the runs past one sync's
    cap are fetched by the next."""
    conn.execute(SCHEMA)
    conn.execute(DETAILS_SCHEMA)
    add_route(conn)
    rows = conn.execute(
        """SELECT a.id FROM activities a
           LEFT JOIN details d ON d.user_id = a.user_id AND d.activity_id = a.id
           WHERE a.user_id = ? AND a.type LIKE '%running%' AND d.route IS NULL
           ORDER BY a.date DESC, a.id DESC LIMIT ?""",
        (user_id, DETAILS_PER_SYNC),
    )
    return [row[0] for row in rows]


def days_to_sync(conn: sqlite3.Connection, user_id: str, days: int, today: date) -> int:
    """At least `days`, reaching back to the day of the user's latest stored activity so a gap (no sync for a
    while) fills in; BACKFILL_DAYS when nothing is stored yet, and never more."""
    conn.execute(SCHEMA)
    latest = conn.execute(
        "SELECT MAX(date) FROM activities WHERE user_id = ?", (user_id,)
    ).fetchone()[0]
    if latest is None:
        return BACKFILL_DAYS
    gap = (today - date.fromisoformat(latest)).days
    return min(max(days, gap), BACKFILL_DAYS)


def mark_synced(conn: sqlite3.Connection, user_id: str) -> None:
    with conn:
        conn.execute(SYNCS_SCHEMA)
        conn.execute(
            "INSERT INTO syncs (user_id, synced_at) VALUES (?, ?)"
            " ON CONFLICT(user_id) DO UPDATE SET synced_at = excluded.synced_at",
            (user_id, datetime.now(UTC).isoformat(timespec="seconds")),
        )


def save_details(conn: sqlite3.Connection, user_id: str, row: dict) -> None:
    with conn:
        conn.execute(DETAILS_SCHEMA)
        add_route(conn)
        conn.execute(DETAILS_UPSERT, {**row, "user_id": user_id})


def save_wellness(conn: sqlite3.Connection, user_id: str, rows: list[dict]) -> int:
    with conn:
        conn.execute(WELLNESS_SCHEMA)
        have = {column[1] for column in conn.execute("PRAGMA table_info(wellness)")}
        for name in WELLNESS_ADDED:
            if name not in have:
                conn.execute(f"ALTER TABLE wellness ADD COLUMN {name} INTEGER")
        conn.executemany(WELLNESS_UPSERT, [{**row, "user_id": user_id} for row in rows])
    return len(rows)


def save_nights(conn: sqlite3.Connection, user_id: str, rows: list[dict]) -> None:
    with conn:
        conn.execute(NIGHTS_SCHEMA)
        conn.executemany(NIGHTS_UPSERT, [{**row, "user_id": user_id} for row in rows])


# Exit code for "no usable Garmin token": the app tells the user to connect Garmin in Settings.
NOT_CONNECTED = 3

# Saved beside Garmin's token on connect, with the account's name for Settings.
ACCOUNT_FILE = "account.json"


def tokens_root() -> Path:
    return Path(os.environ.get("GARMINTOKENS") or "~/.garminconnect").expanduser()


def tokens_dir(user_id: str) -> Path:
    """One folder per user. The id becomes part of a path, so only Better Auth's id characters are allowed
    (the same pattern, and the same GARMINTOKENS default, as tokensRoot and userTokensDir in src/lib/scope.ts)."""
    if not re.fullmatch(r"[\w-]+", user_id):
        sys.exit("Not a user id.")
    return tokens_root() / user_id


def connected_users() -> list[str]:
    """The users with a saved Garmin account: who a sync with no --user (host cron) covers."""
    root = tokens_root()
    if not root.is_dir():
        return []
    return sorted(
        folder.name
        for folder in root.iterdir()
        if folder.is_dir() and (folder / ACCOUNT_FILE).exists()
    )


def login(user_id: str):
    """Signs in with the saved token only. The password is never stored, so there's nothing to fall back to."""
    from garminconnect import Garmin

    garmin = Garmin()
    garmin.login(str(tokens_dir(user_id)))
    return garmin


def connect(user_id: str) -> None:
    """Logs in once with the email and password the app writes to stdin, then saves only Garmin's token.

    Talks to the app line by line on stdout: "mfa" asks for the code (read from the next stdin line),
    then "connected", "bad-login" or "too-many"; any other failure is a non-zero exit with no line.
    The password never touches argv, the environment, disk or a log.
    """
    from garminconnect import Garmin
    from garminconnect.exceptions import (
        GarminConnectAuthenticationError,
        GarminConnectTooManyRequestsError,
    )

    def ask_mfa() -> str:
        print("mfa", flush=True)
        return sys.stdin.readline().strip()

    tokens = tokens_dir(user_id)
    try:
        login_details = json.loads(sys.stdin.readline())
        garmin = Garmin(login_details["email"], login_details["password"], prompt_mfa=ask_mfa)
        # No token store here: a fresh login, not a reload of whatever token is already saved.
        garmin.login()
        garmin.client.dump(str(tokens))
        # Written last: the app reads this file as "connected".
        (tokens / ACCOUNT_FILE).write_text(json.dumps({"name": garmin.get_full_name()}))
    except GarminConnectAuthenticationError:
        print("bad-login", flush=True)
        sys.exit(1)
    except GarminConnectTooManyRequestsError:
        print("too-many", flush=True)
        sys.exit(1)
    print("connected", flush=True)


def disconnect(user_id: str) -> None:
    """Deletes the user's saved token and account. Garmin's library names its own token file."""
    from garminconnect.client.tokens import token_file_path

    tokens = tokens_dir(user_id)
    # Token first: if that fails, Settings still shows the account as connected, which it is.
    token_file_path(str(tokens)).unlink(missing_ok=True)
    (tokens / ACCOUNT_FILE).unlink(missing_ok=True)


def today_for(conn: sqlite3.Connection, user_id: str) -> date:
    """Today's date in the user's own time zone (their account's setting, which the app also reads)."""
    try:
        row = conn.execute('SELECT timeZone FROM "user" WHERE id = ?', (user_id,)).fetchone()
        return datetime.now(ZoneInfo(row[0])).date()
    except (sqlite3.OperationalError, TypeError, ValueError, ZoneInfoNotFoundError):
        # No accounts table yet, no such user, or an unknown zone: the date where this runs.
        return date.today()


def fetch(garmin, days: int, today: date) -> list[dict]:
    start = today - timedelta(days=days)
    return garmin.get_activities_by_date(start.isoformat(), today.isoformat())


def fetch_details(garmin, activity_id: str) -> dict:
    return to_details_row(
        activity_id,
        garmin.get_activity_splits(activity_id),
        garmin.get_activity_details(activity_id, maxchart=DETAIL_POINTS, maxpoly=ROUTE_POINTS),
    )


def fetch_wellness(garmin, days: int, today: date) -> tuple[list[dict], list[dict]]:
    """The wellness rows, and a nights row for each of those nights Garmin has sleep for."""
    # Garmin dates overnight data by the morning you wake up, so "today" holds last night.
    rows = []
    nights = []
    for n in range(days + 1):
        day = (today - timedelta(days=n)).isoformat()
        hrv, sleep = garmin.get_hrv_data(day), garmin.get_sleep_data(day)
        rows.append(to_wellness_row(day, hrv, sleep, garmin.get_stats(day)))
        # Extra detail: a reply it can't read mustn't cost the night's totals.
        try:
            night = to_night_row(day, hrv, sleep)
        except (AttributeError, KeyError, TypeError, ValueError) as error:
            print(f"Couldn't read the night of {day}: {error!r}", file=sys.stderr)
            continue
        if night:
            nights.append(night)
    return rows, nights


def sync_user(
    conn: sqlite3.Connection, user_id: str, days: int, wellness_days: int
) -> tuple[int, int]:
    """Syncs one user's activities, run details and wellness; returns how many activities and nights were saved."""
    account = tokens_dir(user_id) / ACCOUNT_FILE
    garmin = login(user_id)
    # Settings reads this file as "connected": keep it in step with whether the token works,
    # including a token saved before Settings could connect.
    if not account.exists():
        account.write_text(json.dumps({"name": garmin.get_full_name()}))
    # Runs first, so a failing wellness or details call never costs the runs.
    today = today_for(conn, user_id)
    activities = fetch(garmin, days_to_sync(conn, user_id, days, today), today)
    count = save(conn, user_id, activities)
    wellness, night_rows = fetch_wellness(garmin, wellness_days, today)
    nights = save_wellness(conn, user_id, wellness)
    save_nights(conn, user_id, night_rows)
    from garminconnect.exceptions import (
        GarminConnectAuthenticationError,
        GarminConnectNotFoundError,
    )

    # One run at a time, so each run's details are kept even if a later one fails. A run Garmin keeps failing
    # on is skipped, not fatal: missing_details offers it again, and it mustn't stop every sync after it.
    for activity_id in missing_details(conn, user_id):
        try:
            save_details(conn, user_id, fetch_details(garmin, activity_id))
        except GarminConnectAuthenticationError:
            raise
        except GarminConnectNotFoundError:
            # Deleted on Garmin since its laps were stored: there's no route to come, so it isn't asked for
            # again, where it would keep older runs from their turn.
            print(f"Run {activity_id} is no longer on Garmin", file=sys.stderr)
            with conn:
                conn.execute(
                    "UPDATE details SET route = '[]' WHERE user_id = ? AND activity_id = ?",
                    (user_id, activity_id),
                )
        except Exception as error:  # noqa: BLE001 - any Garmin or parsing error for one run
            print(f"Couldn't fetch details for run {activity_id}: {error}", file=sys.stderr)
    mark_synced(conn, user_id)
    return count, nights


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--days",
        type=int,
        default=14,
        help="how many days back to sync at least; a gap since the last stored activity is filled too",
    )
    parser.add_argument(
        "--wellness-days",
        type=int,
        default=WELLNESS_DAYS,
        help="how many nights back to sync wellness (the app's Sync button only needs the latest)",
    )
    parser.add_argument(
        "--user",
        help="the Cadent user to act for; a sync without it covers every user with Garmin connected (host cron)",
    )
    parser.add_argument(
        "--connect",
        action="store_true",
        help="log in and save Garmin's token (used by the app's Settings; reads the login from stdin)",
    )
    parser.add_argument(
        "--disconnect",
        action="store_true",
        help="delete the saved token (used by the app's Settings)",
    )
    args = parser.parse_args()
    if (args.connect or args.disconnect) and not args.user:
        parser.error("--connect and --disconnect need --user")
    if args.connect:
        connect(args.user)
        return
    if args.disconnect:
        disconnect(args.user)
        return

    db_path = Path(os.environ.get("CADENT_DB") or REPO_ROOT / "data" / "cadent.db")
    db_path.parent.mkdir(parents=True, exist_ok=True)
    from garminconnect.exceptions import GarminConnectAuthenticationError

    users = [args.user] if args.user else connected_users()
    conn = sqlite3.connect(db_path)
    failed = False
    try:
        check_scoped(conn)
        for user_id in users:
            try:
                count, nights = sync_user(conn, user_id, args.days, args.wellness_days)
            except GarminConnectAuthenticationError as error:
                (tokens_dir(user_id) / ACCOUNT_FILE).unlink(missing_ok=True)
                print(
                    f"Garmin isn't connected for {user_id} (connect it in Settings): {error}",
                    file=sys.stderr,
                )
                # Asked for one user: the app shows the message. A cron run carries on with the rest.
                if args.user:
                    sys.exit(NOT_CONNECTED)
                continue
            except Exception as error:
                # Garmin timing out, a bad reply: one user's trouble mustn't stop the rest of a cron run.
                if args.user:
                    raise
                failed = True
                print(f"Sync failed for {user_id}: {error}", file=sys.stderr)
                continue
            print(
                f"Synced {count} activities and {nights} days of wellness"
                f" for {user_id} to {db_path}"
            )
    finally:
        conn.close()
    if args.user is None and not users:
        print("No one has connected Garmin yet.")
    if failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
