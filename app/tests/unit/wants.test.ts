import { describe, expect, it } from 'vitest';
import type { Message } from '../../src/lib/backend/types.ts';
import { speaksOfFile, wantsFile } from '../../src/lib/wants.ts';

const said = (role: Message['role'], text: string, more: Partial<Message> = {}): Message => ({ id: text, role, text, ...more });
describe('the tool for files', () => {
  it.each(['Make a CSV file of these prices', 'Save it as list.md', 'Can I download this?', 'Give me a document about our boat', 'Erstelle mir eine Datei mit der Packliste', 'Crée un fichier avec la liste', 'इसकी फ़ाइल बना दो', 'इसकी फाइल बनाओ', '把它保存成文件', 'Сделай файл'])('comes with: %s', (text) => { expect(speaksOfFile(text)).toBe(true); });
  it.each(['What is a hash map?', 'Write a mail to my landlord', 'Give me a table of the planets', 'My profile picture is old', 'Wie wird das Wetter?', 'The missing filter costs 3.50', ''])('stays away from: %s', (text) => { expect(speaksOfFile(text)).toBe(false); });
  it.each(['Build a landing page for my bakery', 'make me a small snake game', 'Write a report about our sales in May', 'Create an invoice for Patel', 'Draw a diagram of the water cycle', 'I need a simple calculator', 'મારી દુકાન માટે વેબસાઇટ બનાવો', 'मेरी दुकान के लिए वेबसाइट बनाओ', 'Mach mir eine Webseite'])('comes for things to look at and use: %s', (text) => expect(speaksOfFile(text)).toBe(true));
  it.each(['Who won the game yesterday?', 'The report was late, what should I say?', 'Is my resume too long?', 'How do diagrams help people learn?', 'Which app do you like?', 'Write a poem about rain', 'Make this sentence shorter'])('stays away from talk about them: %s', (text) => expect(speaksOfFile(text)).toBe(false));
  it('stays while a file is being changed, and comes with a skill that makes files', () => {
    expect(wantsFile([said('user', 'Make a file'), said('assistant', 'Done', { made: [{ name: 'a.md', text: 'x' }] }), said('user', 'Add tomatoes')])).toBe(true);
    const later = [said('assistant', 'Done', { made: [{ name: 'trip.md', text: 'x' }] }), ...Array.from({ length: 6 }, (_, i) => said(i % 2 ? 'assistant' : 'user', `talk ${i}`))];
    expect(['Make the title blue', 'What does trip.md say about Skye?', 'How tall is Ben Nevis?'].map((q) => wantsFile([...later, said('user', q)]))).toEqual([true, true, false]);
    expect(wantsFile([said('user', 'Hello')], ['Write a file with the totals.'])).toBe(true);
    expect(wantsFile([said('user', 'Hello')], ['Answer in two sentences.'])).toBe(false);
  });
});
