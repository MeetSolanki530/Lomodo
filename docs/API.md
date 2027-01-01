# API

Lomodo runs a local server at `http://127.0.0.1:8080/v1` that works with the official OpenAI and Anthropic packages. The base URL and your key are at the top of the **API** tab in the **Playground**, or type `lomodo key`.

| Call | What works |
| --- | --- |
| `POST /v1/chat/completions` | Streaming, images, sound, tool calls, JSON by schema, thinking on or off, spoken answers as `wav` or `pcm16` |
| `POST /v1/responses` | The same, sound also as a data URL or an uploaded file, and `previous_response_id` to continue a conversation. Answers are kept for 30 days, or not at all with `store: false` |
| `GET`, `DELETE /v1/responses/{id}` | Read or delete a kept answer |
| `POST /v1/messages` | Anthropic Messages: streaming, images, tools, thinking, JSON by schema |
| `POST /v1/messages/count_tokens` | Length of a conversation in tokens |
| `POST /v1/embeddings` | One text or a list, as `float` or `base64` |
| `POST /v1/audio/transcriptions` | WAV, MP3, M4A, FLAC, OGG and WebM to text or JSON, also streamed. With Whisper and TinyASR also `srt`, `vtt`, and the time of each word |
| `POST /v1/audio/speech` | Text to speech with Kokoro as `mp3`, `wav`, `aac`, `flac` or `pcm`, with speed, also streamed. The names `tts-1` and `alloy` work too. A chat model that speaks gives `wav` or `pcm` |
| `GET /v1/audio/voices` | The voices that you can use |
| `POST /v1/images/generations` | Images from words: `size`, `n`, `quality`, `output_format`, `output_compression`, streamed with `partial_images`, and `steps`, `guidance`, `seed` and `negative_prompt` for local models. The image comes as `b64_json` |
| `POST /v1/images/edits` | An image from a picture and words, with `mask` and `strength` |
| `GET /v1/realtime` | Live voice over a WebSocket, with a model that speaks |
| `POST /v1/systemone` | Typed questions for decision models |
| `POST`, `GET`, `DELETE /v1/files` | Upload a recording once and ask about it several times. Files up to 100 MB, kept until you delete them or `expires_after` is over |
| `GET`, `POST /v1/agents` | List, create, change and delete agents. Changing them only works from this PC |
| `POST /v1/agents/{name}/runs` | Run an agent. The answer has every step, also streamed or in the background |
| `GET /v1/runs/{id}`, `POST /v1/runs/{id}/approve` | A run with its steps, and your yes or no to a tool that asks |
| `GET`, `POST`, `DELETE /v1/characters` | Your characters. To chat with one, send `character/` and its name as the model |
| `GET`, `POST`, `DELETE /v1/skills` | Your skills, in the forms of both packages. Requests use them with `container.skills` (Anthropic) or a shell tool with `skill_reference` (OpenAI Responses). Only their text is used, no code runs |
| `GET /v1/models` | The models on your PC, and which one is loaded |

The bar at the bottom of the window shows whether the API is on. Click it to open the **API** tab, where you can switch it off. In **Settings**, **Other apps and closing**, you choose whether it starts with the app.

Put the short name of a model in `model`; `lomodo list` shows the names. If that model isn't loaded, Lomodo loads it first. You can turn this off in Settings.

The examples use this client (`pip install openai`). Below each one is a real answer; the numbers in the last one are rounded.

```python
from openai import OpenAI

client = OpenAI(base_url="http://127.0.0.1:8080/v1", api_key="YOUR_API_KEY")
```

## Chat completions, streamed

```python
stream = client.chat.completions.create(
    model="gemma-4",
    messages=[{"role": "user", "content": "What does a tide table tell me? One sentence."}],
    stream=True,
)
for chunk in stream:
    if chunk.choices:
        print(chunk.choices[0].delta.content or "", end="")
```

```
A tide table tells you the predicted times and heights of high and low tides for a specific location.
```

## Responses, with memory

The second request only sends the id of the first answer. Lomodo remembers the rest. `effort: none` skips the thinking, for a faster answer.

```python
first = client.responses.create(
    model="gemma-4",
    input="My cat is called Pixel. Say hello to it.",
    reasoning={"effort": "none"},
)
second = client.responses.create(
    model="gemma-4",
    input="What is my cat called?",
    previous_response_id=first.id,
    reasoning={"effort": "none"},
)
print(second.output_text)
```

```
Based on what you just told me, your cat is called **Pixel**.
```

## JSON by schema

```python
import json

answer = client.responses.create(
    model="gemma-4",
    temperature=0,
    input="The dentist moved Priya to Thursday at 14:30, room 2.",
    text={"format": {
        "type": "json_schema",
        "name": "appointment",
        "schema": {
            "type": "object",
            "properties": {
                "name": {"type": "string"},
                "day": {"type": "string"},
                "time": {"type": "string"},
                "room": {"type": "integer"},
            },
            "required": ["name", "day", "time", "room"],
            "additionalProperties": False,
        },
    }},
)
print(json.loads(answer.output_text))
```

