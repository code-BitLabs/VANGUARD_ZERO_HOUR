/**
 * Candidate reporter for the R40 class of defect: a container stores positions into an array, that
 * array is mutated later in the same pass, and the stored positions are then dereferenced.
 *
 * IT IS A HEURISTIC REPORTER, NOT A GATE. Every line it prints is a *candidate for human review*,
 * never a verdict. It has no type information, no interprocedural dataflow and no knowledge of the
 * invariants that make a site safe (build-and-consume in one call, cached `next` pointer, reverse
 * iteration, fixed-capacity pools that never shorten). Expect false positives and false negatives.
 * The triage in `.superpowers/sdd/05-PLAN-phase0/lane-W13-report.md` is the deliverable; this script
 * is only the instrument. Do not wire it into CI: a naive gate here would be noise.
 *
 * Patterns, matched textually on comment/string/regex-masked source:
 *   A. INDEX STORAGE — a loop index `i` is stored into a *different* container
 *      (`head[cell] = i`, `overflow.push(i)`, `next[i] = head[cell]`). That store is what a later
 *      shortening of the indexed array can invalidate. Swap-pops of one array into itself are not
 *      reported here (they mutate, they do not store an index elsewhere).
 *   B. UNGUARDED INDEXED DEREFERENCE — `array[idx].prop`, or `const x = array[idx]` whose element is
 *      then read, where `idx` came out of a container (or is chained through one) and neither that
 *      line nor the one above checks the element exists. A stale index throws here.
 *   C. MUTATION WHILE ITERATING — a forward `for (let i = 0; i < arr.length; i++)` whose body
 *      shortens `arr` itself (`.splice(` / `.pop(` / `.shift(` / swap-pop) without adjusting `i`.
 *
 * Usage: `bun scripts/audit-index-reuse.ts [--summary]` — one line per candidate, exit code always 0.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC_ROOT = join(REPO_ROOT, 'src');
const SUMMARY_ONLY = process.argv.includes('--summary');
const INDEXISH = /(indices|idx|index|slots|next|head|order|overflow|queue|list|chain|free)/;
/** Forward loops bounded by `<expr>.length`; captures the index var, the iterated array, direction. */
const FORWARD_LOOP =
  /for\s*\(\s*(?:let|const|var)\s+([A-Za-z_$][\w$]*)\s*=\s*0\s*;\s*\1\s*<\s*([A-Za-z_$][\w$.]*)\s*\.\s*length\s*;\s*\1\s*(\+\+|\+=)/g;
const escapeRe = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

type Kind = 'A' | 'B' | 'C';
interface Candidate {
  file: string;
  line: number;
  kind: Kind;
  detail: string;
}

/** Blank out comments, string bodies and regex literals, preserving every byte offset. */
function mask(source: string): string {
  const out = source.split('');
  const blank = (from: number, to: number): void => {
    for (let k = from; k < to && k < out.length; k++) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' ';
  };
  type Mode = 'code' | 'line' | 'block' | 'single' | 'double' | 'template';
  let mode: Mode = 'code';
  let prev = '';
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    const next = source[i + 1];
    if (mode === 'line') {
      if (c === '\n') mode = 'code';
      else blank(i, i + 1);
    } else if (mode === 'block') {
      if (c === '*' && next === '/') {
        blank(i, i + 2);
        i++;
        mode = 'code';
      } else blank(i, i + 1);
    } else if (mode !== 'code') {
      if (c === '\\') {
        blank(i, i + 2);
        i++;
        continue;
      }
      const closes =
        (mode === 'single' && c === "'") || (mode === 'double' && c === '"') || (mode === 'template' && c === '`');
      blank(i, i + 1);
      if (closes) mode = 'code';
    } else if (c === '/' && next === '/') {
      blank(i, i + 2);
      i++;
      mode = 'line';
    } else if (c === '/' && next === '*') {
      blank(i, i + 2);
      i++;
      mode = 'block';
    } else if (c === "'" || c === '"' || c === '`') {
      mode = c === "'" ? 'single' : c === '"' ? 'double' : 'template';
      blank(i, i + 1);
    } else if (c === '/' && /[=(,:[!&|?{};+\-*%<>~^]$/.test(prev)) {
      // Regex literal, only where an expression can start.
      let k = i + 1;
      let inClass = false;
      for (; k < source.length; k++) {
        const ch = source[k];
        if (ch === '\\') k++;
        else if (ch === '[') inClass = true;
        else if (ch === ']') inClass = false;
        else if (ch === '\n') {
          k = -1;
          break;
        } else if (ch === '/' && !inClass) break;
      }
      if (k > 0 && source[k] === '/') {
        blank(i, k + 1);
        i = k;
        prev = '/';
        continue;
      }
      if (!/\s/.test(c)) prev = c;
    } else if (!/\s/.test(c)) prev = c;
  }
  return out.join('');
}

/** True when `receiver` is shortened inside `code` (splice/pop/shift or swap-pop onto itself). */
function shortens(code: string, receiver: string): boolean {
  const r = escapeRe(receiver.trim());
  return (
    new RegExp(`${r}\\s*\\.\\s*(?:splice|pop|shift)\\s*\\(`).test(code) ||
    new RegExp(`${r}\\s*\\[[^\\]\\n]+\\]\\s*=\\s*${r}\\s*\\[\\s*${r}\\s*\\.\\s*length\\s*-\\s*1\\s*\\]`).test(code)
  );
}

function matchingBrace(code: string, open: number): number {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === '{') depth++;
    else if (code[i] === '}' && --depth === 0) return i;
  }
  return -1;
}

