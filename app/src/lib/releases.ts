export interface Release { version: string; date: string; changes: string[] }

/** Newest first. The first entry is the version of the app; a test compares it with package.json. */
export const releases: Release[] = [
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
