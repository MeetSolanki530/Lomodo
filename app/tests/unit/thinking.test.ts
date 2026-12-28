import { describe, expect, it } from 'vitest';
import { choiceOf, choicesOf } from '../../src/lib/thinking.ts';

const model = { chats: true, thinking: true };

describe('thinking', () => {
  it('offers what the model can do', () => {
    expect(choicesOf(null, [])).toEqual([]);
    expect(choicesOf({ chats: true, thinking: false }, [])).toEqual([]);
    expect(choicesOf({ chats: false, thinking: true }, ['low'])).toEqual([]);
    expect(choicesOf(model, [])).toEqual(['on', 'off']);
    expect(choicesOf(model, ['low', 'xhigh'])).toEqual(['off', 'low', 'xhigh']);
    // Cannot be switched off, unless the engine says so.
    expect(choicesOf({ chats: true, thinking: false }, ['low', 'medium', 'high'])).toEqual(['low', 'medium', 'high']);
    expect(choicesOf({ chats: true, thinking: false }, ['none', 'high'])).toEqual(['off', 'high']);
  });
  it('keeps the last choice, as long as the model still has it', () => {
    expect(choiceOf(['off', 'on'])).toBe('on');
    expect(choiceOf(['off', 'on'], 'off')).toBe('off');
    expect(choiceOf(['off', 'low', 'medium', 'high'], 'on')).toBe('medium');
    expect(choiceOf(['low', 'high'])).toBe('high');
    expect(choiceOf([])).toBe('off');
  });
});
