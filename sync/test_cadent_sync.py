import io
import json
import sqlite3
from datetime import date, timedelta
from pathlib import Path

import pytest

from cadent_sync import (
    BACKFILL_DAYS,
    DETAILS_PER_SYNC,
    NOT_CONNECTED,
    days_to_sync,
    fetch_wellness,
    is_run,
    main,
    mark_synced,
    missing_details,
    save,
    save_details,
    save_nights,
    save_wellness,
    sync_user,
    to_details_row,
    to_night_row,
    to_row,
    to_wellness_row,
    today_for,
    tokens_dir,
)


def activity(**overrides) -> dict:
    a = {
        "activityId": 21234567890,
        "startTimeLocal": "2026-10-25 07:12:03",
        "activityType": {"typeKey": "running"},
        "distance": 8046.72,
        "duration": 2701.6,
        "movingDuration": 2655.4,
        "averageHR": 148.0,
    }
    a.update(overrides)
    return a


def test_to_row_maps_garmin_fields():
    assert to_row(activity()) == {
        "id": "21234567890",
        "date": "2026-10-25",
        "type": "running",
        "distance_m": 8047,
        "duration_s": 2655,
        "avg_hr": 148,
    }


def test_to_row_falls_back_to_elapsed_duration_and_allows_missing_hr():
    row = to_row(activity(movingDuration=None, averageHR=None))
    assert row["duration_s"] == 2702
    assert row["avg_hr"] is None


def test_is_run_keeps_every_running_type():
    for key in ("running", "treadmill_running", "trail_running", "track_running"):
        assert is_run(activity(activityType={"typeKey": key}))
    for key in ("cycling", "walking", "strength_training"):
        assert not is_run(activity(activityType={"typeKey": key}))


def test_save_is_idempotent_and_keeps_every_activity_type():
    conn = sqlite3.connect(":memory:")
    activities = [
        activity(),
        activity(activityId=2, activityType={"typeKey": "trail_running"}),
        activity(activityId=3, activityType={"typeKey": "strength_training"}, distance=None),
    ]
    assert save(conn, "u1", activities) == 3
    assert save(conn, "u1", activities) == 3
    assert conn.execute("SELECT id, type, distance_m FROM activities ORDER BY id").fetchall() == [
        ("2", "trail_running", 8047),
        ("21234567890", "running", 8047),
        ("3", "strength_training", 0),
    ]


def test_days_to_sync_fills_the_gap_since_the_latest_activity():
    conn = sqlite3.connect(":memory:")
    today = date(2026, 12, 7)
    assert days_to_sync(conn, "u1", 1, today) == BACKFILL_DAYS
    save(conn, "u1", [activity(startTimeLocal="2026-11-02 07:00:00")])
    assert days_to_sync(conn, "u1", 1, today) == 35
    assert days_to_sync(conn, "u1", 60, today) == 60
    save(conn, "u1", [activity(activityId=2, startTimeLocal="2026-12-06 07:00:00")])
    assert days_to_sync(conn, "u1", 1, today) == 1
    # Another user's runs don't count.
    assert days_to_sync(conn, "u2", 1, today) == BACKFILL_DAYS
    # A gap longer than the backfill is capped.
    assert days_to_sync(conn, "u3", 1, today) == BACKFILL_DAYS
    save(conn, "u3", [activity(startTimeLocal="2025-01-01 07:00:00")])
    assert days_to_sync(conn, "u3", 1, today) == BACKFILL_DAYS


def test_mark_synced_keeps_one_time_per_user():
    conn = sqlite3.connect(":memory:")
    mark_synced(conn, "u1")
    mark_synced(conn, "u1")
    rows = conn.execute("SELECT user_id, synced_at FROM syncs").fetchall()
    assert [r[0] for r in rows] == ["u1"]
    assert rows[0][1].endswith("+00:00")


def test_save_updates_an_edited_activity():
    conn = sqlite3.connect(":memory:")
    save(conn, "u1", [activity()])
    save(conn, "u1", [activity(distance=10000.4)])
    assert conn.execute("SELECT distance_m FROM activities").fetchall() == [(10000,)]


def test_save_keeps_each_users_rows_apart():
    conn = sqlite3.connect(":memory:")
    save(conn, "u1", [activity()])
    save(conn, "u2", [activity(distance=5000)])
    assert conn.execute(
        "SELECT user_id, distance_m FROM activities ORDER BY user_id"
    ).fetchall() == [
        ("u1", 8047),
        ("u2", 5000),
    ]


