"""Stateless, signed Worker requests. Never log input, provider errors or tokens."""

import base64
import json
import logging
import os
import threading
import time
from http import HTTPStatus

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from garminconnect import (
    Garmin,
    GarminConnectAuthenticationError,
    GarminConnectTooManyRequestsError,
)

from workouts import schedule, unschedule, upload, verify_schedule

os.environ.pop("GARMINTOKENS", None)
logging.getLogger("garminconnect").addHandler(logging.NullHandler())
logging.getLogger("garminconnect").propagate = False
seen = {}
lock = threading.Lock()


def verification_key():
    value = os.environ.get("PISTA_PUBLIC_KEY", "")
    return Ed25519PublicKey.from_public_bytes(base64.urlsafe_b64decode(value + "="))


def verify(raw, signature):
    # A single Gunicorn process shares this replay cache across request threads.
    sig = base64.b64decode(signature, validate=True)
    verification_key().verify(sig, raw)
    message = json.loads(raw)
    now = int(time.time())
    if abs(now - message["at"]) > 120 or message["aud"] != os.environ["RENDER_EXTERNAL_HOSTNAME"]:
        raise ValueError()
    with lock:
        for key in list(seen):
            if seen[key] < now:
                del seen[key]
        if sig in seen:
            raise ValueError()
        seen[sig] = message["at"] + 120
    return message


def session(client):
    if not client.profile_id:
        raise ValueError()
    # Do not pass additional fields through if the library changes its export format.
    exported = json.loads(client.client.dumps())
    tokens = {
        key: exported[key] for key in ("di_token", "di_refresh_token", "di_client_id")
        if isinstance(exported.get(key), str) and exported[key]
    }
    if not tokens.get("di_token"):
        raise ValueError()
    return {"profile": str(client.profile_id), "token": tokens}


def run(message):
    action = message["action"]
    if action == "ping":
        return 200, {"ok": True}
    try:
        if action == "login":
            client = Garmin(message.pop("email"), message.pop("password"), return_on_mfa=True, retry_attempts=0)
            try:
                status, state = client.login()
            finally:
                client.username = client.password = None
            if status == "needs_mfa":
                return 200, {"challenge": state}
            return 200, session(client)
        client = Garmin(return_on_mfa=True, retry_attempts=0)
        if action == "mfa":
            client.resume_login(message.pop("challenge"), message.pop("code"))
            return 200, session(client)
        if action not in ("send", "verify", "unschedule", "schedule") or not isinstance(message["token"], dict):
            return 400, {}
        # Pass inline JSON only. login() also accepts a filesystem path.
        client.login(tokenstore=json.dumps(message["token"]))
        if session(client)["profile"] != message["profile"]:
            return 401, {}
        if action == "unschedule":
            workout_id = message["workoutId"]
            state = unschedule(client, workout_id, message["date"])
            return 200, {**session(client), "workoutId": workout_id, "removal": state}
        if action == "verify":
            workout_id = message["workoutId"]
            confirmed = verify_schedule(client, workout_id, message["date"])
            return 200, {**session(client), "workoutId": workout_id, "confirmed": confirmed}
    except GarminConnectTooManyRequestsError:
        return 429, {}
    except GarminConnectAuthenticationError:
        return 401, {}
    except Exception:
        return 503, {}
    # After the first write, loss of confirmation must never trigger a second upload.
    result = session(client)
    try:
        result["workoutId"] = (
            message["workoutId"] if action == "schedule" else upload(client, message["workout"])
        )
        result["confirmed"] = schedule(client, result["workoutId"], message["date"])
        result.update(session(client))
    except Exception:
        result["confirmed"] = False
    return 200, result


def application(environ, start_response):
    def reply(status, data):
        body = json.dumps(data, separators=(",", ":")).encode()
        start_response(f"{status} {HTTPStatus(status).phrase}", [
            ("Content-Type", "application/json"),
            ("Cache-Control", "no-store"),
            ("Content-Length", str(len(body))),
        ])
        return [body]

    path, method = environ["PATH_INFO"], environ["REQUEST_METHOD"]
    if path == "/health" and method == "GET":
        try:
            verification_key()
            if os.environ["RENDER_EXTERNAL_HOSTNAME"]:
                return reply(200, {"ok": True})
        except Exception:
            pass
        return reply(503, {})
    if path != "/v1" or method != "POST" or environ.get("CONTENT_TYPE") != "application/json":
        return reply(404, {})
    try:
        size = int(environ["CONTENT_LENGTH"])
        if not 0 < size <= 512 * 1024:
            return reply(413, {})
        message = verify(environ["wsgi.input"].read(size), environ["HTTP_X_PISTA_SIGNATURE"])
    except Exception:
        return reply(403, {})
    try:
        return reply(*run(message))
    except Exception:
        return reply(502, {})
