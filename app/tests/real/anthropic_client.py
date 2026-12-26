"""Tests /v1/messages of a running app against Anthropic's documentation, with raw requests and the official Python client.

pip install anthropic, then: python tests/real/anthropic_client.py <model id> [app address]
Checked with the pages of platform.claude.com/docs of 2026-12-26: api/messages/create, api/errors, api/messages/count_tokens,
api/models/list, build-with-claude/streaming, agents-and-tools/tool-use.
"""
import base64
import json
import re
import struct
import sys
import urllib.error
import urllib.request
import zlib

import anthropic

MODEL = sys.argv[1]
APP = sys.argv[2] if len(sys.argv) > 2 else "http://127.0.0.1:41734"
bad = 0


def app(name, *args):
    request = urllib.request.Request(f"{APP}/app/call/{name}", json.dumps(args).encode(), {"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(request, timeout=180)).get("result")


def check(name, work):
    global bad
    try:
        print("ok  ", name, "|", str(work())[:150].replace("\n", " "))
    except Exception as error:
        bad += 1
        print("FAIL", name, "|", type(error).__name__, str(error)[:500])


settings = app("settings")
BASE = f"http://127.0.0.1:{settings['port']}"
client = anthropic.Anthropic(base_url=BASE, api_key=settings["key"], max_retries=0)


def raw(path, body=None, key=settings["key"], method=None):
    """(status, headers, text), without any package in between."""
    data = body if isinstance(body, bytes) else None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(BASE + path, data, {"content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01"}, method=method)
    try:
        answer = urllib.request.urlopen(request, timeout=180)
    except urllib.error.HTTPError as error:
        answer = error
    return answer.status, answer.headers, answer.read().decode()


def refuses(status, kind, code, *request, **more):
    """The error body of the documentation: type, error.type, error.message and request_id, which is also a header."""
    def work():
        got, headers, text = raw(*request, **more)
        body = json.loads(text)
        assert (got, body["type"], body["error"]["type"], body["error"]["details"]["error_code"]) == (status, "error", kind, code), (got, body)
        assert body["request_id"].startswith("req_") and body["request_id"] == headers["request-id"], (body, headers["request-id"])
        return body["error"]["message"]
    return work


def png(red, green, blue, size=64):
    rows = b"".join(b"\0" + bytes((red, green, blue)) * size for _ in range(size))
    part = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    return base64.b64encode(b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)) + part(b"IDAT", zlib.compress(rows)) + part(b"IEND", b"")).decode()


def user(content):
    return {"role": "user", "content": content}


def text(answer):
    return "".join(b.text for b in answer.content if b.type == "text")


paris = [user("What is the capital of France? Answer with one word.")]
weather = {"name": "get_weather", "description": "Get the current weather in a city", "input_schema": {"type": "object", "properties": {"city": {"type": "string"}}, "required": ["city"]}}
oslo = [user("What is the weather in Oslo right now?")]


def make(messages=paris, **more):
    return client.messages.create(**{"model": name, "max_tokens": 1500, "messages": messages, **more})


name = "any"
app("unload")
check("no model loaded", refuses(503, "api_error", "model_not_loaded", "/v1/messages", {"max_tokens": 5, "messages": paris}))
app("load", MODEL)
name = client.models.list().data[0].id


def message_object():
    status, headers, body = raw("/v1/messages", {"model": name, "max_tokens": 50, "messages": paris})
    m = json.loads(body)
    assert status == 200 and headers["request-id"].startswith("req_"), (status, dict(headers))
    assert (m["type"], m["role"], m["model"], m["stop_reason"], m["stop_sequence"]) == ("message", "assistant", name, "end_turn", None), m
    assert isinstance(m["id"], str) and m["id"] and [b["type"] for b in m["content"]] == ["text"] and "Paris" in m["content"][0]["text"], m
    assert m["usage"]["input_tokens"] >= 0 and m["usage"]["output_tokens"] > 0, m
    return m["usage"]


def longest():
    a = make([user("Count from 1 to 100 in words.")], max_tokens=12)
    assert a.stop_reason == "max_tokens" and a.usage.output_tokens == 12, a
    return a.stop_reason


