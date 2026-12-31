/** What is new in this version. Older ones are on GitHub. A test compares the version with package.json. */
export const release: { version: string; date: string; changes: string[] } = {
  version: '1.7.3', date: '2026-12-31',
  changes: [
    'Tools in chats: type @ for web search, web pages, YouTube, weather, dates and sums. The model chooses by itself which one a question needs, and asks before it goes to the internet.',
    'Skills can bring programs in Python, JavaScript and PowerShell. They run in chats and agents, after you agree, in a box where Windows does not let them change your files. Packages that they need are installed there too.',
    'Speech to text works right after installing. TinyASR from Telegram is new: 75 languages, small and fast on the processor. On the page Transcribe you can choose the language.',
    'Text to speech is new in the Playground. It reads any text aloud with a voice model of your choice, or with the voices of Windows. Save it as MP3 or WAV. Other programs can use it through the API.',
    'A few short screens at the first start: your name and colours, a first model, and how the app runs. Pages without a model now suggest some that fit your PC.',
    'Messages in the corner tell what happened, and downloads show their progress on every page. The new page Downloads lists the earlier ones.',
    'New chat stands at the top of the menu. A chat that goes on from an earlier answer is called Branch, with the name of the first one.',
    'Three skills and three characters are ready to try.',
    'A skill is used when you name it, also in the middle of a sentence. The model can also choose one by its description.',
    'Projects can have tools, which work in all of their chats.',
    'The bar at the bottom shows whether the API is on, and its address. Settings decide whether it starts with the app. On the API page every call has the same layout, and the code says what to install.',
    'Calls stand among the chats in the menu. On the call page a tag shows which models speak with a voice of their own.',
    'In a call you can pause to think: a question with a pause in it stays one question.',
    'A loaded model takes much less RAM. In the bar at the bottom you choose the length of the context, and whether models run on the graphics card or the processor.',
    'From 23 December to 1 January it snows on an empty chat. You can throw the snow, and a snowman clears it away. A switch at the top right turns it off.',
    'Agents: two fingers zoom the canvas, the graph stays readable when the lower part is high, and borders are easy to take with the mouse.',
  ],
};
export const version = release.version;
