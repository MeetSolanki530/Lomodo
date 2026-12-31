import type { EndpointId } from './endpoints.ts';
import type { Suggested } from './suggested.ts';

const span = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);

// All text of the app. A label may appear once per screen (tests check this).
export const strings = {
  nav: { label: 'Main', chat: 'New chat', talk: 'Call', play: 'Playground', pinTabs: 'Pin the bar', unpinTabs: 'Unpin the bar', transcribe: 'Transcribe', speech: 'Text to speech', embeddings: 'Find by meaning', decisions: 'Sort texts', agents: 'Agents', tools: 'Tools', models: 'Find models', downloads: 'My models', history: 'Downloads', skills: 'Skills', characters: 'Characters', project: 'Project', api: 'API', settings: 'Settings' },
  memory: {
    again: 'Load again',
    choose: 'Choose a model', loading: (name: string) => `Loading ${name}`, menu: 'Your models',
    load: 'Load', unload: 'Stop', resting: 'Loads when used', reads: 'Reads aloud', starts: 'Loading', find: 'Find more models',
    empty: 'No model files yet.', failed: 'Not loaded',
    isLoading: (name: string) => `${name} is loading`, passed: (now: number, last: number) => (last ? `${now} s, last time ${last} s` : `${now} s`), stop: 'Stop',
  },
  engine: {
    downloading: 'Downloading the engine that runs models', unpacking: 'Installing the engine for this PC', again: 'Download engine',
    amount: (done: number, total: number) => `${Math.round(done / 1e6)} of ${Math.round(total / 1e6)} MB`,
    failed: (why: string) => `The engine is not installed. ${why}`,
  },
  onlyCpu: (name: string) => `The driver of the graphics card crashed, so ${name} runs on the processor and is slower. A newer NVIDIA driver often helps.`,
  stale: 'Your changes apply after a reload.', reload: 'Reload model', dismiss: 'Dismiss', smaller: 'Make it small', larger: 'Show more',
  /** The page of all downloads. */
  history: {
    search: 'Search downloads', clear: 'Clear all', now: 'On the way', none: 'No downloads yet', what: 'Models that you download are listed here, also when they are deleted later.', deleted: 'Deleted', again: 'Download again',
    states: { failed: 'Failed', cancelled: 'Cancelled' } as Record<string, string>, forget: (name: string) => `Take ${name} off this list`, forgetOne: 'Take off this list',
  },
  /** Settings, Engine and graphics card. */
  engineInfo: {
    running: 'Running now', nothing: 'No model is loaded.', counting: 'Windows is counting the memory', byCard: 'Graphics card, CUDA', byBoth: 'Graphics card and processor', layers: (there: number, all: number) => `${there} of ${all} layers on the card`, byCpu: 'Processor', uses: { model: 'Model in use', voice: 'Text to speech' },
    card: (gb: string) => `${gb} GB on the card`, ram: (gb: string) => `${gb} GB in RAM`, installed: 'Installed', built: 'Made for', onlyCpu: 'the processor',
    parts: { llama: ['llama.cpp', 'Runs chat models, pictures, sound and voices'], whisper: ['whisper.cpp', 'Writes down speech with Whisper'], tiny: ['TinyASR', 'Writes down speech on the processor'], cuda: ['CUDA', 'Lets llama.cpp and whisper.cpp use the graphics card'], node: ['Node.js', 'Runs Lomodo itself, and programs of skills'], python: ['Python', 'Runs programs of skills when this PC has no Python of its own'], npm: ['npm', 'Installs packages for programs of skills in JavaScript'] } as Record<'llama' | 'whisper' | 'tiny' | 'cuda' | 'node' | 'python' | 'npm', [string, string]>, packages: 'Packages for programs of skills', amount: (n: number, size: string) => `${n} ${n === 1 ? 'package' : 'packages'}, ${size}`, kinds: { python: 'For Python', node: 'For JavaScript' }, drop: (name: string) => `Remove ${name}`, dropOne: 'Remove', dropping: 'Removing', clearAll: 'Remove all', clear: 'Remove', keep: 'Keep', sure: 'Remove all of them? Skills ask again when they need one.', usesPython: 'Skills in Python run with', pythonOf: (version: string, own: boolean) => `Python ${version} ${own ? 'of Lomodo' : 'of this PC'}`, unused: 'Not used yet',
    whyCpu: 'This engine only uses the processor. For the graphics card it needs one of NVIDIA with a driver from 2024 or newer.', pc: 'This PC', noCard: 'None from NVIDIA was found',
    names: { card: 'Graphics card', memory: 'Its memory', driver: 'Driver', now: 'Right now', processor: 'Processor', ram: 'RAM', windows: 'Windows' }, of: (used: string, all: string) => `${used} of ${all} GB in use`,
    driver: (version: string, cuda: string) => `${version}, knows CUDA up to ${cuda}`, busy: (percent: number) => `${percent}% busy`, threads: (name: string, n: number) => `${name}, ${n} threads`,
    open: 'Open its folder', copy: 'Copy all details',
  },
  /** Short messages about what has just happened. */
  toasts: {
    loaded: (name: string) => `${name} is loaded.`, onCard: (name: string) => `${name} is loaded on the GPU.`, shared: (name: string) => `${name} is loaded on GPU and CPU.`, onCpu: (name: string) => `${name} is loaded on the CPU.`,
    unloaded: (name: string) => `${name} is stopped.`, rests: (name: string) => `${name} is stopped, because nobody used it. It loads again when it is needed.`,
    downloaded: (name: string) => `${name} is downloaded.`, notDownloaded: (name: string, why: string) => `${name} was not downloaded. ${why}`,
    removed: (name: string) => `${name || 'The chat'} is deleted.`, saved: (name: string) => `${name} is saved.`, added: (name: string) => `${name} is added.`, copied: 'You go on in a new branch.', agentCopied: (name: string) => `The copy is named ${name}.`,
    moved: (name: string, project: string) => (project ? `${name || 'The chat'} is in ${project} now.` : `${name || 'The chat'} is in no project now.`), newKey: 'The new API key works now. The old one no longer does.', apiOn: 'The API is on.', apiOff: 'The API is off.',
  },
  chats: {
    branch: (name: string) => `Branch: ${name}`, heading: 'Chats', more: 'View more', search: 'Search chats', nameHint: 'Name of a chat', hide: 'Hide sidebar', show: 'Show sidebar', nothing: 'Nothing found.', untitled: 'Untitled', rename: 'Rename', name: 'Chat name', remove: 'Delete', sure: 'Delete this chat?', keep: 'Keep',
    today: 'Today', yesterday: 'Yesterday', older: 'Older',
  },
  /** Reasons why a file cannot be used. */
  files: {
    unknown: (name: string) => `${name} is not a kind of file that can be read. Text, Markdown, tables, code, PDF and Word are.`, empty: (name: string) => `${name} is empty.`,
    large: (name: string, most: string) => `${name} is larger than ${most}, which is the most that can be read.`, locked: (name: string) => `${name} is protected with a password. Save it without one, then add it again.`, unreadable: (name: string) => `${name} could not be read. It may be damaged, or not be text.`,
    scanned: (name: string) => `${name} holds only pictures of pages, and no text.`, many: (most: number) => `At most ${most} files are possible in one message.`,
    long: (name: string, tokens: string, room: string) => `${name} has about ${tokens} tokens, and ${room} are left for files. Use a shorter part, or a longer context length in Settings.`,
    tokens: (n: number) => `${n.toLocaleString('en')} tokens`, remove: (name: string) => `Remove ${name}`, reading: (name: string) => `Reading ${name}`,
  },
  skills: {
    search: 'Search skills', about: 'Instructions for one kind of work. Type / in a chat to use one.', none: 'No skill has these words.', add: 'Add from a file', addFolder: 'Add a folder', create: 'New skill',
    columns: { name: 'Name', from: 'From', used: 'Used', on: 'On' }, from: { own: 'This app', shared: 'Folder .agents, shared with other programs' }, uses: { pick: 'When you pick it', auto: 'The model may pick it too' }, off: 'Switched off',
    turn: (name: string) => `Use ${name}`, first: 'Write your first skill',
    problems: { noHead: 'Its SKILL.md has no name and description at the top.', noDescription: 'It has no description.', badName: 'Its name has other letters than a to z, digits and dashes.' },
    // One skill
    name: 'Short name', nameHint: 'short-mail', does: 'What it does, and when to use it', doesHint: 'Writes a short, polite mail from a few notes. Use it for mails and letters.', text: 'Instructions', textHint: 'What the model should do, step by step', tokens: (n: number) => `${n.toLocaleString('en')} of at most 5,000 tokens`,
    save: 'Save', saved: 'Saved', cancel: 'Cancel', tryIt: 'Try it in a chat', enabled: 'Switched on', auto: 'The model may pick it by itself', autoHelp: 'It decides by the description. When this is off, you pick the skill or name it.',
    files: 'Files', addFile: 'Add a file', noFiles: 'None', program: 'program', removeFile: (path: string) => `Remove ${path}`, fixed: 'Always used in', fixedHelp: 'There it works without picking it.', export: 'Save as ZIP', exported: (where: string) => `Saved as ${where}`, remove: 'Delete', sure: 'Delete this skill?', keep: 'Keep',
    readOnly: 'Other programs use this skill too, so it cannot be changed here.', licence: (name: string) => `Licence: ${name}`, needs: (what: string) => `Needs: ${what}`, size: (bytes: number) => (bytes < 1000 ? `${bytes} bytes` : bytes < 1e6 ? `${Math.round(bytes / 1000)} KB` : `${(bytes / 1e6).toFixed(1)} MB`),
    // From outside
    look: 'Add this skill?', replaces: 'It replaces your skill of the same name.', instructions: (n: number) => `Instructions, ${n.toLocaleString('en')} tokens`, programs: 'This skill brings a program', programsHelp: 'The model can run it, and Lomodo asks you each time. It can read your files and use the internet, but Windows does not let it change anything outside of the folder box in Lomodo\u2019s folder. Read it before you switch the skill on.',
    addOff: 'Add, but leave off', addOn: 'Add and switch on', close: 'Close',
    // In a chat
    menu: 'Your skills', all: 'All skills', inUse: 'Skills in use', newOne: 'New skill', newHelp: 'Write your own', used: (names: string[]) => `Used ${names.join(' and ')}`, takeOff: (name: string) => `Do not use ${name}`, choose: 'Skill', chooseHelp: 'Instructions for one kind of work',
  },
  /** The first start. */
  welcome: {
    skip: 'Skip', back: 'Back', next: 'Next', start: 'Start chatting', step: (n: number, all: number) => `${n} of ${all}`,
    titles: { look: 'Welcome to Lomodo', model: 'Your first model', runs: 'How Lomodo runs', internet: 'What may use the internet' },
    about: { look: 'Chat with open models on your own PC. What you write stays here.', runs: 'You can change all of this later in Settings.', internet: 'Models answer without the internet. These two need it.' },
    first: 'Your first name, for the greeting', firstHint: 'Optional',
    pc: (card: string, ram: string) => `This PC has ${card ? `${card} and ` : ''}${ram} GB of memory.`, card: (name: string, gb: string) => `an ${name} with ${gb} GB`,
    later: 'The download goes on while you continue. Thousands of other models are under Find models.', offline: 'Without the internet no model can be downloaded now. You find them later under Find models.',
    lines: {
      apiStart: ['API for other programs', 'Programs on this PC can use your models, with a key. It starts with Lomodo.'], tray: ['Keep running when the window is closed', 'Lomodo then waits next to the clock.'], startup: ['Start with Windows', 'Only the icon next to the clock opens.'],
      toolsAsk: ['Ask before a model goes online', 'A model can search the web or look up the weather. You see what it wants to send, and allow it or not.'], updates: ['Look for new versions', 'Asks GitHub once a day. Nothing is installed until you say so.'],
    },
    stays: 'Your chats, files and models are only on this PC.',
  },
  /** Skills and characters that are ready to try. */
  samples: { agents: 'Or begin with one that is ready', make: 'Create', skills: 'Or try one that is ready', characters: 'Or meet somebody who is ready', go: 'Try it', of: (name: string) => `Try ${name}` },
  /** One word on a tag, and the sentence under the mouse. */
  fit: { gpu: ['Fast', 'Runs whole on the graphics card.'], split: ['Slow', 'Runs partly or fully on the processor.'], none: ['Large', 'Needs more memory than is free now.'] } as Record<'gpu' | 'split' | 'none', [string, string]>,
  /** What models run on. */
  runOn: { auto: ['Automatic', 'Graphics card first, the rest on the processor.'], gpu: ['Graphics card', 'Only when the whole model fits there.'], cpu: ['Processor', 'Slower, but the graphics card stays free.'] } as Record<'auto' | 'gpu' | 'cpu', [string, string]>,
  /** Effects of a season, on an empty chat. */
  season: { winter: 'Snow' },
  /** Models that are offered where there is none yet. */
  suggest: {
    get: 'Download', getOne: (name: string) => `Download ${name}`, here: 'On this PC', again: 'Try again', offline: 'The sizes could not be read. Is this PC online?',
    models: {
      small: ['LFM3 1.7B', 'Small and fast, for everyday texts.'], qwen: ['Qwen3.5 4B', 'Thinks, sees pictures, uses tools.'],
      omni: ['LFM3 Omni 2B', 'Talks with you and sees pictures.'], gemma: ['Gemma 4 E2B', 'Careful answers, and sees pictures.'], voxtral: ['Voxtral Mini 3B', 'Hears eight languages, also Hindi.'],
      turbo: ['Whisper Large v3 Turbo', 'Few mistakes, about 100 languages.'], base: ['Whisper Base', 'Very small, for clear recordings.'], tiny: ['TinyASR', 'Very fast, for English and 3 more.'],
      kokoro: ['Kokoro', 'The best sound, 28 English voices.'], pocket: ['Pocket TTS', 'Hindi, Marathi, Tamil and 4 more.'], soprano: ['Soprano', 'One English voice, and very fast.'],
      minilm: ['All-MiniLM L6 v2', 'Tiny and fast, for English texts.'], embedgemma: ['EmbeddingGemma 300M', 'Good for more than 100 languages.'], decide: ['d1 2B', 'Yes or no, a choice, or a scale.'],
    } as const satisfies Record<Suggested, [string, string]>,
  },
  /** Tools in chats. */
  tools: {
    own: {
      web_search: ['Web search', 'Finds pages with DuckDuckGo'], read_web_page: ['Web page', 'Reads the page behind a link'], youtube_video: ['YouTube', 'What a video is about, from its page. Not what is said in it'], weather: ['Weather', 'Now and for the next seven days, from Open-Meteo'],
      current_time: ['Date and time', 'Counts days too'], calculate: ['Calculator', 'Exact sums, also with percent'], create_file: ['File', 'Writes a file for you'], run_skill_program: ['a program of the skill', ''], install_package: ['an installer of packages', ''],
    } as Record<string, [string, string]>,
    choose: 'Tool', chooseHelp: 'Web search, YouTube, weather and more', menu: 'Your tools', takeOff: (name: string) => `Stop using ${name}`, manage: 'Tools in all chats', manageHelp: 'What the model may use by itself',
    may: (name: string) => `May the model use ${name}?`, allow: 'Allow', refuse: 'Do not allow', always: 'Always in this chat', nothing: 'It sends nothing.',
    runs: (name: string) => `Using ${name}`, used: (name: string, time: string) => `Used ${name}, ${time}`, failed: (name: string) => `${name} did not work`, refused: (name: string) => `${name} was not allowed`, unused: (name: string) => `${name} was not used, because the question stayed open`, stopped: (name: string) => `${name} was stopped`, reading: (part: number, of: number) => `Reading part ${part} of ${of}`,
    sent: 'What it was asked', back: 'What came back', why: 'Why',
    byItself: 'The model may use by itself', ask: 'Ask before it uses the internet', askHelp: 'You see what is sent, and allow it or not. A tool that you pick with @ runs at once.', askOff: 'Words from your chat go to other computers without asking you.', turn: (name: string) => `The model may use ${name}`,
    more: 'Tools that you add on the Tools page can be picked with @ too. They always ask before they change something.', inProject: 'Tools in use', add: 'Add a tool', none: 'The model can use them in every chat of the project.',
  },
  projects: {
    heading: 'Projects', create: 'New project', back: 'Close project', name: 'Project name', nameHint: 'Boat', colour: 'Colour', colourOf: (n: number) => `Colour ${n}`, instructions: 'Instructions', instructionsHelp: 'Instructions, for every chat in it', instructionsHint: 'What the model should know and do in all chats of this project', noInstructions: 'What should the model know in every chat of this project?',
    edit: 'Change project', write: 'Write instructions', drop: 'Drop files here', kinds: 'Text, Markdown, tables, code, PDF and Word', choose: 'Choose files', make: 'Create', save: 'Save', cancel: 'Cancel', close: 'Close',
    files: 'Files', addFiles: 'Add files', noFiles: 'The model reads them with each question.', room: (used: string, room: string) => `${used} of ${room} tokens. The model reads all of it with each question.`, tooMuch: (used: string, room: string) => `${used} of ${room} tokens. That is too much for the model. Untick a file, or choose a longer context length in Settings.`, use: (name: string) => `Read ${name}`,
    skills: 'Skills in use', addSkill: 'Add a skill', noSkills: 'Picked skills work in every chat of the project.', ask: (name: string) => `Ask about ${name}`, empty: 'No chat yet.', remove: 'Delete project', sure: (name: string) => `Delete ${name}?`, delete: 'Delete',
    keepChats: (n: number) => (n === 1 ? 'Keep its chat' : `Keep its ${n} chats`), keepHelp: 'They move to the other chats.', dropChats: 'Delete the chats too', dropHelp: 'They cannot be brought back.', diskHelp: 'The files on your disk stay where they are.',
    move: 'Move to a project', out: 'Take out of the project', moveOf: (title: string) => `Move: ${title}`, details: 'Instructions and files', read: (n: number) => (n === 1 ? 'Read the file of the project' : `Read the ${n} files of the project`),
  },
  characters: {
    list: 'Your characters', hideList: 'Hide the list', showList: 'Show the list', nobody: 'Choose somebody to chat with',
    create: 'New character', openCard: 'Open a character card', editOne: (name: string) => `Edit ${name}`, back: 'Back to the chat', chatWith: (name: string) => `Chat with ${name}`, start: 'Start a chat', firstOne: 'Make your first character', what: 'Somebody to chat with. You say who it is and how it speaks.', all: 'All characters',
    // The form
    name: 'Character name', nameHint: 'Captain Ada', colour: 'Colour', face: 'Change the face', findFace: 'Search, for example: fox', noFace: 'Nothing found. You can also paste any emoji.', usePicture: 'Use a picture', letters: 'Letters',
    who: 'Who they are', whoHint: 'Ada Thorne, 52, captain of a steamer in 1880. Knows nothing that came after her time.', manner: 'How they speak', mannerHint: 'Short, dry sentences. Explains sea words. Starts with a small story.', rules: 'What they do, and never do', rulesHint: 'Teaches seamanship. Never gives medical advice.', first: 'First message', firstHint: 'The barometer has dropped since noon. What do you want to know?',
    examples: 'Examples of how they answer', examplesHelp: 'They shape the voice more than anything else.', you: 'You', they: 'The character', youSay: (n: number) => `Example ${n}, you`, theySay: (n: number) => `Example ${n}, the answer`, addExample: 'Add an example', dropExample: (n: number) => `Remove example ${n}`,
    more: 'Model, starters and name for apps', about: 'One line for the list', aboutHint: 'Ship’s captain who explains the sea in stories', starters: 'Things to ask, one per line', startersHint: 'Is a red sky bad?', model: 'Model', imagination: 'Imagination', levels: { usual: 'Usual', calm: 'Calm', free: 'Free', wild: 'Wild' }, short: 'Name for apps', shortHint: 'Made from the name',
    save: 'Save', saveCard: 'Save as a card', remove: 'Delete', sure: 'Delete this character? Its chats stay.', keep: 'Keep', weight: (n: number) => `About ${n.toLocaleString('en')} tokens go with each question.`, tooBig: (n: number, context: number) => `About ${n.toLocaleString('en')} tokens. That is more than half of the context of ${context.toLocaleString('en')}, so little is left for the chat.`,
    tryIt: 'Try it', tryLabel: 'Message to try', again: 'Start again', write: (name: string) => (name.trim() ? `Write to ${name.trim()}` : 'Write something'),
    // A card from outside
    look: 'Add this character?', close: 'Close', cancel: 'Cancel', add: 'Add', madeBy: (maker: string, version: string) => `${maker ? `Made by ${maker}, ` : ''}character card ${version}`, takes: (examples: number, firsts: number) => `${examples} ${examples === 1 ? 'example' : 'examples'} and ${firsts} other first ${firsts === 1 ? 'message' : 'messages'} come with it.`, leaves: (n: number) => `Its lorebook with ${n} ${n === 1 ? 'entry' : 'entries'} is left out, because this app does not know that.`, noCard: (name: string) => `There is no character in ${name}. Character cards are PNG pictures or JSON files from apps such as SillyTavern.`,
    // In a chat
    edit: 'Edit character', newChat: 'Another chat', other: 'Another beginning',
  },
  ratings: {
    good: 'Good answer', bad: 'Not good', undo: 'Take back the rating', title: 'What was not good?', reasons: { long: 'Too long', short: 'Too short', hard: 'Too complicated', wrong: 'Wrong', missed: 'Not what I asked' }, note: 'What should be different', noteHint: 'For example: use kilograms, or write "du"', all: 'Keep in mind for all answers', allHelp: 'Otherwise only for questions like this one.', save: 'Save', cancel: 'Cancel',
    heading: 'Learning from ratings', learn: 'Follow my ratings', learnHelp: 'Rate an answer with a thumb up or down, and later answers follow it. The model file does not change, and nothing leaves this PC.', export: 'Save for training', exportHelp: 'A file with your ratings for tools that train models (KTO).', exportNow: 'Save file', exported: (where: string) => `Saved as ${where}`,
  },
  edge: { name: 'Width of this part', help: 'Drag to make it wider or narrower. A double click brings the usual width back.' },
  /** At the start of a chat or a call. One of them is shown. */
  greetings: (hour: number, name = '') => {
    // Only the first name, and without one the sentences stand alone.
    const first = name.trim().split(/\s+/)[0]!;
    const [after, end] = first ? [` ${first}`, `, ${first}`] : ['', ''];
    return [
      hour < 5 ? `Still awake${end}? Let us think it through together.` : hour < 12 ? `Good morning${end}. What are we starting with today?` : hour < 18 ? `Good afternoon${end}. What are you working on?` : `Good evening${end}. What is still on your mind?`,
      `Hello${after}, how are you today?`, `What would you like to think through${end || ' together'}?`, `Hey${after}, how is it going? What can we work on?`, `What have you been wondering about lately${end}?`, `Where would you like to begin${end}?`,
    ];
  },
  chat: {
    noVoice: 'Windows has no voice. Add one in the Windows settings under Time & language, Speech.',
    input: 'Message', hint: 'Ask a question', coming: (name: string) => `${name} is on its way`,
    send: 'Send', stop: 'Stop', record: 'Record', stopRecording: 'Stop recording', removeSound: 'Remove sound',
    speak: 'Read aloud', silence: 'Stop reading', noHearing: 'This model cannot hear sound.', badSound: 'This sound could not be read.',
    noMicrophone: 'The microphone is not available. Check the Windows privacy settings.', removeImage: 'Remove image',
    thinking: 'Thinking', reading: 'Reading', thinkingAll: 'Show all', thinkingLess: 'Show less', thinkingFor: (s: number) => `${s} s`, thought: (s: string) => `Thought for ${s}`, copy: 'Copy answer', copied: 'Copied', copyCode: 'Copy code', saveCode: 'Save', writingFile: (letters: number) => `Writing a file, ${letters.toLocaleString('en')} letters`, usedTool: (tool: string, time: string) => `Used ${tool}, ${time}`, toolSent: 'The model sent', toolMade: (name: string, lines: number) => `The app made ${name} from it, with ${lines} ${lines === 1 ? 'line' : 'lines'}. It is saved to a folder only when you press Save.`, toolFailed: 'The app could not make a file from it, and told the model so.', saveFile: (name: string) => `Save ${name}`, showFile: (name: string) => `Show ${name}`, hideFile: (name: string) => `Hide ${name}`, savedAt: (where: string) => `Saved as ${where}`,
    edit: 'Edit question', edited: 'Changed question', askAgain: 'Ask again', askApart: 'Ask in a new chat', leave: 'Cancel', replaces: 'Ask again replaces everything below this question.', branch: 'Go on from here in a new chat', branched: 'Branched from',
    retry: 'Try again', stopped: 'This answer was stopped.', inUse: 'In use already',
    tooLong: 'This message is too long for the model. Shorten it, or choose a longer context length in Settings.',
    tooLongHere: 'This is too long for the model, together with the files of the project. Untick a file there, shorten the message, or choose a longer context length in Settings.',
    shortened: 'This chat is long, so the model no longer sees its oldest messages.', full: 'The answer was cut, because the context is full.', speed: (n: string) => `${n} tokens/s`, took: (time: string) => `answered in ${time}`, tokens: (n: number) => `${n} tokens`,
    noVision: 'This model cannot read images.', badImage: 'This file could not be read as an image.', unknown: 'Only images, sound and text files can be added.',
    transcript: 'Conversation', attached: 'Attached image',
    needsChat: 'Load a chat model to go on', waits: 'It is sent as soon as the model is loaded.',
  },
  talk: {
    going: (time: string) => `Call ${time}`, start: 'Start call', callAgain: 'Call again', mute: 'Mute', unmute: 'Unmute', interrupt: 'Interrupt', hangUp: 'Hang up',
    // During a call
    pop: 'Call', youName: 'You', back: 'Back to the call', toApp: 'Back to the app', fullScreen: 'Full screen', lessScreen: 'Leave full screen', call: 'Call', answers: 'Answers', usual: 'Usually after', time: (ms: number) => span(ms), memory: 'Memory', memoryHelp: 'The call ends when the memory of the model is full. A longer context length in Settings gives it more.',
    lastSpoke: (seconds: string) => `Last spoke ${seconds} s`, holdState: 'Hold the space bar', microphone: 'Microphone', usualMicrophone: 'The usual one of Windows', keyboard: 'Type something', type: 'Typed question', typeHint: 'Type a question, a name or a link to read', reading: 'Reading the page', captions: 'Captions', showTalk: 'Show what was said', closeTalk: 'Hide what was said', settings: 'Call settings',
    thinks: 'Think before answering', thinksHelp: 'Better answers to hard questions, but slower', hold: 'Hold the space bar to talk', holdHelp: 'For noisy rooms', music: 'Signals and waiting music', musicHelp: 'When you join, mute or leave, and while you are muted', pace: 'Speaking speed', paceOf: (speed: number) => (speed === 1 ? 'Normal' : `${speed}×`), voice: 'Voice', voiceOf: (name: string, accent: string) => `${name.replace('Microsoft ', '')}, ${accent}`, tune: 'While it thinks', tunes: { voice: 'Its own voice, then soft bells', bells: 'Soft bells', music: 'Music box', typing: 'Quiet typing', off: 'Silence' },
    // Calls that were made
    answerCount: (n: number) => `${n} ${n === 1 ? 'answer' : 'answers'}`, usuallyAfter: (ms: number) => `usually after ${span(ms)}`, write: 'Write my side down', writeHelp: 'Turns your recordings into text', writeNeeds: 'Load a model that writes down speech, such as Whisper.', goOn: 'Go on as chat', goOnHelp: 'Makes a chat from this call', remove: 'Delete call', sure: 'Delete this call with its sound?',
    hearing: 'Microphone sensitivity', hearings: { low: 'Low', normal: 'Normal', high: 'High' },
    hearingHelp: { low: 'For loudspeakers and noisy rooms: only clear speech close to the microphone counts.', normal: 'Ignores knocks, keys and quiet voices in the room.', high: 'Also hears quiet speech and whispering. Best with headphones.' },
    voiceStops: 'Speaking interrupts the answer', voiceHelp: 'Off if the model interrupts itself through your speakers',
    none: 'Talk with a model on this PC', what: 'These models hear you. What you say stays on this PC.', deaf: 'Your models cannot hear you. A call needs one of these.', ownVoice: 'Own voice', windowsVoice: 'Windows voice',
    speaks: (languages: string[]) => `It speaks ${languages.length > 1 ? `${languages.slice(0, -1).join(', ')} and ${languages.at(-1)}` : languages[0]}.`,
    speaksMany: (all: string[]) => (all.length === 1 ? `Speaks ${all[0]}` : `Speaks ${all.length} languages`), namesMany: (all: string[]) => (all.length === 1 ? `Made for ${all[0]}` : `Made for ${all.length} languages`), readByWindows: 'Windows reads its answers aloud',
    states: { connecting: 'Connecting', listening: 'Listening', hearing: 'Hearing you', thinking: 'Thinking', speaking: 'Speaking', ended: 'Call ended' }, mutedState: 'You are muted',
    with: (name: string, time: string) => `${name}, ${time}`, transcript: 'What was said', you: (seconds: string) => `You spoke for ${seconds} s`, length: (seconds: string) => `${seconds} s`,
    wait: (ms: number) => `Answered after ${span(ms)}`, end: { interrupted: 'Interrupted', limit: 'Cut at the longest answer', nothing: 'The model gave no answer. Say it again.' },
    notes: {
      blocked: 'Windows or the browser blocks the microphone. Allow it in the Windows privacy settings, then call again.',
      missing: 'No microphone was found. Connect one, then call again.',
      taken: 'The microphone did not start. Another program may be using it.',
      unplugged: 'The microphone was disconnected.',
      silent: 'No sound comes from the microphone. Check that it is switched on.',
      refused: 'The model did not take the call. Load it again.',
      occupied: 'Another call with this model is going on, in another window or app. End that one first.',
      lost: 'The connection to the model was lost.',
      slow: 'The model took too long, so its answer was stopped. Say it again.',
      full: 'The call is as long as the model can remember. Start a new one, or choose a longer context length in Settings.',
      idle: 'Nobody spoke for four minutes.',
      busy: 'The model was needed for something else.',
      language: 'There is no voice for the language of this answer.',
      voiceless: 'Windows has no voice to read the answers. Add one in the Windows settings, under Time & language, Speech.',
      unread: 'Windows could not read a part of this answer.',
    },
  },
  transcribe: {
    start: 'Write it down', result: 'What was said', drop: 'Drop a recording here, or',
    choose: 'Choose a recording', record: 'Record', stopRecording: 'Stop recording', recorded: 'My recording', noMicrophone: 'The microphone is not available. Check the Windows privacy settings.',
    how: 'The text appears here. Long recordings and videos work too.', language: 'Language', anyLanguage: 'Found by itself',
    none: 'No speech model on this PC yet',
    writing: 'Written down so far', progress: (now: string, all: string) => `${now} of ${all}`, stop: 'Stop', stopped: 'Stopped before the end.',
    nothing: 'No speech was found in it.', unreadable: 'This file could not be read as sound.', copy: 'Copy text', copied: 'Copied', save: 'Save as file',
  },
  /** The page Text to speech. */
  speech: {
    voice: 'Voice', speed: 'Speed', times: (n: number) => (n === 1 ? 'Normal' : `${n} times`), text: 'Text', hint: 'Write or paste a text', start: 'Read it aloud', stop: 'Stop', letters: (n: number) => `${n.toLocaleString('en')} letters`,
    model: 'Model', windows: 'Windows', reads: (languages: string[]) => `Reads ${languages.length > 1 ? `${languages.slice(0, -1).join(', ')} and ${languages.at(-1)}` : languages[0]}.`, winReads: 'Reads the languages whose voices are installed in Windows.', accents: { 'en-US': 'American English', 'en-GB': 'British English' }, sexes: { f: 'woman', m: 'man' },
    getting: (done: string, all: string) => `${done} of ${all}`, 
    result: 'The sound', starting: 'The voice is getting ready', making: (time: string) => `Reading, ${time} made so far`, playing: 'Reading', save: (kind: string) => `Save as ${kind}`, how: 'Hear the sound here, and save it as MP3 or WAV.', fill: 'Fill in an example',
    heldCard: 'Loaded on the graphics card.', heldCpu: 'Loaded on the processor.', onCpu: 'The graphics card has too little room, so it takes longer.', only: (model: string, languages: string[]) => `${model} only reads ${languages.join(', ')}. Choose another model for this text.`, winOnly: 'No voice of Windows on this PC reads this language. Add one in the Windows settings under Time & language, Speech, or find another voice above.', noWords: 'There are no words to read.', silent: 'This voice gave no sound for this text. Choose another voice.', before: 'This is the text before your changes.', call: 'Not possible during a call.',
    example: 'The last train leaves at ten past eleven.',
  },
  embeddings: {
    texts: 'Texts to search', each: 'One text per line', question: 'What are you looking for?', compare: 'Compare',
    fill: 'Fill in an example', count: (n: number) => (n === 1 ? '1 text' : `${n} texts`),
    example: { question: 'what keeps me warm on a winter morning', texts: ['Garden chair with a loose screw', 'Thick wool socks, knitted by my aunt', 'Umbrella with one bent rib', 'Thermos that keeps tea hot for six hours', 'Paperback about lighthouses', 'Box of old bicycle bells'] },
    result: 'Closest texts', how: 'Finds the texts that are closest in meaning to your words.',
    none: 'No embedding model on this PC yet',
    facts: (tokens: number, ms: number) => `${tokens} tokens, ${ms} ms`,
    closest: 'Closest in meaning first', score: 'Similarity, at most 1',
    numbers: (n: number) => `${n} numbers for your search`, copy: 'All numbers',
  },
  decisions: {
    state: 'Text to decide about', question: 'Your question about it', decide: 'Decide', kind: 'Kind of question', fill: 'Fill in an example',
    example: { state: 'The new kettle came today. It has the same crack as the first one, and now the lid is missing too.', questions: {
      noul: { question: 'Is a part missing?', answers: '' },
      choice: { question: 'Who should take care of it?', answers: 'Returns and repairs\nLate parcels\nInvoices' },
      score: { question: 'How annoyed is this customer?', answers: 'Not at all\nA little\nQuite\nVery' },
    } },
    kinds: { noul: 'Yes or no', choice: 'One of several', score: 'On a scale' }, answers: 'Possible answers', yes: 'Yes', no: 'No',
    each: { state: 'A message, a review, a report', choice: 'One possible answer per line, for example the teams of your company', score: 'The steps of the scale, one per line, lowest first' },
    result: 'The answer', how: 'Answers your question, and says how likely each answer is.',
    none: 'No decision model on this PC yet',
    facts: (tokens: number, ms: number) => `${tokens} tokens, ${ms} ms`,
  },
  sound: { name: 'Attached sound', play: 'Play', pause: 'Pause', position: 'Position', at: (now: string, all: string) => `${now} of ${all}`, broken: 'This sound cannot be played.' },
  /** A call in a terminal. */
  cli: {
    callKeys: 'm mute   Esc interrupt   t type   + - speed   q hang up', spoke: (seconds: number) => `(${seconds} s of speech)`, cut: '(interrupted)',
    cannotTalk: (name: string) => `${name} cannot hear. Choose a model that reads sound.`, noTerminal: 'A call needs a terminal window.',
  },
  /** Writing in any program by speaking. The first part is shown over other programs. */
  dictation: {
    noPlace: 'Click into a text field first', noPlaceMore: 'Or press the keys again', letGo: 'Let go to write', pause: 'Pause', goOn: 'Go on', end: 'End', cancel: 'Cancel', close: 'Close', writing: 'Writing it down', nothing: 'Nothing was heard', checkMicrophone: 'Check the microphone', speakUp: 'Speak a little louder', noMicrophone: 'No microphone',
    refused: 'Typing is blocked here', refusedWhy: 'The program runs as administrator', failed: 'That did not work', noModel: 'No speech model', getModel: 'Download Whisper in Lomodo', busy: 'The model still answers', loading: 'Loading', inUse: 'You are dictating now. End it first, then load or unload a model.',
    name: 'Dictation', on: 'Write in any program by speaking', onHelp: 'Hold the keys, speak and let go. Or press them once, and the words are written while you speak, until you press them again or click End. Lomodo stays next to the clock for it.',
    keys: 'Keys for speaking', keysOf: { 'ctrl+win': 'Ctrl + Win', 'right-ctrl': 'Right Ctrl', f8: 'F8', f9: 'F9' },
    model: 'Speech model', modelHelp: 'It stays in the memory while dictation is on. If you load another model meanwhile, it comes back when you press the keys.', find: 'Find a speech model', language: 'Spoken language', anyLanguage: 'Found out by the model',
    startup: 'Start with Windows', startupHelp: 'Only the icon next to the clock, without the window.',
  },
  usage: { api: 'API', apiOff: 'off', apiBusy: 'port in use', apiOn: (address: string) => `The API answers at ${address}. Open its page`, apiIsOff: 'The API is off. Open its page', apiTaken: 'Another program uses the port of the API. Open its page', label: 'PC usage', gpu: 'GPU', gpuMemory: 'GPU memory', cpu: 'CPU', ram: 'RAM',
    facts: 'This PC and the model', card: 'Card', heat: (degrees: number) => `${degrees} °C`, quant: 'Quant', voice: 'Speech', voiceHelp: (onCard: boolean) => `Loaded for reading aloud, ${onCard ? 'on the graphics card' : 'on the processor'}. It ends by itself after two minutes without a text.`, changeDevice: (now: string) => `Device: ${now}, change it`, noCard: 'No graphics card from NVIDIA was found.', runs: 'Device', runsOn: { cuda: 'CUDA', both: 'CUDA and CPU', cpu: 'CPU' }, layers: (there: number, all: number) => `${there} of ${all} layers of the model are on the graphics card.`, engine: 'Engine', context: 'Context', changeContext: (n: string) => `Context: ${n} tokens, change it`, contextHelp: 'How much of a chat the model can see. It starts again with the new length.', contextBusy: 'Wait until the model has finished.', tokens: (n: string) => `${n} tokens`, speed: 'Speed', rate: (n: string) => `${n} tokens/s` },
  agents: {
    count: (n: number) => `${n} ${n === 1 ? 'agent' : 'agents'}`, create: 'New agent', createTool: 'New tool', close: 'Close', inFolder: 'It works in the folder of an agent. Add it to one to use it.', sureTool: 'Delete this?', toolsTitle: (n: number) => `${n} ${n === 1 ? 'tool' : 'tools and servers'}`, kindsOfTool: { mcp: ['MCP server', 'Connects calendars, browsers, data.'], http: ['Web request', 'Calls the address of a web service.'] } as Record<'mcp' | 'http', [string, string]>,
    intro: 'Make your first agent', what: 'A model with a task, tools and other agents to help it.',
    starts: {
      empty: ['Empty', 'Begin with your own instructions.'], files: ['Knows your files', 'Finds answers in a folder of yours.'],
      team: ['Two agents', 'One sorts questions, one answers.'], review: ['Write and review', 'One writes, one checks, in rounds.'],
    } as Record<string, [string, string]>,
    columns: { name: 'Name', about: 'Used for', model: 'Model', last: 'Last run', kind: 'Kind' }, loaded: 'The loaded one', never: 'Never', gone: 'Deleted model',
    kinds: { model: 'Decides itself', sequence: 'In order', loop: 'In rounds' }, back: 'All agents',
    tabs: { editor: 'Editor', runs: 'Runs' }, tabsLabel: 'View of this agent', code: 'Code', codeFor: (name: string) => `${name} in your own app`, stopRun: 'Stop run', menu: 'More', duplicate: 'Duplicate', isSaved: 'Saved', saving: 'Saving', notSaved: 'Not saved',
    states: { running: 'Working', waiting: 'Waits for you', done: 'Done', failed: 'Failed', stopped: 'Stopped', refused: 'Refused' },
    // The graph
    graph: 'Graph', fit: 'Show everything', zoomIn: 'Zoom in', zoomOut: 'Zoom out', tidy: 'Tidy up', tidyHelp: 'puts everything back in rows', add: 'Add', find: 'Find on the canvas', findHint: 'Name of a tool or agent', start: 'Question', startFrom: 'Page, API or terminal', hasTools: 'Skills and tools',
    note: 'Add note', noteText: 'Text of the note', noteHint: 'Double-click to write. Markdown works.', editNote: 'Edit note', removeNote: 'Remove note',
    openPart: (name: string) => `Open ${name}`, turnOff: (name: string) => `Switch off ${name}`, turnOn: (name: string) => `Switch on ${name}`, takeOff: (name: string) => `Remove ${name}`, addAfter: (name: string) => `Add an agent after ${name}`, isOff: 'Off', pinned: 'Fixed answer', times: (n: number) => `${n} times`, how: { handoff: 'hands over', tool: 'gives a job' }, asks: 'Asks first', pull: 'Drag to another agent, or into the free space', insertBefore: (name: string) => `Add step before ${name}`, linkTo: (name: string) => `What happens with ${name}`, againRounds: (n: number) => `again, at most ${n} ${n === 1 ? 'round' : 'rounds'}`, undo: 'Undo', redo: 'Redo',
    adding: {
      web: 'Your web requests', newAgent: 'New agent', newHelp: 'Starts empty, with a name you can change', agents: 'Other agents', connect: 'Connect', starting: 'Connecting', more: 'Set up tools', moreHelp: 'MCP servers and web requests of your own', to: (name: string) => `Add to ${name}`, search: 'Search tools and agents',
      title: (name: string) => `What should ${name} use?`, next: (name: string) => `Next step of ${name}`, another: 'Another agent', anotherHelp: 'Gives it a job, or hands over', back: 'All groups', hasAll: (name: string) => `${name} has all of these.`, tool: (name: string) => `Add a tool to ${name}`, asks: 'Tools that change or send something ask you first.',
      noSkills: 'Write or switch on a skill on the Skills page first.',
      groups: { skills: ['Skills', 'Instructions for one kind of work'], files: ['Files', 'List, search, read and write in one folder'], web: ['Web page', 'Reads the text of a page'], console: ['PowerShell', 'Runs a command on this PC'], sums: ['Sums and time', 'Calculates exactly, knows the date'] } as Record<'skills' | 'files' | 'web' | 'console' | 'sums', [string, string]>,
    },
    // An open part of the graph
    toCanvas: 'Back to the canvas', goTo: (name: string) => `Go to ${name}`, output: 'Output', settings: 'Settings', form: 'Form of the input', forms: { text: 'Text', json: 'JSON' }, settingParts: { main: 'Parameters', more: 'Settings' }, runStep: 'Run this step', tryHint: 'Write a question to run this agent alone', notRun: 'Has not run yet.', did: 'What it did',
    offHere: 'Switch off', offHelp: 'It stays on the canvas, and the agent does not know of it.', pin: 'Use a fixed answer', pinHelp: 'Runs from this app get the text below, and the tool does not run. Other apps get the real answer.', folderFirst: 'Choose a folder in the settings of the agent first.',
    // All runs
    allRuns: 'All runs', filter: 'Which runs', everyResult: 'Every result', noRuns: 'This agent has not run yet.', kept: 'Kept for 30 days on this PC.', byApp: 'This app', repeat: 'Run again', repeatHelp: 'Asks the same question again, with the agent as it is now', toEditor: 'Open in the editor', toEditorHelp: 'Shows its conversation and steps on the canvas', removeRun: 'Delete run',
    uses: { handoff: 'Hand over', tool: 'Give a job', step: 'Next in order' }, useHelp: { handoff: 'It takes over the conversation and answers itself.', tool: 'It does one job and reports back. It does not see the conversation.', step: 'It runs at its place in the order.' },
    // Settings of an agent
    name: 'Name for apps and agents', about: 'Used for', aboutHint: 'Other agents read this to decide when to use it.', kind: 'How it works',
    kindHelp: { model: 'The model decides which tools and agents to use.', sequence: 'Its agents run one after the other. Each gets the answer of the one before.', loop: 'Its agents run in rounds, until one of them ends it. The result is the answer that was saved last.' },
    instructions: 'Instructions', instructionsHint: 'What it should do, and how. {name} puts in an answer that another agent saved.', model: 'Model', thinking: 'Thinking', usual: 'Usual', folder: 'Folder for files', folderHint: 'File tools can open only this folder.',
    mustUse: 'Must use a tool first', temperature: 'Temperature', turns: 'Turns at most', turnsHelp: 'How often it may ask the model in one run.', rounds: 'Rounds at most', saveAs: 'Save the answer as', saveAsHelp: 'Other agents of the run can use it in their instructions.', schema: 'Answer as JSON', schemaHint: 'A JSON schema. Empty for normal text.', badSchema: 'This is not valid JSON yet.',
    order: 'Order', up: (name: string) => `Move ${name} up`, noTools: 'This model may not call tools well. Choose a chat model.', needsFolder: 'Choose a folder below, or the file tools have nothing to open.',
    remove: 'Delete agent', sure: 'Delete this agent?', yes: 'Delete', keep: 'Keep', modelName: 'Its name as a model', kit: 'Python package', install: 'Install', program: 'Program', sampleQuestion: 'What can you do?', askOutside: 'Nobody can be asked in these packages, so tools that ask first are refused. With Requests you can say yes: the API page has that call.',
    // Settings of a tool
    ask: 'Ask me before it runs', askHelp: 'The run waits until you agree. Without a window, for example through the API, it is refused.', takes: 'What it takes', nothing: 'Nothing', required: 'required', test: 'Test it', tested: 'Result', take: 'Remove from agent', from: { own: 'Tool of the app', http: 'Your web request', skill: 'Skill' }, free: 'Run its programs without asking', freeHelp: 'Also when another app uses the agent. They can read your files and use the internet, but change nothing outside of their box.', skillHelp: 'With one skill the agent always works by it. With several it opens the one that fits.', skillPage: 'Open its page', skillAlways: 'Always used', unlink: 'Remove link',
    // Trying it
    input: 'Input',
    chat: 'Chat', talk: 'Conversation', question: 'Question for the agent', hint: 'Ask the agent', send: 'Send', stop: 'Stop', fresh: 'New conversation', earlier: 'Earlier conversations', stepwise: 'Stop before every tool', stepwiseHelp: 'Waits for your yes at each tool and agent, so you can look at the arguments and change them.', empty: 'Ask something below. The graph shows what the agent does.', run: 'Run agent', logs: 'Logs', noLogs: 'Each step of a run appears here.', canvasHelp: 'Double-click a part to change it', fold: 'Hide logs', size: 'Height of the logs', width: 'Width of the chat', widthHelp: 'Drag to make the chat wider. A double click brings back the usual width.', forget: 'Delete conversation',
    allow: 'Allow', refuse: 'Refuse', always: 'Allow for this run', wants: (tool: string) => `Wants to use ${tool}`, handing: (name: string) => `Hand over to ${name}`, handed: (name: string) => `Handed over to ${name}`, arguments: 'Arguments', result: 'Result', nothingBack: 'No result', badJson: 'This is not valid JSON.', details: 'Details', thought: 'Thinking', byApi: 'Another app',
    // Steps
    thinks: 'Thinking', calls: (names: string) => `Calls ${names}`, tokensShort: (n: number) => `${n} tokens`,
    codeOf: 'What the program does', codeKinds: { use: 'Uses it', whole: 'Builds it' }, codeHelp: { use: (name: string) => `Asks ${name} in Lomodo, with its tools and settings there.`, whole: (name: string) => `Has the instructions and tools of ${name} in it. Only the model runs in Lomodo.` },
    stepKinds: { agent: 'Agent', model: 'Model', tool: 'Tool', handoff: 'Hand-over' }, tokens: (read: number, wrote: number) => `${read} tokens read, ${wrote} written`, speed: (n: number) => `${Math.round(n)} tokens/s`, first: (ms: string) => `first word after ${ms}`, all: 'In all',
    parts: { input: 'What it got', output: 'What came out', tools: 'Tools it could use', settings: 'Settings sent', raw: 'As JSON' }, roles: { system: 'Instructions', user: 'Question', assistant: 'Model', tool: 'Tool' } as Record<string, string>,
    again: 'Run again from here', againHelp: 'Starts a new run at this step. Change the text first to see what would happen.', change: 'Change result', previous: 'Step before', next: 'Next step', saved: 'Saved values',
    // Tools and servers
    server: 'MCP server', addServer: 'Add MCP server', serverHelp: 'Servers give agents more tools, for example for calendars, databases or browsers. Only add those you trust: they run as programs on this PC.', serverName: 'Name of the server', paste: 'Settings from its web page', pasteHint: 'Paste the part with "mcpServers", or fill in the fields.', command: 'Command', commandHint: 'npx -y name-of-the-server', url: 'Or its address', env: 'Environment', envHint: 'One per line: NAME=value', headers: 'Headers', headersHint: 'One per line: Name: value',
    save: 'Save', cancel: 'Cancel', edit: 'Edit', delete: 'Delete', toolCount: (n: number) => `${n} ${n === 1 ? 'tool' : 'tools'}`, off: 'Not connected yet',
    request: 'Web request', addRequest: 'Add web request', requestHelp: 'Turns the address of a web service into a tool.', requestName: 'Name of the tool', requestAbout: 'What it does', requestAboutHint: 'The model decides by this text when to use it.', method: 'Method', address: 'Address', addressHint: 'https://example.com/parcels/{number}', values: 'Values the model fills in', valueName: 'Name', valueAbout: 'Meaning', valueType: 'Type', types: { string: 'Text', number: 'Number', boolean: 'Yes or no' }, addValue: 'Add value', removeValue: (name: string) => `Remove ${name || 'value'}`,
  },
  add: {
    label: 'Add', file: 'Text file', files: 'TXT, Markdown, CSV, code, PDF, Word', image: 'Image', images: 'PNG, JPEG, WebP, GIF, BMP', noModel: 'Choose a model first', noImages: 'This model cannot see',
    sound: 'Sound', sounds: 'WAV, MP3, M4A, FLAC, OGG', noSounds: 'This model cannot hear',
  },
  tool: {
    find: 'Find one', others: 'Find others', model: 'Model', input: 'Input', show: 'What to show', views: { result: 'Result', code: 'Code' }, language: 'Language', withKey: 'Copy puts in your key.' },
  thinking: { label: 'Thinking', cannot: 'This model does not think', of: (name: string) => `Thinking of ${name}`, levels: { off: 'Off', on: 'On', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Maximum' } as Record<string, string> },
  models: {
    search: 'Search Hugging Face', loading: 'Loading', download: 'Download', none: 'Nothing found.', noneFits: 'Nothing found that this PC can run.', larger: 'Show larger ones too',
    searching: 'Searching', show: 'Show download', load: 'Load', owned: 'on this PC', versions: 'Choose a size', page: 'Page on Hugging Face', best: 'best choice', about: 'Sizes',
    downloads: (n: string) => `${n} downloads`,
    columns: { name: 'Name', use: 'Used for', runs: 'Runs on', downloads: 'Downloaded', updated: 'Updated' },
    fits: 'Only what this PC can run', runs: { gpu: 'GPU', split: 'GPU and CPU', cpu: 'CPU', none: 'Too large' }, slower: 'slower',
    order: 'Order', orders: { downloads: 'Most downloaded', updated: 'Recently updated' },
    kind: 'Kind of model', kinds: { all: 'All kinds', chat: 'Chat', images: 'Chat with images', speech: 'Speech to text', voices: 'Text to speech', omni: 'Chat with sound', embeddings: 'Search by meaning', decisions: 'Typed questions' },
    helper: (can: { vision: boolean; audioIn: boolean; audioOut: boolean }, more: string) =>
      `${[...(can.vision ? ['images'] : []), ...(can.audioIn ? ['sound'] : []), ...(can.audioOut ? ['speech'] : [])].join(', ').replace(/, (\w+)$/, ' and $1').replace(/^./, (c) => c.toUpperCase())} (${more} more)`, noFiles: 'This page has no file that runs here.',
    tiny: 'Each file knows the languages in its name. With several of them, Lomodo finds the language by itself.',
    whisper: 'Larger ones make fewer mistakes and take longer. Those with .en only understand English.',
    fit: { gpu: 'Should run fully on your GPU.', split: 'Part of it will run on the CPU, so answers come slower.', none: 'Needs more memory than this PC has.' },
  },
  downloads: {
    begin: 'Good models to begin with', card: (name: string) => `Download of ${name}`, show: 'Show all downloads',
    running: 'Downloading', local: (n: number, size: string) => `${n} ${n === 1 ? 'model' : 'models'} on this PC, ${size}`, folder: 'Open folder',
    columns: { name: 'Name', use: 'Used for', quant: 'Compression', bytes: 'Size' }, details: 'Details', close: 'Close', runs: 'Runs on', fit: { gpu: 'The GPU', split: 'GPU and CPU, slower', none: 'Too large for this PC' },
    uses: { chat: 'Chat', images: 'images', sound: 'sound', voice: 'voice', transcribe: 'Speech to text', read: 'Text to speech', embed: 'Search by meaning', decide: 'Typed questions' }, open: 'Open', none: 'Nothing here yet.', find: 'Find a model', amount: (done: string, total: string) => `${done} of ${total} GB`,
    speed: (mb: string) => `${mb} MB/s`, checking: 'Checking the file', failed: 'Stopped by an error',
    soon: 'Less than a minute left', minutes: (n: number) => `About ${n} min left`, hours: (h: number, min: number) => `About ${h} h ${min} min left`,
    cancel: 'Cancel', again: 'Download again', clear: 'Remove from list',
    load: 'Load', unload: 'Stop', loading: 'Loading', inUse: 'In use', atStart: 'Load when Lomodo starts', atStartHelp: 'The chat is ready at once and does not ask for a model.', starts: 'Loads at start',
    short: 'Name for other apps', change: 'Change name', shortHelp: 'Leave it empty for the automatic name.',
    context: 'Longest context', reads: 'Reads', licence: 'Licence', text: 'Text', images: 'images', sound: 'sound',
    answers: 'Answers with', speech: 'Text and speech', spoken: 'Speech', embeddings: 'Embeddings (numbers)', written: 'Text', decisions: (chats: boolean) => (chats ? 'Text, and probabilities for typed questions' : 'Probabilities for typed questions'),
    needed: 'This model came with Lomodo. Dictation and Transcribe need it until there is another one for speech.', remove: 'Delete from PC', sure: 'Delete the file for good?', yes: 'Delete', keep: 'Keep',
  },
  api: {
    connection: 'More settings', list: 'What the API can do', anthropic: 'For Anthropic apps', renew: 'New key', about: 'Details', sides: { code: 'Code', fields: 'Fields', answer: 'Answer' },
    broken: 'The request is not valid JSON yet. The code appears again when it is.', before: 'Send the request to see the answer here.', keys: 'Ctrl+Enter',
    install: 'Install', first: (runtime: string) => `Install this first. It needs ${runtime} or newer.`, nothing: (runtime: string) => `Needs only ${runtime} or newer, no package.`, server: 'Server', on: 'On', waits: 'On, but no model is loaded', switchOff: 'Off: other apps get an error',
    address: 'Base URL', key: 'API key', copy: 'Copy', copied: 'Copied', show: 'Show', hide: 'Hide', generate: 'Generate',
    sure: 'Apps with the old key will stop working.', yes: 'Replace key', keep: 'Keep current',
    port: 'Port', portError: 'Use a number from 1024 to 65535.', serve: 'Start without a window', network: 'Other devices', networkYes: 'May connect from this network',
    required: 'required', id: 'Id in the address', body: 'Request', language: 'Language', example: 'Example code',
    same: 'This is your request as code.', withKey: 'The copy button puts in your real key.', sampleSkill: 'Sends a small skill, sample-skill. It stays until you delete it.', sample: 'A short recording that says "Hello from my own PC." is sent with it.',
    loads: (name: string) => `Loads ${name} first.`,
    send: 'Send', stop: 'Stop', testing: 'Waiting for the answer', answer: 'Answer', raw: 'As the API sent it',
    result: (status: number, ms: number, first: number, events: number) => [String(status), ...(first ? [`first words after ${span(first)}`] : []), `${span(ms)}${events ? ' in total' : ''}`, ...(events ? [`${events} events`] : [])].join(', '),
    trial: 'Test', trials: { text: 'Plain text', json: 'JSON by schema', tool: 'Tool call', picture: 'Picture', recording: 'Recording', words: 'Plain text', subtitles: 'Subtitles', times: 'Time of each word', typed: 'Typed question', spoken: 'Spoken question', yesNo: 'Yes or no', choice: 'One of several', score: 'On a scale' }, switches: { stream: 'Stream', think: 'Thinking' },
    needs: { chats: 'Load a chat model', embeds: 'Load an embedding model', decides: 'Load a decision model', speaks: 'Get a voice model', talks: 'Load a model that hears and speaks', hears: 'Load a model that hears speech' },
    noFields: 'This call has no fields.', noBody: 'This call has no body. It only sends your key:', noCurl: 'curl cannot hold a live conversation. Choose Python or JavaScript.',
    groups: { agents: 'Agents', characters: 'Characters', text: 'Chat, for OpenAI apps', anthropic: 'Chat, for Anthropic apps', numbers: 'Meaning of texts', decisions: 'Questions with fixed answers', sound: 'Speech', skills: 'Skills', files: 'Files', list: 'Models' },
    calls: {
      agents: { name: 'Show your agents', about: 'Lists your agents.', more: 'To use one with the packages of OpenAI or Anthropic, send agent/ and its name as the model.', fields: {} },
      makeAgent: { name: 'Create an agent', about: 'Makes an agent. Only possible from this PC.', more: 'The same fields sent to /agents/ and its name change it.', fields: {
        name: 'Small letters and digits, with dashes.', instructions: 'What it should do.', description: 'Tells other agents when to use it.', model: 'Short name of a model. Without it the agent uses the loaded one.', kind: 'model, sequence (its agents in order) or loop (in rounds).', tools: 'Each with a name, from (own, http or mcp: and the name of the server) and ask, which waits for a yes.', agents: 'Each with a name and how: handoff, tool or step.', folder: 'The only folder that file tools may open.', output_schema: 'A JSON schema for the answer.', save_as: 'Other agents read the answer under this name.', must_use: 'Begins with a tool.', max_turns: 'Questions to the model in one run, at most.', rounds: 'Of a loop, at most.', temperature: '0 to 2.', thinking: 'off, on, or a level of the model.' } },
      runAgent: { name: 'Run an agent', about: 'Runs an agent and gives its answer with every step.', fields: {
        id: 'Name of the agent.', input: 'The question, or a list with text, pictures and sound.', stream: 'Sends each step and word as it comes.', thread_id: 'Goes on with the conversation of an earlier run.', values: 'Values for {name} in the instructions.', background: 'Answers at once. Ask for the run later.' } },
      runs: { name: 'Show past runs', about: 'The last 200 runs, the newest first.', fields: {} },
      run: { name: 'Show one run', about: 'One run with all its steps.', fields: { id: 'The id of the run. It starts with run_.' } },
      approve: { name: 'Say yes or no to a tool', about: 'Says yes or no to a tool that waits. Only from this PC.', more: 'The run has the status requires_approval.', fields: {
        id: 'The id of the run.', approve: 'true or false.', step_id: 'Which step. Without it the first that waits.', input: 'Other arguments for the tool.', reason: 'Tells the model why not.', always: 'Does not ask for this tool again in this run.' } },
      chat: { name: 'Chat with a model', about: 'Answers a conversation, which is sent whole each time.', fields: {
        messages: 'The conversation: role and content of each message. Content can hold text, image_url and input_audio.', model: 'Short name of the model. The loaded one is used when it is left out.',
        stream: 'Sends the answer word by word.', max_tokens: 'Longest answer, thinking included.', temperature: '0 gives the most likely words, higher gives more variety.', tools: 'Functions of your app that the model may ask for.',
        tool_choice: 'auto, none, required, one function, or allowed_tools.', parallel_tool_calls: 'false allows one call at a time.',
        skills: 'Names of skills that the model follows. An addition of Lomodo: OpenAI has skills only in Responses.', response_format: 'Forces JSON, also with a schema: {"type": "json_schema", "json_schema": {"name", "schema"}}. Works together with tools.', chat_template_kwargs: '{"enable_thinking": false} turns thinking off.' } },
      responses: { name: 'Ask, and keep the answer', about: 'Answers a question and remembers it.', more: 'Continue with previous_response_id, without sending the conversation again. Answers are kept on this PC for 30 days.', fields: {
        input: 'A question, or a list of messages. Content can hold input_text, input_image and input_audio. Sound comes as an audio_url with a data URL, or as the file_id of an upload.', model: 'Short name of the model. The loaded one is used when it is left out.', instructions: 'How the model should behave.', previous_response_id: 'The id of the answer to continue.',
        reasoning: '{"effort": "none"} turns thinking off.', stream: 'Sends the answer word by word.', store: 'false does not keep the answer.', max_output_tokens: 'Longest answer, thinking included.', tools: 'Functions of your app that the model may ask for, or custom tools that take plain text.',
        tool_choice: 'auto, none, required, one function, or allowed_tools.', parallel_tool_calls: 'false allows one call at a time.', text: 'Forces JSON, also with a schema: {"format": {"type": "json_schema", "name", "schema"}}. Works together with tools.' } },
      response: { name: 'Show a kept answer', about: 'Gives back an answer that was kept.', fields: { id: 'The id of the answer. It starts with resp_.' } },
      removeResponse: { name: 'Delete a kept answer', about: 'Deletes an answer that was kept.', fields: { id: 'The id of the answer. It starts with resp_.' } },
      messages: { name: 'Chat in the Anthropic form', about: 'Answers a conversation in the form of Anthropic.', more: 'The key can be sent as x-api-key or as Authorization: Bearer.', fields: {
        messages: 'The conversation. Content can hold text, image, tool_use and tool_result.', model: 'Short name of the model. Names such as claude-sonnet are refused, because that model is not on this PC.',
        max_tokens: 'Longest answer, thinking included.', system: 'How the model should behave.', container: '{"skills": [{"type": "custom", "skill_id": "your-skill"}]} gives the model the text of skills. Their programs only run in agents.', thinking: '{"type": "enabled", "budget_tokens": 1024} lets the model think first. It is off otherwise.',
        stream: 'Sends the answer word by word, with the events of Anthropic.', temperature: '0 gives the most likely words, higher gives more variety.', tools: 'Functions of your app that the model may ask for.',
        tool_choice: 'The type auto, any, none, or tool with a name.', output_config: 'Forces JSON by a schema: {"format": {"type": "json_schema", "schema"}}. Works together with tools.' } },
      countTokens: { name: 'Measure a conversation', about: 'Tells how long a conversation is, without an answer.', fields: {
        messages: 'The conversation to measure.', model: 'Short name of the model.', system: 'Counted too.', tools: 'Counted too.' } },
      embeddings: { name: 'Turn texts into numbers', about: 'Turns texts into numbers. Similar texts get similar numbers.', fields: {
        input: 'One text, or a list of texts.', model: 'Short name of the model.', dimensions: 'Shorter lists of numbers, for models that allow it.', encoding_format: 'float or base64.' } },
      decide: { name: 'Answer a question about a text', about: 'Answers typed questions about a text, with probabilities.', more: 'Follows the System One API of TypeSafe, whose packages need the address without /v1.', fields: {
        state: 'What the questions are about.', questions: 'A name for each question, with its type, instructions and criteria. noul is yes or no, choice picks one of the named criteria, score places it on a list of levels.',
        model: 'Short name of the model.', files: 'Pictures as data URLs, for models that read them. Some also take sound.' } },
      speech: { name: 'Read a text aloud', about: 'Reads a text aloud and gives back the sound.', fields: {
        input: 'The text to read.', model: 'Short name of the model.', voice: 'A voice of the model, from GET /audio/voices. Names from OpenAI, such as alloy, also work.', response_format: 'mp3, wav, pcm, aac or flac. A chat model that speaks only gives wav and pcm.', speed: 'From 0.25 to 4. Only for models that read aloud.', stream_format: 'audio sends the sound while it is made, sse sends it as events.' } },
      voices: { name: 'Show the voices', about: 'Lists the voices of the models that read aloud.', fields: {} },
      transcription: { name: 'Write down a recording', about: 'Writes down a recording of any length.', more: 'The name whisper-1 uses a Whisper model of yours.', fields: {
        file: 'WAV, MP3, FLAC, M4A, WebM or OGG, sent as a form.', model: 'Short name of the model.', response_format: 'json or text. Whisper models also give srt, vtt and verbose_json.',
        'timestamp_granularities[]': 'word or segment, for verbose_json.', language: 'Two letters, such as en. Whisper finds out by itself when it is left out.', prompt: 'Names and unusual words in the recording, for Whisper models.', stream: 'Sends the text piece by piece.', temperature: '0 when left out, so the same recording gives the same text.' } },
      realtime: { name: 'Talk with a model live', about: 'Talks with a model live, as the Realtime API of OpenAI.', more: 'It is a WebSocket. The test sends the events on the left and shows what comes back.', fields: {} },
      characters: { name: 'Show your characters', about: 'Lists your characters.', more: 'To chat with one, send character/ and its id as the model, in the form of OpenAI or Anthropic.', fields: {} },
      makeCharacter: { name: 'Create a character', about: 'Makes a character. Only possible from this PC.', more: 'The same fields sent to /characters/ and its id change it.', fields: { name: 'Shown to people.', who: 'Who it is and what it knows.', manner: 'How it speaks.', rules: 'What it does, and never does.', first_message: 'What it says at the start.', examples: 'Each with user and character. They shape the voice most.', about: 'One line for lists.', starters: 'Things to ask.', emoji: 'Its face.', model: 'Short name of a model. Without it the loaded one is used.', temperature: 'Higher gives more variety.' } },
      character: { name: 'Show one character', about: 'Tells more about one character.', fields: { id: 'The name for apps, such as captain-ada.' } },
      removeCharacter: { name: 'Delete a character', about: 'Deletes a character. Its chats in the app stay.', fields: { id: 'The name for apps.' } },
      skills: { name: 'Show your skills', about: 'Lists the skills that are switched on. The name is the id.', fields: {} },
      makeSkill: { name: 'Add a skill', about: 'Adds a skill from a ZIP file or from its files.', more: 'One of the files is SKILL.md. A new version goes to /skills/, its name and /versions.', fields: { 'files[]': 'Up to 30 MB, sent as a form.' } },
      skill: { name: 'Show one skill', about: 'Tells more about one skill.', more: 'Its files are at /content behind this address.', fields: { id: 'The name of the skill.' } },
      removeSkill: { name: 'Delete a skill', about: 'Deletes a skill that this app keeps.', fields: { id: 'The name of the skill.' } },
      upload: { name: 'Upload a file', about: 'Keeps a recording on this PC for several requests.', more: 'It stays until you delete it.', fields: { file: 'Up to 100 MB, sent as a form.', purpose: 'user_data.' } },
      files: { name: 'Show your files', about: 'Lists the files that were uploaded.', fields: {} },
      file: { name: 'Show one file', about: 'Tells more about one file.', more: 'Its content is at /content behind this address.', fields: { id: 'The id of the file. It starts with file-.' } },
      removeFile: { name: 'Delete a file', about: 'Deletes an uploaded file.', fields: { id: 'The id of the file. It starts with file-.' } },
      models: { name: 'Show your models', about: 'Lists the models a request can name.', more: 'status.value tells which one is loaded.', fields: {} },
      model: { name: 'Show one model', about: 'Tells more about one model.', fields: { id: 'Short name of the model.' } },
    } as Record<EndpointId, { name: string; about: string; fields: Record<string, string> }>,
    problems: 'Help', codes: 'Error codes',
    errorForm: 'Errors have the form that the official OpenAI and Anthropic packages read. Look at error.code for the reason.',
    errors: [
      [400, 'model_not_loaded', 'The model is on this PC, but another one is loaded, and Settings do not let apps change it.'], [400, 'context_length_exceeded', 'The text is longer than the model can read. Shorten it or raise the context length in Settings.'],
      [400, 'chat_not_supported', 'The loaded model cannot chat.'], [400, 'speech_not_supported', 'The loaded model cannot speak.'], [400, 'audio_not_supported', 'The loaded model cannot hear.'], [400, 'decisions_not_supported', 'The loaded model cannot answer typed questions.'], [400, 'invalid_audio', 'The file or its data could not be read as sound.'], [400, 'audio_too_large', 'All sound of a request can have 64 MB after unpacking.'], [400, 'invalid_json', 'The request is not valid JSON.'],
      [401, 'invalid_api_key', 'The API key is missing or wrong.'], [403, 'only_on_this_pc', 'Agents and skills can only be changed, and tools allowed, from the PC that Lomodo runs on.'], [404, 'agent_not_found', 'No agent has this name.'], [500, 'agent_failed', 'The agent ended without an answer. The message tells why.'], [403, 'origin_not_allowed', 'A website tried to use the API. Only programs and pages on this PC may.'],
      [404, 'model_not_found', 'No model with this name is on this PC.'], [404, 'character_not_found', 'No character with this name is on this PC.'], [404, 'skill_not_found', 'No skill with this name is on this PC.'], [400, 'skill_off', 'The skill is switched off on the Skills page.'], [400, 'skill_not_supported', 'Skills of the type anthropic run at Anthropic. Only your own are here.'], [400, 'shell_not_supported', 'There is no shell. Only the skills of a shell tool are read.'], [404, 'file_not_found', 'The uploaded file was deleted, or its time was over.'], [404, 'not_found', 'The address or the id does not exist.'], [413, 'too_large', 'The request is larger than 128 MB, or a file larger than 100 MB.'],
      [503, 'model_loading', 'The model is still loading. Try again in a moment.'], [503, 'model_busy', 'Someone is using live voice with another model.'], [503, 'out_of_memory', 'This PC has too little free memory.'],
    ] as [number, string, string][],
  },
  edit: { label: 'Edit', cut: 'Cut', copy: 'Copy', paste: 'Paste', all: 'Select all', link: 'Copy link' },
  /** The menu next to the clock. */
  tray: {
    open: 'Open Lomodo', quit: 'Quit', settings: 'Settings', logs: 'Logs',
    models: 'Models', none: 'No model is loaded', loaded: (name: string) => `${name} is loaded`, loading: (name: string) => `${name} is loading`, failed: 'The model could not be loaded. See the logs.', unload: 'Stop', noModels: 'No models yet', myModels: 'My models', findModels: 'Find models',
    server: 'Server', runs: (address: string) => `Runs at ${address}`, paused: 'Off: other apps get an error', pause: 'Switch off', resume: 'Switch on', copyAddress: 'Copy base URL', copyKey: 'Copy API key', network: 'Other devices may connect', api: 'All API calls',
  },
  logs: {
    name: 'Logs', from: 'Where from', sources: { all: 'All', app: 'App', api: 'API', engine: 'Engine' }, problems: 'Only problems', search: 'Search the logs',
    pause: 'Pause', goOn: (n: number) => (n ? `Go on, ${n} new` : 'Go on'), empty: 'Empty the list', copy: 'What is shown', folder: 'Open the folder with the files', newest: 'To the newest',
    nothing: 'Nothing here fits your choice.', quiet: 'Nothing has happened yet.',
  },
  settings: {
    back: 'Back to all settings',
    parts: { models: 'Running a model', sound: 'Sound', dictation: 'Dictation', tools: 'Tools in chats', ratings: 'Learning from ratings', apps: 'Other apps and closing', look: 'Appearance', updates: 'Updates', engine: 'Engine and graphics card', logs: 'Logs' },
    about: { models: 'Context length, thinking, memory and the model folder', sound: 'Microphone, voice and reading aloud', dictation: 'Write in any program by speaking', tools: 'Web search, YouTube, weather and what the model may use', ratings: 'Follow your ratings, or save them as a file', apps: 'Models that apps ask for, closing the window, starting with Windows', look: 'Your name, theme, colours, font and messages', updates: 'New versions, and what is new in this one', engine: 'What is installed, and what runs on the card or the processor', logs: 'What the app, the API and the engine do, while it happens' },
    folder: 'Model folder', open: 'Open', context: 'Context length', contextHelp: 'How much of a chat the model can see. Longer uses more memory.', runOn: 'Models run on',
    tokens: (n: string) => `${n} tokens`, idle: 'Stop when not used', idleHelp: 'Frees the memory. The next message or request loads the model again.', never: 'Never', minutes: (n: number) => (n === 1 ? 'After 1 minute' : n === 60 ? 'After 1 hour' : `After ${n} minutes`),
    think: 'Longest thinking', thinkHelp: 'After this the model must start its answer.', noLimit: 'No limit',
    voice: 'Voice', readAloud: 'Read every answer aloud',
    apiStart: 'API when the app opens', apiStarts: { on: 'Starts too', off: 'Stays off' }, apiStartHelp: 'Other programs can use your models at once.', apiWaitHelp: 'Other programs get an error until you switch it on, on the API page or with the icon next to the clock.',
    auto: 'When an app names another model', autoLoad: 'Load it', autoRefuse: 'Refuse the request',
    autoLoadHelp: 'The model in use finishes its answers first. The app waits until the new one is ready.', autoRefuseHelp: 'Only you choose the model.',
    closing: 'Closing the window', stopAll: 'Stops everything', stay: 'Keeps the API running',
    stopHelp: 'The model stops and other apps lose the API.', stayHelp: 'Open or quit Lomodo with its icon next to the clock.',
    userName: 'Your first name', userNameHelp: 'For the greeting in chats and calls. It stays on this PC, and the model does not get it.',
    theme: 'Theme', themes: { system: 'Same as Windows', light: 'Light', dark: 'Dark' }, accent: 'Colour', iconAccent: 'Logo and taskbar icon', iconHelp: 'Also for the shortcuts.', cliAccent: 'Text in a terminal', sameColour: 'Same as the app', accents: { green: 'Green', olive: 'Olive', teal: 'Teal', blue: 'Blue', indigo: 'Indigo', purple: 'Purple', pink: 'Pink', brown: 'Brown', grey: 'Grey' }, anyColour: 'Any other colour', tint: 'Colour in the window', tints: { little: 'A little', normal: 'Some', medium: 'A lot' },
    textSize: 'Text size', textSizeHelp: 'In chats and the message box.', textSizes: { small: 'Small', medium: 'Medium', large: 'Large', largest: 'Largest' }, chatWidth: 'Chat width', chatWidths: { narrow: 'Narrow', wide: 'Wide', full: 'Full window' },
    font: 'Font', fontHelp: 'OpenDyslexic is made for people with dyslexia.', fonts: { atkinson: 'Atkinson Hyperlegible', windows: 'Segoe UI, as in Windows', calibri: 'Calibri', verdana: 'Verdana', georgia: 'Georgia, as in books', dyslexic: 'OpenDyslexic' },
    contrast: 'Higher contrast', contrastHelp: 'Makes the text stand out more. The background stays as it is.', messageStyle: 'Messages', messageStyles: { standard: 'Standard', bubbles: 'Bubbles', plain: 'Like a page' }, times: 'Time and duration', timesHelp: 'When a message was sent and how long the answer took. Messages from before version 1.7.1 have no time.', missing: 'Engine not found',
    changes: 'What is new',
    updates: {
      name: 'Updates', check: 'Check now', checking: 'Asking GitHub', current: 'You have the newest version.',
      found: (version: string, size: string) => `Lomodo ${version} is available. The download is ${size} GB.`, page: 'Read what it changes', get: 'Download',
      loading: (version: string) => `Downloading Lomodo ${version}`, stop: 'Stop', verifying: 'Checking the file',
      ready: (version: string) => `Lomodo ${version} is downloaded. To install it, the app closes for about a minute and opens again.`, install: 'Install', again: 'Try again', isReady: (version: string) => `Lomodo ${version} can be installed`, closes: 'The app closes for about a minute.',
      auto: 'Look for updates', autoHelp: 'Asks GitHub when the app opens and once a day. Nothing is downloaded until you say so.',
      notice: (version: string) => `Lomodo ${version} is available.`, show: 'Show',
    },
  },
};
