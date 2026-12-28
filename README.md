<p align="center"><img src="core/icons/128x128.png" alt="Lomodo logo" width="96"></p>

# Lomodo

Lomodo is a Windows app for running open GGUF models on your own PC.
You can chat with them, or use them from other apps through a local API.

[Download](#download) | [Start a model](#start-a-model) | [Features](#features) | [API](#api) | [Terminal](#terminal) | [Questions](#questions)

![Lomodo, a local LLM chat app for Windows, answering a question with Gemma 4](docs/chat.png)

## Download

Get the setup file from the [latest release](https://github.com/MeetSolanki530/Lomodo/releases/latest) (about 1.5 GB) and run it. llama.cpp, whisper.cpp and CUDA are included, so there is nothing else to install.

The file isn't signed yet, so Windows may show a warning. Click **More info**, then **Run anyway**.

You need Windows 10 or 11 (64-bit). An NVIDIA card is recommended. Without one, models run on the processor, which is slower.

## Start a model

1. Open Lomodo from the Start menu.
2. Go to **Models**, search for a model, choose a size and click **Download**.
3. Open **Chat**, click **Choose a model** next to the message box and pick it. When it has loaded, start chatting. The **Talk**, **Transcribe**, **Embeddings** and **Decisions** pages list the models that fit them, so you can also load one there.

## Features

### Chat with text, images and sound

Paste a picture, attach a recording or talk into the microphone, if the model can use them. You see the model's thinking, its speed, and how much of your GPU and memory is in use. Formulas, tables and code are formatted.

Thinking is set in the menu of the model: on or off, or low, medium and high for models with levels.

![Reading a receipt from a photo with a local vision model](docs/picture.png)

### Talk to a model

Call a model on the **Talk** page and speak with it. It answers about a second after your last word, and you can interrupt it by speaking. After the call you can save it as a chat and go on in writing.

LFM3 Omni answers with its own voice, in 18 languages such as English, Spanish and Arabic. For models that only hear, such as Gemma 4, Windows reads the answers aloud.

![Voice call with LFM3 Omni running on a local GPU](docs/talk.png)

### Find GGUF models on Hugging Face

The search leaves out models that Lomodo can't run, and models that are too large for your PC. The table shows what each one would run on: your graphics card, or partly the processor, which is slower.

![Searching Hugging Face for GGUF models and choosing a quantization](docs/models.png)

### Speech to text with Whisper

Choose a recording or make one, and Lomodo writes it down on your PC. Long recordings work too. You can copy the text or save it as a file.

Whisper runs on the graphics card, or on the processor if you don't have one. The smallest Whisper is a download of 32 MB. Other speech models, such as Cohere Transcribe and Qwen3-ASR, work as well.

![Transcribing a recording offline](docs/transcribe.png)

### Embeddings: search by meaning

Compare a question with a list of texts. The closest meaning comes first, even when the words are different.

![Semantic search with a local embedding model](docs/embeddings.png)

### Decision models: classify a text

Ask a yes or no question, let the model pick one of several answers, or place the text on a scale. You get a probability for each answer.

![Sorting a customer message with a decision model](docs/decisions.png)

### Test the API inside the app

The **API** page has every call with its fields. Write a request, press **Send** to try it on your model, and copy the same request as Python, JavaScript or curl.

![Trying the OpenAI Responses API on a local model](docs/api.png)

## API

Lomodo runs a local server at `http://127.0.0.1:8080/v1` that works with the official OpenAI and Anthropic packages. Your key is on the **API** page, or type `lomodo key`.

| Call | What works |
| --- | --- |
| `POST /v1/chat/completions` | Streaming, images, sound, tool calls, JSON by schema, thinking on or off |
| `POST /v1/responses` | The same, sound also as a data URL or an uploaded file, and `previous_response_id` to continue a conversation. Answers are kept for 30 days, or not at all with `store: false` |
| `GET`, `DELETE /v1/responses/{id}` | Read or delete a kept answer |
| `POST /v1/messages` | Anthropic Messages: streaming, images, tools, thinking, JSON by schema |
| `POST /v1/messages/count_tokens` | Length of a conversation in tokens |
| `POST /v1/embeddings` | One text or a list, as `float` or `base64` |
| `POST /v1/audio/transcriptions` | WAV, MP3, M4A, FLAC, OGG and WebM to text or JSON, also streamed. With Whisper also `srt`, `vtt`, and the time of each word |
| `POST /v1/audio/speech` | Text to speech as `wav` or `pcm`, with a model that speaks |
| `GET /v1/realtime` | Live voice over a WebSocket, with a model that speaks |
| `POST /v1/systemone` | Typed questions for decision models |
| `POST`, `GET`, `DELETE /v1/files` | Upload a recording once and ask about it several times. Files up to 100 MB, kept until you delete them or `expires_after` is over |
| `GET /v1/models` | The models on your PC, and which one is loaded |

Put the short name of a model in `model`; `lomodo list` shows the names. If that model isn't loaded, Lomodo loads it first. You can turn this off in Settings.

The examples use this client (`pip install openai`). Below each one is a real answer; the numbers in the last one are rounded.

```python
from openai import OpenAI

client = OpenAI(base_url="http://127.0.0.1:8080/v1", api_key="YOUR_API_KEY")
```

### Chat completions, streamed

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

### Responses, with memory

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

### JSON by schema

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

### Tool calls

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

### Anthropic Messages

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

### Embeddings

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

### Text to speech, and back to text

```python
speech = client.audio.speech.create(
    model="lfm3-omni", voice="alloy", input="Hello from my own PC.", response_format="wav",
)
speech.write_to_file("speech.wav")

with open("speech.wav", "rb") as file:
    text = client.audio.transcriptions.create(model="cohere-transcribe-2.0-nano", file=file)
print(text.text)
```

```
Hello from my own PC.
```

### Subtitles with Whisper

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

### Ask about a recording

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

### Decisions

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

## Terminal

The setup adds the `lomodo` command.

| Command | What it does |
| --- | --- |
| `lomodo pull unsloth/gemma-4-E2B-it-GGUF:Q3_K_M` | Download a model from Hugging Face |
| `lomodo list`, `lomodo show gemma-4` | The models on your PC, and the details of one |
| `lomodo run gemma-4` | Chat in the terminal |
| `lomodo run gemma-4 "Why do onions make me cry?"` | Get one answer |
| `lomodo serve` | Run the API without a window |
| `lomodo load gemma-4`, `lomodo unload` | Load a model, or free the memory |
| `lomodo status` | What is loaded, and the memory in use |
| `lomodo rm gemma-4` | Delete a model |

## Questions

**Does it work offline?** Yes. You only need the internet to find and download models.

**Where are my chats?** On your PC, in `%USERPROFILE%\.lomodo`, together with your models and settings.

**Which models can I run?** GGUF models that llama.cpp supports, such as Gemma, Qwen and LFM. A model that is larger than your graphics card's memory runs partly on the processor. Whisper models run with whisper.cpp; under **Models**, choose **Speech to text** as the kind to find them.

**Does a model stay in memory?** It is unloaded when you haven't used it for 5 minutes, and loads again with your next message or request. In **Settings** you can choose another time, or never.

**Can other devices use the API?** Yes, if you allow it on the **API** page. They need your key.

**Does it keep running when I close the window?** Only if you want. In **Settings**, set **Closing the window** to **Keeps the API running**. Lomodo then stays next to the clock.

## Build it yourself

You need Node 26, Rust and the Visual C++ Build Tools.

```
cd app
npm install
npm run dev
```

`npm run installer` makes the setup file. If something doesn't work, please [open an issue](https://github.com/MeetSolanki530/Lomodo/issues).

## Licence

[MIT](LICENSE). Models have their own licences.
