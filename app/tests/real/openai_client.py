"""Tests a running app with the official OpenAI Python client.

pip install openai, then: python tests/real/openai_client.py <model id> [app address]
"""
import base64
import json
import sys
import urllib.error
import urllib.request

import openai
from openai import OpenAI

MODEL = sys.argv[1]
APP = sys.argv[2] if len(sys.argv) > 2 else "http://127.0.0.1:41734"
bad = 0


def app(name, *args):
    """The same calls the page makes."""
    request = urllib.request.Request(f"{APP}/app/call/{name}", json.dumps(args).encode(), {"Content-Type": "application/json"})
    try:
        return json.load(urllib.request.urlopen(request, timeout=180))["result"]
    except urllib.error.HTTPError as error:
        raise RuntimeError(json.load(error)["error"]["message"]) from None


def check(name, work):
    global bad
    try:
        print("ok  ", name, "|", str(work()).replace("\n", " ")[:170])
    except Exception as error:  # Every failure is shown, and the rest still runs.
        bad += 1
        print("FAIL", name, "|", type(error).__name__, str(error)[:300])


def refused(name, kind, code, work):
    """The request must fail with this class of the client, this code and a readable message."""
    def run():
        try:
            work()
        except openai.APIStatusError as error:
            assert isinstance(error, kind) and error.code == code, f"{type(error).__name__} {error.code}: {error.message}"
            assert isinstance(error.body, dict) and error.body.get("message"), f"no message: {error.body}"
            return f"{type(error).__name__} {error.status_code} {error.code}: {error.body['message']}"
        raise AssertionError("was not refused")
    check(name, run)


settings = app("settings")
BASE = f"http://127.0.0.1:{settings['port']}/v1"
client = OpenAI(base_url=BASE, api_key=settings["key"], max_retries=0, timeout=120)
ask = [{"role": "user", "content": "What is the capital of France? One word."}]


def has(text, *words):
    assert any(w.lower() in text.lower() for w in words), f"unexpected: {text!r}"
    return text


app("unload")
refused("no model loaded", openai.InternalServerError, "model_not_loaded", lambda: client.chat.completions.create(model=MODEL, messages=ask))
check("model list without a model", lambda: [m.id for m in client.models.list()])

app("load", MODEL)
SHORT = client.models.list().data[0].id
check("model list", lambda: has(" ".join(m.id for m in client.models.list()), SHORT))
check("model details", lambda: has(client.models.retrieve(MODEL).id, SHORT))
check("chat", lambda: has(client.chat.completions.create(model=MODEL, messages=ask, temperature=0).choices[0].message.content, "Paris"))
check("chat with the short name", lambda: has(client.chat.completions.create(model=SHORT, messages=ask, temperature=0).model, SHORT))
check("chat, streamed", lambda: has("".join(c.choices[0].delta.content or "" for c in client.chat.completions.create(model=MODEL, messages=ask, temperature=0, stream=True) if c.choices), "Paris"))


def usage():
    last = list(client.chat.completions.create(model=MODEL, messages=ask, max_tokens=5, stream=True, stream_options={"include_usage": True}))[-1]
    assert last.usage and last.usage.completion_tokens, last
    return last.usage.total_tokens


def structured():
    schema = {"type": "object", "properties": {"city": {"type": "string"}, "country": {"type": "string"}}, "required": ["city", "country"], "additionalProperties": False}
    answer = client.chat.completions.create(model=MODEL, messages=ask, temperature=0, response_format={"type": "json_schema", "json_schema": {"name": "place", "strict": True, "schema": schema}})
    found = json.loads(answer.choices[0].message.content)
    assert set(found) == {"city", "country"}, found
    return found


def tools():
    tool = {"type": "function", "function": {"name": "weather", "description": "Get the current weather in a city", "parameters": {"type": "object", "properties": {"city": {"type": "string"}}, "required": ["city"]}}}
    calls = client.chat.completions.create(model=MODEL, messages=[{"role": "user", "content": "What is the weather in Oslo right now?"}], tools=[tool], temperature=0).choices[0].message.tool_calls
    assert calls and "oslo" in calls[0].function.arguments.lower(), calls
    return calls[0].function


