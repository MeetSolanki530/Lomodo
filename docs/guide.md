# Guide

Every part of Lomodo in detail. The short version is the [README](../README.md), the calls of the server are in [API.md](API.md).

Small models get things wrong: a number, a link, which tool to use. Check what matters to you.

## Chat with text, images and sound

Paste a picture, attach a recording or talk into the microphone, if the model can use them. You see the model's thinking, its speed, and how much of your GPU and memory is in use. Formulas, tables and code are formatted.

You can change a question and ask it again, or go on from any earlier answer in a new chat, which shows where it was branched from.

Add text, Markdown, code, PDF and Word files with **+**. They may fill half of the context, and the app says so when a file is too long. Scanned pages have no text, so they can't be read yet.

Ask for a file, such as "make a CSV of these prices", and the model writes one that you can look at and save. The answer shows the tool it used, what it sent, and what the app made of it.

## Pages, documents and drawings beside the chat

Ask for a web page, a document, a drawing or a table, and it opens beside the chat. Web pages run right there, locked away from your files and from the app, and only reach the internet when you allow it. Copy the result, or save it as HTML, PDF, Word, Markdown or whatever fits.

To change it, write in it yourself, ask in the chat, or mark a part and say what should be different there. Every change is a new version, and the earlier ones stay.

![A document that a model made, beside its chat](artifact.png)

**Library** in the menu keeps everything that was made, images too. Search it, pin what you need often, and open a page together with its chat.

## Rate the answers

Rate an answer with a thumb up or down. You can say what should be different, for all answers or only for questions like this one. Your wishes go into later questions on your PC. The model file itself doesn't change. Take a rating back at the answer itself. In **Settings** you can switch this off, or save your ratings for training a model with other tools.

## Tools in chats

Type `@` in the message to pick a tool: web search, a web page, YouTube, the weather, dates, or a calculator. Tools that you add under **Tools** in the **Playground** are in the same list.

The model can also choose a tool by itself. It reads what each one is for and decides whether your question needs it. Before anything goes to the internet it asks you, and shows what it wants to send. In **Settings**, **Tools in chats**, you choose which tools it may use, and whether it asks.

![The model asks before it looks up the weather](tools.png)

### Your own tools

**Playground**, **Tools**, **New tool**. There are three kinds:

- **Function**: your own Python or Node.js code. Write it or open a file. Lomodo reads the name, the values and the packages from the code, and installs the packages when you save.
- **MCP server**: paste the settings from its web page.
- **Web request**: the address of a web service, such as `https://example.com/parcels/{number}`.

A function can be as short as this:

```python
def add_tax(price: float, percent: float = 18):
    return round(price * (1 + percent / 100), 2)
```

Say in one sentence what it does, because the model decides by that text when to call it. A function can read your files and use the internet, but it can't change files outside its own folder. Lomodo asks before it runs.

### Where the answers come from

Web search uses DuckDuckGo, and the weather comes from Open-Meteo. For YouTube, the model reads the public page of the video: title, channel, description and chapters. It doesn't know what is said in the video. If you have a web service that gives transcripts, add its address under **Tools** as a web request. The model can then sum up the video itself.

## Thinking

Thinking is set in the menu of the model: on or off, or low, medium and high for models with levels.

![Reading a receipt from a photo with a local vision model](picture.png)

## Make it look the way you like

Under **Settings > Appearance** you write the first name for the greeting, and choose the theme, the colour, the text size and width of chats, one of six fonts, and higher contrast. Drag the border between two areas to make one wider. Messages can stand in bubbles, like in a messenger, or like a page with the questions as headings. If you want, each one shows its time and how long the answer took.

![The same chat in six colours, dark and light](colours.png)

From 23 December to 1 January it snows on an empty chat, and the logo wears a cap. Take some snow with the mouse and throw it. The switch at the top right turns all of this off. It never runs while a model loads or answers.

## Skills