def stops():
    a = make([user("Write exactly: one two three four five")], stop_sequences=["three"])
    assert (a.stop_reason, a.stop_sequence) == ("stop_sequence", "three") and "three" not in text(a), a
    return text(a)


def system(value):
    def work():
        a = text(make(system=value)).lower()
        assert "par\u00eds" in a, a
        return a.encode()
    return work


def turns():
    a = text(make([user("My cat is called Pixel."), {"role": "assistant", "content": "Nice."}, user("What is my cat called? One word.")]))
    assert "Pixel" in a, a
    b = text(make([user("My dog is called Bramble."), user("What is my dog called? One word.")]))
    assert "Bramble" in b, b
    return a, b


def prefill():
    a = text(make([user("Which is the largest planet? (A) Mars (B) Jupiter (C) Venus"), {"role": "assistant", "content": "The answer is ("}], max_tokens=5))
    assert a.lstrip().startswith("B"), a
    found, _ = events(messages=[user("Which is the largest planet? (A) Mars (B) Jupiter (C) Venus"), {"role": "assistant", "content": "The answer is ("}], max_tokens=5)
    streamed = "".join(e["delta"].get("text", "") for e in found if e["type"] == "content_block_delta")
    assert streamed.lstrip().startswith("B") and "answer is" not in streamed + a, (streamed, a)
    return a


def thinks():
    # A model may answer an easy question without a thought.
    hard = [user("Is 91 a prime number? Answer in one sentence.")]
    a = make(hard, max_tokens=3000, thinking={"type": "enabled", "budget_tokens": 1024})
    assert [b.type for b in a.content] == ["thinking", "text"] and a.content[0].thinking and isinstance(a.content[0].signature, str), a
    b = make(hard + [{"role": "assistant", "content": a.content}, user("What is the capital of Spain? One word.")])
    assert "Madrid" in text(b), b
    c = make(hard, max_tokens=3000, thinking={"type": "adaptive"})
    assert c.content[0].type == "thinking", c
    for off in ({}, {"thinking": {"type": "disabled"}}):
        assert [x.type for x in make(**off).content] == ["text"], off
    return a.content[0].thinking


def picture():
    a = text(make([user([{"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": png(0, 0, 255)}}, {"type": "text", "text": "Which colour is this? One word."}])]))
    assert "blue" in a.lower(), a
    return a


def document():
    a = text(make([user([{"type": "document", "title": "Note", "source": {"type": "text", "media_type": "text/plain", "data": "The meeting is in room 417."}}, {"type": "text", "text": "Which room? Only the number."}])]))
    assert "417" in a, a
    return a


def tools():
    a = make(oslo, tools=[weather])
    use = a.content[-1]
    assert a.stop_reason == "tool_use" and (use.type, use.name, use.input) == ("tool_use", "get_weather", {"city": "Oslo"}) and re.fullmatch(r"[a-zA-Z0-9_-]+", use.id), a
    said = []
    for result, expected in (({"content": "Snow, -4 C"}, "snow"), ({"content": [{"type": "text", "text": "Heavy rain"}]}, "rain"), ({"content": "The weather service is down.", "is_error": True}, "")):
        b = make(oslo + [{"role": "assistant", "content": a.content}, user([{"type": "tool_result", "tool_use_id": use.id, **result}])], tools=[weather])
        assert b.stop_reason == "end_turn" and expected in text(b).lower() and text(b), b
        said.append(text(b))
    return [x.encode() for x in said]


def choices():
    hello = [user("Say hello.")]
    for choice in ({"type": "any"}, {"type": "tool", "name": "get_weather"}):
        a = make(hello, tools=[weather], tool_choice=choice)
        assert a.stop_reason == "tool_use" and a.content[-1].type == "tool_use", (choice, a)
    # The question asks for the other tool.
    time = {**weather, "name": "get_time", "description": "Get the local time in a city"}
    a = make(oslo, tools=[weather, time], tool_choice={"type": "tool", "name": "get_time"})
    assert [b.name for b in a.content if b.type == "tool_use"] == ["get_time"], a
    a = make(oslo, tools=[weather], tool_choice={"type": "none"})
    assert all(b.type == "text" for b in a.content), a
    two = [user("What is the weather in Oslo and in Paris right now? Look up both.")]
    b = make(two, tools=[weather], tool_choice={"type": "auto", "disable_parallel_tool_use": True})
    assert sum(x.type == "tool_use" for x in b.content) <= 1, b
    return "any, tool, none, one at a time"


