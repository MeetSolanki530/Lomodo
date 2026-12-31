/** Keys that do something in a browser and have no place in a window of an app: reload, print, save the page, its source, downloads, the tools of a developer. Ctrl and F stays, to find words in a long chat. */
export function isBrowserKey({ key, ctrlKey, shiftKey, altKey }: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'shiftKey' | 'altKey'>): boolean {
  if (['F5', 'F7', 'F12'].includes(key)) return true;
  if (!ctrlKey || altKey) return false;
  const one = key.toLowerCase();
  return shiftKey ? ['i', 'j', 'c', 'r', 'p', 's'].includes(one) : ['r', 'p', 's', 'u', 'j', 'o', 'g', 'h'].includes(one);
}
