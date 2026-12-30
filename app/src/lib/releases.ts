/** What is new in this version. Older ones are on GitHub. A test compares the version with package.json. */
export const release: { version: string; date: string; changes: string[] } = {
  version: '1.7.2', date: '2026-12-30',
  changes: [
    'A shorter menu: Chat, Call, My models and Find models. The other tools are tabs in the Playground.',
    'You choose the model at the top left of a chat and of a call. One can load by itself when Lomodo starts.',
    'Settings has a page for each topic. Logs is new: it shows what the app, the API and the engine do, while it happens.',
    'The icon next to the clock loads models, pauses the server, and copies its address and key.',
    'The male voice of LFM3 Omni works in calls, also when you change it while you talk.',
    'The greeting uses your first name. You can change it under Settings, Appearance.',
    'Drag the border between two areas to make one wider.',
    'Chats with characters stand in the menu, chats get their name after one or two messages, and a branched chat says where it came from.',
    'The API page is one compact list, with the base URL and the key at the top.',
    'New icons in colour that move, and a logo that comes together when the app opens and leaves when it closes.',
    'Adding the folder of a skill opens the usual window of Windows, without a second question.',
  ],
};
export const version = release.version;
