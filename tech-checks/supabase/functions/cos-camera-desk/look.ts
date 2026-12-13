// Footage "look for it" (James, 13 Dec 2026: "make it easier and smarter to pick up what we are looking for. For instance;
// guy stealing a box. Cos would look for that in the footage"). The phone pulls a short look at each moment, turns it
// into a still and sends the stills here with what the person is looking for. Each still is scored 0-100 against that
// description by an AI that can see pictures: Claude when ANTHROPIC_API_KEY is set on Tech Check, else OpenAI
// (OPENAI_API_KEY, the key the OnSite Vision assistant reads). Nothing is kept: no still, no answer.

export type Frame = { key: string; jpeg: string };
export type Score = { key: string; score: number; note: string };

export const MAX_FRAMES = 8;
export const MAX_JPEG_B64 = 600_000;

export function cleanWant(v: unknown): string {
  return String(v ?? '').replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
}

export function cleanFrames(v: unknown): Frame[] | string {
  if (!Array.isArray(v) || !v.length) return 'No pictures to look at.';
  if (v.length > MAX_FRAMES) return `At most ${MAX_FRAMES} pictures at a time.`;
  const out: Frame[] = [];
  for (const f of v) {
    const key = String((f as any)?.key ?? '').slice(0, 80);
    const jpeg = String((f as any)?.jpeg ?? '').replace(/^data:image\/jpeg;base64,/, '');
    if (!key || !jpeg || jpeg.length > MAX_JPEG_B64 || !/^[A-Za-z0-9+/=]+$/.test(jpeg)) return 'A picture could not be read.';
    out.push({ key, jpeg });
  }
  return out;
}

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['results'],
  properties: {
    results: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['n', 'score', 'note'],
        properties: { n: { type: 'integer' }, score: { type: 'integer' }, note: { type: 'string' } },
      },
    },
  },
};

const INSTRUCTIONS = [
  'You review still pictures from security cameras that Cameras Onsite rents to job sites, stores and lots.',
  'A staff member describes what they are looking for. For EACH picture, give a score from 0 to 100 for how likely it shows that,',
  'and a note of at most 14 plain words saying what the picture actually shows (people, vehicles, what they are doing, where).',
  '0-19: clearly not it or nothing relevant. 20-49: something related (a person or vehicle present) but not clearly it.',
  '50-79: likely it. 80-100: clearly shows it. Judge only what is visible; do not guess beyond the picture.',
  'Night pictures can be grainy or in black and white; say so in the note when that limits what you can see.',
  'Never try to identify who a person is; describe clothing and actions only.',
  'Return one result per picture, with n the picture number as given.',
].join(' ');

export async function lookFor(want: string, frames: Frame[], apiKey: string, model: string): Promise<Score[]> {
  const content: unknown[] = [{ type: 'input_text', text: `Looking for: ${want}` }];
  frames.forEach((f, i) => {
    content.push({ type: 'input_text', text: `Picture ${i + 1}` });
    content.push({ type: 'input_image', image_url: `data:image/jpeg;base64,${f.jpeg}`, detail: 'high' });
  });
  const res = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, instructions: INSTRUCTIONS,
      input: [{ role: 'user', content }],
      reasoning: { effort: 'low' },
      text: { format: { type: 'json_schema', name: 'footage_look', strict: true, schema: SCHEMA } },
      max_output_tokens: 2000, store: false,
    }),
    signal: AbortSignal.timeout(90_000),
  });
  const raw = await res.text();
  if (!res.ok) throw new Error(`look ${res.status}: ${raw.slice(0, 300)}`);
  const j = JSON.parse(raw);
  const text = typeof j.output_text === 'string' && j.output_text
    ? j.output_text
    : (j.output ?? []).flatMap((o: any) => o?.content ?? []).map((c: any) => c?.text ?? '').join('');
  const parsed = JSON.parse(text || '{}');
  const out: Score[] = [];
  for (const r of Array.isArray(parsed.results) ? parsed.results : []) {
    const f = frames[Number(r.n) - 1];
    if (!f) continue;
    out.push({ key: f.key, score: Math.max(0, Math.min(100, Math.round(Number(r.score) || 0))), note: String(r.note ?? '').slice(0, 160) });
  }
  return out;
}

/** Claude (Anthropic Messages API). The answer comes back through a forced tool call, so it is always this shape. */
export async function lookForClaude(want: string, frames: Frame[], apiKey: string, model: string): Promise<Score[]> {
  const content: unknown[] = [{ type: 'text', text: `Looking for: ${want}` }];
  frames.forEach((f, i) => {
    content.push({ type: 'text', text: `Picture ${i + 1}` });
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: f.jpeg } });
  });
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model, max_tokens: 2000, system: INSTRUCTIONS,
      tools: [{ name: 'scores', description: 'One result per picture.', input_schema: SCHEMA }],
      tool_choice: { type: 'tool', name: 'scores' },
      messages: [{ role: 'user', content }],
    }),
    signal: AbortSignal.timeout(90_000),
  });
  const raw = await res.text();
  if (!res.ok) throw new Error(`look ${res.status}: ${raw.slice(0, 300)}`);
  const j = JSON.parse(raw);
  const use = (j.content ?? []).find((c: any) => c?.type === 'tool_use');
  const out: Score[] = [];
  for (const r of Array.isArray(use?.input?.results) ? use.input.results : []) {
    const f = frames[Number(r.n) - 1];
    if (!f) continue;
    out.push({ key: f.key, score: Math.max(0, Math.min(100, Math.round(Number(r.score) || 0))), note: String(r.note ?? '').slice(0, 160) });
  }
  return out;
}