def schema():
    form = {"type": "json_schema", "schema": {"type": "object", "properties": {"city": {"type": "string"}, "country": {"type": "string"}}, "required": ["city", "country"], "additionalProperties": False}}
    a = json.loads(text(make([user("Tell me about the capital of France.")], output_config={"format": form})))
    assert set(a) == {"city", "country"}, a
    # Together with tools: a call when one is needed, otherwise the schema.
    b = make(oslo, tools=[weather], output_config={"format": form})
    assert b.stop_reason == "tool_use", b
    c = json.loads(text(make([user("Which city is the capital of France?")], tools=[weather], output_config={"format": form})))
    assert set(c) == {"city", "country"}, c
    return a


def events(**body):
    status, headers, answer = raw("/v1/messages", {"model": name, "max_tokens": 1500, "stream": True, **body})
    assert status == 200 and headers["content-type"].startswith("text/event-stream"), (status, answer)
    found = []
    for part in filter(None, answer.replace("\r\n", "\n").split("\n\n")):
        lines = dict(line.split(": ", 1) for line in part.split("\n") if ": " in line and not line.startswith(":"))
        if not lines:
            continue
        data = json.loads(lines["data"])
        assert lines["event"] == data["type"], part
        if data["type"] != "ping":
            found.append(data)
    # The order of the documentation: start, then each block with start, deltas and stop, then delta and stop.
    order = "".join({"message_start": "S", "content_block_start": "b", "content_block_delta": "d", "content_block_stop": "e", "message_delta": "D", "message_stop": "X"}[e["type"]] for e in found)
    assert re.fullmatch(r"S(bd*e)+D+X", order), order
    start = found[0]["message"]
    assert (start["type"], start["role"], start["content"], start["stop_reason"], start["stop_sequence"]) == ("message", "assistant", [], None, None) and start["usage"]["input_tokens"] >= 0, start
    index = -1
    for e in found:
        if e["type"] == "content_block_start":
            index += 1
        if e["type"].startswith("content_block"):
            assert e["index"] == index, e
    last = [e for e in found if e["type"] == "message_delta"][-1]
    assert last["usage"]["output_tokens"] > 0 and "stop_sequence" in last["delta"], last
    return found, last["delta"]["stop_reason"]


def stream_text():
    found, reason = events(messages=paris)
    block = next(e for e in found if e["type"] == "content_block_start")["content_block"]
    assert block == {"type": "text", "text": ""} and reason == "end_turn", (block, reason)
    joined = "".join(e["delta"]["text"] for e in found if e["type"] == "content_block_delta")
    assert "Paris" in joined, joined
    return joined


def stream_thinking():
    found, _ = events(messages=paris, max_tokens=3000, thinking={"type": "enabled", "budget_tokens": 1024})
    starts = [e["content_block"]["type"] for e in found if e["type"] == "content_block_start"]
    deltas = [e["delta"]["type"] for e in found if e["type"] == "content_block_delta"]
    assert starts == ["thinking", "text"] and list(dict.fromkeys(deltas)) == ["thinking_delta", "signature_delta", "text_delta"], (starts, set(deltas))
    return starts


def stream_tool():
    found, reason = events(messages=oslo, tools=[weather])
    start = [e["content_block"] for e in found if e["type"] == "content_block_start"][-1]
    assert (start["type"], start["name"], start["input"]) == ("tool_use", "get_weather", {}) and reason == "tool_use", (start, reason)
    joined = "".join(e["delta"]["partial_json"] for e in found if e["type"] == "content_block_delta" and e["delta"]["type"] == "input_json_delta")
    assert json.loads(joined) == {"city": "Oslo"}, joined
    return joined


def stream_package():
    with client.messages.stream(model=name, max_tokens=300, messages=paris) as stream:
        pieces = list(stream.text_stream)
        final = stream.get_final_message()
    assert "".join(pieces) == text(final) and final.stop_reason == "end_turn", final
    return pieces