/** The `{` opening a loop body; tolerates a newline before it, refuses a `;` body. */
function nextBrace(code: string, from: number): number {
  for (let i = from; i < Math.min(code.length, from + 120); i++) {
    if (code[i] === '{') return i;
    if (code[i] === ';') return -1;
  }
  return -1;
}

/** Every `{ ... }` pair, so a "stored index" variable can be scoped to its own block. */
function bracePairs(code: string): Array<[number, number]> {
  const pairs: Array<[number, number]> = [];
  const open: number[] = [];
  for (let i = 0; i < code.length; i++) {
    if (code[i] === '{') open.push(i);
    else if (code[i] === '}') {
      const start = open.pop();
      if (start !== undefined) pairs.push([start, i]);
    }
  }
  return pairs;
}

/** The innermost `{ ... }` containing `offset`. */
function enclosing(pairs: Array<[number, number]>, offset: number, limit: number): [number, number] {
  let best: [number, number] = [-1, limit];
  for (const pair of pairs) if (pair[0] < offset && offset < pair[1] && pair[0] > best[0]) best = pair;
  return best;
}

function collect(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) found.push(...collect(full));
    else if (/\.(ts|tsx)$/.test(entry)) found.push(full);
  }
  return found;
}

function locate(text: string): (offset: number) => number {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return (offset: number): number => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

const candidates: Candidate[] = [];
const filePaths = collect(SRC_ROOT).sort();

for (const path of filePaths) {
  const file = relative(REPO_ROOT, path);
  const text = readFileSync(path, 'utf8');
  const code = mask(text);
  const lineAt = locate(text);
  const srcLines = text.split('\n');
  const add = (kind: Kind, line: number, detail: string): void => { candidates.push({ file, line, kind, detail }); };

  // ---- loop inventory: forward index loops over `<expr>.length` ------------------------------
  const loops: Array<{ start: number; end: number; indexVar: string; iterated: string; line: number }> = [];
  for (const match of code.matchAll(FORWARD_LOOP)) {
    const open = nextBrace(code, (match.index ?? 0) + match[0].length);
    const close = open === -1 ? -1 : matchingBrace(code, open);
    if (close === -1) continue;
    loops.push({ start: open + 1, end: close, indexVar: match[1], iterated: match[2], line: lineAt(match.index ?? 0) });
  }

  // ---- C: forward loop shortens the very array it bounds, without adjusting the index --------
  for (const loop of loops) {
    const body = code.slice(loop.start, loop.end);
    if (!shortens(body, loop.iterated)) continue;
    const adjusts = new RegExp(`\\b${escapeRe(loop.indexVar)}\\s*(?:--|\\+\\+|-=|=\\s*[^=])`).test(body);
    if (adjusts) continue;
    add('C', loop.line, `iterates ${loop.iterated} forward by ${loop.indexVar} while shortening it without adjusting ${loop.indexVar}`);
  }

  // ---- A: a loop index stored into a different container ------------------------------------
  for (const loop of loops) {
    const body = code.slice(loop.start, loop.end);
    const i = escapeRe(loop.indexVar);
    const stores = [
      // container[key] = i, where the key is not the index itself
      new RegExp(`([A-Za-z_$][\\w$.]*)\\s*\\[(?!\\s*${i}\\s*\\])[^\\]\\n]+\\]\\s*=\\s*${i}\\b`, 'g'),
      // container[i] = other[expr] -> a second array parallel to the iterated one
      /([A-Za-z_$][\w$.]*)\s*\[\s*[\w$]+\s*\]\s*=\s*([A-Za-z_$][\w$.]*)\s*\[[^\]\n]+\]/g,
      // container.push(i)
      new RegExp(`([A-Za-z_$][\\w$.]*)\\s*\\.\\s*push\\s*\\(\\s*${i}\\s*\\)`, 'g'),
    ];
    for (const store of stores) {
      for (const hit of body.matchAll(store)) {
        const lhs = hit[1];
        if (hit[2] !== undefined && hit[2].trim() === lhs.trim()) continue; // swap-pop, handled by C
        const context = shortens(code, loop.iterated)
          ? `the array ${loop.iterated} it indexes into is shortened elsewhere in this file`
          : 'no shortening of the indexed array in this file (check callers/mutation order)';
        add('A', lineAt(loop.start + (hit.index ?? 0)), `stores index ${loop.indexVar} into ${lhs}; ${context}`);
      }
    }
  }

  // ---- B: dereference of an index that came out of a container -------------------------------
  const pairs = bracePairs(code);
  const indexVars: Array<{ name: string; from: number; to: number }> = [];
  const remember = (name: string, at: number): void => {
    const [from, to] = enclosing(pairs, at, code.length);
    indexVars.push({ name, from, to });
  };
  const declareFrom = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:this\.)?([A-Za-z_$][\w$.]*)\s*\[/g;
  const chainFrom = /([A-Za-z_$][\w$]*)\s*=\s*(?:this\.)?([A-Za-z_$][\w$.]*)\s*\[\s*\1\s*\]/g;
  for (const pattern of [declareFrom, chainFrom]) {
    for (const hit of code.matchAll(pattern)) {
      if (INDEXISH.test(hit[2].toLowerCase())) remember(hit[1], hit.index ?? 0);
    }
  }
  const isIndexVar = (name: string, at: number): boolean =>
    indexVars.some((entry) => entry.name === name && entry.from < at && at < entry.to);
  const guardedAt = (at: number): boolean =>
    /\?\.|\?\?|!==\s*(?:-1|null|undefined)|!=\s*(?:-1|null|undefined)|if\s*\(/.test(srcLines[at - 1] ?? '') ||
    /if\s*\(/.test(srcLines[at - 2] ?? '');
  // `const x = container[idx]`, then a property read from x.
  for (const hit of code.matchAll(/(?:const|let|var)?\s*([A-Za-z_$][\w$]*)\s*=\s*(?:this\.)?([A-Za-z_$][\w$.]*)\s*\[\s*([A-Za-z_$][\w$]*)\s*\]/g)) {
    const [, element, , idx] = hit;
    const at = lineAt(hit.index ?? 0);
    if (!isIndexVar(idx, hit.index ?? 0) || guardedAt(at)) continue;
    const read = new RegExp(`\\b${escapeRe(element)}\\s*\\.\\s*[A-Za-z_$]`).test(code.slice(hit.index ?? 0, (hit.index ?? 0) + 400));
    if (read) add('B', at, `${element} = element array[${idx}] from a stored index, then .property read; no existence check here`);
  }
  // direct `array[idx].prop`
  for (const hit of code.matchAll(/([A-Za-z_$][\w$.]*)\s*\[\s*([A-Za-z_$][\w$]*)\s*\]\s*\.\s*([A-Za-z_$][\w$]*)/g)) {
    const [, container, idx, prop] = hit;
    const at = lineAt(hit.index ?? 0);
    if (!isIndexVar(idx, hit.index ?? 0) || guardedAt(at)) continue;
    add('B', at, `${container}[${idx}].${prop} with no existence check on this line or the one above (a stale ${idx} throws here)`);
  }
}

const counts: Record<Kind, number> = { A: 0, B: 0, C: 0 };
const files = new Set(candidates.map((c) => c.file));
for (const candidate of candidates) counts[candidate.kind]++;
if (!SUMMARY_ONLY) {
  let current = '';
  for (const c of candidates.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.kind.localeCompare(b.kind))) {
    if (c.file !== current) {
      current = c.file;
      console.log(`\n${current}${/(^|\/)tests?\//.test(current) ? '  [test]' : ''}`);
    }
    console.log(`  ${String(c.line).padStart(5)}  ${c.kind}  ${c.detail}`);
  }
}
console.log(
  [
    '\nindex-reuse candidate report (heuristics; review every line, this is not a gate)',
    `  files scanned: ${filePaths.length}`,
    `  A index-storage: ${counts.A}`,
    `  B unguarded-dereference: ${counts.B}`,
    `  C mid-iteration-mutation: ${counts.C}`,
    `  total: ${candidates.length} across ${files.size} files`,
    '  exit code is always 0: candidates need human triage, not a pass/fail decision.',
  ].join('\n')
);
