# Lomodo

Lomodo is a Windows app for running open GGUF models on your own PC.
You can chat with them, or use them from other apps through a local API.

![Lomodo answering a question with Gemma 4](docs/chat.png)

## Download

Get the setup file from the [latest release](https://github.com/MeetSolanki530/Lomodo/releases/latest) (about 1.5 GB) and run it. llama.cpp and CUDA are included, so there is nothing else to install.

The file isn't signed yet, so Windows may show a warning. Click **More info**, then **Run anyway**.

You need Windows 10 or 11 (64-bit). An NVIDIA card is recommended. Without one, models run on the processor, which is slower.

## Start a model

1. Open Lomodo from the Start menu.
2. Go to **Models**, search for a model, choose a size and click **Download**.
3. Click **Choose a model** at the top right and pick it. When it has loaded, start chatting.

## Features

- Chat with text, images and sound, depending on the model
- Search and download models from Hugging Face, with a note on what fits your PC
- Turn recordings into text
- Embeddings and decision models
- API for OpenAI and Anthropic clients, with streaming, tool calls and JSON output
- Loads the model an API request asks for
- Can stay in the tray and keep the API running when you close the window

## API

The address is `http://127.0.0.1:8080/v1`. Your key is on the **API** page, next to examples you can copy.

```python
from openai import OpenAI

client = OpenAI(base_url="http://127.0.0.1:8080/v1", api_key="your key")
answer = client.chat.completions.create(
    model="gemma-4",
    messages=[{"role": "user", "content": "Why is the sky blue?"}],
)
print(answer.choices[0].message.content)
```

`model` is the short name of a model on your PC. `lomodo list` shows them.

## Terminal

```
lomodo pull unsloth/gemma-4-E2B-it-GGUF:Q3_K_M    download a model
lomodo run gemma-4                                chat with it
lomodo serve                                      run the API without a window
lomodo status                                     what is loaded, and the memory in use
```

Type `lomodo` to see every command.

## Build it yourself

You need Node 26, Rust and the Visual C++ Build Tools.

```
cd app
npm install
npm run dev
```

`npm run installer` makes the setup file.

## Licence

[MIT](LICENSE). Models have their own licences.
