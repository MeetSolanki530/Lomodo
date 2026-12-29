# Agents through the official packages of OpenAI and Anthropic: python tests/real/agents_client.py <address with /v1> <key> <model that sees, hears and speaks> <wav> <word in it>
# Makes an agent, uses it in every form the two APIs know, and deletes it.
import base64, json, struct, sys, zlib
import requests
from anthropic import Anthropic
from openai import OpenAI, APIError

URL, KEY, MODEL, WAV, WORD = sys.argv[1:6]
head = {"Authorization": f"Bearer {KEY}"}
openai = OpenAI(base_url=URL, api_key=KEY, max_retries=0)
claude = Anthropic(base_url=URL.removesuffix("/v1"), api_key=KEY, max_retries=0)


def png(colour, size=96):
    rows = b"".join(b"\0" + bytes(colour) * size for _ in range(size))
    part = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    return b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)) + part(b"IDAT", zlib.compress(rows)) + part(b"IEND", b"")


red = base64.b64encode(png((220, 20, 20))).decode()
sound = base64.b64encode(open(WAV, "rb").read()).decode()
bad = 0


def test(what):
    def run(work):
        global bad
        try:
            said = work()
            print("ok  ", what, "|", str(said).replace("\n", " ")[:90])
        except Exception as error:
            bad += 1
            print("FAIL", what, "|", type(error).__name__, str(error)[:300])
    return run


def need(good, said):
    assert good, said
    return said


def make(name, **more):
    answer = requests.post(f"{URL}/agents", headers=head, json={"name": name, "model": MODEL, "temperature": 0, "instructions": "You are a helper. Answer in one short sentence.", **more})
    answer.raise_for_status()


