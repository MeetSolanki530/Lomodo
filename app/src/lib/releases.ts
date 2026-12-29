export interface Release { version: string; date: string; changes: string[] }

/** Newest first. The first entry is the version of the app; a test compares it with package.json. */
export const releases: Release[] = [
  {
    version: '1.6.0', date: '2026-12-29', changes: [
      'Agents: give a model a task, tools and other agents to help it. You build them on a canvas: tools hang below their agent, lines show who works with whom, and notes explain the rest.',
      'Run an agent and watch it work. Open any step to see what went in and what came out, change a result and run again from there, or give a step a fixed answer while you test.',
      'Agents can read and write files in one folder, read web pages, work out sums, run PowerShell commands, call a web service of yours, and use MCP servers. Tools that change or send something ask you first.',
      'Agents hand a conversation over to each other, give each other jobs, or work one after the other and in rounds. They can see pictures and hear recordings, if the model can.',
      'Agents in the API: with the packages of OpenAI and Anthropic, the OpenAI Agents SDK and Google ADK. "Code" shows a program for the agent you have open.',
      'In a terminal: "lomodo agents" lists your agents, and "lomodo run agent/name" runs one.',
      'Talk: a call fills the window, with captions, the time and a tile for each side. On other pages, and over other programs, it goes on in a small window.',
      'During a call you can type, share a link, and switch thinking on or off if the model supports it. While the model thinks, you hear it.',
      'Calls are kept with their text and can be continued as a chat. "Call again" also loads the model when it was unloaded.',
      'A call opens at once. What you say after the bell is kept, also while the model is still getting ready.',
      'Updates: the app tells you about a new version, and downloads and installs it when you say so. Settings has a switch for it.',
      'API page: try chat, agents, speech, embeddings and decisions with their settings next to them, and copy the code of the same request.',
      'Spoken answers in chat completions, as OpenAI describes them, for models with a voice.',
      'The model in use is at the bottom left on every page, also in the chat.',
      'Pages can no longer be pulled past their top and bottom edge with a touchpad.',
      'The PC is asked not to sleep while a model answers.',
    ],
  },
  {
    version: '1.5.0', date: '2026-12-28', changes: [
      'Every page has a new design. Pages and chats are in a side panel that you can hide with Ctrl+B, and the bar at the bottom shows what the model uses of your graphics card and memory.',
      'Choose the model where you type. Thinking is set in the same menu, with low, medium and high for models that support levels.',
      'A model that has not been used for 5 minutes leaves the memory and comes back with your next message. You can change the time in Settings.',
      'Voice calls and recordings: small sounds, such as a knock or a click, are no longer taken for speech, and a call on loudspeakers hears itself less often. The sensitivity of the microphone is in Settings.',
      'API page: the example code always contains the request you see next to it, in Python, JavaScript and curl.',
      'Downloads: search results are in a table that you can sort, and you can show only models that fit your PC.',
      'Models: the page shows how much of each model runs on the graphics card, and its details.',
      'Code in answers is coloured and has a copy button. Tables keep their alignment.',
      'Transcribe shows the player above the text.',
    ],
  },
  {
    version: '1.4.0', date: '2026-12-28', changes: [
      'Talk page: call a model and speak with it. It answers about a second after your last word, and remembers what was said during the call. The bars move with your voice and with that of the model, and the text follows word by word.',
      'Speak while it talks, or press Interrupt, and it stops at once. You can mute yourself, open other pages during a call, and save the call as a chat.',
      'Models with a voice of their own, such as LFM3 Omni, use it. For models that only hear, such as Gemma 4, Windows reads the answers.',
      'The page tells you what is wrong: no microphone, a blocked or silent one, no fitting model, a language without a voice, or a call that is longer than the model can remember.',
      'The window no longer asks for the microphone, so it cannot be blocked by a wrong click. The switch in the Windows privacy settings decides.',
      'Live voice in the API: the engine stops working on an answer when the caller leaves.',
      'Chat models understand recordings from a telephone (8 kHz) in the API.',
      'A slow answer from Hugging Face is explained in plain words.',
    ],
  },
  {
    version: '1.3.0', date: '2026-12-28', changes: [
      'Whisper: the speech models of OpenAI run here now, on the graphics card, or on the processor when there is none or it is full. The smallest one is a download of 32 MB.',
      'Whisper tells when each word was said, so the API also gives subtitles (srt, vtt) and times. Apps that ask for "whisper-1" get your Whisper model.',
      'Sound in the Responses API as OpenAI describes it: as a data URL, as plain samples, or uploaded first at /v1/files. Later questions can go on about the same recording.',
      'Recordings in M4A, WebM and OGG work in the API too, and long MP3 and FLAC files with every speech model.',
      'The search for speech models only shows pages with a file that runs here. A few listed pages had none, and some models came without the part that hears.',
      'Transcribe, Embeddings and Decisions show their whole page at once, with your models to load in it, as the chat does. The chat offers your chat models when the loaded one cannot chat.',
      'The API page shows formatted answers.',
      'With several models to choose from, the hint stands above the list.',
    ],
  },
  {
    version: '1.2.0', date: '2026-12-26', changes: [
      'Apps can choose the model: a request that names another model on this PC loads it. Answers in progress finish first. You can switch this off in Settings.',
      'The model list of the API shows all your models, with the loaded one first.',
      'Decisions page: ask typed questions about a text, with models such as d1, Laya, Clef and OpenJev. The answer is yes or no, one of several, or a place on a scale, each with its probability.',
      'Decision models in the API too, at /v1/systemone, as TypeSafe describes it.',
      'New commands for the terminal: run, status, load, unload, show, pull and rm. Type "lomodo" to see them all.',
      '"lomodo serve" also starts without naming a model. The first request then loads the one it needs.',
    ],
  },
  {
    version: '1.1.0', date: '2026-12-26', changes: [
      'Transcribe page: write down recordings of any length, from a file or the microphone, with speech models such as Qwen3-ASR and Cohere Transcribe.',
      'API page: every address of the API with its fields, example code, and a live test: streaming, thinking, JSON by schema, tool calls, pictures, speech and live voice.',
      'JSON by schema and tool calls work as OpenAI describes them, also both in one request, with allowed tools, one forced tool and custom tools.',
      'Apps made for the Anthropic API work too: messages with streaming, tools, images, thinking and JSON by schema, and token counts.',
      'Your models are on the Downloads page now, with their details, load and delete.',
      'The search only shows models that run in this app, and can be limited to one kind.',
      'Short model names for other apps, such as "lfm3-omni". You can change them on the Downloads page.',
      'Other apps get a clear reason when something fails: wrong key, unknown model, no model loaded, text too long or not enough memory.',
      'Speech to text through the API also takes long WAV files, and can answer with plain text.',
      'The API answers from the start, also before a model is loaded.',
      'The window opens maximised.',
      'Fixed: with JSON by schema, some models kept thinking although it was turned off.',
      'Fixed: a model loaded right after opening the app could stop at once.',
    ],
  },
  {
    version: '1.0.0', date: '2026-12-25', changes: [
      'Chat with models on this PC, with images, sound, formulas and visible thinking.',
      'Find, download, load and unload models from Hugging Face.',
      'Record your voice, and hear answers read aloud, for models that can.',
      'Embedding models: compare your own texts by meaning, and use them through the API.',
      'OpenAI-compatible API with an API key: chat completions, responses, embeddings, model list, text to speech, speech to text and live voice.',
      'Continue an earlier response with previous_response_id. Responses are kept on this PC for 30 days.',
      'Keep the API running after you close the window, or run it from a terminal with "lomodo serve".',
      'Live speed, and GPU, CPU and memory use while the model answers.',
      'Safe for your PC: one model at a time, a memory check before loading, and the model is unloaded when RAM is almost full.',
      'Chats and settings are kept in a local database.',
    ],
  },
];
export const version = releases[0]!.version;
