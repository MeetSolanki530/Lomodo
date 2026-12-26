# Lomodo

Runs open GGUF models on a Windows PC: a chat, and a local server that other apps can use like the OpenAI or Anthropic API. The models run in [llama.cpp](https://github.com/ggml-org/llama.cpp), with CUDA on NVIDIA cards.

- Chat with text, pictures, sound and visible thinking, as far as the model can
- Find, download and load models from Hugging Face; only those that run here are listed
- Write down recordings, compare texts by meaning, and ask typed questions about a text (decision models)
- API: chat completions, responses, messages, embeddings, System One decisions, speech and live voice, with streaming, tools and JSON by schema
- A request that names another model on the PC loads it; this can be switched off

Models, chats and settings stay in `%USERPROFILE%\.lomodo`.

## Commands

The installer adds `lomodo` to the terminal.

| Command | What it does |
| --- | --- |
| `lomodo run <model> [question]` | Chat in the terminal, or get one answer. Also reads a question from a pipe |
| `lomodo serve [model]` | Runs the API without a window |
| `lomodo status` | Shows the loaded model and the memory in use |
| `lomodo load <model>`, `lomodo unload` | Changes the model of the running Lomodo |
| `lomodo list`, `lomodo show <model>` | The models on this PC, and the details of one |
| `lomodo pull <page>:<size>` | Downloads a model from Hugging Face, for example `unsloth/gemma-4-E2B-it-GGUF:Q3_K_M` |
| `lomodo rm <model>` | Deletes a model |
| `lomodo key`, `lomodo version` | The API key, and the version |

## Build

You need Windows 10 or 11 (64-bit), Node 26, Rust, and the Visual C++ Build Tools. Run everything in `app/`:

| Command | What it does |
| --- | --- |
| `npm install` | Gets the packages |
| `npm run dev` | Starts the app in a browser |
| `npm run check` | Checks the types |
| `npm test` | Unit tests |
| `npm run test:ui` | Tests the screens in Edge |
| `npm run installer` | Builds the installer in `core/target/release/bundle/nsis/`. The first time it downloads the llama.cpp releases (about 1.5 GB) and checks their SHA-256 |

Close an installed Lomodo before `npm run dev`, because both use the same folder and port.

## Where things are

| Folder | Content |
| --- | --- |
| `app/src/screens`, `app/src/components` | The pages and their parts |
| `app/src/lib` | What the pages know and do. All texts are in `strings.ts` |
| `app/bridge` | The local service: start, settings, saved chats, commands |
| `app/bridge/api` | The public API, and what makes it match OpenAI, Anthropic and TypeSafe |
| `app/bridge/engine` | Installs, starts and watches llama.cpp |
| `app/bridge/models` | Search, downloads and facts about model files |
| `core` | The Windows window, tray icon, `lomodo` command and installer (Rust, Tauri) |
| `app/tests/unit`, `app/tests/ui` | Tests with a stand-in for the engine |
| `app/tests/real` | Tests of a running app with a real model. Each file says how to start it |

## Licence

MIT, see [LICENSE](LICENSE). Models have their own licences.
