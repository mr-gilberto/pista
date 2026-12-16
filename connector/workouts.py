"""Translate validated Pista steps to Garmin Connect's running workout format."""

from datetime import date
from math import isfinite
from time import sleep

from garminconnect import GarminConnectAuthenticationError, GarminConnectTooManyRequestsError

SPORT = {"sportTypeId": 1, "sportTypeKey": "running", "displayOrder": 1}
STEPS = {
    "WARMUP": (1, "warmup"),
    "COOLDOWN": (2, "cooldown"),
    "ACTIVE": (3, "interval"),
    "RECOVERY": (4, "recovery"),
    "REST": (5, "rest"),
}
CONDITIONS = {"OPEN": (1, "lap.button"), "TIME": (2, "time"), "DISTANCE": (3, "distance")}
TARGETS = {"OPEN": (1, "no.target"), "HEART_RATE": (4, "heart.rate.zone"), "PACE": (6, "pace.zone")}


def descriptor(prefix, pair):
    number, key = pair
    return {prefix + "Id": number, prefix + "Key": key, "displayOrder": number}


def running_workout(workout):
    name = workout["workoutName"]
    source = workout["segments"][0]["steps"]
    if not isinstance(name, str) or not 1 <= len(name) <= 100 or not 1 <= len(source) <= 1000:
        raise ValueError("workout")
    steps = []
    for order, step in enumerate(source, start=1):
        duration = step["durationType"]
        target = step["targetType"]
        result = {
            "type": "ExecutableStepDTO",
            "stepOrder": order,
            "stepType": descriptor("stepType", STEPS[step["intensity"]]),
            "endCondition": {**descriptor("conditionType", CONDITIONS[duration]), "displayable": True},
            "targetType": descriptor("workoutTargetType", TARGETS[target]),
        }
        if duration != "OPEN":
            value = step["durationValue"]
            if type(value) is not int or not 0 < value <= 1_000_000_000:
                raise ValueError("duration")
            result["endConditionValue"] = value
        if target == "PACE":
            low, high = step["targetValueLow"], step["targetValueHigh"]
            if not (isfinite(low) and isfinite(high) and 0 < low < high):
                raise ValueError("pace")
            result.update(targetValueOne=low, targetValueTwo=high)
        elif target == "HEART_RATE":
            zone = step["targetValue"]
            if type(zone) is not int or not 1 <= zone <= 5:
                raise ValueError("zone")
            result["zoneNumber"] = zone
        steps.append(result)
    return {
        "workoutName": name,
        "description": "Pista",
        "sportType": SPORT,
        "workoutSegments": [{"segmentOrder": 1, "sportType": SPORT, "workoutSteps": steps}],
    }


def upload(client, workout):
    response = client.upload_workout(running_workout(workout))
    workout_id = str(response["workoutId"])
    if not workout_id.isascii() or not workout_id.isdigit() or not 0 < int(workout_id) < 2**63:
        raise ValueError("workoutId")
    return workout_id


def matches(item, workout_id, day):
    if not isinstance(item, dict) or item.get("itemType", "workout") != "workout":
        return False
    # A calendar item's own id identifies the schedule, not the workout.
    template = item.get("workout")
    key = item.get("workoutId")
    if key is None and isinstance(template, dict):
        key = template.get("workoutId")
    return str(key) == workout_id and (item.get("date") or item.get("calendarDate")) == day


def verify_schedule(client, workout_id, day, *, just_sent=False):
    target = date.fromisoformat(day)
    try:
        items = client.get_scheduled_workouts_by_period(day, day)
        if isinstance(items, dict):
            items = items.get("workoutSchedules", items.get("calendarItems", []))
        if isinstance(items, list) and any(matches(row, workout_id, day) for row in items):
            return True
    except (GarminConnectAuthenticationError, GarminConnectTooManyRequestsError):
        raise
    except Exception:
        # The daily schedule and the visible calendar are separate Garmin reads.
        pass
    if just_sent:
        sleep(1)
    month = client.get_scheduled_workouts(target.year, target.month)
    items = month.get("calendarItems") if isinstance(month, dict) else None
    return isinstance(items, list) and any(matches(row, workout_id, day) for row in items)


def schedule(client, workout_id, day):
    if date.fromisoformat(day).isoformat() != day:
        raise ValueError("date")
    try:
        receipt = client.schedule_workout(int(workout_id), day)
        if matches(receipt, workout_id, day):
            return True
    except (GarminConnectAuthenticationError, GarminConnectTooManyRequestsError):
        raise
    except Exception:
        # A timeout or an empty response can follow a successful write. Only read from here.
        pass
    return verify_schedule(client, workout_id, day, just_sent=True)


def calendar_entries(client, workout_id, day):
    target = date.fromisoformat(day)
    month = client.get_scheduled_workouts(target.year, target.month)
    rows = month["calendarItems"]
    if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
        raise ValueError("calendar")
    return [row for row in rows if matches(row, workout_id, day)]


def unschedule(client, workout_id, day):
    """Remove one verified scheduled occurrence, never its workout template."""
    rows = calendar_entries(client, workout_id, day)
    if len(rows) != 1 or rows[0].get("itemType") != "workout":
        return "blocked"
    entry = rows[0]
    schedule_id = str(entry.get("id"))
    if not schedule_id.isascii() or not schedule_id.isdigit() or not 0 < int(schedule_id) < 2**63:
        return "blocked"
    if str(entry.get("scheduledWorkoutId", schedule_id)) != schedule_id:
        return "blocked"
    try:
        client.unschedule_workout(int(schedule_id))
    except (GarminConnectAuthenticationError, GarminConnectTooManyRequestsError):
        raise
    except Exception:
        # A successful DELETE can have an empty body. Re-read instead of repeating it.
        pass
    for delay in (0, 1):
        if delay:
            sleep(delay)
        if not calendar_entries(client, workout_id, day):
            return "removed"
    return "unconfirmed"
