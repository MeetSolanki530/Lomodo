<p align="center"><img src="core/icons/128x128.png" alt="Lomodo logo" width="96"></p>

# Lomodo

Windows app for running GGUF models locally. Chat window plus an OpenAI and Anthropic compatible API server, built on [llama.cpp](https://github.com/ggml-org/llama.cpp).

[Download](https://github.com/MeetSolanki530/Lomodo/releases/latest) · [Guide](docs/guide.md) · [API](docs/API.md) · [Command line](docs/terminal.md) · [Issues](https://github.com/MeetSolanki530/Lomodo/issues)

![Chat with Qwen3.5](docs/chat.png)

## Features

- Chat with images, audio, PDF, Word and text files
- Model search on Hugging Face, filtered by what fits your GPU and RAM
- Tools: web search, web pages and RSS, YouTube, weather, calculator, MCP, custom Python/Node.js functions
- Scheduled tasks with Windows notifications
- Image generation: SDXL, SD 1.5, Anima (CUDA, Vulkan or CPU)
- HTML, Markdown, CSV and SVG files next to the chat, export to Word and PDF
- Voice calls, dictation into other programs, transcription (Whisper, TinyASR), text to speech (Kokoro)
- Agents, skills, characters, projects
- Embeddings and semantic search
- `lomodo` command line tool

## Requirements

- Windows 10 or 11, x64
- NVIDIA GPU for CUDA. Without one, chat models run on the CPU. Image generation also works on AMD and Intel GPUs.
- Internet for downloads, updates and the web tools. Everything else works offline.

## Install

Get `Lomodo_x.x.x_x64-setup.exe` from [Releases](https://github.com/MeetSolanki530/Lomodo/releases/latest). It is about 1.8 GB because the CUDA files are included. The installer is not code signed, so SmartScreen shows a warning: More info > Run anyway.

Chats, settings and models are stored in `%USERPROFILE%\.lomodo`.

## Models

Any GGUF chat model that llama.cpp supports. These were tested on a laptop with a 4 GB RTX 3050 Ti:

| Model | Size | Used for |
| --- | --- | --- |
| LFM3-1.7B | 1.1 GB | tools, tasks |
| Qwen3.5-4B | 2.7 GB | chat, long texts |
| LFM3-Omni-2B | 2.4 GB | voice calls |
| Segmind Vega | 3.3 GB | image generation |

If a model doesn't fit in GPU memory, the rest runs on the CPU. LFM3 needs a paid licence for companies with more than 10 million dollars of yearly revenue.

![Scheduled tasks](docs/tasks.png)

![Image generation](docs/images.png)

## API

```python
from openai import OpenAI

client = OpenAI(base_url="http://127.0.0.1:8080/v1", api_key="YOUR_API_KEY")
response = client.responses.create(model="qwen3.5", input="Hello")
print(response.output_text)
```

The key is in the app under Playground > API, or run `lomodo key`.

Endpoints: `/v1/responses`, `/v1/chat/completions`, `/v1/messages`, `/v1/embeddings`, `/v1/images/generations`, `/v1/audio/speech`, `/v1/audio/transcriptions` and more, see [docs/API.md](docs/API.md).

## Agents and file access

File tools only see the folder you pick, and writing or running something asks first. PowerShell and MCP servers can reach outside that folder.

## Build

Needs Node.js 26, Rust and the Visual C++ Build Tools.

```
cd app
npm install
npm run dev        # development
npm run installer  # setup file
```

## Licence

[MIT](LICENSE). Models have their own licences.
