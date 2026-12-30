/** What is new in this version. Older ones are on GitHub. A test compares the version with package.json. */
export const release: { version: string; date: string; changes: string[] } = {
  version: '1.7.1', date: '2026-12-30',
  changes: [
    'A shorter menu: Chat, Call, My models and Find models. The other tools are tabs in the Playground.',
    'You choose the model at the top left of a chat and of a call. One can load by itself when Lomodo starts.',
    'Characters: chat with somebody you describe, such as a teacher or a captain.',
    'Skills are pages of instructions for one kind of work. Type / in a chat to use one.',
    'Projects keep chats, instructions, files and skills together.',
    'Add text, PDF, Word and code files to a question, or ask the model for a file that you can save.',
    'Rate an answer and say what should be different. Later answers follow it.',
    'Settings has a page for each topic, with fonts, text size and higher contrast under Appearance.',
    'Logs show what the app, the API and the engine do, while it happens.',
    'The icon next to the clock loads models, pauses the server, and copies its address and key.',
    'Dictation is quicker and no longer gets stuck.',
  ],
};
export const version = release.version;
