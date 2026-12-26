export interface Release { version: string; date: string; changes: string[] }

/** Newest first. The first entry is the version of the app; a test compares it with package.json. */
export const releases: Release[] = [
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
