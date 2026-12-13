'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CLI = path.join(__dirname, '..', 'readability.js');
const pkg = require('../package.json');

function run(args, opts = {}) {
    return spawnSync(process.execPath, [CLI, ...args], {
        encoding: 'utf-8',
        ...opts,
    });
}

function mkTempDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'readability-test-'));
}

test('--version prints "readability-ts v<version>" and exits 0', () => {
    const r = run(['--version']);
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), `readability-ts v${pkg.version}`);
});

test('-v has the same output as --version', () => {
    assert.equal(run(['-v']).stdout, run(['--version']).stdout);
});

test('--help prints usage and lists all flags', () => {
    const r = run(['--help']);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /Usage: readability-ts/);
    for (const flag of ['--dry-run', '--version', '--whats-new', '--release-notes', '--help']) {
        assert.ok(r.stdout.includes(flag), `help output missing ${flag}`);
    }
});

test('-h has the same output as --help', () => {
    assert.equal(run(['-h']).stdout, run(['--help']).stdout);
});

test('--whats-new prints release notes and homepage', () => {
    const r = run(['--whats-new']);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /What's new in readability-ts v/);
    assert.ok(r.stdout.includes(pkg.version));
    if (pkg.homepage) assert.ok(r.stdout.includes(pkg.homepage));
});

test('--release-notes and -rn match --whats-new', () => {
    const baseline = run(['--whats-new']).stdout;
    assert.equal(run(['--release-notes']).stdout, baseline);
    assert.equal(run(['-rn']).stdout, baseline);
});

