import type { CodeTool, HttpTool } from '../backend/agents.ts';

type Values = HttpTool['values'];
type Language = CodeTool['language'];
/** What the code says about one function. 'whole' is a JavaScript function that takes one object: run({ place, days }). */
export interface Signature { values: Values; whole: boolean; /** It has to be waited for. */ waits: boolean; /** Values that are lists or objects. */ lists: string[] }

/** The code without its comments, which may have quotes and brackets of their own. Everything else keeps its place. */
function bare(language: Language, code: string): string {
  let out = '';
  let quote = '';
  for (let i = 0; i < code.length; i++) {
    const c = code[i]!;
    const three = code.slice(i, i + 3);
    if (quote) {
      if (c === '\\') { out += c + (code[i + 1] ?? ''); i++; continue; }
      if (quote.length === 3 ? three === quote : c === quote) { out += quote; i += quote.length - 1; quote = ''; continue; }
      // Only long texts go over several lines. So a single apostrophe does no harm beyond its line.
      if (c === '\n' && quote.length === 1 && quote !== '`') quote = '';
    } else if (language === 'python' ? c === '#' : code.startsWith('//', i)) {
      const end = code.indexOf('\n', i);
      const to = end < 0 ? code.length : end;
      out += ' '.repeat(to - i);
      i = to - 1;
      continue;
    } else if (language === 'node' && code.startsWith('/*', i)) {
      const end = code.indexOf('*/', i + 2);
      const to = end < 0 ? code.length : end + 2;
      out += code.slice(i, to).replace(/[^\n]/g, ' ');
      i = to - 1;
      continue;
    } else if (language === 'python' && (three === '"""' || three === "'''")) { quote = three; out += three; i += 2; continue; } else if (/["'`]/.test(c)) quote = c;
    out += c;
  }
  return out;
}

/** Cuts at each sign that stands outside of quotes and brackets. */
function parts(text: string, sign: string): string[] {
  const found = [''];
  let depth = 0;
  let quote = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quote) { if (c === '\\') found[found.length - 1] += text[i++]!; else if (c === quote) quote = ''; }
    else if (/["'`]/.test(c)) quote = c;
    else if (/[([{]/.test(c)) depth++;
    else if (/[)\]}]/.test(c)) depth--;
    else if (c === sign && !depth) { found.push(''); continue; }
    found[found.length - 1] += text[i] ?? '';
  }
  return found.map((p) => p.trim());
}

/** What stands between the bracket at 'from' and the one that closes it. */
function inside(text: string, from: number): string | null {
  let depth = 0;
  let quote = '';
  for (let i = from; i < text.length; i++) {
    const c = text[i]!;
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; }
    else if (/["'`]/.test(c)) quote = c;
    else if (/[([{]/.test(c)) depth++;
    else if (/[)\]}]/.test(c) && !--depth) return text.slice(from + 1, i);
  }
  return null;
}

const START: Record<Language, RegExp> = {
  python: /^(?:async[ \t]+)?def[ \t]+([A-Za-z]\w*)[ \t]*(?=\()/gm,
  node: /^(?:export[ \t]+)?(?:default[ \t]+)?(?:(?:async[ \t]+)?function[ \t]+([A-Za-z]\w*)[ \t]*|(?:const|let|var)[ \t]+([A-Za-z]\w*)[ \t]*=[ \t]*(?:async[ \t]*)?)(?=\()/gm,
};
/** The functions of the file that are not inside of another thing. A name with _ in front is not meant for others. */
export const functionsIn = (language: Language, code: string): string[] => [...bare(language, code.replaceAll('\r', '')).matchAll(START[language])].map((m) => (m[1] ?? m[2])!);

function typeOf(said: string, otherwise: string): Values[number]['type'] {
  if (/^(int|float|number)\b/.test(said)) return 'number';
  if (/^bool/.test(said)) return 'boolean';
  if (said) return 'string';
  return /^-?[\d.]+$/.test(otherwise) ? 'number' : /^(true|false)$/i.test(otherwise) ? 'boolean' : 'string';
}

/** What a function takes, as its first line says. Null when the code has no function of this name. */
export function signatureOf(language: Language, code: string, name: string): Signature | null {
  const plain = bare(language, code.replaceAll('\r', ''));
  const at = [...plain.matchAll(START[language])].find((m) => (m[1] ?? m[2]) === name);
  const given = at && inside(plain, at.index + at[0].length);
  if (given === undefined || given === null) return null;
  const all = parts(given, ',').filter(Boolean);
  const whole = language === 'node' && all.length === 1 && all[0]!.startsWith('{');
  const names = whole ? parts(inside(all[0]!, 0) ?? '', ',').filter(Boolean) : all;
  const lists: string[] = [];
  const values = names.filter((p) => !/^([*/]|\.\.\.)/.test(p)).flatMap((p): Values => {
    const [left = '', ...right] = parts(p, '=');
    const [called = '', kind = ''] = parts(left, ':');
    if (language === 'python' ? /^(list|dict|tuple|set|sequence|iterable)\b/i.test(kind) || /^[[{]/.test(right.join('=')) : /^[[{]/.test(right.join('='))) lists.push(called);
    return /^[A-Za-z_]\w*$/.test(called) ? [{ name: called, type: typeOf(language === 'python' ? kind : '', right.join('=')), about: '', required: !right.length }] : [];
  });
  return { values, whole, lists, waits: /\basync\b/.test(at![0]) };
}

/** The values as the code has them now. What a person wrote about each, and a type that was chosen, stay. */
export function valuesIn(tool: Pick<CodeTool, 'language' | 'code' | 'name' | 'values'>, before: Values = []): Values {
  if (!tool.code.trim()) return [];
  const now = signatureOf(tool.language, tool.code, tool.name)?.values;
  // While somebody types, its brackets are open for a moment. What was written about the values must not get lost then.
  if (!now) return tool.values;
  return now.map((v) => {
    const known = tool.values.find((k) => k.name === v.name);
    const was = before.find((b) => b.name === v.name);
    return known ? { ...v, about: known.about, type: was && was.type !== v.type ? v.type : known.type } : v;
  });
}

/** What Python and Node.js bring along. */
const BUILT_IN: Record<Language, Set<string>> = {
  python: new Set('abc annotationlib antigravity argparse array ast asyncio atexit base64 bdb binascii bisect builtins bz2 cProfile calendar cmath cmd code codecs codeop collections colorsys compileall compression concurrent configparser contextlib contextvars copy copyreg csv ctypes curses dataclasses datetime dbm decimal difflib dis doctest email encodings ensurepip enum errno faulthandler fcntl filecmp fileinput fnmatch fractions ftplib functools gc genericpath getopt getpass gettext glob graphlib grp gzip hashlib heapq hmac html http idlelib imaplib importlib inspect io ipaddress itertools json keyword linecache locale logging lzma mailbox marshal math mimetypes mmap modulefinder msvcrt multiprocessing netrc nt ntpath nturl2path numbers opcode operator optparse os pathlib pdb pickle pickletools pkgutil platform plistlib poplib posix posixpath pprint profile pstats pty pwd py_compile pyclbr pydoc pydoc_data pyexpat queue quopri random re readline reprlib resource rlcompleter runpy sched secrets select selectors shelve shlex shutil signal site smtplib socket socketserver sqlite3 sre_compile sre_constants sre_parse ssl stat statistics string stringprep struct subprocess symtable sys sysconfig syslog tabnanny tarfile tempfile termios textwrap this threading time timeit tkinter token tokenize tomllib trace traceback tracemalloc tty turtle turtledemo types typing unicodedata unittest urllib uuid venv warnings wave weakref webbrowser winreg winsound wsgiref xml xmlrpc zipapp zipfile zipimport zlib zoneinfo'.split(' ')),
  node: new Set('assert async_hooks buffer child_process cluster console constants crypto dgram diagnostics_channel dns domain events fs http http2 https inspector module net os path perf_hooks process punycode querystring readline repl stream string_decoder sys timers tls trace_events tty url util v8 vm wasi worker_threads zlib'.split(' ')),
};
/** Packages whose name is not the name in the code. */
export const PACKAGES: Record<string, string> = { PIL: 'pillow', cv2: 'opencv-python', yaml: 'pyyaml', bs4: 'beautifulsoup4', sklearn: 'scikit-learn', docx: 'python-docx', pptx: 'python-pptx', fitz: 'pymupdf', dotenv: 'python-dotenv', dateutil: 'python-dateutil', Crypto: 'pycryptodome', skimage: 'scikit-image', serial: 'pyserial' };

/** The packages that the code imports and that have to be installed. */
export function packagesIn(language: Language, code: string): string[] {
  const names = language === 'python'
    ? [...code.matchAll(/^[ \t]*(?:from[ \t]+([\w.]+)[ \t]+import\b|import[ \t]+([^#;\n\r]+))/gm)].flatMap((m) => (m[1] ? [m[1]] : m[2]!.split(',').map((p) => p.trim().split(/\s/)[0]!))).filter((n) => !n.startsWith('.')).map((n) => n.split('.')[0]!)
    : [...code.matchAll(/(?:^[ \t]*import\b[^'"`;()]*|\bfrom[ \t]*|\b(?:import|require)[ \t]*\([ \t]*)(['"])([^'"\n]+)\1/gm)].map((m) => m[2]!).filter((n) => !/^(\.|\/|[a-z]+:)/.test(n)).map((n) => n.split('/').slice(0, n.startsWith('@') ? 2 : 1).join('/'));
  return [...new Set(names.filter((n) => n && !BUILT_IN[language].has(n)).map((n) => (language === 'python' ? PACKAGES[n] ?? n : n)))];
}
const plain = (name: string) => /^@?[^@=<>~[]+/.exec(name)?.[0].toLowerCase() ?? name;
/** The list follows the code. What a person added, or a version such as pandas==3.0, stays. */
export function packagesNow(list: string[], before: string[], now: string[]): string[] {
  const has = (all: string[], name: string) => all.some((n) => plain(n) === plain(name));
  return [...list.filter((n) => !has(before, n) || has(now, n)), ...now.filter((n) => !has(list, n))];
}
