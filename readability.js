#!/usr/bin/env node
"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.printWhatsNew = exports.printVersion = exports.printHelp = exports.parseArgs = exports.formatHeader = exports.countAcronyms = exports.stripAsciidoc = exports.stripMarkdown = exports.stripLegacyHeader = exports.stripExistingHeader = exports.getRating = exports.fleschKincaid = exports.tokenize = exports.countSyllables = exports.detectFormat = exports.RELEASE_NOTES = exports.HOMEPAGE = exports.VERSION = void 0;
const fs = __importStar(require("fs/promises"));
const path = __importStar(require("path"));
const perf_hooks_1 = require("perf_hooks");
// eslint-disable-next-line @typescript-eslint/no-var-requires
const pkg = require('./package.json');
exports.VERSION = pkg.version;
exports.HOMEPAGE = pkg.homepage;
exports.RELEASE_NOTES = `What's new in readability-ts v${exports.VERSION}

* Idempotent re-runs: existing readability headers are detected via
  readability-score:start / readability-score:end sentinels and replaced
  in place, so re-running the tool no longer stacks duplicate headers.
* Legacy headers written by pre-0.9 versions are auto-migrated on the
  next run.
* Added --dry-run (-n): compute scores without modifying files or
  writing scores.txt.
* Added --version (-v) and --whats-new (--release-notes, -rn).
* Default-skip vendored and build directories: node_modules, .git,
  dist, build, out, .next, .nuxt, .cache, coverage, .idea, .vscode.
* Concurrent processing (8 files at a time) and a TTY progress bar.

For the full changelog see:
https://github.com/alexneri/readability-folder-ts/commits/main
${exports.HOMEPAGE ? `\nFind out more: ${exports.HOMEPAGE}\n` : ''}`;
const SUPPORTED_EXTENSIONS = new Map([
    ['.adoc', 'asciidoc'],
    ['.asciidoc', 'asciidoc'],
    ['.md', 'markdown'],
    ['.markdown', 'markdown'],
    ['.mdx', 'markdown'],
]);
const EXCLUDED_DIRS = new Set([
    '.git', 'node_modules', 'dist', 'build', 'out',
    '.next', '.nuxt', '.cache', 'coverage', '.idea', '.vscode',
]);
const CONCURRENCY = 8;
const HEADER_START = 'readability-score:start';
const HEADER_END = 'readability-score:end';
const BOM = '\uFEFF';
function detectFormat(filePath) {
    var _a;
    const ext = path.extname(filePath).toLowerCase();
    return (_a = SUPPORTED_EXTENSIONS.get(ext)) !== null && _a !== void 0 ? _a : null;
}
exports.detectFormat = detectFormat;
function countSyllables(word) {
    const w = word.toLowerCase().replace(/[^a-z]/g, '');
    if (w.length === 0)
        return 0;
    if (w.length <= 3)
        return 1;
    const vowels = 'aeiouy';
    let count = 0;
    let prevWasVowel = false;
    for (const c of w) {
        const isVowel = vowels.includes(c);
        if (isVowel && !prevWasVowel)
            count++;
        prevWasVowel = isVowel;
    }
    if (w.endsWith('e'))
        count--;
    return Math.max(1, count);
}
exports.countSyllables = countSyllables;
function tokenize(text) {
    const sentences = text.split(/[.!?]+/).filter(s => s.trim().length > 0).length;
    const words = text.split(/\s+/).filter(Boolean);
    const syllableCounts = words.map(countSyllables);
    return { sentences, words, syllableCounts };
}
exports.tokenize = tokenize;
function fleschKincaid(tokens) {
    const { words, syllableCounts } = tokens;
    if (words.length === 0)
        return 0;
    const sentenceCount = Math.max(tokens.sentences, 1);
    const totalSyllables = syllableCounts.reduce((a, b) => a + b, 0);
    const score = 206.835
        - 1.015 * (words.length / sentenceCount)
        - 84.6 * (totalSyllables / words.length);
    return Math.max(0, Math.min(100, score));
}
exports.fleschKincaid = fleschKincaid;
const RATINGS = [
    [90, '5th-6th grade level - Very easy to read.'],
    [80, '7th grade level - Fairly easy to read.'],
    [70, '8th & 9th grade - Plain English.'],
    [60, '10th-12th grade - Fairly difficult to read.'],
    [50, 'College - Difficult to read.'],
    [30, 'College grad - Very difficult to read.'],
];
const LOWEST_RATING = 'Professional - Extremely difficult to read.';
const HEADER_RATINGS = new Set([...RATINGS.map(([, r]) => r), LOWEST_RATING]);
function getRating(score) {
    for (const [min, rating] of RATINGS) {
        if (score >= min)
            return rating;
    }
    return LOWEST_RATING;
}
exports.getRating = getRating;
const COMMENT_LINE = {
    markdown: /^ {0,3}<!--\s*(.*?)\s*-->\s*$/,
    asciidoc: /^ {0,3}\/\/(?!\/)\s*(.*?)\s*$/,
};
function commentText(line, format) {
    const m = COMMENT_LINE[format].exec(line);
    return m ? m[1] : null;
}
function isHeaderText(text) {
    return text === HEADER_START
        || text === HEADER_END
        || /^Readability score: -?\d/.test(text)
        || /^File length: \d/.test(text)
        || HEADER_RATINGS.has(text);
}
function fencedLines(lines, format) {
    const fenced = [];
    let closes = null;
    for (const line of lines) {
        if (closes) {
            fenced.push(true);
            if (closes(line))
                closes = null;
            continue;
        }
        if (format === 'markdown') {
            const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
            if (open) {
                const [char, len] = [open[1][0], open[1].length];
                closes = l => {
                    const m = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(l);
                    return m !== null && m[1][0] === char && m[1].length >= len;
                };
            }
        }
        else if (/^```/.test(line)) {
            closes = l => /^```\s*$/.test(l);
        }
        else {
            const open = /^(-{4,}|\.{4,}|\/{4,}|\+{4,})\s*$/.exec(line);
            if (open)
                closes = l => l.trimEnd() === open[1];
        }
        fenced.push(closes !== null);
    }
    return fenced;
}
// A header with a missing start or end sentinel is only removed when it sits
// at the top of the file and every line in it is one formatHeader writes.
function stripLeadingPartialHeader(content, format) {
    let offset = 0;
    let cut = 0;
    let hasSentinel = false;
    for (const line of content.split('\n')) {
        const next = offset + line.length + 1;
        if (line.trim() !== '') {
            const text = commentText(line, format);
            if (text === null || !isHeaderText(text))
                break;
            if (text === HEADER_START || text === HEADER_END)
                hasSentinel = true;
            cut = next;
        }
        offset = next;
    }
    return hasSentinel ? content.slice(cut).replace(/^\n+/, '') : content;
}
function stripExistingHeader(content, format) {
    // A UTF-8 BOM would hide a header on the first line; it stays at the front.
    if (content.startsWith(BOM))
        return BOM + stripExistingHeader(content.slice(BOM.length), format);
    const lines = content.split('\n');
    const fenced = fencedLines(lines, format);
    const texts = lines.map((l, i) => fenced[i] ? null : commentText(l, format));
    const offsets = [0];
    for (const l of lines)
        offsets.push(offsets[offsets.length - 1] + l.length + 1);
    let result = content;
    const start = texts.indexOf(HEADER_START);
    const end = start === -1 ? -1 : texts.indexOf(HEADER_END, start + 1);
    if (end !== -1 && texts.slice(start + 1, end).every(t => t !== null)) {
        result = (content.slice(0, offsets[start]) + content.slice(offsets[end + 1])).replace(/^\n+/, '');
    }
    return stripLeadingPartialHeader(result, format);
}
exports.stripExistingHeader = stripExistingHeader;
function stripLegacyHeader(content) {
    if (!/^\/\/ Readability score: \d/.test(content))
        return content;
    const lines = content.split('\n');
    let i = 0;
    while (i < 3 && i < lines.length && lines[i].startsWith('//'))
        i++;
    while (i < lines.length && lines[i].trim() === '')
        i++;
    return lines.slice(i).join('\n');
}
exports.stripLegacyHeader = stripLegacyHeader;
function stripMarkdown(content) {
    let text = content;
    let hasCodeBlock = false;
    text = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
    text = text.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, () => { hasCodeBlock = true; return ''; });
    if (/(^|\n)( {4}|\t)\S/.test(text))
        hasCodeBlock = true;
    text = text.replace(/(^|\n)( {4}|\t)[^\n]*/g, '$1');
    text = text.replace(/`[^`\n]+`/g, '');
    text = text.replace(/<!--[\s\S]*?-->/g, '');
    text = text.replace(/<\/?[a-zA-Z][^>]*>/g, '');
    text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, '');
    text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
    text = text.replace(/^\s*\[[^\]]+\]:\s*\S+.*$/gm, '');
    text = text.replace(/^\s{0,3}#{1,6}\s+/gm, '');
    text = text.replace(/^\s{0,3}>\s?/gm, '');
    text = text.replace(/^\s*[-*+]\s+/gm, '');
    text = text.replace(/^\s*\d+\.\s+/gm, '');
    text = text.replace(/^[=\-*_]{2,}\s*$/gm, '');
    text = text.replace(/^\s*\|?\s*[-:]+(\s*\|\s*[-:]+)+\s*\|?\s*$/gm, '');
    text = text.replace(/\|/g, ' ');
    text = text.replace(/(\*\*|__)(.+?)\1/g, '$2');
    text = text.replace(/(\*|_)(.+?)\1/g, '$2');
    text = text.replace(/~~(.+?)~~/g, '$1');
    return { cleaned: text.trim(), hasCodeBlock };
}
exports.stripMarkdown = stripMarkdown;
function stripAsciidoc(content) {
    let text = content;
    let hasCodeBlock = false;
    text = text.replace(/^----\s*\r?\n[\s\S]*?\r?\n----\s*$/gm, () => { hasCodeBlock = true; return ''; });
    text = text.replace(/^\.\.\.\.\s*\r?\n[\s\S]*?\r?\n\.\.\.\.\s*$/gm, () => { hasCodeBlock = true; return ''; });
    text = text.replace(/```[\s\S]*?```/g, () => { hasCodeBlock = true; return ''; });
    text = text.replace(/^\/\/.*$/gm, '');
    text = text.replace(/^\[[^\]]*\]\s*$/gm, '');
    text = text.replace(/\[\[[^\]]+\]\]/g, '');
    text = text.replace(/<<[^>]+>>/g, '');
    text = text.replace(/^[a-zA-Z]+::[^\n]*$/gm, '');
    text = text.replace(/^=+\s+/gm, '');
    text = text.replace(/^\s*[-*]\s+/gm, '');
    text = text.replace(/^\s*\.+\s+/gm, '');
    text = text.replace(/`([^`\n]+)`/g, '$1');
    text = text.replace(/\*([^*\n]+)\*/g, '$1');
    text = text.replace(/_([^_\n]+)_/g, '$1');
    return { cleaned: text.trim(), hasCodeBlock };
}
exports.stripAsciidoc = stripAsciidoc;
function clean(content, format) {
    return format === 'markdown' ? stripMarkdown(content) : stripAsciidoc(content);
}
function countAcronyms(text) {
    const matches = text.match(/\b[A-Z]{2,}\b/g);
    return matches ? matches.length : 0;
}
exports.countAcronyms = countAcronyms;
function formatHeader(stats, format) {
    const lines = [
        HEADER_START,
        `Readability score: ${stats.score.toFixed(2)}`,
        stats.rating,
        `File length: ${stats.lineCount}, Sentence count: ${stats.sentenceCount}, ` +
            `Word count: ${stats.wordCount}, Average word length: ${stats.avgWordLength.toFixed(2)}, ` +
            `Average syllables per word: ${stats.avgSyllables.toFixed(2)}, ` +
            `Code present: ${stats.hasCodeBlock ? 'Yes' : 'No'}, Acronyms: ${stats.acronymCount}`,
        HEADER_END,
    ];
    const wrapped = format === 'markdown'
        ? lines.map(l => `<!-- ${l} -->`)
        : lines.map(l => `// ${l}`);
    return wrapped.join('\n') + '\n\n';
}
exports.formatHeader = formatHeader;
async function scanDirectory(dirPath, seen = new Set()) {
    const real = await fs.realpath(dirPath).catch(() => dirPath);
    if (seen.has(real))
        return [];
    seen.add(real);
    const out = [];
    let entries;
    try {
        entries = await fs.readdir(dirPath, { withFileTypes: true });
    }
    catch {
        return out;
    }
    for (const entry of entries) {
        const fullPath = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
            if (EXCLUDED_DIRS.has(entry.name))
                continue;
            const sub = await scanDirectory(fullPath, seen);
            for (const f of sub)
                out.push(f);
        }
        else if (entry.isFile() && detectFormat(entry.name)) {
            out.push(fullPath);
        }
    }
    return out;
}
async function processFile(filePath, dryRun) {
    const format = detectFormat(filePath);
    if (!format)
        throw new Error(`Unsupported file: ${filePath}`);
    const raw = await fs.readFile(filePath, 'utf-8');
    const bom = raw.startsWith(BOM) ? BOM : '';
    const withoutLegacy = stripLegacyHeader(raw.slice(bom.length));
    const content = stripExistingHeader(withoutLegacy, format);
    const { cleaned, hasCodeBlock } = clean(content, format);
    const tokens = tokenize(cleaned);
    const score = fleschKincaid(tokens);
    const wordCount = tokens.words.length;
    const totalSyllables = tokens.syllableCounts.reduce((a, b) => a + b, 0);
    const totalWordLength = tokens.words.reduce((sum, w) => sum + w.length, 0);
    const stats = {
        score,
        rating: getRating(score),
        lineCount: content.split('\n').length,
        sentenceCount: tokens.sentences,
        wordCount,
        avgWordLength: wordCount > 0 ? totalWordLength / wordCount : 0,
        avgSyllables: wordCount > 0 ? totalSyllables / wordCount : 0,
        hasCodeBlock,
        acronymCount: countAcronyms(cleaned),
    };
    if (!dryRun) {
        await fs.writeFile(filePath, bom + formatHeader(stats, format) + content);
    }
    return stats;
}
async function processWithConcurrency(items, limit, worker, onDone) {
    let cursor = 0;
    const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (cursor < items.length) {
            const i = cursor++;
            const item = items[i];
            const result = await worker(item);
            onDone(item, result);
        }
    });
    await Promise.all(runners);
}
function displayProgressBar(processed, total) {
    if (!process.stdout.isTTY)
        return;
    const pct = Math.floor((processed / total) * 100);
    const filled = Math.floor(pct / 2);
    process.stdout.clearLine(0);
    process.stdout.cursorTo(0);
    process.stdout.write(`Progress: [${'='.repeat(filled)}${' '.repeat(50 - filled)}] ${pct}%`);
}
function parseArgs(argv) {
    const args = argv.slice(2);
    const dryRun = args.includes('--dry-run') || args.includes('-n');
    const help = args.includes('--help') || args.includes('-h');
    const version = args.includes('--version') || args.includes('-v');
    const whatsNew = args.includes('--whats-new')
        || args.includes('--release-notes')
        || args.includes('-rn');
    const positional = args.filter(a => !a.startsWith('-'));
    const folderPath = positional[0] || process.cwd();
    return { folderPath, dryRun, help, version, whatsNew };
}
exports.parseArgs = parseArgs;
function printHelp() {
    console.log('Usage: readability-ts [path] [options]\n\n' +
        'Computes Flesch-Kincaid readability scores for AsciiDoc and Markdown files.\n\n' +
        'Arguments:\n' +
        '  path                          Folder to scan (defaults to current directory)\n\n' +
        'Options:\n' +
        '  -n,  --dry-run                Compute scores without modifying files or writing scores.txt\n' +
        '  -v,  --version                Print the installed version and exit\n' +
        '  -rn, --whats-new,\n' +
        '       --release-notes          Print release notes for the current version and exit\n' +
        '  -h,  --help                   Show this message and exit\n\n' +
        'Supported extensions: .adoc, .asciidoc, .md, .markdown, .mdx\n\n' +
        'Examples:\n' +
        '  readability-ts                Scan the current folder\n' +
        '  readability-ts ./docs         Scan a specific folder\n' +
        '  readability-ts ./docs -n      Preview scores without writing anything');
}
exports.printHelp = printHelp;
function printVersion() {
    console.log(`readability-ts v${exports.VERSION}`);
}
exports.printVersion = printVersion;
function printWhatsNew() {
    console.log(exports.RELEASE_NOTES);
}
exports.printWhatsNew = printWhatsNew;
async function main() {
    const start = perf_hooks_1.performance.now();
    const { folderPath, dryRun, help, version, whatsNew } = parseArgs(process.argv);
    if (help) {
        printHelp();
        return;
    }
    if (version) {
        printVersion();
        return;
    }
    if (whatsNew) {
        printWhatsNew();
        return;
    }
    try {
        const files = await scanDirectory(folderPath);
        if (files.length === 0) {
            console.log('No supported files found (.adoc, .asciidoc, .md, .markdown, .mdx).');
            return;
        }
        const summary = [];
        let done = 0;
        await processWithConcurrency(files, CONCURRENCY, file => processFile(file, dryRun), (file, stats) => {
            summary.push(`${file}, Readability score: ${stats.score.toFixed(2)}` +
                `, File length: ${stats.lineCount}` +
                `, Sentence count: ${stats.sentenceCount}` +
                `, Word count: ${stats.wordCount}` +
                `, Average word length: ${stats.avgWordLength.toFixed(2)}` +
                `, Average syllables per word: ${stats.avgSyllables.toFixed(2)}` +
                `, Code present: ${stats.hasCodeBlock ? 'Yes' : 'No'}` +
                `, Acronyms: ${stats.acronymCount}`);
            done++;
            displayProgressBar(done, files.length);
        });
        summary.sort();
        if (!dryRun) {
            await fs.writeFile(path.join(folderPath, 'scores.txt'), summary.join('\n') + '\n');
        }
        const seconds = ((perf_hooks_1.performance.now() - start) / 1000).toFixed(2);
        const suffix = dryRun ? ' (dry-run: no files were modified)' : '';
        console.log(`\nReadability scores computed! Total files processed: ${done} in ${seconds} seconds.${suffix}`);
        if (!dryRun)
            console.log('Summary of scores saved to scores.txt');
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error('Error:', message);
        process.exit(1);
    }
}
if (require.main === module) {
    void main();
}