SPLITS = {
    "lapDTOs": [
        {
            "distance": 1000.4,
            "duration": 372.9,
            "movingDuration": 370.2,
            "averageHR": 147.6,
            "maxHR": 155.0,
            "elevationGain": 4.4,
            "averageRunCadence": 171.8,
        },
        {"distance": 512.0, "duration": 190.0},
    ]
}

DETAILS = {
    "metricDescriptors": [
        {"metricsIndex": 0, "key": "sumDuration"},
        {"metricsIndex": 1, "key": "sumDistance"},
        {"metricsIndex": 2, "key": "directHeartRate"},
        {"metricsIndex": 3, "key": "directSpeed"},
        {"metricsIndex": 4, "key": "directElevation"},
    ],
    "activityDetailMetrics": [
        {"metrics": [0.0, None, 98.0, 0.0, 80.0]},
        {"metrics": [5.2, 13.6, 121.0, 2.714, 80.04]},
        {"metrics": [10.0, 27.9, None, None, None]},
    ],
}


def test_to_details_row_keeps_laps_and_samples_with_a_distance():
    row = to_details_row("21234567890", SPLITS, DETAILS)
    assert row["activity_id"] == "21234567890"
    assert json.loads(row["laps"]) == [
        [1000, 370, 148, 155, 4, 172],
        [512, 190, None, None, None, None],
    ]
    assert json.loads(row["points"]) == [[5, 14, 121, 2.71, 80.0], [10, 28, None, None, None]]


def test_to_details_row_allows_a_run_garmin_has_no_details_for():
    row = to_details_row("1", None, None)
    assert (row["laps"], row["points"], row["route"]) == ("[]", "[]", "[]")


def test_to_details_row_keeps_the_route_once_the_gps_has_locked():
    line = [
        {"lat": None, "lon": None},
        {"lat": 0.0, "lon": 0.0},
        {"lat": 51.5073219, "lon": -0.1657301},
    ]
    row = to_details_row("1", SPLITS, {**DETAILS, "geoPolylineDTO": {"polyline": line}})
    assert json.loads(row["route"]) == [[-0.16573, 51.50732]]


def test_to_details_row_takes_the_route_from_the_samples_without_a_line():
    details = {
        "metricDescriptors": [
            {"metricsIndex": 0, "key": "directLatitude"},
            {"metricsIndex": 1, "key": "directLongitude"},
        ],
        "activityDetailMetrics": [{"metrics": [None, None]}, {"metrics": [51.5073219, -0.1657301]}],
    }
    assert json.loads(to_details_row("1", None, details)["route"]) == [[-0.16573, 51.50732]]


def test_a_run_from_before_routes_is_fetched_once_more_for_its_route_alone():
    conn = sqlite3.connect(":memory:")
    conn.execute(
        "CREATE TABLE details (user_id TEXT NOT NULL, activity_id TEXT NOT NULL, laps TEXT NOT NULL,"
        " points TEXT NOT NULL, PRIMARY KEY (user_id, activity_id))"
    )
    conn.execute("INSERT INTO details VALUES ('u1', '1', '[[1000, 370]]', '[[5, 14]]')")
    save(conn, "u1", [activity(activityId=1)])
    assert missing_details(conn, "u1") == ["1"]
    save_details(conn, "u1", {"activity_id": "1", "laps": "[]", "points": "[]", "route": "[]"})
    assert conn.execute("SELECT laps, points, route FROM details").fetchall() == [
        ("[[1000, 370]]", "[[5, 14]]", "[]")
    ]
    # A treadmill run's empty route counts as fetched.
    assert missing_details(conn, "u1") == []


def test_missing_details_skips_runs_already_fetched_and_non_runs():
    conn = sqlite3.connect(":memory:")
    first, second = activity(activityId=1), activity(activityId=2)
    ride = activity(activityId=3, activityType={"typeKey": "cycling"})
    save(conn, "u1", [first, second, ride])
    assert sorted(missing_details(conn, "u1")) == ["1", "2"]
    save_details(conn, "u1", to_details_row("1", SPLITS, DETAILS))
    assert missing_details(conn, "u1") == ["2"]
    # Another user hasn't fetched run 1 yet, whatever u1 has.
    save(conn, "u2", [first, second, ride])
    assert sorted(missing_details(conn, "u2")) == ["1", "2"]


