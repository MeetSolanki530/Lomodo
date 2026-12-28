export interface Part {
  folder: string; name: string; bytes: number; sha256: string;
  /** Where it is published. */
  site?: string;
  /** The only files to unpack, when the rest is not needed. */
  only?: string[];
}
export interface Build { name: string; files: Part[] }

/** The tested llama.cpp release, with the checksums GitHub gives for it. */
export const RELEASE = 'b13368';
const site = `https://github.com/ggml-org/llama.cpp/releases/download/${RELEASE}/`;
/**
 * The tested whisper.cpp release, for the speech models of OpenAI. Both programs calculate with the same files,
 * so only its own two are unpacked, and it runs on the graphics card or the processor like the rest. Tested with all three builds.
 */
export const WHISPER = { release: 'b5907', version: '1.9.6' };
const whisper: Part = {
  folder: 'whisper', name: 'whisper-bin-x64.zip', bytes: 9_168_428, sha256: 'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b',
  site: `https://github.com/ggml-org/whisper.cpp/releases/download/${WHISPER.release}/`, only: ['Release/whisper-server.exe', 'Release/whisper.dll'],
};
const cuda = (version: string, llama: [number, string], runtime: [number, string]): Build => ({
  name: `${RELEASE}-cuda${version}`,
  files: [
    { folder: 'llama', name: `llama-${RELEASE}-bin-win-cuda-${version}-x64.zip`, bytes: llama[0], sha256: llama[1], site },
    { folder: 'cudart', name: `cudart-llama-bin-win-cuda-${version}-x64.zip`, bytes: runtime[0], sha256: runtime[1], site },
    whisper,
  ],
});
export const builds = {
  new: cuda('13.5', [229_711_961, '587ec596e095bfdfa796197e47a8cd7116e580bf654d853f46fa5dd6e4efe70e'], [426_314_199, 'c2bf4cc202bfbaaa7a0b75f5082457c3811326947bb216059b72839d844e9cba']),
  old: cuda('12.4', [389_543_210, '3295675782a69300436556f588fc56c3bd09200c6c9a259aca1114c0bcd56654'], [391_443_627, '8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6']),
  cpu: { name: `${RELEASE}-cpu`, files: [{ folder: 'llama', site, name: `llama-${RELEASE}-bin-win-cpu-x64.zip`, bytes: 27_446_602, sha256: '6ddc1b22f4d41c191097cb1474e6ccc64d76f006c2b178cb04c61e64cddc103f' }, whisper] } as Build,
};

/** From "driver version, compute capability" of the first card. CUDA 13 needs a newer driver and at least the RTX 20 or GTX 16 series. */
export function buildFor(card: string): Build {
  const [driver = 0, chip = 0] = (card.trim().split('\n')[0] ?? '').split(',').map((part) => parseFloat(part) || 0);
  if (driver >= 580 && chip >= 7.5) return builds.new;
  return driver >= 551 && chip >= 5 ? builds.old : builds.cpu;
}
