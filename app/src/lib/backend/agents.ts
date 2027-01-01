/** How an agent uses another one: hands the conversation over, gives it one job, or has it as a step in its order. */
export type Use = 'handoff' | 'tool' | 'step';

/** 'own' are the tools of the app, 'http' the web requests of the user, 'code' the functions that the user wrote, 'mcp:<id>' a server. */
export interface ToolUse {
  from: string;
  name: string;
  /** The run waits until somebody agrees. */
  ask: boolean;
  /** Switched off: it stays on the canvas, but the agent does not get it. */
  off?: boolean;
  /** Of a skill: its programs run without asking, also for other apps. */
  free?: boolean;
  /** Runs from the app get this answer, and the tool itself does not run. Other apps always get the real one. */
  pinned?: string;
}
/** A text on the canvas, for the reader only. */
export interface Note { id: string; x: number; y: number; width: number; height: number; text: string }

export interface Agent {
  id: string;
  /** Lower case with dashes. Other apps and agents call it by this. */
  name: string;
  /** Tells other agents when to use this one. */
  description: string;
  /** The model decides what to do, or the agents run in order, once or in rounds. */
  kind: 'model' | 'sequence' | 'loop';
  /** Empty is the model in use. */
  model: string;
  /** {name} puts in a value that an earlier agent saved. */
  instructions: string;
  /** Empty is the usual choice of the model. */
  effort: string;
  temperature: number | null;
  tools: ToolUse[];
  agents: { id: string; how: Use; off?: boolean }[];
  /** The only folder that the file tools may open, and where commands run. */
  folder: string;
  /** The answer follows this JSON schema. */
  schema: Record<string, unknown> | null;
  /** Other agents of the run read the answer under this name. */
  saveAs: string;
  /** The first thing it does must be a tool or another agent. */
  mustUse: boolean;
  /** Questions to the model in one run, at most. */
  maxTurns: number;
  /** Of a loop. */
  rounds: number;
  /** Where the reader put things in the graph. */
  place: Record<string, { x: number; y: number }>;
  notes?: Note[];
  updated: number;
}

export interface McpServer {
  id: string;
  name: string;
  /** Started on this PC, */
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  /** or reached at an address. */
  url?: string;
  headers?: Record<string, string>;
}
export interface HttpTool {
  id: string;
  name: string;
  description: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** {name} puts in a value. The others go to the query, or to the JSON body. */
  url: string;
  headers: Record<string, string>;
  values: { name: string; type: 'string' | 'number' | 'boolean'; about: string; required: boolean }[];
}
/** A function in Python or JavaScript that the user wrote. It has the name of the tool, and runs in the box. */
export interface CodeTool {
  id: string;
  name: string;
  description: string;
  language: 'python' | 'node';
  code: string;
  /** From pypi.org or npmjs.com. */
  packages: string[];
  /** What the function takes, as its first line says. */
  values: HttpTool['values'];
}
/** Where code cannot be read, and why, in the words of Python or Node.js. */
export interface CodeFault { line: number; message: string }
export interface ToolInfo {
  from: string;
  name: string;
  description: string;
  schema: Record<string, unknown>;
  /** Changes or sends something, so asking first is the usual choice. */
  risky: boolean;
  /** Only for the model: calls, each with what comes back. */
  examples?: [input: Record<string, unknown>, output: string][];
}
export interface ServerState { id: string; state: 'off' | 'starting' | 'ready' | 'failed'; error?: string; tools: ToolInfo[] }
/** Everything an agent can be given. */
export interface Toolbox { own: ToolInfo[]; http: HttpTool[]; code: CodeTool[]; servers: (McpServer & { live: ServerState })[]; /** Instructions for kinds of work, only those that are switched on. */ skills?: { name: string; description: string; text: string; /** It has some that can run. */ programs?: boolean }[] }

export interface ToolResult { text: string; /** Pictures and sounds as data addresses. */ media?: string[] }