test('--dry-run on a temp folder computes scores without writing scores.txt or modifying files', () => {
    const dir = mkTempDir();
    try {
        const sample = '# Title\n\nThis is some sample prose used to compute a readability score.\n';
        const file = path.join(dir, 'sample.md');
        fs.writeFileSync(file, sample);

        const r = run([dir, '--dry-run']);
        assert.equal(r.status, 0);
        assert.match(r.stdout, /dry-run: no files were modified/);

        assert.ok(!fs.existsSync(path.join(dir, 'scores.txt')), 'scores.txt should not be written');
        assert.equal(fs.readFileSync(file, 'utf-8'), sample, 'source file should be unchanged');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('default run writes scores.txt and prepends a per-file header', () => {
    const dir = mkTempDir();
    try {
        const sample = '# Title\n\nThis is some sample prose used to compute a readability score.\n';
        const file = path.join(dir, 'sample.md');
        fs.writeFileSync(file, sample);

        const r = run([dir]);
        assert.equal(r.status, 0);
        assert.ok(fs.existsSync(path.join(dir, 'scores.txt')), 'scores.txt should be written');

        const updated = fs.readFileSync(file, 'utf-8');
        assert.match(updated, /<!-- readability-score:start -->/);
        assert.match(updated, /<!-- readability-score:end -->/);
        assert.ok(updated.endsWith(sample), 'original content should be preserved after the header');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('re-running on the same folder does not stack headers', () => {
    const dir = mkTempDir();
    try {
        const sample = '# Title\n\nThis is sample prose for an idempotency test.\n';
        const file = path.join(dir, 'sample.md');
        fs.writeFileSync(file, sample);

        run([dir]);
        run([dir]);
        const updated = fs.readFileSync(file, 'utf-8');
        const startMatches = updated.match(/readability-score:start/g) || [];
        assert.equal(startMatches.length, 1, 'should have exactly one start sentinel');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

function countSentinels(text) {
    return {
        start: (text.match(/^(<!--|\/\/)\s*readability-score:start/gm) || []).length,
        end: (text.match(/^(<!--|\/\/)\s*readability-score:end/gm) || []).length,
    };
}

test('partial headers are replaced in place on re-run, never stacked (#9)', () => {
    const dir = mkTempDir();
    try {
        const files = {
            'start-only.md': '<!-- readability-score:start -->\n<!-- Readability score: 12.00 -->\n\n# Title\n\nSome prose here.\n',
            'end-only.md': '<!-- 8th & 9th grade - Plain English. -->\n<!--  readability-score:end  -->\n\n# Title\n\nSome prose here.\n',
            'start-only.adoc': '// readability-score:start\n// Readability score: 12.00\n\n= Title\n\nSome prose here.\n',
            'end-only.adoc': '//readability-score:end\n\n= Title\n\nSome prose here.\n',
        };
        for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);

        assert.equal(run([dir]).status, 0);
        assert.equal(run([dir]).status, 0);

        for (const name of Object.keys(files)) {
            const updated = fs.readFileSync(path.join(dir, name), 'utf-8');
            assert.deepEqual(countSentinels(updated), { start: 1, end: 1 }, `${name} should have one header`);
            assert.ok(!updated.includes('12.00'), `${name} should not keep the stale partial header`);
            assert.ok(updated.endsWith('Title\n\nSome prose here.\n'), `${name} body should be preserved`);
        }
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('BOM-prefixed headers are replaced on re-run and the BOM stays first (#9)', () => {
    const dir = mkTempDir();
    try {
        const files = {
            'complete.md': '\uFEFF<!-- readability-score:start -->\n<!-- Readability score: 12.00 -->\n<!-- readability-score:end -->\n\n# Title\n\nSome prose here.\n',
            'start-only.md': '\uFEFF<!-- readability-score:start -->\n<!-- Readability score: 12.00 -->\n\n# Title\n\nSome prose here.\n',
            'end-only.md': '\uFEFF<!-- Readability score: 12.00 -->\n<!-- readability-score:end -->\n\n# Title\n\nSome prose here.\n',
            'no-header.md': '\uFEFF# Title\n\nSome prose here.\n',
            'complete.adoc': '\uFEFF// readability-score:start\n// Readability score: 12.00\n// readability-score:end\n\n= Title\n\nSome prose here.\n',
            'start-only.adoc': '\uFEFF// readability-score:start\n// Readability score: 12.00\n\n= Title\n\nSome prose here.\n',
        };
        for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);

        assert.equal(run([dir]).status, 0);
        const afterFirst = Object.keys(files).map(name => fs.readFileSync(path.join(dir, name), 'utf-8'));
        assert.equal(run([dir]).status, 0);

        Object.keys(files).forEach((name, i) => {
            const updated = fs.readFileSync(path.join(dir, name), 'utf-8');
            assert.equal(updated, afterFirst[i], `${name} should be stable across runs`);
            assert.match(updated, /^\uFEFF(<!--|\/\/) readability-score:start/, `${name} should start with BOM then header`);
            assert.deepEqual(countSentinels(updated.slice(1)), { start: 1, end: 1 }, `${name} should have one header`);
            assert.ok(!updated.includes('12.00'), `${name} should not keep the stale header`);
            assert.equal(updated.split('\uFEFF').length - 1, 1, `${name} should have exactly one BOM`);
            assert.ok(updated.endsWith('Title\n\nSome prose here.\n'), `${name} body should be preserved`);
        });
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('a sample header inside a code fence survives repeated runs (#8)', () => {
    const dir = mkTempDir();
    try {
        const body =
            '# Usage\n\nThe tool writes this header:\n\n' +
            '```markdown\n' +
            '<!-- readability-score:start -->\n' +
            '<!-- Readability score: 70.00 -->\n' +
            '<!-- readability-score:end -->\n' +
            '```\n\nThat is all.\n';
        const file = path.join(dir, 'readme.md');
        fs.writeFileSync(file, body);

        run([dir]);
        run([dir]);
        const updated = fs.readFileSync(file, 'utf-8');
        assert.ok(updated.endsWith(body), 'fenced sample and prose should be preserved');
        assert.deepEqual(countSentinels(updated), { start: 2, end: 2 }, 'one real header plus the fenced sample');
        assert.match(updated, /^<!-- readability-score:start -->/);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('exits 0 with a friendly message when no supported files are found', () => {
    const dir = mkTempDir();
    try {
        fs.writeFileSync(path.join(dir, 'not-supported.txt'), 'hi');
        const r = run([dir]);
        assert.equal(r.status, 0);
        assert.match(r.stdout, /No supported files found/);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
