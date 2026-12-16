import base64
import io
import json
import os
import time
import unittest
from unittest.mock import Mock, patch

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

import service
from workouts import running_workout, schedule

WORKOUT = {"workoutName": "Series", "segments": [{"steps": [
    {"intensity": "WARMUP", "durationType": "TIME", "durationValue": 600, "targetType": "OPEN"},
    {"intensity": "ACTIVE", "durationType": "DISTANCE", "durationValue": 800,
     "targetType": "PACE", "targetValueLow": 3.4, "targetValueHigh": 3.6},
    {"intensity": "RECOVERY", "durationType": "OPEN", "targetType": "OPEN"},
    {"intensity": "ACTIVE", "durationType": "TIME", "durationValue": 90,
     "targetType": "HEART_RATE", "targetValue": 4},
]}]}
DAY = "2027-01-01"
HOST = "pista.example"


class ConnectorTest(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch("workouts.sleep"))
        self.key = Ed25519PrivateKey.generate()
        public = base64.urlsafe_b64encode(self.key.public_key().public_bytes_raw()).decode()
        self.enterContext(patch.dict(os.environ, PISTA_PUBLIC_KEY=public, RENDER_EXTERNAL_HOSTNAME=HOST))
        self.garmin = self.enterContext(patch.object(service, "Garmin", autospec=True))
        self.client = self.garmin.return_value
        self.client.profile_id = 12
        self.client.client = Mock()
        self.client.client.dumps.return_value = '{"di_token":"access","di_refresh_token":"fresh"}'
        self.client.login.return_value = (None, None)

    def request(self, action="ping", bad=False, **args):
        raw = json.dumps(dict({"action": action, "aud": HOST, "at": int(time.time())}, **args)).encode()
        sig = base64.b64encode(self.key.sign(raw if not bad else b"wrong")).decode()
        status = []
        data = service.application({
            "HTTP_X_PISTA_SIGNATURE": sig, "REQUEST_METHOD": "POST", "PATH_INFO": "/v1",
            "CONTENT_LENGTH": str(len(raw)), "CONTENT_TYPE": "application/json", "wsgi.input": io.BytesIO(raw),
        }, lambda s, h: status.append(int(s[:3])))
        return status[0], json.loads(data[0])

    def test_signature_and_replay(self):
        at = int(time.time())
        self.assertEqual(self.request(at=at), (200, {"ok": True}))
        for invalid in ({"at": at}, {"at": 1}, {"aud": "other"}, {"bad": True}):
            self.assertEqual(self.request(**invalid), (403, {}))
        self.client.login.assert_not_called()

    def test_login_and_resume(self):
        self.client.login.return_value = ("needs_mfa", {"cookies": ["temporary"]})
        login = self.request("login", email="a@example.org", password="private")
        self.assertEqual(login, (200, {"challenge": {"cookies": ["temporary"]}}))
        status, data = self.request("mfa", **login[1], code="123456")
        self.assertEqual(status, 200)
        self.assertEqual(data["profile"], "12")
        self.assertEqual(data["token"]["di_refresh_token"], "fresh")
        self.client.resume_login.assert_called_once_with(login[1]["challenge"], "123456")

    def test_provider_errors_are_private(self):
        for error, expected in ((service.GarminConnectAuthenticationError, 401),
                                (service.GarminConnectTooManyRequestsError, 429), (Exception, 503)):
            self.client.login.side_effect = error("secret details")
            self.assertEqual(self.request("login", email="a@example.org", password="private",
                                          nonce=expected), (expected, {}))

    def test_session_exports_only_garmin_tokens_and_clears_credentials(self):
        self.client.client.dumps.return_value = json.dumps({
            "di_token": "access", "di_refresh_token": "refresh", "di_client_id": "app",
            "password": "secret", "email": "a@example.org", "cookies": ["cookie"], "code": "123456",
        })
        message = {"action": "login", "email": "a@example.org", "password": "secret"}
        status, data = service.run(message)
        self.assertEqual(status, 200)
        self.assertEqual(message, {"action": "login"})
        self.assertIsNone(self.client.password)
        self.assertIsNone(self.client.username)
        self.assertEqual(data, {"profile": "12", "token": {
            "di_token": "access", "di_refresh_token": "refresh", "di_client_id": "app"
        }})

    def test_account_and_schedule(self):
        args = {"workout": WORKOUT, "date": DAY, "token": {"di_token": "access"}}
        self.assertEqual(self.request("send", profile="7", **args), (401, {}))
        self.client.upload_workout.assert_not_called()
        self.client.upload_workout.return_value = {"workoutId": 123}
        self.client.schedule_workout.return_value = {"date": DAY, "workoutId": 123}
        status, data = self.request("send", profile="12", **args)
        self.assertEqual(status, 200)
        self.assertTrue(data["confirmed"])
        self.client.schedule_workout.assert_called_once_with(123, DAY)
        self.client.schedule_workout.side_effect = RuntimeError("lost receipt")
        _, data = self.request("send", profile="12", nonce=1, **args)
        self.assertFalse(data["confirmed"])
        self.assertEqual(data["workoutId"], "123")
        self.assertEqual(self.client.upload_workout.call_count, 2)

    def test_steps_and_confirmation(self):
        steps = running_workout(WORKOUT)["workoutSegments"][0]["workoutSteps"]
        self.assertEqual([s["stepOrder"] for s in steps], [1, 2, 3, 4])
        self.assertEqual(steps[1]["targetValueOne"], 3.4)
        self.assertEqual(steps[2]["endCondition"]["conditionTypeKey"], "lap.button")
        self.assertEqual(steps[3]["zoneNumber"], 4)
        self.client.schedule_workout.return_value = {}
        self.client.get_scheduled_workouts_by_period.return_value = [{"date": DAY, "workoutId": 123}]
        self.assertFalse(schedule(self.client, "456", DAY))
        self.assertTrue(schedule(self.client, "123", DAY))

    def test_calendar_recovers_a_lost_schedule_response_without_writing_twice(self):
        self.client.schedule_workout.side_effect = TimeoutError()
        self.client.get_scheduled_workouts_by_period.side_effect = ConnectionError()
        self.client.get_scheduled_workouts.return_value = {"calendarItems": [
            {"itemType": "workout", "id": 891, "workoutId": 123, "date": DAY}
        ]}
        self.assertTrue(schedule(self.client, "123", DAY))
        self.client.schedule_workout.assert_called_once_with(123, DAY)
        self.client.get_scheduled_workouts.assert_called_once_with(2027, 1)

    def test_nested_schedule_and_delayed_calendar(self):
        self.client.schedule_workout.return_value = {}
        self.client.get_scheduled_workouts_by_period.return_value = {"workoutSchedules": [
            {"workout": {"workoutId": 123}, "calendarDate": DAY}
        ]}
        self.assertTrue(schedule(self.client, "123", DAY))
        self.client.get_scheduled_workouts.assert_not_called()
        self.client.get_scheduled_workouts_by_period.return_value = []
        self.client.get_scheduled_workouts.return_value = {"calendarItems": [
            {"date": DAY, "workoutId": 123, "itemType": "workout"}
        ]}
        self.assertTrue(schedule(self.client, "123", DAY))

    def test_verify_is_read_only_and_requires_account_day_and_workout(self):
        args = {"date": DAY, "token": {"di_token": "access"}, "workoutId": "123"}
        self.assertEqual(self.request("verify", profile="7", **args), (401, {}))
        self.client.get_scheduled_workouts_by_period.assert_not_called()
        self.client.get_scheduled_workouts_by_period.return_value = []
        items = [
            {"date": DAY, "itemType": "activity", "workoutId": 123},
            {"date": DAY, "itemType": "workout", "id": 123, "workoutId": 456},
            {"date": "2027-01-02", "itemType": "workout", "workoutId": 123},
        ]
        self.client.get_scheduled_workouts.return_value = {"calendarItems": items}
        status, data = self.request("verify", profile="12", **args)
        self.assertEqual(status, 200)
        self.assertFalse(data["confirmed"])
        items.append({"date": DAY, "itemType": "workout", "workoutId": 123})
        status, data = self.request("verify", profile="12", nonce=2, **args)
        self.assertTrue(data["confirmed"])
        self.assertEqual(data["workoutId"], "123")
        self.client.upload_workout.assert_not_called()
        self.client.schedule_workout.assert_not_called()

    def test_rate_limit_stops_automatic_reads(self):
        self.client.schedule_workout.return_value = {}
        self.client.get_scheduled_workouts_by_period.side_effect = service.GarminConnectTooManyRequestsError()
        with self.assertRaises(service.GarminConnectTooManyRequestsError):
            schedule(self.client, "123", DAY)
        self.client.get_scheduled_workouts.assert_not_called()

    def test_unschedule_only_the_verified_occurrence_and_preserve_template(self):
        args = {"profile": "12", "token": {"di_token": "access"}, "workoutId": "123", "date": DAY}
        entry = {"id": 777, "date": DAY, "itemType": "workout", "workoutId": 123}
        other = {**entry, "id": 778, "date": "2027-01-02"}
        self.client.get_scheduled_workouts.side_effect = [
            {"calendarItems": [entry, other]}, {"calendarItems": [entry, other]}, {"calendarItems": [other]}
        ]
        self.client.unschedule_workout.side_effect = ValueError("empty response")
        status, data = self.request("unschedule", **args)
        self.assertEqual(status, 200)
        self.assertEqual(data["removal"], "removed")
        self.client.unschedule_workout.assert_called_once_with(777)
        self.client.delete_workout.assert_not_called()
        self.client.schedule_workout.assert_not_called()
        self.client.schedule_workout.return_value = {"date": DAY, "workoutId": 123}
        _, data = self.request("schedule", **args)
        self.assertTrue(data["confirmed"])
        self.client.schedule_workout.assert_called_once_with(123, DAY)
        self.client.upload_workout.assert_not_called()

    def test_unschedule_refuses_ambiguous_or_foreign_calendar_items(self):
        args = {"token": {"di_token": "access"}, "workoutId": "123", "date": DAY}
        entry = {"id": 777, "date": DAY, "itemType": "workout", "workoutId": 123}
        self.assertEqual(self.request("unschedule", profile="7", **args), (401, {}))
        for index, rows in enumerate(([], [entry, {**entry, "id": 778}],
                                      [{**entry, "workoutId": 999}], [{**entry, "date": "2027-01-02"}],
                                      [{**entry, "itemType": "activity"}], [{**entry, "id": None}],
                                      [{**entry, "scheduledWorkoutId": 654}])):
            self.client.get_scheduled_workouts.return_value = {"calendarItems": rows}
            _, data = self.request("unschedule", profile="12", nonce=index, **args)
            self.assertEqual(data["removal"], "blocked")
        self.client.unschedule_workout.assert_not_called()
        self.client.delete_workout.assert_not_called()
        self.client.get_scheduled_workouts.return_value = {"calendarItems": [entry]}
        _, data = self.request("unschedule", profile="12", nonce=20, **args)
        self.assertEqual(data["removal"], "unconfirmed")
        self.client.unschedule_workout.assert_called_once_with(777)
