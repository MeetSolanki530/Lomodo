<p align="center"><img src="core/icons/128x128.png" alt="Lomodo logo" width="96"></p>

# Lomodo

Lomodo is a Windows app for running open GGUF models on your own PC.
You can chat with them, or use them from other apps through a local API.

[Download](#download) | [Start a model](#start-a-model) | [Features](#features) | [API](#api) | [Terminal](#terminal) | [Questions](#questions)

![Lomodo, a local LLM chat app for Windows, answering a question with Qwen3.5](docs/chat.png)

## Download

Get the setup file from the [latest release](https://github.com/MeetSolanki530/Lomodo/releases/latest) (about 1.6 GB) and run it. llama.cpp, whisper.cpp and CUDA are included, two small models for speech to text, and Python and Node.js for programs of skills. There is nothing else to install.

The file isn't signed yet, so Windows may show a warning. Click **More info**, then **Run anyway**.

You need Windows 10 or 11 (64-bit). An NVIDIA card is recommended. Without one, models run on the processor, which is slower.

New versions: Lomodo looks for them on GitHub when it opens and once a day. It downloads and installs one only when you say so, under **Settings**, **Updates**. You can turn the check off there.

## Start a model

1. Open Lomodo from the Start menu. The first time, a few short screens ask for your name and offer a first model. You can skip them.
2. For another model go to **Find models**, search, choose a size and click **Download**. A small card shows the progress on every page.
3. Click **New chat**, then **Choose a model** at the top left, and pick it. When it has loaded, start chatting. What you downloaded is under **My models**. There you can also choose a model that loads by itself when Lomodo starts.

**Playground** in the menu holds the other tools as tabs: **Characters**, **Agents**, **Tools**, **Skills**, **Transcribe**, **Text to speech**, **Find by meaning**, **Sort texts** and **API**.

## Features

### Chat with text, images and sound

Paste a picture, attach a recording or talk into the microphone, if the model can use them. You see the model's thinking, its speed, and how much of your GPU and memory is in use. Formulas, tables and code are formatted.

You can change a question and ask it again, or go on from any earlier answer in a new chat, which shows where it was branched from.

Add text, Markdown, code, PDF and Word files with **+**. They may fill half of the context, and the app says so when a file is too long. Scanned pages have no text, so they can't be read yet.

Ask for a file, such as "make a CSV of these prices", and the model writes one that you can look at and save. The answer shows the tool it used, what it sent, and what the app made of it.

Rate an answer with a thumb up or down. You can say what should be different, for all answers or only for questions like this one. Your wishes go into later questions on your PC. The model file itself doesn't change. Take a rating back at the answer itself. In **Settings** you can switch this off, or save your ratings for training a model with other tools.

### Tools in chats

Type `@` in the message to pick a tool: web search, a web page, YouTube, the weather, dates, or a calculator. Tools that you add under **Tools** in the **Playground**, such as MCP servers, are in the same list.

The model can also choose a tool by itself. It reads what each one is for and decides whether your question needs it. Small models sometimes choose the wrong one, so for something important pick the tool yourself. Before anything goes to the internet it asks you, and shows what it wants to send. In **Settings**, **Tools in chats**, you choose which tools it may use, and whether it asks.

![The model asks before it looks up the weather](docs/tools.png)

Web search uses DuckDuckGo, and the weather comes from Open-Meteo. For YouTube, the model reads the public page of the video: title, channel, description and chapters. It doesn't know what is said in the video. If you have a web service that gives transcripts, add its address under **Tools** as a web request. The model can then sum up the video itself. Small models can still misread a page, so open the source when it matters.

### Thinking

Thinking is set in the menu of the model: on or off, or low, medium and high for models with levels.

![Reading a receipt from a photo with a local vision model](docs/picture.png)

### Make it look the way you like

Under **Settings > Appearance** you write the first name for the greeting, and choose the theme, the colour, the text size and width of chats, one of six fonts, and higher contrast. Drag the border between two areas to make one wider. Messages can stand in bubbles, like in a messenger, or like a page with the questions as headings. If you want, each one shows its time and how long the answer took.

![The same chat in six colours, dark and light](docs/colours.png)

From 23 December to 1 January it snows on an empty chat, and the logo wears a cap. Take some snow with the mouse and throw it. The switch at the top right turns all of this off. It never runs while a model loads or answers.

### Skills

A skill is a page of instructions for one kind of work, such as "turn a receipt into a table". It is a folder with a `SKILL.md`, the [open format](https://agentskills.io) that other tools use too. Write your own under **Skills**, or add one from a file or folder. You see everything in it before it is switched on.

Type `/` in a chat to pick one, or just name it: "use the short mail skill on this". The model also reads the description of each skill and can open one by itself; for each skill you can switch that off. The answer says which one it used. An agent can have skills beside its tools. Skills in `.agents\skills` in your user folder are found too, and stay off until you switch them on.

A skill can bring programs, in Python, JavaScript or PowerShell. The model runs them in chats and as an agent, and Lomodo asks you each time and shows what will run. When a program needs a package, such as `pyyaml`, it asks to install that too. If something fails, you see the reason, and the model tells you what is missing.

These programs run in a box. Windows lets them read your files and use the internet, but not change anything outside of Lomodo's `box` folder. Packages go there as well, so Python and Node.js on your PC stay as they are. What a program makes, such as a table, is saved in your downloads. **Settings**, **Engine and graphics card** lists the packages, and removes one or all of them.

For an agent you can allow the programs of a skill for good. Then they also run when another app asks the agent through the API. Bash scripts (`.sh`) can't run in the box.

### Characters

A character is somebody to chat with: a teacher who only speaks German, a ship's captain, a job interviewer. In the **Playground**, under **Characters**, you say who it is, how it speaks and what it never does, and try it beside the form while you write. A few examples of its answers help most.

Give it an emoji, a picture or letters as its face. Character cards from apps such as SillyTavern can be opened (PNG or JSON, versions 1 to 3), and yours can be saved as one. Lorebooks are not supported.

Other apps can chat with it too: send `character/` and its name as the model, in the form of OpenAI or Anthropic.

![Chatting with a character, a ship's captain, on a local model](docs/characters.png)

### Projects

A project keeps chats together with instructions, files, skills and tools that count for all of them. The model reads the whole text of the files with each question, so only a few pages fit with the usual context.

### Talk to a model

Call a model on the **Call** page and speak with it. It answers about a second after your last word, and you can interrupt it by speaking. The call fills the window, with captions, a box to type names or numbers, and the response time. In the settings of the call you choose the voice and how fast it speaks, also while you talk. On another page, or over other programs, the call goes on in a small window. Every call is kept with its sound among the chats in the menu, and you can go on in writing.

LFM3 Omni answers with its own voice, female or male, in 18 languages such as English, Spanish and Arabic. For models that only hear, such as Gemma 4, Windows reads the answers aloud. These can also think before they answer.

![Voice call with LFM3 Omni running on a local GPU](docs/talk.png)

### Build agents

An agent is a model with a task, tools and other agents to help it. You build it on a canvas: add an agent, hang tools below it, and draw a line to the next agent. A double click opens a part with its input, its settings and its output.

![An agent on the canvas asks before it writes a file](docs/agents.png)

Press **Run agent** and watch what it does. **Logs** shows what the model was asked, what each tool gave back and how long it took. You can change a result and run again from that step, or run one part alone. While you test, a tool can give a fixed answer, or be switched off. **Runs** keeps every run for 30 days, also those of other apps.

- Tools: files in one folder, web pages, sums, PowerShell, your own web services, and [MCP](https://modelcontextprotocol.io) servers.
- Agents can hand a conversation over, give each other single jobs, or work in a fixed order or in rounds.
- Tools that write, run or send something ask you first. You can turn that off for each tool.

Small models make mistakes, such as a wrong number in a file. Look at the steps before you rely on a result.

### The icon next to the clock

Right-click it to load or unload a model, to pause the server for other apps, to copy its base URL and key, or to open the logs.

![The menu of the icon next to the clock, with models and the server](docs/tray.png)

### Logs

**Settings**, **Logs** shows what the app, the API and the engine do, while it happens. You can show only problems, or search. Your key and the texts of your chats are not written there. The files are in `%USERPROFILE%\.lomodo\logs`.

![Requests of other apps to the local API, with status and time](docs/logs.png)

### Write in any program by speaking

Switch on **Dictation** in **Settings**. Then hold **Ctrl** and **Win** in any program, speak, and let go: your words are typed where the cursor is. If you press the two keys only once, Lomodo writes while you speak, until you press them again or click **End**.

A small bar shows that it is listening. A small speech model that comes with Lomodo does the writing on your PC, and stays in the memory while dictation is on. You can choose another one, the language and other keys.

![The bar while you dictate, pause, and while Whisper loads](docs/dictation.png)

### Find GGUF models on Hugging Face

The search leaves out models that Lomodo can't run, and models that are too large for your PC. The table shows what each one would run on: your graphics card, or partly the processor, which is slower.

![Searching Hugging Face for GGUF models and choosing a quantization](docs/models.png)

### Speech to text with Whisper and TinyASR

Choose a recording or make one, and Lomodo writes it down on your PC. Long recordings work too. You can copy the text or save it as a file.

The smallest Whisper and TinyASR come with Lomodo. Whisper knows 99 languages and runs on the graphics card, or on the processor if you don't have one.

[TinyASR](https://huggingface.co/TelegramMessenger/TinyASR) from Telegram only needs the processor, so the graphics card stays free for your chat model. It has 38 files of 30 to 40 MB for 75 languages, among them Hindi, Gujarati, Tamil, Arabic, Chinese and Japanese. The one for English, Spanish, Italian and Portuguese is there from the start. Find the others under **Find models**.

The language is found by itself. Languages that sound alike, such as Hindi and Urdu, are sometimes mixed up, so you can choose it on the page. Other speech models, such as Cohere Transcribe and Qwen3-ASR, work as well.

![Transcribing a recording offline](docs/transcribe.png)

### Text to speech with Kokoro

**Text to speech** reads any text aloud with the voices of Windows, or with Kokoro, which sounds much more natural. Kokoro is a download of 270 MB with 28 English voices, and reads English only. Other voice models are under **Find models**, kind **Text to speech**. Save the result as MP3 or WAV.

It runs beside your chat model, and loads when there is something to read. In the list of models at the bottom left, and under **My models**, you can load and stop it yourself. When the graphics card has 1.7 GB free it uses that, and otherwise the processor. Measured on an RTX 3050 Ti: a minute of speech takes about 8 seconds on the card, and about 30 seconds on the processor.

![Reading a text aloud with Kokoro on this PC](docs/speech.png)

### Embeddings: search by meaning

On **Find by meaning**, compare a question with a list of texts. The closest meaning comes first, even when the words are different.

![Semantic search with a local embedding model](docs/embeddings.png)

### Decision models: classify a text

On **Sort texts**, ask a yes or no question, let the model pick one of several answers, or place the text on a scale. You get a probability for each answer.

![Sorting a customer message with a decision model](docs/decisions.png)

### Test the API inside the app

The **API** tab lists every call of the API with its fields. Change a request, send it, and see the answer beside the same request in Python, JavaScript or curl.

![The list of API calls, with a request and the same as Python code](docs/api.png)

## API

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

### Agents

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

## Terminal

The setup adds the `lomodo` command.

| Command | What it does |
| --- | --- |
| `lomodo pull unsloth/gemma-4-E2B-it-GGUF:Q3_K_M` | Download a model from Hugging Face |
| `lomodo list`, `lomodo show gemma-4` | The models on your PC, and the details of one |
| `lomodo run gemma-4` | Chat in the terminal |
| `lomodo run gemma-4 "Why do onions make me cry?"` | Get one answer |
| `lomodo talk lfm3-omni` | Call a model with your microphone |
| `lomodo agents` | Your agents |
| `lomodo run agent/boat-keeper` | Chat with an agent. It shows the tools it uses, and asks before some of them |
| `lomodo characters`, `lomodo run character/captain-ada` | Your characters, and a chat with one |
| `lomodo skills`, `lomodo run gemma-4 "/short-mail ..."` | Your skills, and a question with one |
| `lomodo serve` | Run the API without a window |
| `lomodo load gemma-4`, `lomodo unload` | Load a model, or free the memory |
| `lomodo status` | What is loaded, and the memory in use |
| `lomodo rm gemma-4` | Delete a model |
| `lomodo colour` | Choose the colour of the text |

Answers are shown with colours, tables and highlighted code. If a program reads the output, it gets plain text.

![A list of models and an answer from Gemma 4 in the terminal, with code and a table](docs/terminal.png)

## Questions

**Does it work offline?** Yes. You only need the internet to find and download models, for updates, and for tools that read web pages.

**Where are my chats?** On your PC, in `%USERPROFILE%\.lomodo`, together with your models and settings.

**Which models can I run?** GGUF models that llama.cpp supports, such as Gemma, Qwen and LFM. A model that is larger than your graphics card's memory runs partly on the processor. In **Settings**, **Running a model**, or with **Device** in the bar at the bottom, you can also choose only the graphics card or only the processor. Whisper models run with whisper.cpp; under **Find models**, choose **Speech to text** as the kind to find them.

**Does a model stay in memory?** It is unloaded when you haven't used it for 5 minutes, and loads again with your next message or request. In **Settings** you can choose another time, or never.

**Can an agent damage something?** File tools only open the folder you choose. Writing files, PowerShell, web pages and MCP tools ask you first, unless you turn that off. MCP servers and PowerShell are not limited to a folder, so read what they want to do before you allow it. Programs of skills run in a box and can't change your files, but they can read them.

**Can other devices use the API?** Yes, if you allow it on the **API** tab under **More settings**. They need your key.

**Can I open Lomodo in a browser?** No. Its chats and settings only open in its own window. Browsers and other programs on your PC can use the API, and need your key.

**Does it keep running when I close the window?** Only if you want. In **Settings**, set **Closing the window** to **Keeps the API running**. Lomodo then stays next to the clock. While dictation is on, it always does.

**Can it start with Windows?** Yes, with **Start with Windows** in **Settings**. Then only the icon next to the clock opens.

**Does dictation work everywhere?** It types into normal programs and web pages. Windows does not let it type into programs that run as administrator. It needs the app itself: with only `lomodo serve` running, the keys do nothing.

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

The setup file also brings the work of others: [llama.cpp](https://github.com/ggml-org/llama.cpp), [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [TinyASR](https://github.com/dkaraush/tinyasr) (its code is in `core/tinyasr`, Apache 2.0), Silero VAD, Node.js, npm, Python and the CUDA runtime. Their licences are in `service\licences.txt` in the folder of the app.
