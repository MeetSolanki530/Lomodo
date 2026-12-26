"""Tests /v1/systemone with the official TypeSafe client (install typesafe-sdk in a separate environment).

Usage: python decisions_client.py <address without /v1> <api key> <decision model> [<chat model>]
"""
import base64
import json
import struct
import sys
import urllib.error
import urllib.request
import zlib

from typesafe_sdk import Choice, Noul, Score, TypeSafeAPIError, TypeSafeClient

address, key, model = sys.argv[1:4]
chat_model = sys.argv[4] if len(sys.argv) > 4 else None
client = TypeSafeClient(base_url=address, api_key=key)
right = wrong = 0


def check(name, ok, seen=""):
    global right, wrong
    right, wrong = right + bool(ok), wrong + (not ok)
    print("ok  " if ok else "FAIL", name, seen)


def post(body, headers=None):
    request = urllib.request.Request(f"{address}/v1/systemone", json.dumps(body).encode(), {"Content-Type": "application/json", "Authorization": f"Bearer {key}", **(headers or {})})
    try:
        with urllib.request.urlopen(request, timeout=120) as answer:
            return answer.status, json.load(answer)
    except urllib.error.HTTPError as error:
        return error.code, json.load(error)


def png(red, green, blue, size=96):
    chunk = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    rows = (b"\0" + bytes((red, green, blue)) * size) * size
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")
    return "data:image/png;base64," + base64.b64encode(data).decode()


names = [m.name for m in client.models.list().models]
check("the model list of the client has the model", model in names, names)

teams = {"billing": "Payments, charges and refunds", "shipping": "Parcels and delivery", "technical": "Errors in the app"}
tickets = {
    "I was charged twice for my order and want my money back.": "billing",
    "My parcel still has not arrived after three weeks.": "shipping",
    "The app crashes every time I open the settings page.": "technical",
}
for text, team in tickets.items():
    answer = client.system_one(model=model, state=text, questions={"team": Choice(instructions="Which team should handle this message?", criteria=teams)})
    got = answer.choices["team"]
    check(f"choice: {team}", got.choice == team and abs(sum(got.probabilities.values()) - 1) < 0.01, f"{got.choice} {got.probabilities[got.choice]:.2f}")

moods = [("Thank you so much, everything was perfect!", False), ("This is a disgrace. I am furious and want to speak to a manager NOW.", True)]
seen = [client.system_one(model=model, state=text, questions={"angry": Noul(instructions="Is the customer angry?")}).nouls["angry"].noul for text, _ in moods]
check("yes or no: calm below angry", seen[0] < 0.5 < seen[1], [round(n, 2) for n in seen])

levels = ["can wait", "this week", "today", "right now"]
urgent = [client.system_one(model=model, state=text, questions={"urgency": Score(instructions="How urgent is this?", criteria=levels)}).scores["urgency"].score
          for text in ("No hurry at all, just an idea for next year.", "The whole building is on fire, call for help immediately!")]
check("scale: an idea below an emergency", 0 <= urgent[0] < urgent[1] <= 3, [round(n, 2) for n in urgent])

many = client.system_one(model=model, state={"ticket": "I was charged twice", "customer": {"since": 2019}}, questions={
    "billing": Noul(instructions="Is this about billing?"), "team": Choice(instructions="Which team?", criteria=dict.fromkeys(teams)), "urgency": Score(instructions="How urgent?", criteria=levels)})
check("three questions about an object", {*many.answers} == {"billing", "team", "urgency"} and many.usage.input_tokens > 0 and many.model == model, many.usage)

for name, body, status, code in [
    ("no questions", {"model": model, "state": "x", "questions": {}}, 400, None),
    ("no text", {"model": model, "questions": {"a": {"type": "noul", "instructions": "?"}}}, 400, None),
    ("unknown type", {"model": model, "state": "x", "questions": {"a": {"type": "essay", "instructions": "?"}}}, 400, None),
    ("one step on a scale", {"model": model, "state": "x", "questions": {"a": {"type": "score", "instructions": "?", "criteria": ["a"]}}}, 400, None),
    ("unknown model", {"model": "jev-latest", "state": "x", "questions": {"a": {"type": "noul", "instructions": "?"}}}, 404, "model_not_found"),
    ("too long", {"model": model, "state": "word " * 40000, "questions": {"a": {"type": "noul", "instructions": "?"}}}, 400, "context_length_exceeded"),
]:
    got, answer = post(body)
    error = answer.get("error", {})
    check(f"error: {name}", got == status and error.get("message") and (code is None or error.get("code") == code), f"{got} {error.get('code')}: {error.get('message')}")

try:
    TypeSafeClient(base_url=address, api_key="wrong").system_one(model=model, state="x", questions={"a": Noul(instructions="?")})
    check("wrong key is refused", False)
except TypeSafeAPIError as error:
    check("wrong key is refused", error.status == 401, error)

colours = {"red": (220, 20, 20), "blue": (20, 40, 220), "green": (20, 170, 40)}
for name, rgb in colours.items():
    status, answer = post({"model": model, "state": "A picture.", "files": [png(*rgb)], "questions": {"colour": {"type": "choice", "instructions": "What colour is the picture?", "criteria": dict.fromkeys(colours)}}})
    if status == 400 and answer["error"]["code"] == "files_not_supported":
        print("     this model reads no pictures")
        break
    check(f"picture: {name}", status == 200 and answer["answers"]["colour"]["choice"] == name, answer.get("answers") or answer)

if chat_model:
    status, answer = post({"model": chat_model, "state": "x", "questions": {"a": {"type": "noul", "instructions": "?"}}})
    check("a chat model is refused", status == 400 and answer["error"]["code"] == "decisions_not_supported", answer)

print(f"{right} right, {wrong} wrong")
sys.exit(wrong > 0)
