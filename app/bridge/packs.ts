/** Python and npm for the box (box.ts). The installer brings them, so a new PC needs nothing else. Without them they come from their official places. */
export const packs = {
  python: { name: 'python.nupkg', version: '3.14.11', url: 'https://api.nuget.org/v3-flatcontainer/python/3.14.11/python.3.14.11.nupkg', sha256: '8a4fa1ea5416120d30b6488ac4757cd0ccca3f132e3b7da22d696ccad30090ae', folder: 'base-python', file: 'tools/python.exe' },
  npm: { name: 'npm.tgz', version: '12.2.3', url: 'https://registry.npmjs.org/npm/-/npm-12.2.3.tgz', sha256: 'fa0711dd513fa1386bbad3962a292cb813461cb57dedf07d6eb7efe76dffe897', folder: 'base-npm', file: 'package/bin/npm-cli.js' },
};

const telegram = 'https://huggingface.co/TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/models/';
/** For speech to text without a download. Those with 'model' go into the folder of the models when there is none for speech yet (starters.ts). */
export const tiny: { name: string; url: string; sha256: string; model?: string }[] = [
  { name: 'silero_vad.onnx.gz', url: `${telegram}silero_vad.onnx.gz`, sha256: '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13' },
  { name: 'tinylid.bin.gz', url: `${telegram}tinylid.bin.gz`, sha256: '40237963d6012b31ac8a62a3efe887f0a1a1a07ed6dd99bf0b3e48b739029876' },
  { name: 'tinypar.tpar.gz', url: `${telegram}tinypar.tpar.gz`, sha256: 'cc84c450dd4e4fd84932e09f1e4154cced22ce2026a2e949d26ceeca072a4d50' },
  { name: 'en-es-it-pt.tzf.gz', url: `${telegram}en-es-it-pt.tzf.gz`, sha256: '7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20', model: 'TinyASR' },
  { name: 'ggml-tiny-q8_0.bin', url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny-q8_0.bin', sha256: 'c2085835d3f50733e2ff6e4b41ae8a2b8d8110461e18821b09a15c40c42d1cca', model: 'whisper.cpp' },
];
