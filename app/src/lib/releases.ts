/** What is new in this version. Older ones are on GitHub. A test compares the version with package.json. */
export const release: { version: string; date: string; changes: string[] } = {
  version: '1.7.4', date: '2027-01-01',
  changes: [
    'Tasks: give a model a job for later, such as a news summary every morning. Windows tells you when it is done, and each run shows every step.',
    'Images in the Playground and through the API, with SDXL, Stable Diffusion 1.5 and Anima. They use CUDA, Vulkan or the processor, whichever works. The bar at the bottom shows their model while it is loaded.',
    'Ask for a page, a document or a table and it opens beside the chat. Change it yourself or let the model do it. Every version stays.',
    'The Library keeps all of it in one place, with search.',
    'Make a tool from your own Python or Node.js function. Open the file, and Lomodo reads what it takes and gets its packages.',
    'Every tool shows what it takes and gives, with examples. Models read them too. The web page tool reads RSS feeds.',
    'Chats show what happened in order: thinking, the tool and what it was sent, the answer.',
    'A message tells you when part of a model runs on the processor.',
    'llama.cpp v1.3.0, with seven more kinds of chat models.',
    'An answer goes on while you look at another chat.',
    'Dictation turns off right away, also while its model is loading.',
    'After an update, the engine of the version before is removed. That frees about 800 MB.',
  ],
};
export const version = release.version;
