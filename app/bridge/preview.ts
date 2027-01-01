import { randomUUID } from 'node:crypto';
import type { ServerResponse } from 'node:http';

/**
 * Pages that a model wrote, shown inside the app. They may run their own scripts, but have no address of their own, reach
 * neither the internet nor the service, and cannot open windows, ask questions or load files.
 */
export const LOCKED = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob:; style-src 'unsafe-inline' data:; img-src data: blob:; font-src data:; media-src data: blob:; worker-src blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'; frame-ancestors 'self'";
/** The same without scripts, for a small picture of it. */
export const STILL = LOCKED.replace('sandbox allow-scripts', 'sandbox').replace(/script-src [^;]+/, "script-src 'none'").replace(/worker-src [^;]+/, "worker-src 'none'");
const MOST = 12;
const LARGEST = 8 * 1024 ** 2;

/** Many pages keep something in the browser, which is not there without an address: they get a place that is gone with the page. And the app hears of their errors. */
const HELP = `<script>(()=>{const store=()=>{const all=new Map();return new Proxy({},{get:(_,k)=>({getItem:(n)=>all.get(String(n))??null,setItem:(n,v)=>void all.set(String(n),String(v)),removeItem:(n)=>void all.delete(String(n)),clear:()=>all.clear(),key:(i)=>[...all.keys()][i]??null,length:all.size})[k]??all.get(k),set:(_,k,v)=>(all.set(k,String(v)),true),deleteProperty:(_,k)=>(all.delete(k),true)})};
for(const name of['localStorage','sessionStorage'])Object.defineProperty(window,name,{value:store(),configurable:true});
const tell=(message,line)=>parent.postMessage({lomodo:'error',message:String(message).slice(0,300),line},'*');
addEventListener('mouseup',()=>setTimeout(()=>{const s=getSelection();const r=s.rangeCount&&!s.isCollapsed?s.getRangeAt(0).getBoundingClientRect():null;parent.postMessage({lomodo:'marked',words:r?String(s):'',x:r?.right,y:r?.bottom},'*')}));
addEventListener('error',(e)=>{if(e.message)tell(e.message,e.lineno)});addEventListener('unhandledrejection',(e)=>tell(e.reason?.message??e.reason));document.currentScript.remove()})()</script>`;

export class Previews {
  readonly #pages = new Map<string, string>();

  /** Keeps a page for a moment, and gives its address. */
  keep(html: string): string {
    if (Buffer.byteLength(html) > LARGEST) throw new Error('This page is too large to be shown.');
    const id = randomUUID();
    this.#pages.set(id, html);
    for (const old of [...this.#pages.keys()].slice(0, -MOST)) this.#pages.delete(old);
    return `/app/preview/${id}`;
  }

  answer(path: string, response: ServerResponse) {
    const html = this.#pages.get(path.replace('/preview/', ''));
    const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': LOCKED, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' };
    if (html === undefined) return void response.writeHead(404, headers).end();
    // Behind the type of the document, which must be the first thing in it. In the same line, so that the lines of errors are right.
    const [start = ''] = /^\s*(?:<!doctype[^>]*>)?/i.exec(html) ?? [];
    response.writeHead(200, headers).end(start + HELP.replaceAll('\n', '') + html.slice(start.length));
  }
}