def test_missing_details_takes_the_newest_runs_first_and_the_rest_next_time():
    conn = sqlite3.connect(":memory:")
    runs = [
        activity(activityId=n, startTimeLocal=f"2026-10-{n:02d} 07:00:00")
        for n in range(1, DETAILS_PER_SYNC + 6)
    ]
    save(conn, "u1", runs)
    missing = missing_details(conn, "u1")
    assert len(missing) == DETAILS_PER_SYNC
    assert missing[0] == str(DETAILS_PER_SYNC + 5)
    for activity_id in missing:
        save_details(conn, "u1", to_details_row(activity_id, None, None))
    # A later sync, which may list none of these runs, fetches the older ones.
    assert sorted(missing_details(conn, "u1"), key=int) == ["1", "2", "3", "4", "5"]


def test_to_wellness_row_maps_garmin_fields():
    hrv = {
        "hrvSummary": {
            "lastNightAvg": 57.6,
            "weeklyAvg": 55.2,
            "status": "BALANCED",
            "baseline": {"lowUpper": 45, "balancedLow": 49.6, "balancedUpper": 63.2},
        }
    }
    sleep = {"dailySleepDTO": {"sleepTimeSeconds": 26400}}
    stats = {"restingHeartRate": 52}
    assert to_wellness_row("2026-10-29", hrv, sleep, stats) == {
        "date": "2026-10-29",
        "hrv_ms": 58,
        "hrv_week_ms": 55,
        "hrv_status": "BALANCED",
        "sleep_s": 26400,
        "rhr": 52,
        "hrv_low_ms": 50,
        "hrv_high_ms": 63,
    }


def test_to_wellness_row_allows_a_night_without_data():
    no_sleep = {"dailySleepDTO": {"sleepTimeSeconds": 0}}
    assert to_wellness_row("2026-10-29", None, no_sleep, {}) == {
        "date": "2026-10-29",
        "hrv_ms": None,
        "hrv_week_ms": None,
        "hrv_status": None,
        "sleep_s": None,
        "rhr": None,
        "hrv_low_ms": None,
        "hrv_high_ms": None,
    }


def test_save_wellness_upserts_by_date_and_keeps_values_a_resync_lacks():
    conn = sqlite3.connect(":memory:")
    sleep = {"dailySleepDTO": {"sleepTimeSeconds": 26400}}
    save_wellness(
        conn, "u1", [to_wellness_row("2026-10-29", None, sleep, {"restingHeartRate": 55})]
    )
    save_wellness(conn, "u1", [to_wellness_row("2026-10-29", None, {}, {"restingHeartRate": 52})])
    assert conn.execute("SELECT date, sleep_s, rhr FROM wellness").fetchall() == [
        ("2026-10-29", 26400, 52)
    ]


def test_save_wellness_adds_the_baseline_columns_to_an_older_table():
    conn = sqlite3.connect(":memory:")
    conn.execute(
        "CREATE TABLE wellness (user_id TEXT NOT NULL, date TEXT NOT NULL, hrv_ms INTEGER, hrv_week_ms INTEGER,"
        " hrv_status TEXT, sleep_s INTEGER, rhr INTEGER, PRIMARY KEY (user_id, date))"
    )
    hrv = {"hrvSummary": {"baseline": {"balancedLow": 50, "balancedUpper": 63}}}
    save_wellness(conn, "u1", [to_wellness_row("2026-10-29", hrv, {}, {})])
    assert conn.execute("SELECT hrv_low_ms, hrv_high_ms FROM wellness").fetchall() == [(50, 63)]


# 2026-10-29 03:00 to 11:00 GMT.
START = 1793242800
END = START + 8 * 3600


def a_night(**overrides) -> dict:
    return {
        "dailySleepDTO": {
            "sleepTimeSeconds": 26400,
            "sleepStartTimestampGMT": START * 1000,
            "sleepEndTimestampGMT": END * 1000,
        },
        "sleepLevels": [
            {
                "startGMT": "2026-10-29T03:00:00.0",
                "endGMT": "2026-10-29T03:30:00.0",
                "activityLevel": 1.0,
            },
            {
                "startGMT": "2026-10-29T03:30:00.0",
                "endGMT": "2026-10-29T04:15:00.0",
                "activityLevel": 0.0,
            },
        ],
        "sleepHeartRate": [
            {"startGMT": (START - 600) * 1000, "value": 70},
            {"startGMT": START * 1000, "value": 58},
            {"startGMT": (START + 120) * 1000, "value": None},
            {"startGMT": (START + 240) * 1000, "value": 55},
        ],
        **overrides,
    }