A skill is a page of instructions for one kind of work, such as "turn a receipt into a table". It is a folder with a `SKILL.md`, the [open format](https://agentskills.io) that other tools use too. Write your own under **Skills**, or add one from a file or folder. You see everything in it before it is switched on.

Type `/` in a chat to pick one, or just name it: "use the short mail skill on this". The model also reads the description of each skill and can open one by itself; for each skill you can switch that off. The answer says which one it used. An agent can have skills beside its tools. Skills in `.agents\skills` in your user folder are found too, and stay off until you switch them on.

A skill can bring programs, in Python, JavaScript or PowerShell. The model runs them in chats and as an agent, and Lomodo asks you each time and shows what will run. When a program needs a package, such as `pyyaml`, it asks to install that too. If something fails, you see the reason, and the model tells you what is missing.

These programs run in a box. Windows lets them read your files and use the internet, but not change anything outside of Lomodo's `box` folder. Packages go there as well, so Python and Node.js on your PC stay as they are. What a program makes, such as a table, is saved in your downloads. **Settings**, **Engine and graphics card** lists the packages, and removes one or all of them.

For an agent you can allow the programs of a skill for good. Then they also run when another app asks the agent through the API. Bash scripts (`.sh`) can't run in the box.

## Characters

A character is somebody to chat with: a teacher who only speaks German, a ship's captain, a job interviewer. In the **Playground**, under **Characters**, you say who it is, how it speaks and what it never does, and try it beside the form while you write. A few examples of its answers help most.

Give it an emoji, a picture or letters as its face. Character cards from apps such as SillyTavern can be opened (PNG or JSON, versions 1 to 3), and yours can be saved as one. Lorebooks are not supported.

Other apps can chat with it too: send `character/` and its name as the model, in the form of OpenAI or Anthropic.

![Chatting with a character, a ship's captain, on a local model](characters.png)

## Projects

A project keeps chats together with instructions, files, skills and tools that count for all of them. The model reads the whole text of the files with each question, so only a few pages fit with the usual context.

## Talk to a model

Call a model on the **Call** page and speak with it. It answers about a second after your last word, and you can interrupt it by speaking. The call fills the window, with captions, a box to type names or numbers, and the response time. In the settings of the call you choose the voice and how fast it speaks, also while you talk. On another page, or over other programs, the call goes on in a small window. Every call is kept with its sound among the chats in the menu, and you can go on in writing.

LFM3 Omni answers with its own voice, female or male, in 18 languages such as English, Spanish and Arabic. For models that only hear, such as Gemma 4, Windows reads the answers aloud. These can also think before they answer.

![Voice call with LFM3 Omni running on a local GPU](talk.png)

## Scheduled tasks

On **Tasks** you give a model work for later: once, every day, Monday to Friday, on chosen days of the week, or every month. Write the instructions and choose the model with its context, then the date, the time and how often. The app says about how much memory the model takes and how long it loads. The tools you name run without asking you.

![The calendar with planned tasks and how earlier runs went](tasks.png)

Everything stands in the instructions: what to do, what the answer should look like, and which pages to open. Write `@` for a tool, such as `@read_web_page` for the addresses in your text, and `/` for a skill. **Edit with AI** changes them as you ask, for example shorter or with only five points.

Lomodo has to run at that time. The installer asks whether it may start with Windows, and **Settings** can change it; then it waits as an icon next to the clock. Windows tells you when a task starts and when it is done.

- If the PC was off or asleep, the task runs ten minutes after it is back. You can have it ask you instead, or leave it out.
- When the context is nearly full, the model stops looking things up and writes with what it has. A longer context lets it read more.
- A task waits while you chat, call or dictate, and your model comes back afterwards.
- If there isn't enough memory, or no internet, it tries again twice, five minutes apart. Without memory it then asks you, and otherwise the run is marked as failed, with the reason.
- Every run keeps its steps for 30 days: what the model was asked, which tools it used, what came back and how long it took.

## Build agents

An agent is a model with a task, tools and other agents to help it. You build it on a canvas: add an agent, hang tools below it, and draw a line to the next agent. A double click opens a part with its input, its settings and its output.

![An agent on the canvas asks before it writes a file](agents.png)

Press **Run agent** and watch what it does. **Logs** shows what the model was asked, what each tool gave back and how long it took. You can change a result and run again from that step, or run one part alone. While you test, a tool can give a fixed answer, or be switched off. **Runs** keeps every run for 30 days, also those of other apps.

- Tools: files in one folder, web pages, sums, PowerShell, your own functions and web services, and [MCP](https://modelcontextprotocol.io) servers.
- Agents can hand a conversation over, give each other single jobs, or work in a fixed order or in rounds.
- Tools that write, run or send something ask you first. You can turn that off for each tool.

## The icon next to the clock

Right-click it to load or unload a model, to pause the server for other apps, to copy its base URL and key, or to open the logs.

![The menu of the icon next to the clock, with models and the server](tray.png)

## Logs

**Settings**, **Logs** shows what the app, the API and the engine do, while it happens. You can show only problems, or search. Your key and the texts of your chats are not written there. The files are in `%USERPROFILE%\.lomodo\logs`.

![Requests of other apps to the local API, with status and time](logs.png)

## Write in any program by speaking

Switch on **Dictation** in **Settings**. Then hold **Ctrl** and **Win** in any program, speak, and let go: your words are typed where the cursor is. If you press the two keys only once, Lomodo writes while you speak, until you press them again or click **End**.

A small bar shows that it is listening. A small speech model that comes with Lomodo does the writing on your PC, and stays in the memory while dictation is on. You can choose another one, the language and other keys.

![The bar while you dictate, pause, and while Whisper loads](dictation.png)

## Find GGUF models on Hugging Face

The search leaves out models that Lomodo can't run, and models that are too large for your PC. The table shows what each one would run on: your graphics card, or partly the processor, which is slower.

![Searching Hugging Face for GGUF models and choosing a quantization](models.png)

## Speech to text with Whisper and TinyASR

Choose a recording or make one, and Lomodo writes it down on your PC. Long recordings work too. You can copy the text or save it as a file.

The smallest Whisper and TinyASR come with Lomodo. Whisper knows 99 languages and runs on the graphics card, or on the processor if you don't have one.

[TinyASR](https://huggingface.co/TelegramMessenger/TinyASR) from Telegram only needs the processor, so the graphics card stays free for your chat model. It has 38 files of 30 to 40 MB for 75 languages, among them Hindi, Gujarati, Tamil, Arabic, Chinese and Japanese. The one for English, Spanish, Italian and Portuguese is there from the start. Find the others under **Find models**.

The language is found by itself. Languages that sound alike, such as Hindi and Urdu, are sometimes mixed up, so you can choose it on the page. Other speech models, such as Cohere Transcribe and Qwen3-ASR, work as well.

![Transcribing a recording offline](transcribe.png)

## Text to speech with Kokoro

**Text to speech** reads any text aloud with the voices of Windows, or with Kokoro, which sounds much more natural. Kokoro is a download of 270 MB with 28 English voices, and reads English only. Other voice models are under **Find models**, kind **Text to speech**. Save the result as MP3 or WAV.

It runs beside your chat model, and loads when there is something to read. In the list of models at the bottom left, and under **My models**, you can load and stop it yourself. When the graphics card has 1.7 GB free it uses that, and otherwise the processor. Measured on an RTX 3050 Ti: a minute of speech takes about 8 seconds on the card, and about 30 seconds on the processor.

![Reading a text aloud with Kokoro on this PC](speech.png)

## Make images

On **Images** in the **Playground** you write what the image should show. Choose a shape or your own size, how many images, and under **More settings** the steps and a seed. You can also start from a picture and say how much of it may change.

Image models need a download of 2 to 4 GB. **Find others** shows the ones that run here: models of the kinds Stable Diffusion 1.5, SDXL and Anima, as GGUF or safetensors. Each model has its own licence, which the list shows.

Lomodo uses the graphics card. On a card of NVIDIA it works with CUDA, and on cards of AMD and Intel with their own memory it works with Vulkan. If CUDA fails, it changes to Vulkan by itself, and if that fails too, to the processor. A model that is too large for it takes turns there piece by piece. Without a card the processor does it, which takes many times longer, and the app tells you so. A chat model makes room when it has to, and comes back with your next message. Measured on an RTX 3050 Ti with 4 GB: an image of 768 × 768 with Segmind Vega in 12 steps takes about 13 seconds, and the first one about 10 seconds more.

![An image made on this PC](images.png)

## Embeddings: search by meaning

On **Search by meaning**, compare a question with a list of texts. The closest meaning comes first, even when the words are different.

![Semantic search with a local embedding model](embeddings.png)

## Decision models: classify a text

On **Decisions**, ask a yes or no question, let the model pick one of several answers, or place the text on a scale. You get a probability for each answer.

![Sorting a customer message with a decision model](decisions.png)

## Test the API inside the app

The **API** tab lists every call of the API with its fields. Change a request, send it, and see the answer beside the same request in Python, JavaScript or curl.

![The list of API calls, with a request and the same as Python code](api.png)

## More questions

**Does it work offline?** Yes. You only need the internet to find and download models, for updates, and for tools that read web pages.

**Where are my chats?** On your PC, in `%USERPROFILE%\.lomodo`, together with your models and settings.

**Which models can I run?** GGUF models that llama.cpp supports, such as Gemma, Qwen and LFM. A model that is larger than your graphics card's memory runs partly on the processor, and a message tells you. In **Settings**, **Running a model**, or with **Device** in the bar at the bottom, you can also choose only the graphics card or only the processor. Whisper models run with whisper.cpp; under **Find models**, choose **Speech to text** as the kind to find them.

**Does a model stay in memory?** It is unloaded when you haven't used it for 5 minutes, and loads again with your next message or request. In **Settings** you can choose another time, or never.

**Can an agent damage something?** File tools only open the folder you choose. Writing files, PowerShell, web pages and MCP tools ask you first, unless you turn that off. MCP servers and PowerShell are not limited to a folder, so read what they want to do before you allow it. Programs of skills run in a box and can't change your files, but they can read them.

**Can other devices use the API?** Yes, if you allow it on the **API** tab under **More settings**. They need your key.

**Can I open Lomodo in a browser?** No. Its chats and settings only open in its own window. Browsers and other programs on your PC can use the API, and need your key.

**Does it keep running when I close the window?** Only if you want. In **Settings**, set **Closing the window** to **Keeps the API running**. Lomodo then stays next to the clock. While dictation is on, it always does.

**Can it start with Windows?** Yes, with **Start with Windows** in **Settings**. Then only the icon next to the clock opens.

**Does dictation work everywhere?** It types into normal programs and web pages. Windows does not let it type into programs that run as administrator. It needs the app itself: with only `lomodo serve` running, the keys do nothing.
