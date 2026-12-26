# Lomodo

Lomodo is a Windows app for running open GGUF models on your own PC.
You can chat with them, or use them from other apps through a local API.

## Features

- Chat with text, images and sound, depending on the model
- Search and download models from Hugging Face inside the app
- Turn recordings into text
- Embeddings and decision models
- Local API that works with OpenAI and Anthropic clients
- Loads the model an API request asks for
- `lomodo` command for the terminal
- Uses llama.cpp, with CUDA on NVIDIA cards

## How to use

1. Download the setup file from [Releases](https://github.com/MeetSolanki530/Lomodo/releases) and run it. It isn't signed yet, so Windows may show a warning. Click **More info**, then **Run anyway**.
2. Open Lomodo from the Start menu.
3. Go to **Models**, search for a model, choose a size and click **Download**.
4. Click **Choose a model** at the top right and pick it. When it has loaded, start chatting.

The address and key for other apps are on the **API** page.

From the terminal:

```
lomodo list
lomodo run <model>
lomodo serve <model>
```
