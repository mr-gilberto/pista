"""Translate validated Pista steps to Garmin Connect's running workout format."""

from datetime import date
from math import isfinite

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


def schedule(client, workout_id, day):
    if date.fromisoformat(day).isoformat() != day:
        raise ValueError("date")
    response = client.schedule_workout(int(workout_id), day)
    if isinstance(response, dict) and str(response.get("workoutId")) == workout_id and response.get("date") == day:
        return True
    items = client.get_scheduled_workouts_by_period(day, day)
    if isinstance(items, dict):
        items = items.get("workoutSchedules", [])
    return any(
        isinstance(item, dict) and str(item.get("workoutId")) == workout_id
        and item.get("date", item.get("calendarDate")) == day
        for item in items
    )