def continued():
    first = client.responses.create(model=MODEL, input="My cat is called Pixel. Say hello to it.")
    return has(client.responses.create(model=MODEL, input="What is my cat called?", previous_response_id=first.id, temperature=0).output_text, "Pixel")


def streamed_response():
    with client.responses.stream(model=MODEL, input="Say hello.") as stream:
        text = "".join(e.delta for e in stream if e.type == "response.output_text.delta")
        assert text and text == stream.get_final_response().output_text
        return text


check("usage in a stream", usage)
check("answer as JSON with a schema", structured)
check("tool call", tools)
check("Responses, continued", continued)
check("Responses, streamed", streamed_response)

refused("wrong key", openai.AuthenticationError, "invalid_api_key", lambda: OpenAI(base_url=BASE, api_key="sk-wrong", max_retries=0).models.list())
for name, work in {
    "chat": lambda: client.chat.completions.create(model="gpt-4o", messages=ask),
    "Responses": lambda: client.responses.create(model="gpt-4o", input="Hi"),
    "model details": lambda: client.models.retrieve("gpt-4o"),
    "embeddings": lambda: client.embeddings.create(model="text-embedding-3-small", input="Hi"),
    "speech": lambda: client.audio.speech.create(model="tts-1", voice="alloy", input="Hi"),
    "transcription": lambda: client.audio.transcriptions.create(model="whisper-1", file=("a.wav", b"RIFF")),
}.items():
    refused(f"unknown model, {name}", openai.NotFoundError, "model_not_found", work)
refused("text longer than the context", openai.BadRequestError, "context_length_exceeded", lambda: client.chat.completions.create(model=MODEL, messages=[{"role": "user", "content": "word " * 60_000}]))
refused("the same in Responses", openai.BadRequestError, "context_length_exceeded", lambda: client.responses.create(model=MODEL, input="word " * 60_000))
refused("messages of a wrong kind", openai.BadRequestError, "invalid_request", lambda: client.chat.completions.create(model=MODEL, messages="hello"))
refused("a page that does not exist", openai.NotFoundError, "not_found", lambda: client.files.list())


def speech():
    sound = client.audio.speech.create(model=MODEL, voice="alloy", input="The library opens at nine in the morning.", response_format="wav").read()
    assert sound[:4] == b"RIFF", sound[:80]
    return sound


try:
    sound = speech()
except openai.BadRequestError as error:
    print("skip speech:", error.code)
    sound = None
if sound:
    check("speech, then transcription", lambda: has(client.audio.transcriptions.create(model=MODEL, file=("a.wav", sound)).text, "library"))
    check("transcription as plain text", lambda: has(client.audio.transcriptions.create(model=MODEL, file=("a.wav", sound), response_format="text"), "library"))
    check("transcription, streamed", lambda: has("".join(getattr(e, "delta", "") for e in client.audio.transcriptions.create(model=MODEL, file=("a.wav", sound), stream=True)), "library"))
    check("sound in a chat", lambda: has(client.chat.completions.create(model=MODEL, temperature=0, messages=[{"role": "user", "content": [{"type": "input_audio", "input_audio": {"data": base64.b64encode(sound).decode(), "format": "wav"}}, {"type": "text", "text": "Which place is mentioned?"}]}]).choices[0].message.content, "library"))
    refused("subtitles", openai.BadRequestError, "unsupported_format", lambda: client.audio.transcriptions.create(model=MODEL, file=("a.wav", sound), response_format="srt"))
    refused("a file that is no sound", openai.BadRequestError, "invalid_audio", lambda: client.audio.transcriptions.create(model=MODEL, file=("a.wav", b"not a sound")))

app("unload")
print("\nAll right" if not bad else f"\n{bad} failed")
sys.exit(bool(bad))