HRV_READINGS = {"hrvReadings": [{"readingTimeGMT": "2026-10-29T03:05:00.0", "hrvValue": 61}]}


def test_to_night_row_keeps_what_happened_between_falling_asleep_and_waking():
    row = to_night_row("2026-10-29", HRV_READINGS, a_night())
    assert (row["date"], row["start_s"], row["end_s"]) == ("2026-10-29", START, END)
    assert json.loads(row["stages"]) == [
        [START, START + 1800, "light"],
        [START + 1800, START + 4500, "deep"],
    ]
    assert json.loads(row["hr"]) == [[START, 58], [START + 240, 55]]
    assert json.loads(row["hrv"]) == [[START + 300, 61]]


def test_to_night_row_is_none_without_sleep():
    assert to_night_row("2026-10-29", None, None) is None
    assert (
        to_night_row("2026-10-29", HRV_READINGS, {"dailySleepDTO": {"sleepTimeSeconds": None}})
        is None
    )


def test_save_nights_keeps_samples_a_resync_lacks():
    conn = sqlite3.connect(":memory:")
    save_nights(conn, "u1", [to_night_row("2026-10-29", HRV_READINGS, a_night())])
    save_nights(conn, "u1", [to_night_row("2026-10-29", None, a_night(sleepHeartRate=[]))])
    hr, hrv = conn.execute("SELECT hr, hrv FROM nights").fetchone()
    assert json.loads(hr) == [[START, 58], [START + 240, 55]]
    assert json.loads(hrv) == [[START + 300, 61]]


def test_a_night_it_cannot_read_still_saves_the_totals(capsys):
    class FakeGarmin:
        def get_hrv_data(self, day):
            return None

        def get_sleep_data(self, day):
            return a_night(sleepLevels=[{"activityLevel": 1.0}])

        def get_stats(self, day):
            return {}

    rows, nights = fetch_wellness(FakeGarmin(), 0, date(2026, 10, 29))
    assert rows[0]["sleep_s"] == 26400
    assert nights == []
    assert "Couldn't read the night" in capsys.readouterr().err


def test_fetch_wellness_covers_today_and_the_days_before():
    class FakeGarmin:
        def get_hrv_data(self, day):
            return None

        def get_sleep_data(self, day):
            return {}

        def get_stats(self, day):
            return {"restingHeartRate": 50}

    today = date.today()
    rows, nights = fetch_wellness(FakeGarmin(), 7, today)
    assert nights == []
    assert [r["date"] for r in rows] == [(today - timedelta(days=n)).isoformat() for n in range(8)]


def test_sync_skips_a_run_whose_details_fail_and_still_marks_the_sync(monkeypatch, tmp_path):
    class FakeGarmin:
        def get_full_name(self):
            return "Test"

        def get_activities_by_date(self, start, end):
            return [
                activity(activityId=1, startTimeLocal=f"{end} 07:00:00"),
                activity(activityId=2, startTimeLocal=f"{start} 07:00:00"),
            ]

        def get_hrv_data(self, day):
            return None

        def get_sleep_data(self, day):
            return {}

        def get_stats(self, day):
            return {}

        def get_activity_splits(self, activity_id):
            if activity_id == "1":
                raise RuntimeError("Garmin 500")

        def get_activity_details(self, activity_id, maxchart, maxpoly):
            return None

    # Never the real token folder.
    monkeypatch.setattr("cadent_sync.tokens_dir", lambda user_id: tmp_path)
    monkeypatch.setattr("cadent_sync.login", lambda user_id: FakeGarmin())
    conn = sqlite3.connect(":memory:")
    assert sync_user(conn, "u1", 1, 0) == (2, 1)
    assert conn.execute("SELECT activity_id FROM details").fetchall() == [("2",)]
    assert conn.execute("SELECT COUNT(*) FROM syncs WHERE user_id = 'u1'").fetchone()[0] == 1
    # The failed run is offered again next time.
    assert missing_details(conn, "u1") == ["1"]


