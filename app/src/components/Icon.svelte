<script module lang="ts">
  // Icons and their movement: AnimateIcons 0.2.1, Copyright (c) 2025 Avijit Dey, MIT License. Shapes from Lucide, ISC License.
  import {
    ArrowDown, ArrowLeft, ArrowUp, AudioLines, Bot, Boxes, Calculator, Captions, Check, ChevronDown,
    ChevronRight, Clock, CodeXml, Copy, Download, Ellipsis, Eye, EyeOff, FileSearch, FileText,
    FolderOpen, GitBranch, Globe, GraduationCap, Image as Picture, Keyboard, Layers, LayoutDashboard, List, Maximize,
    Maximize2, MessageCircle, Mic, MicOff, Minimize2, PanelLeft, Pause, Pencil, Phone,
    Pin, Play, Plug, Plus, Power, Redo, Repeat, RotateCw, Search, Settings, Snowflake,
    Square, SquarePen, StickyNote, Sun, Tags, Terminal, TextSearch, ThumbsDown, ThumbsUp, Trash2, TriangleAlert, Undo,
    UsersRound, Volume2, Workflow, Wrench, X, Zap, ZoomIn, ZoomOut,
  } from '@animateicons/vanilla/lucide';
  import { type IconData, play as move, renderIcon } from '@animateicons/vanilla';

  const regular = {
    characters: UsersRound, pinned: Pin, pin: Pin, skills: GraduationCap, project: Layers, good: ThumbsUp, bad: ThumbsDown, keyboard: Keyboard,
    maximize: Maximize2, minimize: Minimize2, captions: Captions, bot: Bot, folder: FolderOpen, file: FileText, find: FileSearch, write: SquarePen,
    sum: Calculator, clock: Clock, console: Terminal, image: Picture, more: Ellipsis, zoomin: ZoomIn, zoomout: ZoomOut, note: StickyNote,
    tidy: LayoutDashboard, power: Power, flash: Zap, agents: Workflow, tool: Wrench, undo: Undo, redo: Redo, back: ArrowLeft,
    plug: Plug, globe: Globe, loop: Repeat, list: List, fit: Maximize, eye: Eye, hidden: EyeOff, plus: Plus,
    up: ArrowUp, search: Search, side: PanelLeft, picture: Picture, wave: AudioLines, microphone: Mic, muted: MicOff, phone: Phone,
    hangup: Phone, chat: MessageCircle, play: Play, pause: Pause, square: Square, speaker: Volume2, close: X, copy: Copy,
    branch: GitBranch, edit: Pencil, remove: Trash2, retry: RotateCw, transcribe: Captions, embeddings: TextSearch, decisions: Tags, models: Boxes,
    downloads: Download, sun: Sun, api: CodeXml, settings: Settings, warning: TriangleAlert, winter: Snowflake,
  };
  /** Beside a line of text. */
  const small = { falling: ArrowDown, rising: ArrowUp, down: ChevronDown, right: ChevronRight, check: Check };
  export type IconName = keyof typeof regular | keyof typeof small;

  /**
   * Only these move, and briefly: their movement shows where the action goes. All others stand still, also new ones. In the library they
   * take 0.5 to 1 second, and some vanish meanwhile or say something wrong: a plus turns into a cross, a bin loses its lines, copy spins as if it loaded.
   * Microsoft: "Limit the number of animated icons on a single screen or view." (learn.microsoft.com/windows/apps/develop/ui/controls/animated-icon)
   * Nielsen Norman Group: "the more frequent the animation, the more subtle and shorter", 100 to 400 ms (nngroup.com/articles/animation-duration).
   */
  const MOVES: ReadonlySet<IconName> = new Set<IconName>(['back', 'side', 'maximize', 'minimize', 'fit', 'undo', 'redo']);

  /** What an agent works with, each in its colour on light and on dark. */
  const tones: Partial<Record<IconName, [string, string]>> = {
    chat: ['#1d63d1', '#74aeff'], bot: ['#6246d6', '#ada0ff'], loop: ['#0b7a55', '#4fd6a0'], list: ['#04738c', '#4fcbe6'], skills: ['#8a5a00', '#f2c14e'], folder: ['#b3360f', '#ff9b70'],
    file: ['#1d63d1', '#74aeff'], image: ['#b8257a', '#ff8cc6'], find: ['#04738c', '#4fcbe6'], write: ['#0b7a55', '#4fd6a0'], sum: ['#b8257a', '#ff8cc6'], clock: ['#04738c', '#4fcbe6'],
    globe: ['#1d63d1', '#74aeff'], search: ['#6246d6', '#ada0ff'], play: ['#c02a48', '#ff8c9f'], sun: ['#8a5a00', '#f2c14e'], tool: ['#4d5b6b', '#b4c2d2'], console: ['#41720f', '#a5d65c'], microphone: ['#c02a48', '#ff8c9f'], api: ['#7a3fc4', '#c39bff'], plug: ['#b3360f', '#ff9b70'],
  };
  export const toneOf = (name: IconName) => { const [light, dark] = tones[name] ?? ['#4d5b6b', '#b4c2d2']; return `light-dark(${light}, ${dark})`; };
</script>

<script lang="ts">
  /** One icon in the colour of the text beside it. */
  let { name, solid = false, vivid = false }: { name: IconName; solid?: boolean; /** In its own colour. */ vivid?: boolean } = $props();
  const size = $derived(name in small ? 16 : 20);
  const filled = $derived(solid || name === 'pinned');

  function draw(data: IconData) {
    return (svg: SVGSVGElement) => {
      svg.replaceChildren(...renderIcon(data).childNodes);
      const button = svg.closest('button, summary, a, label');
      if (!button || !MOVES.has(name)) return;
      // Most icons are never pointed at, so their movement is only made when it is needed.
      let moving: ReturnType<typeof move> | undefined;
      const start = () => { moving ??= move(svg, data, { duration: 0.4 }); moving.start(); };
      const rest = () => moving?.stop();
      button.addEventListener('pointerenter', start);
      button.addEventListener('pointerleave', rest);
      return () => { button.removeEventListener('pointerenter', start); button.removeEventListener('pointerleave', rest); moving?.destroy(); };
    };
  }
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style:rotate={name === 'hangup' ? '135deg' : undefined} style:color={vivid ? toneOf(name) : undefined} {@attach draw({ ...regular, ...small }[name])}></svg>