make("client-plain")
make("client-tools", instructions="Use calculate for every sum. Answer in one short sentence.", tools=[{"name": "calculate"}])
try:
    plain, tools = "agent/client-plain", "agent/client-tools"

    @test("is in the list of models")
    def _(): return need({plain, tools} <= {m.id for m in openai.models.list()}, "missing")

    @test("chat completions, with a tool behind it")
    def _(): return need("437" in (t := openai.chat.completions.create(model=tools, messages=[{"role": "user", "content": "19 * 23?"}]).choices[0].message.content), t)

    @test("chat completions, streamed, with usage")
    def _():
        text, usage = "", None
        for part in openai.chat.completions.create(model=tools, stream=True, stream_options={"include_usage": True}, messages=[{"role": "user", "content": "31 * 17?"}]):
            usage = part.usage or usage
            for c in part.choices: text += c.delta.content or ""
        return need("527" in text and usage.total_tokens > 0, text)

    @test("chat completions: a picture")
    def _(): return need("red" in (t := openai.chat.completions.create(model=plain, messages=[{"role": "user", "content": [{"type": "image_url", "image_url": {"url": f"data:image/png;base64,{red}"}}, {"type": "text", "text": "Which colour is this?"}]}]).choices[0].message.content).lower(), t)

    @test("chat completions: a recording")
    def _(): return need(WORD in (t := openai.chat.completions.create(model=plain, messages=[{"role": "user", "content": [{"type": "input_audio", "input_audio": {"data": sound, "format": "wav"}}, {"type": "text", "text": "Write down the words of this recording."}]}]).choices[0].message.content).lower(), t)

    spoken = None

    @test("chat completions: a spoken answer")
    def _():
        global spoken
        spoken = openai.chat.completions.create(model=plain, modalities=["text", "audio"], audio={"voice": "alloy", "format": "wav"}, messages=[{"role": "user", "content": "Tell me the colour of grass."}]).choices[0].message.audio
        data = base64.b64decode(spoken.data)
        return need(data[:4] == b"RIFF" and len(data) > 20_000 and "green" in spoken.transcript.lower(), spoken.transcript)

    @test("chat completions: goes on after a spoken answer")
    def _(): return need("green" in (t := openai.chat.completions.create(model=plain, messages=[{"role": "user", "content": "Tell me the colour of grass."}, {"role": "assistant", "audio": {"id": spoken.id}}, {"role": "user", "content": "Repeat the colour you just named."}]).choices[0].message.content).lower(), t)

    @test("chat completions: a spoken answer, streamed")
    def _():
        text, data = "", b""
        for part in openai.chat.completions.create(model=plain, stream=True, modalities=["text", "audio"], audio={"voice": "alloy", "format": "pcm16"}, messages=[{"role": "user", "content": "Tell me the colour of snow."}]):
            for c in part.choices:
                audio = c.delta.audio
                text += (audio and audio.transcript) or ""
                data += base64.b64decode((audio and audio.data) or "")
        return need("white" in text.lower() and len(data) > 20_000, (text, len(data)))

    @test("the same without an agent")
    def _():
        audio = openai.chat.completions.create(model=MODEL, modalities=["text", "audio"], audio={"voice": "alloy", "format": "wav"}, messages=[{"role": "user", "content": "Tell me the colour of snow."}]).choices[0].message.audio
        return need(base64.b64decode(audio.data)[:4] == b"RIFF", audio.transcript)

    @test("Responses, and going on with previous_response_id")
    def _():
        first = openai.responses.create(model=plain, input="My boat is called Kestrel. Greet it.")
        return need("kestrel" in (t := openai.responses.create(model=plain, input="What is my boat called?", previous_response_id=first.id).output_text).lower(), t)

    @test("Responses: a picture and a recording")
    def _():
        see = openai.responses.create(model=plain, input=[{"role": "user", "content": [{"type": "input_image", "image_url": f"data:image/png;base64,{red}"}, {"type": "input_text", "text": "Which colour is this?"}]}]).output_text
        hear = openai.responses.create(model=plain, input=[{"role": "user", "content": [{"type": "input_audio", "audio_url": f"data:audio/wav;base64,{sound}"}, {"type": "input_text", "text": "Write down the words of this recording."}]}]).output_text
        return need("red" in see.lower() and WORD in hear.lower(), (see, hear))

    @test("Responses, streamed")
    def _():
        with openai.responses.stream(model=tools, input="12 * 12?") as stream:
            kinds = [e.type for e in stream]
            text = stream.get_final_response().output_text
        return need("144" in text and kinds[0] == "response.created" and kinds[-1] == "response.completed", (text, kinds))

    @test("Anthropic Messages, with a system text")
    def _():
        m = claude.messages.create(model=tools, max_tokens=300, system="Always end with the word ahoy.", messages=[{"role": "user", "content": "14 * 14?"}])
        return need("196" in m.content[0].text and m.stop_reason == "end_turn" and m.usage.output_tokens > 0, m.content[0].text)

    @test("Anthropic Messages: a picture")
    def _(): return need("red" in (t := claude.messages.create(model=plain, max_tokens=300, messages=[{"role": "user", "content": [{"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": red}}, {"type": "text", "text": "Which colour is this?"}]}]).content[0].text).lower(), t)

    @test("Anthropic Messages, streamed")
    def _():
        with claude.messages.stream(model=tools, max_tokens=300, messages=[{"role": "user", "content": "15 * 15?"}]) as stream:
            text = "".join(stream.text_stream)
            return need("225" in text and stream.get_final_message().stop_reason == "end_turn", text)

    @test("errors have a code")
    def _():
        found = []
        for ask in [dict(model="agent/nobody", messages=[{"role": "user", "content": "x"}]), dict(model=plain, messages=[{"role": "user", "content": "x"}], tools=[{"type": "function", "function": {"name": "a", "parameters": {}}}]), dict(model=plain, messages=[{"role": "assistant", "content": "x"}])]:
            try: openai.chat.completions.create(**ask)
            except APIError as error: found.append(error.code)
        return need(found == ["agent_not_found", "agent_not_supported", "invalid_input"], found)
finally:
    for name in ("client-plain", "client-tools"):
        requests.delete(f"{URL}/agents/{name}", headers=head)
print(f"\n{bad} failed" if bad else "\nall right")
sys.exit(bool(bad))