def test_sync_stops_asking_for_the_route_of_a_run_deleted_on_garmin(monkeypatch, tmp_path):
    from garminconnect.exceptions import GarminConnectNotFoundError

    class FakeGarmin:
        def get_full_name(self):
            return "Test"

        def get_activities_by_date(self, start, end):
            return []

        def get_activity_splits(self, activity_id):
            raise GarminConnectNotFoundError("API Error 404")

    monkeypatch.setattr("cadent_sync.tokens_dir", lambda user_id: tmp_path)
    monkeypatch.setattr("cadent_sync.login", lambda user_id: FakeGarmin())
    monkeypatch.setattr("cadent_sync.fetch_wellness", lambda *args: ([], []))
    conn = sqlite3.connect(":memory:")
    save(conn, "u1", [activity(activityId=1)])
    save_details(conn, "u1", {**to_details_row("1", SPLITS, DETAILS), "route": None})
    assert missing_details(conn, "u1") == ["1"]
    sync_user(conn, "u1", 1, 0)
    assert missing_details(conn, "u1") == []
    # What was stored before stays.
    assert len(json.loads(conn.execute("SELECT laps FROM details").fetchone()[0])) == 2


def test_today_follows_the_users_time_zone_and_falls_back_to_the_servers():
    conn = sqlite3.connect(":memory:")
    assert today_for(conn, "u1") == date.today()  # no accounts table at all
    conn.execute('CREATE TABLE "user" (id TEXT PRIMARY KEY, timeZone TEXT)')
    conn.executemany(
        'INSERT INTO "user" VALUES (?, ?)',
        [
            ("kiritimati", "Pacific/Kiritimati"),
            ("baker", "Etc/GMT+12"),
            ("bad", "Not/AZone"),
            ("none", None),
        ],
    )
    # UTC+14 and UTC-12 are never the same calendar day.
    assert today_for(conn, "kiritimati") - today_for(conn, "baker") == timedelta(days=1)
    for user in ("bad", "none", "missing"):
        assert today_for(conn, user) == date.today()


def run_main(monkeypatch, tmp_path, *args: str, stdin: str = "") -> int:
    monkeypatch.setenv("GARMINTOKENS", str(tmp_path / "tokens"))
    monkeypatch.setenv("CADENT_DB", str(tmp_path / "cadent.db"))
    monkeypatch.setattr("sys.argv", ["cadent_sync.py", *args])
    monkeypatch.setattr("sys.stdin", io.StringIO(stdin))
    try:
        main()
    except SystemExit as exit:
        return exit.code
    return 0


def test_sync_without_a_token_exits_not_connected(monkeypatch, tmp_path):
    assert run_main(monkeypatch, tmp_path, "--user", "u1") == NOT_CONNECTED


def test_sync_for_no_one_does_nothing(monkeypatch, tmp_path, capsys):
    assert run_main(monkeypatch, tmp_path) == 0
    assert "No one has connected Garmin" in capsys.readouterr().out


def test_sync_refuses_a_database_that_predates_accounts(monkeypatch, tmp_path):
    conn = sqlite3.connect(tmp_path / "cadent.db")
    conn.execute("CREATE TABLE activities (id TEXT PRIMARY KEY, date TEXT)")
    conn.commit()
    conn.close()
    assert "predates accounts" in str(run_main(monkeypatch, tmp_path, "--user", "u1"))


@pytest.mark.parametrize("user", ["../x", "a/b", "", "a b"])
def test_a_user_id_cannot_leave_the_tokens_folder(monkeypatch, tmp_path, user):
    monkeypatch.setenv("GARMINTOKENS", str(tmp_path / "tokens"))
    with pytest.raises(SystemExit):
        tokens_dir(user)


def connect_users(tmp_path, *users):
    for user in users:
        (tmp_path / "tokens" / user).mkdir(parents=True)
        (tmp_path / "tokens" / user / "account.json").write_text("{}")


def test_a_sync_with_no_user_covers_each_user_with_garmin_connected(monkeypatch, tmp_path):
    connect_users(tmp_path, "u1", "u2")
    (tmp_path / "tokens" / "stray").mkdir()  # a folder with no account isn't connected
    synced = []
    monkeypatch.setattr(
        "cadent_sync.sync_user", lambda conn, user, days, nights: synced.append(user) or (0, 0)
    )
    assert run_main(monkeypatch, tmp_path) == 0
    assert synced == ["u1", "u2"]


def test_one_users_failed_sync_does_not_stop_the_others_but_fails_the_run(monkeypatch, tmp_path):
    connect_users(tmp_path, "u1", "u2")
    synced = []

    def fake_sync(conn, user, days, nights):
        if user == "u1":
            raise TimeoutError("Garmin took too long")
        synced.append(user)
        return 0, 0

    monkeypatch.setattr("cadent_sync.sync_user", fake_sync)
    assert run_main(monkeypatch, tmp_path) == 1
    assert synced == ["u2"]
    # Not a rejected token, so u1 stays connected and is tried again next hour.
    assert (tmp_path / "tokens" / "u1" / "account.json").exists()


