"""Sound in OpenAI's official Python client: transcription, uploaded files and audio understanding.

python openai_audio.py <address with /v1> <key> <whisper model> <model that chats and hears> <wav> <words in it, by comma> [other formats of the same recording...]
"""
import base64, io, json, math, random, struct, sys, wave
from pathlib import Path

import openai

address, key, whisper, chat, wav, expected, *others = sys.argv[1:]
client = openai.OpenAI(base_url=address, api_key=key, max_retries=0)
words = expected.lower().split(",")
failed = 0


def check(name, ok, shown=""):
    global failed
    failed += not ok
    print(f"{'ok  ' if ok else 'FAIL'} {name}: {str(shown)[:170]!r}", flush=True)


NUMBERS = {"nine": "9", "twelve": "12"}


def heard(text):
    """A model may write a number as a word or as digits; both are right."""
    return all(word in text.lower() or NUMBERS.get(word, word) in text for word in words)


def refused(name, status, code, call):
    try:
        check(name, False, call())
    except openai.APIStatusError as error:
        check(name, (error.status_code, error.code) == (status, code), f"{error.status_code} {error.code} {error.body and error.body.get('message')}")


def make(samples, rate=16000):
    out = io.BytesIO()
    with wave.open(out, "wb") as file:
        file.setnchannels(1), file.setsampwidth(2), file.setframerate(rate)
        file.writeframes(struct.pack(f"<{len(samples)}h", *samples))
    return out.getvalue()


def write(file, **more):
    return client.audio.transcriptions.create(model=whisper, file=file, **more)


# Transcription
data = Path(wav).read_bytes()
check("json", heard(write(("a.wav", data)).text))
check("text", heard(write(("a.wav", data), response_format="text")))
check("whisper-1", heard(client.audio.transcriptions.create(model="whisper-1", file=("a.wav", data)).text))
srt = write(("a.wav", data), response_format="srt")
check("srt", srt.startswith("1\n00:00:00,") and " --> " in srt and heard(srt), srt)
vtt = write(("a.wav", data), response_format="vtt")
check("vtt", vtt.startswith("WEBVTT\n\n00:00:00.") and heard(vtt), vtt)
full = write(("a.wav", data), response_format="verbose_json", timestamp_granularities=["word", "segment"])
check("verbose_json", heard(full.text) and full.language == "english" and full.segments[0].end > 1, [(w.word, w.start, w.end) for w in full.words])
check("words in order", all(a.start <= b.start for a, b in zip(full.words, full.words[1:])) and " ".join(w.word for w in full.words) == full.text, full.text)
events = list(write(("a.wav", data), stream=True))
check("stream", events[-1].type == "transcript.text.done" and "".join(e.delta for e in events[:-1]) == events[-1].text and heard(events[-1].text), [e.type for e in events])
check("language and prompt", heard(write(("a.wav", data), language="en", prompt="An office note.").text))
for path in others:
    check(f"format {Path(path).suffix}", heard(write((Path(path).name, Path(path).read_bytes())).text))
random.seed(5)
check("silence gives nothing", write(("s.wav", make([0] * 48000))).text == "")
for name, samples in {
    "noise": [random.randint(-4000, 4000) for _ in range(48000)],
    "a tone": [int(9000 * math.sin(i * 440 * 2 * math.pi / 16000)) for i in range(48000)],
    "a very short click": [9000] * 80,
}.items():
    check(f"{name} does no harm", len(write(("n.wav", make(samples))).text) < 80, write(("n.wav", make(samples))).text)
refused("a text file", 400, "invalid_audio", lambda: write(("a.wav", b"this is no sound at all")))
refused("a broken mp3", 400, "invalid_audio", lambda: write(("a.mp3", b"ID3" + bytes(500))))
refused("an empty file", 400, "invalid_audio", lambda: write(("a.wav", b"")))
refused("an unknown language", 400, "invalid_language", lambda: write(("a.wav", data), language="xx"))
refused("an unknown format", 400, "unsupported_format", lambda: write(("a.wav", data), response_format="diarized_json"))
refused("chat with Whisper", 400, "chat_not_supported", lambda: client.chat.completions.create(model=whisper, messages=[{"role": "user", "content": "Hi"}]))
check("still well afterwards", heard(write(("a.wav", data)).text))

