// The tool table. Each tool: a name, a description a model can choose by, a JSON Schema
// for its arguments, and the function that runs it.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const lectures = JSON.parse(readFileSync(join(here, 'lectures.json'), 'utf8'));

const text = (body, isError = false) => ({ content: [{ type: 'text', text: body }], isError });

export const tools = [
  {
    name: 'find_lecture',
    description: `Look up one lecture of the Web Development course by its number (1 to ${lectures.length}). Returns its title and the topics it covers.`,
    inputSchema: {
      type: 'object',
      properties: { number: { type: 'integer', minimum: 1, maximum: lectures.length, description: `Lecture number, 1 to ${lectures.length}` } },
      required: ['number'],
    },
    run: (args) => {
      const found = lectures.find((l) => l.number === args.number);
      if (!found) return text(`There is no lecture ${args.number}. Lectures are numbered 1 to ${lectures.length}.`, true);
      return text(`Lecture ${found.number}: ${found.title}. Topics: ${found.topics}`);
    },
  },
  {
    name: 'search_lectures',
    description: 'Search the course lectures for a keyword (for example "OAuth" or "testing") and list every lecture whose title or topics mention it. Use it when you know the subject but not the lecture number.',
    inputSchema: {
      type: 'object',
      properties: { keyword: { type: 'string', minLength: 2, description: 'Word or phrase to look for, case-insensitive' } },
      required: ['keyword'],
    },
    run: (args) => {
      const keyword = String(args.keyword ?? '').trim().toLowerCase();
      if (keyword.length < 2) return text('Give a keyword of at least two characters.', true);
      const hits = lectures.filter((l) => `${l.title} ${l.topics}`.toLowerCase().includes(keyword));
      if (!hits.length) return text(`No lecture mentions "${keyword}".`);
      return text(hits.map((l) => `Lecture ${l.number}: ${l.title} (${l.topics})`).join('\n'));
    },
  },
];

export async function callTool(name, args) {
  const tool = tools.find((t) => t.name === name);
  try {
    return await tool.run(args);
  } catch (error) {
    return text(error.message || 'The tool failed.', true);
  }
}