```
{'name': 'Priya', 'day': 'Thursday', 'time': '14:30', 'room': 2}
```

## Tool calls

The model says which function to call and with what. Your code runs it.

```python
answer = client.responses.create(
    model="gemma-4",
    input="Where is my parcel? The number is LX-20417.",
    tools=[{
        "type": "function",
        "name": "track_parcel",
        "description": "Find out where a parcel is",
        "parameters": {
            "type": "object",
            "properties": {"number": {"type": "string"}},
            "required": ["number"],
        },
    }],
)
for item in answer.output:
    if item.type == "function_call":
        print(item.name, item.arguments)
```

```
track_parcel {"number":"LX-20417"}
```

## Anthropic Messages

Use the address without `/v1` (`pip install anthropic`).

```python
from anthropic import Anthropic

claude_style = Anthropic(base_url="http://127.0.0.1:8080", api_key="YOUR_API_KEY")
message = claude_style.messages.create(
    model="gemma-4",
    max_tokens=500,
    messages=[{"role": "user", "content": "My sourdough did not rise. Name two likely reasons, a few words each."}],
)
print(message.content[0].text)
```

```
Here are two likely reasons, a few words each:

1. **No yeast activity**
2. **Too cold or inactive starter**
```

## Embeddings

```python
result = client.embeddings.create(
    model="all-minilm-l6-v2",
    input=["The boiler knocks at night", "Cold radiator in the hall"],
)
print(len(result.data), "texts,", len(result.data[0].embedding), "numbers each")
```

```
2 texts, 384 numbers each
```

## Text to speech, and back to text

```python
speech = client.audio.speech.create(
    model="kokoro", voice="af_heart", input="Hello from my own PC.", response_format="wav",
)
speech.write_to_file("speech.wav")

with open("speech.wav", "rb") as file:
    text = client.audio.transcriptions.create(model="cohere-transcribe-2.0-nano", file=file)
print(text.text)
```

```
Hello from my own PC.
```

## Subtitles with Whisper

`whisper-1`, the name OpenAI uses, stands for the Whisper model on your PC.

```python
with open("speech.wav", "rb") as file:
    print(client.audio.transcriptions.create(model="whisper-1", file=file, response_format="srt"))
```

```
1
00:00:00,000 --> 00:00:02,000
Hello from my own PC.
```

## Images

```python
import base64

result = client.images.generate(
    model="segmind-vega",
    prompt="A small harbour in the morning, watercolour",
    size="1024x1024",
    extra_body={"steps": 20, "seed": 42},
)
with open("harbour.png", "wb") as file:
    file.write(base64.b64decode(result.data[0].b64_json))
```

## Ask about a recording

This needs a chat model that can hear, such as LFM3 Omni.

```python
with open("speech.wav", "rb") as file:
    recording = client.files.create(file=file, purpose="user_data")

answer = client.responses.create(
    model="lfm3-omni",
    temperature=0,
    input=[{"role": "user", "content": [
        {"type": "input_audio", "file_id": recording.id},
        {"type": "input_text", "text": "What does the speaker say?"},
    ]}],
)
print(answer.output_text)
```

```
The speaker says, "Hello from my own PC."
```

## Decisions

For sorting, routing and yes or no checks (`pip install requests`).

```python
import requests

answer = requests.post(
    "http://127.0.0.1:8080/v1/systemone",
    headers={"Authorization": "Bearer YOUR_API_KEY"},
    json={
        "model": "d1-omni",
        "state": "The lamp arrived with a broken foot. This is my third email about it.",
        "questions": {
            "team": {
                "type": "choice",
                "instructions": "Which team should answer?",
                "criteria": {"returns": "Broken or wrong goods", "delivery": "Late or lost parcels"},
            },
        },
    },
)
print(answer.json()["answers"]["team"])
```

```
{'type': 'choice', 'choice': 'returns', 'probabilities': {'returns': 0.813, 'delivery': 0.187}, 'confidence': 0.627}
```

## Agents

Every agent is also a model. Its name is `agent/` and the name you gave it. This works with chat completions, Responses and Anthropic Messages, so also with the OpenAI Agents SDK and Google ADK. The **Code** button of an agent has a program for each of them.

```python
answer = client.responses.create(
    model="agent/boat-keeper",
    input="At which berth is the boat, and which file says so?",
)
print(answer.output_text)
```

```
The boat is at berth 27, and this information is in the file `boat.txt`.
```

To see the steps, run it at its own address:

```python
import requests

run = requests.post(
    "http://127.0.0.1:8080/v1/agents/boat-keeper/runs",
    headers={"Authorization": "Bearer YOUR_API_KEY"},
    json={"input": "At which berth is the boat, and which file says so?"},
).json()
for step in run["steps"]:
    print(step["type"], step["name"], step["status"])
```

```
agent boat-keeper completed
model gemma-4 completed
tool list_folder completed
model gemma-4 completed
tool search_files completed
model gemma-4 completed
```

Tools that ask first are refused when an agent is used as a model, because nobody can be asked there. At its own address the run waits, and you answer with `/v1/runs/{id}/approve`.