# Files
file = client.files.create(file=("note.wav", data), purpose="user_data")
check("upload", file.bytes == len(data) and file.purpose == "user_data" and file.id.startswith("file-"), file)
check("in the list", file.id in [f.id for f in client.files.list(purpose="user_data")])
check("same content", client.files.content(file.id).read() == data and client.files.retrieve(file.id).filename == "note.wav")
refused("another purpose", 400, "invalid_purpose", lambda: client.files.create(file=("a.jsonl", b"{}"), purpose="batch"))

# Audio understanding, as in OpenAI's guide
question = "Write down exactly what is said in this recording."
with wave.open(io.BytesIO(data)) as sound:
    rate, pcm = sound.getframerate(), sound.readframes(sound.getnframes())


def ask(audio, text=question, **more):
    return client.responses.create(model=chat, reasoning={"effort": "none"}, temperature=0, input=[{"role": "user", "content": [{"type": "input_audio", **audio}, {"type": "input_text", "text": text}]}], **more)


def link(kind, content):
    return {"audio_url": f"data:{kind};base64,{base64.b64encode(content).decode()}"}


first = ask({"file_id": file.id})
check("file_id", heard(first.output_text), first.output_text)
again = client.responses.create(model=chat, previous_response_id=first.id, reasoning={"effort": "none"}, temperature=0, input="Which colour was mentioned in the recording? One word.")
check("the next turn still hears it", "blue" in again.output_text.lower() if "blue" in words else bool(again.output_text), again.output_text)
check("data URL", heard(ask(link("audio/wav", data)).output_text))
raw = ask({**link("audio/pcm", pcm), "format": {"type": "audio/pcm", "sample_rate": rate}})
check(f"plain samples at {rate}", heard(raw.output_text), raw.output_text)
kinds = {".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".mp4": "audio/mp4", ".webm": "audio/webm", ".ogg": "audio/ogg", ".flac": "audio/flac"}
for path in others:
    said = ask(link(kinds[Path(path).suffix], Path(path).read_bytes())).output_text
    check(f"data URL {Path(path).name}", heard(said), said)
said = client.chat.completions.create(model=chat, temperature=0, extra_body={"chat_template_kwargs": {"enable_thinking": False}}, messages=[{"role": "user", "content": [
    {"type": "input_audio", "input_audio": {"data": base64.b64encode(data).decode(), "format": "wav"}}, {"type": "text", "text": question}]}]).choices[0].message.content
check("chat completions", heard(said), said)
streamed = [e for e in ask({"file_id": file.id}, stream=True)]
check("streamed answer", streamed[-1].type == "response.completed" and heard(streamed[-1].response.output_text))


def link_part(content):
    return {"type": "input_audio", **link("audio/wav", content)}


def respond(items, **more):
    return client.responses.create(model=chat, reasoning={"effort": "none"}, temperature=0, input=items, **more)


check("the type of a normal file in 'format'", heard(ask({**link("audio/wav", data), "format": {"type": "audio/wav"}}).output_text))
check("cache options", heard(ask({"file_id": file.id, "prompt_cache_breakpoint": {"mode": "explicit"}}, extra_body={"prompt_cache_options": {"mode": "explicit"}}).output_text))
check("the older form", heard(ask({"input_audio": {"data": base64.b64encode(data).decode(), "format": "wav"}}).output_text))
raw_file = client.files.create(file=("note.pcm", pcm), purpose="user_data", expires_after={"anchor": "created_at", "seconds": 3600})
check("a file ends when asked", raw_file.expires_at == raw_file.created_at + 3600 and file.expires_at is None, raw_file)
said = ask({"file_id": raw_file.id, "format": {"type": "audio/pcm", "sample_rate": rate}}).output_text
check("an uploaded .pcm file", heard(said), said)
refused("an uploaded .pcm file without a rate", 400, "invalid_audio", lambda: ask({"file_id": raw_file.id}))
client.files.delete(raw_file.id)
check("sound after the text, with instructions", heard(respond([{"role": "user", "content": [{"type": "input_text", "text": question}, link_part(data)]}], instructions="You write down recordings word for word.").output_text))
other = client.audio.speech.create(model=chat, voice="alloy", input="The train to Paris leaves at seven.", response_format="wav").read()
both = respond([{"role": "user", "content": [{"type": "input_text", "text": "First recording:"}, link_part(data), {"type": "input_text", "text": "Second recording:"}, link_part(other), {"type": "input_text", "text": "Write down what is said in each recording."}]}]).output_text
check("two recordings in one question", heard(both) and "train" in both.lower(), both)
turn = respond([{"role": "user", "content": [link_part(other), {"type": "input_text", "text": "Now this second recording. Where does the train go?"}]}], previous_response_id=first.id)
check("another recording in the next turn", "paris" in turn.output_text.lower(), turn.output_text)
schema = {"type": "object", "properties": {"text": {"type": "string"}}, "required": ["text"], "additionalProperties": False}
shaped = client.responses.create(
    model=chat, reasoning={"effort": "none"}, temperature=0, text={"format": {"type": "json_schema", "name": "written", "schema": schema, "strict": True}},
    input=[{"role": "user", "content": [{"type": "input_audio", "file_id": file.id}, {"type": "input_text", "text": question}]}]).output_text
check("JSON by schema", list(json.loads(shaped)) == ["text"] and heard(shaped), shaped)
tool = {"type": "function", "name": "save_note", "description": "Saves the words of a recording", "parameters": schema, "strict": True}
called = [i for i in respond([{"role": "user", "content": [link_part(data), {"type": "input_text", "text": "Save what is said in this recording as a note."}]}], tools=[tool], tool_choice="required").output if i.type == "function_call"]
check("a tool call about sound", bool(called) and heard(called[0].arguments), called and called[0].arguments)
play = {**tool, "name": "get_recording", "description": "Gets the newest recording", "parameters": {"type": "object", "properties": {}, "required": [], "additionalProperties": False}}
result = respond([{"role": "user", "content": "Get the newest recording and write down exactly what is said in it."}, {"type": "function_call", "call_id": "c1", "name": "get_recording", "arguments": "{}"},
    {"type": "function_call_output", "call_id": "c1", "output": [link_part(data)]}], tools=[play]).output_text
check("sound in the result of a tool", heard(result), result)
refused("a data URL over 50 MB", 400, "audio_too_large", lambda: ask(link("audio/wav", make([1] * 20_000_000))))
halves = [link_part(make([1] * 17_500_000)) for _ in range(2)]
refused("two recordings that are too large together", 400, "audio_too_large", lambda: respond([{"role": "user", "content": halves}]))
refused("plain samples without a rate", 400, "invalid_audio", lambda: ask(link("audio/pcm", pcm)))
refused("a rate that is too low", 400, "invalid_audio", lambda: ask({**link("audio/pcm", pcm), "format": {"type": "audio/pcm", "sample_rate": 4000}}))
refused("a web address", 400, "invalid_audio", lambda: ask({"audio_url": "https://example.com/a.mp3"}))
refused("a file that is not there", 404, "file_not_found", lambda: ask({"file_id": "file-000000000000000000000000"}))
refused("no sound in the data URL", 400, "invalid_audio", lambda: ask(link("audio/webm", b"no sound")))
large = client.files.create(file=("large.wav", make([1] * 34_000_000)), purpose="user_data")
refused("too much sound", 400, "audio_too_large", lambda: ask({"file_id": large.id}))
check("removed", client.files.delete(large.id).deleted and client.files.delete(file.id).deleted)
refused("a removed file", 404, "file_not_found", lambda: client.files.retrieve(file.id))
refused("the next turn without its file", 404, "file_not_found", lambda: client.responses.create(model=chat, previous_response_id=first.id, input="And now?"))
print(f"\n{failed} failed" if failed else "\nall passed")
sys.exit(failed > 0)