export type StepState = 'running' | 'waiting' | 'done' | 'failed' | 'refused';
/** What goes to the model, in the words of the chat completions API. */
export interface ModelInput { model: string; messages: Record<string, unknown>[]; tools: Record<string, unknown>[]; settings: Record<string, unknown> }
export interface ModelOutput { thinking: string; text: string; calls: { id: string; name: string; input: string }[] }
/** One thing that happened in a run. */
export interface Step {
  id: string;
  /** The agent step this belongs to, or the tool step in which another agent works. */
  parent: string | null;
  kind: 'agent' | 'model' | 'tool' | 'handoff';
  agent: string;
  /** Of the model, the tool, or the agent. */
  name: string;
  /** For a tool: where it is from. */
  from?: string;
  state: StepState;
  began: number;
  ended: number | null;
  /** A model step has ModelInput and ModelOutput. */
  input: unknown;
  output: unknown;
  error?: string;
  /** The tool did not run, because its answer is fixed. */
  pinned?: boolean;
  tokensIn?: number;
  tokensOut?: number;
  perSecond?: number;
  /** Until the first word, in milliseconds. */
  first?: number;
  /** Pictures and sounds that a tool gave, as references into the media of the run. */
  media?: string[];
}

export interface RunSummary {
  id: string;
  agentId: string;
  agentName: string;
  /** Runs that continue one conversation have the same one. */
  thread: string;
  by: 'app' | 'api';
  state: 'running' | 'waiting' | 'done' | 'failed' | 'stopped';
  input: string;
  output: string;
  error?: string;
  began: number;
  ended: number | null;
  tokensIn: number;
  tokensOut: number;
}
export interface Run extends RunSummary {
  steps: Step[];
  /** The answer ends where the limit of its length was reached. */
  cut?: boolean;
  /** The context was nearly full, so the model had to answer with what its tools had brought until then. */
  full?: boolean;
  /** Values that agents saved. */
  values: Record<string, string>;
  /** The agents as they were. */
  design: Agent[];
  /** Pictures and sounds as data addresses. 'media:0' in a step is the first of them. */
  media: string[];
  /** Those that belong to the question. */
  given: string[];
}
export interface RunRequest {
  agentId: string;
  input: string;
  /** Data addresses. Sound is WAV. */
  images?: string[];
  audio?: string[];
  thread?: string;
  values?: Record<string, string>;
  /** Waits before every tool and every other agent. */
  stepwise?: boolean;
  /** Goes on from a step of an earlier run, with another result or other messages. */
  from?: { run: string; step: string; output?: string; messages?: Record<string, unknown>[] };
}
/** The answer to a waiting step. */
export interface Decision { agree: boolean; /** Other arguments for the tool. */ input?: unknown; reason?: string; /** Does not ask for this tool again in this run. */ always?: boolean }

export type RunEvent =
  | { type: 'run'; run: RunSummary; values: Record<string, string> }
  | { type: 'step'; run: string; step: Step }
  | { type: 'piece'; run: string; step: string; thinking?: string; text?: string };

/** Calls of the Agents page. */
export interface AgentCalls {
  agents(): Promise<Agent[]>;
  saveAgent(agent: Agent): Promise<void>;
  removeAgent(id: string): Promise<void>;
  toolbox(): Promise<Toolbox>;
  saveServer(server: McpServer): Promise<void>;
  removeServer(id: string): Promise<void>;
  /** Connects, and gives its tools. */
  connectServer(id: string): Promise<ServerState>;
  saveHttpTool(tool: HttpTool): Promise<void>;
  removeHttpTool(id: string): Promise<void>;
  /** Also gets its packages, so this can take a while. */
  saveCodeTool(tool: CodeTool): Promise<void>;
  removeCodeTool(id: string): Promise<void>;
  /** Reads the code without running it. */
  checkCode(language: CodeTool['language'], code: string): Promise<CodeFault | null>;
  /** Uses a tool once, without an agent. */
  tryTool(use: ToolUse, input: unknown, folder: string): Promise<ToolResult>;
  startRun(request: RunRequest): Promise<Run>;
  stopRun(id: string): Promise<void>;
  decideStep(run: string, step: string, decision: Decision): Promise<void>;
  runs(agentId?: string): Promise<RunSummary[]>;
  run(id: string): Promise<Run | null>;
  removeRun(id: string): Promise<void>;
}
