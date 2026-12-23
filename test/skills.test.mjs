import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir, access, lstat} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const building = ['philosophy', 'archetype', 'synergy-and-cores', 'set-optimization',
  'stat-benchmarks', 'hazard-planning', 'threatlist-and-matchup-audit', 'gameplan-and-sequencing'];

test('exactly eight reasoning skills are directly discoverable without duplicate bodies', async () => {
  const workflow = await readFile(join(root, 'docs/guides/research.md'), 'utf8');
  assert.deepEqual((await readdir(join(root, '.agents/skills'))).sort(), building.map(name => `${name}.md`).sort());
  for (const name of building) {
    assert.ok(workflow.includes(`(../../.agents/skills/${name}.md)`), `workflow routes to ${name}`);
    const discovered = join(root, '.agents/skills', `${name}.md`);
    const skill = await readFile(discovered, 'utf8');
    assert.equal(skill.match(/^---\r?\nname: ([\w-]+)\r?\ndescription: \S[^\n]*\n---\r?\n/)?.[1], name);
    assert.ok((await lstat(discovered)).isFile(), `portable canonical source for ${name}`);
    await assert.rejects(access(join(root, 'skills', name, 'SKILL.md')), {code: 'ENOENT'});
  }
});

test('each inventoried video reaches a substantive lesson review and a distilled skill', async () => {
  const ledger = await readFile(join(root, 'docs/playlist-coverage.md'), 'utf8');
  const rows = ledger.split('\n').filter(line => /^\| \d+ \|/.test(line));
  assert.equal(rows.length, 45, 'approved inventory has 45 entries');
  const ids = new Set();
  const mapped = new Set();
  for (const [index, row] of rows.entries()) {
    assert.equal(Number(row.split('|')[1].trim()), index + 1);
    const id = row.match(/watch\?v=([\w-]{11})/)?.[1];
    assert.ok(id, `video ID in row ${index + 1}`);
    assert.ok(!ids.has(id), `unique video ${id}`);
    ids.add(id);
    const review = row.match(/\]\((lessons\/[\w-]+\.md)(?:#[^)]*)?\)/)?.[1];
    assert.ok(review, `substantive review link for ${id}`);
    const text = await readFile(join(root, 'docs', review), 'utf8');
    const section = text.split(/(?=^## \d+\. )/m).find(part => part.startsWith(`## ${index + 1}. `));
    assert.ok(section?.includes(`watch?v=${id}`), `numbered review identifies ${id}`);
    const duration = row.split('|')[3].trim().split(':').map(Number);
    const seconds = ([minutes, seconds]) => minutes * 60 + seconds;
    const ranges = [...section.matchAll(/^\d+\. \*\*(\d+:\d+)[–-](\d+:\d+)/gm)];
    assert.ok(ranges.length >= 3, `multiple timestamped lessons for ${id}`);
    for (const [, start, end] of ranges) {
      assert.ok(seconds(start.split(':').map(Number)) < seconds(end.split(':').map(Number)), `ordered range for ${id}`);
      assert.ok(seconds(end.split(':').map(Number)) <= seconds(duration), `lesson within listed media duration for ${id}`);
    }
    const skill = row.match(/\.\.\/\.agents\/skills\/([\w-]+)\.md/)?.[1];
    assert.ok(skill, `skill mapping for ${id}`);
    mapped.add(skill);
  }
  assert.deepEqual(mapped, new Set(building));
});

test('published skill and lesson references resolve without raw transcripts', async () => {
  const files = ['README.md', 'docs/playlist-coverage.md', 'docs/skill-scenarios.md', 'docs/delivery.md'];
  const ledger = await readFile(join(root, 'docs/playlist-coverage.md'), 'utf8');
  const videos = new Map([...ledger.matchAll(/^\| \d+ \| .*?watch\?v=([\w-]{11})\).*?\| (\d+):(\d+) \|/gm)]
    .map(([, id, minutes, seconds]) => [id, Number(minutes) * 60 + Number(seconds)]));
  async function collect(directory) {
    for (const entry of await readdir(join(root, directory), {withFileTypes: true})) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await collect(path);
      else if (entry.name.endsWith('.md')) files.push(path);
    }
  }
  await collect('.agents/skills');
  await collect('docs/lessons');
  await collect('docs/guides');
  for (const file of files) {
    const text = await readFile(join(root, file), 'utf8');
    for (const [, target] of text.matchAll(/\]\(([^)]+)\)/g)) {
      if (target.startsWith('https://www.youtube.com/watch?')) {
        const url = new URL(target);
        const duration = videos.get(url.searchParams.get('v'));
        assert.ok(duration, `cited video belongs to inventory in ${file}: ${target}`);
        if (url.searchParams.has('t')) {
          assert.match(url.searchParams.get('t'), /^\d+s$/);
          assert.ok(Number(url.searchParams.get('t').slice(0, -1)) <= duration, `citation within video in ${file}: ${target}`);
        }
      }
      if (/^(?:https?:|#)/.test(target)) continue;
      const [path, anchor] = target.split('#');
      assert.ok(!path.includes('transcripts/'), `durable reference in ${file}: ${target}`);
      const destination = resolve(root, dirname(file), path);
      await access(destination);
      if (anchor) {
        const content = await readFile(destination, 'utf8');
        const headings = [...content.matchAll(/^#+ (.+)$/gm)].map(([, heading]) => heading.toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, '').replace(/ /g, '-'));
        assert.ok(headings.includes(anchor), `section exists in ${file}: ${target}`);
      }
    }
  }
});

test('published JSON client examples parse', async () => {
  const files = ['README.md', ...(await readdir(join(root, 'docs/guides')))
    .filter(name => name.endsWith('.md')).map(name => `docs/guides/${name}`)];
  let blocks = 0;
  for (const file of files) {
    const text = await readFile(join(root, file), 'utf8');
    for (const [, body] of text.matchAll(/^```json\r?\n([\s\S]*?)^```/gm)) {
      JSON.parse(body);
      blocks++;
    }
  }
  assert.ok(blocks >= 8, `parsed ${blocks} JSON examples`);
});