def test_a_failed_sync_for_one_named_user_is_not_swallowed(monkeypatch, tmp_path):
    def fake_sync(conn, user, days, nights):
        raise TimeoutError("Garmin took too long")

    monkeypatch.setattr("cadent_sync.sync_user", fake_sync)
    with pytest.raises(TimeoutError):
        run_main(monkeypatch, tmp_path, "--user", "u1")


def test_one_users_rejected_token_does_not_stop_the_others(monkeypatch, tmp_path):
    from garminconnect.exceptions import GarminConnectAuthenticationError

    connect_users(tmp_path, "u1", "u2")
    synced = []

    def fake_sync(conn, user, days, nights):
        if user == "u1":
            raise GarminConnectAuthenticationError("token rejected")
        synced.append(user)
        return 0, 0

    monkeypatch.setattr("cadent_sync.sync_user", fake_sync)
    assert run_main(monkeypatch, tmp_path) == 0
    assert synced == ["u2"]
    assert not (tmp_path / "tokens" / "u1" / "account.json").exists()
    assert (tmp_path / "tokens" / "u2" / "account.json").exists()


class FakeConnectGarmin:
    def __init__(self, email=None, password=None, prompt_mfa=None):
        self.password, self.prompt_mfa = password, prompt_mfa
        self.client = self

    def login(self, tokenstore=None):
        from garminconnect.exceptions import GarminConnectAuthenticationError

        if self.prompt_mfa() != "123456" or self.password != "right":
            raise GarminConnectAuthenticationError("401")

    def dump(self, path):
        Path(path).mkdir(parents=True)
        (Path(path) / "garmin_tokens.json").write_text("{}")

    def get_full_name(self):
        return "Joey Rudd"


@pytest.mark.parametrize(
    ("password", "code", "reply"),
    [("right", 0, "connected"), ("wrong", 1, "bad-login")],
)
def test_connect_saves_the_token_but_never_the_password(
    monkeypatch, tmp_path, capsys, password, code, reply
):
    monkeypatch.setattr("garminconnect.Garmin", FakeConnectGarmin)
    login = json.dumps({"email": "joey@example.com", "password": password}) + "\n123456\n"
    assert run_main(monkeypatch, tmp_path, "--connect", "--user", "u1", stdin=login) == code
    assert capsys.readouterr().out.split() == ["mfa", reply]
    tokens = tmp_path / "tokens" / "u1"
    saved = "".join(p.read_text() for p in tokens.iterdir()) if tokens.exists() else ""
    assert password not in saved
    assert ("Joey Rudd" in saved) == (reply == "connected")


def test_disconnect_deletes_the_token_and_account(monkeypatch, tmp_path):
    monkeypatch.setattr("garminconnect.Garmin", FakeConnectGarmin)
    login = '{"email": "joey@example.com", "password": "right"}\n123456\n'
    run_main(monkeypatch, tmp_path, "--connect", "--user", "u1", stdin=login)
    assert run_main(monkeypatch, tmp_path, "--disconnect", "--user", "u1") == 0
    assert list((tmp_path / "tokens" / "u1").iterdir()) == []


class FakeSyncGarmin:
    def login(self, tokenstore=None):
        pass

    def get_full_name(self):
        return "Joey Rudd"

    def get_activities_by_date(self, start, end):
        from garminconnect.exceptions import GarminConnectAuthenticationError

        raise GarminConnectAuthenticationError("token rejected")


def test_sync_marks_a_hand_saved_token_connected_and_clears_it_once_garmin_rejects_it(
    monkeypatch, tmp_path
):
    monkeypatch.setattr("garminconnect.Garmin", FakeSyncGarmin)
    seen = []
    monkeypatch.setattr(
        "cadent_sync.fetch",
        lambda garmin, days, today: (
            seen.append((tmp_path / "tokens" / "u1" / "account.json").exists())
            or garmin.get_activities_by_date("", "")
        ),
    )
    (tmp_path / "tokens" / "u1").mkdir(parents=True)
    assert run_main(monkeypatch, tmp_path, "--user", "u1") == NOT_CONNECTED
    assert seen == [True]
    assert not (tmp_path / "tokens" / "u1" / "account.json").exists()
