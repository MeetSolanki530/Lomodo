<p align="center"><img src="core/icons/128x128.png" alt="Lomodo logo" width="96"></p>

# Lomodo

Run open AI models on your own Windows PC. Chat with them, call them, give them tasks, or point your own code at a local API that speaks OpenAI and Anthropic. Your chats stay on your disk.

**[Download for Windows](https://github.com/MeetSolanki530/Lomodo/releases/latest)** | [Guide](docs/guide.md) | [API](docs/API.md) | [Terminal](docs/terminal.md) | [Report a bug](https://github.com/MeetSolanki530/Lomodo/issues)

![Chatting with Qwen3.5 in Lomodo](docs/chat.png)

## Install

Download the setup file (about 1.8 GB, CUDA is inside) and run it. Windows will warn you because the file isn't signed yet: click **More info**, then **Run anyway**.

Windows 10 or 11, 64-bit. An NVIDIA card makes it fast, but it runs without one.

On first start it offers you a small model. More are under **Find models**, which searches Hugging Face and hides what your PC can't run.

## What it does

- Chat with text, pictures, sound, PDF and Word files
- Tools in chats: web search, web pages, YouTube, weather, calculator, MCP servers, or your own Python and Node.js functions. Type `@` to pick one
- Make web pages, documents and drawings next to the chat, and export them as Word or PDF
- Plan tasks: "every morning at 8, sum up these feeds"
- Make images with SDXL, Stable Diffusion 1.5 or Anima
- Call a model and talk to it
- Dictate into any Windows program
- Transcribe recordings, read texts aloud
- Build agents on a canvas, write skills and characters
- Use it all from your own code, or from the terminal

It uses llama.cpp, whisper.cpp and stable-diffusion.cpp underneath. When a model doesn't fit on your card, the rest goes to the processor and the app says so.

![Planned tasks in the calendar](docs/tasks.png)

![An image made on a laptop with 4 GB of GPU memory](docs/images.png)

## Which model?

Lomodo is developed on a laptop with a 4 GB RTX 3050 Ti, so these run on small cards:

| For | Model | Download |
| --- | --- | --- |
| Tasks and tools | LFM3-1.7B | 1.1 GB |
| Chat and long texts | Qwen3.5-4B | 2.7 GB |
| Calls | LFM3-Omni-2B | 2.4 GB |
| Images | Segmind Vega | 3.3 GB |

LFM3 is free unless your company makes more than 10 million dollars a year. Small models do get things wrong, so check numbers and links.

## Use it from code

```python
from openai import OpenAI

client = OpenAI(base_url="http://127.0.0.1:8080/v1", api_key="YOUR_API_KEY")
answer = client.responses.create(
    model="qwen3.5",
    input="Why do onions make me cry?",
)
print(answer.output_text)
```

Your key is on the **API** tab in the **Playground**, or type `lomodo key`. Responses, chat completions, Anthropic Messages, embeddings, speech, transcription and images all work. [Every call with an example](docs/API.md).

There is a `lomodo` command too, for example `lomodo run qwen3.5`. [All commands](docs/terminal.md).

## Questions

**Does it work offline?** Yes, once you have a model. Downloads, updates and web tools need the internet.

**Where are my chats?** In `%USERPROFILE%\.lomodo`, next to your models.

**AMD or Intel card?** Images use it. Chat models run on the processor for now.

**Can an agent break something?** File tools only see the folder you pick, and anything that writes or runs asks first. PowerShell and MCP servers can reach further, so read what they want before you allow it.

More in the [guide](docs/guide.md#more-questions).

## Build it

Node 26, Rust and the Visual C++ Build Tools.

```
cd app
npm install
npm run dev
```

`npm run installer` makes the setup file.

## Licence

[MIT](LICENSE). Models have their own licences.

The setup file also brings the work of others: [llama.cpp](https://github.com/ggml-org/llama.cpp), [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp) and [its CUDA build by Unsloth](https://github.com/unslothai/stable-diffusion.cpp), [TinyASR](https://github.com/dkaraush/tinyasr) (its code is in `core/tinyasr`, Apache 2.0), Silero VAD, Node.js, npm, Python and the CUDA runtime. Their licences are in `service\licences.txt` in the folder of the app.