def counting():
    n = client.messages.count_tokens(model=name, messages=paris).input_tokens
    more = client.messages.count_tokens(model=name, messages=paris, system="Answer in Spanish.", tools=[weather]).input_tokens
    u = make().usage
    assert more > n and n == u.input_tokens + (u.cache_read_input_tokens or 0), (n, more, u)
    return n, more


def models():
    page = json.loads(raw("/v1/models")[2])
    one = json.loads(raw(f"/v1/models/{name}")[2])
    assert set(page) >= {"data", "first_id", "last_id", "has_more"} and page["has_more"] is False and (page["first_id"], page["last_id"]) == (name, page["data"][-1]["id"]), page
    for m in (page["data"][0], one):
        assert m["type"] == "model" and m["id"] == name and m["display_name"] and re.match(r"\d{4}-\d\d-\d\dT", m["created_at"]), m
    return client.models.retrieve(name).display_name


def bearer():
    other = anthropic.Anthropic(base_url=BASE, auth_token=settings["key"], api_key=None, max_retries=0)
    return text(other.messages.create(model=name, max_tokens=50, messages=paris))


for title, work in (
    ("message object", message_object), ("max_tokens", longest), ("stop_sequences", stops), ("system as text", system("Answer in Spanish.")),
    ("system as blocks", system([{"type": "text", "text": "Answer in Spanish.", "cache_control": {"type": "ephemeral"}}])), ("turns, and two in a row", turns), ("prefilled answer", prefill),
    ("thinking on and off", thinks), ("picture", picture), ("text document", document), ("tools and results", tools), ("tool_choice", choices), ("JSON with a schema", schema),
    ("stream, text", stream_text), ("stream, thinking", stream_thinking), ("stream, tool", stream_tool), ("stream, with the package", stream_package),
    ("count_tokens", counting), ("models", models), ("key as a bearer token", bearer),
):
    check(title, work)
hi = {"model": name, "max_tokens": 5, "messages": paris}
check("wrong key", refuses(401, "authentication_error", "invalid_api_key", "/v1/messages", hi, key="wrong"))
check("unknown model", refuses(404, "not_found_error", "model_not_found", "/v1/messages", {**hi, "model": "claude-opus-5-6"}))
check("unknown model, details", refuses(404, "not_found_error", "model_not_found", "/v1/models/claude-opus-5-6"))
check("not JSON", refuses(400, "invalid_request_error", "invalid_json", "/v1/messages", b"{oops"))
check("a PDF is refused, not ignored", refuses(400, "invalid_request_error", "invalid_request", "/v1/messages", {**hi, "messages": [user([{"type": "document", "source": {"type": "base64", "media_type": "application/pdf", "data": "AAAA"}}])]}))
check("no messages", refuses(400, "invalid_request_error", "invalid_request", "/v1/messages", {"model": name, "max_tokens": 5}))
check("too long", refuses(400, "invalid_request_error", "context_length_exceeded", "/v1/messages", {**hi, "messages": [user("word " * 60000)]}))
check("too long, streamed", refuses(400, "invalid_request_error", "context_length_exceeded", "/v1/messages", {**hi, "stream": True, "messages": [user("word " * 60000)]}))
check("broken picture", refuses(400, "invalid_request_error", "invalid_media", "/v1/messages", {**hi, "messages": [user([{"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": "AAAA"}}])]}))
check("no such address", refuses(404, "not_found_error", "not_found", "/v1/messages/nothing", hi))


def classes():
    for kind, more in ((anthropic.AuthenticationError, {"key": "x"}), (anthropic.NotFoundError, {"model": "gpt"})):
        try:
            anthropic.Anthropic(base_url=BASE, api_key=more.get("key", settings["key"]), max_retries=0).messages.create(model=more.get("model", name), max_tokens=5, messages=paris)
        except kind as error:
            assert error.request_id.startswith("req_"), error
        else:
            raise AssertionError(kind)
    return "AuthenticationError, NotFoundError"


check("errors of the package", classes)
app("unload")
print(f"\n{bad} failed" if bad else "\nAll right")
sys.exit(bool(bad))
