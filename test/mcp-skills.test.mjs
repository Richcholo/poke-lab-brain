import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {connect} from './client.mjs';

const skills = ['philosophy', 'archetype', 'synergy-and-cores', 'set-optimization',
  'stat-benchmarks', 'hazard-planning', 'threatlist-and-matchup-audit', 'gameplan-and-sequencing'];

test('MCP resources and prompts expose all eight skills byte-for-byte from outside the repo', async t => {
  const client = await connect(t, {cwd: tmpdir()});
  const files = await Promise.all(skills.map(async slug => {
    const text = await readFile(new URL(`../.agents/skills/${slug}.md`, import.meta.url), 'utf8');
    const description = /^---\r?\nname: [\w-]+\r?\ndescription: ([^\r\n]+)\r?\n---/.exec(text)?.[1];
    return {slug, description, text};
  }));

  const {resources} = await client.listResources();
  assert.deepEqual(resources.map(resource => resource.uri).sort(), skills.map(slug => `skill://${slug}`).sort());
  for (const {slug, description} of files) {
    const resource = resources.find(entry => entry.uri === `skill://${slug}`);
    assert.equal(resource.name, slug);
    assert.equal(resource.mimeType, 'text/markdown');
    assert.equal(resource.description, description);
  }

  const {prompts} = await client.listPrompts();
  assert.deepEqual(prompts.map(prompt => prompt.name).sort(), [...skills].sort());
  for (const {slug, description, text} of files) {
    assert.equal(prompts.find(prompt => prompt.name === slug)?.description, description);

    const resource = await client.readResource({uri: `skill://${slug}`});
    assert.equal(resource.contents.length, 1);
    assert.equal(resource.contents[0].mimeType, 'text/markdown');
    assert.equal(resource.contents[0].text, text);

    const prompt = await client.getPrompt({name: slug});
    assert.equal(prompt.messages.length, 1);
    assert.equal(prompt.messages[0].role, 'user');
    assert.equal(prompt.messages[0].content.type, 'text');
    assert.equal(prompt.messages[0].content.text, text);
  }
});

test('unknown skill resources and prompts return clean errors', async t => {
  const client = await connect(t);
  await assert.rejects(client.readResource({uri: 'skill://unknown'}), /Unknown skill resource/);
  await assert.rejects(client.readResource({uri: 'skill://../package.json'}), /Unknown skill resource/);
  await assert.rejects(client.getPrompt({name: 'unknown'}), /Unknown skill prompt/);
  await assert.rejects(client.getPrompt({name: '../package.json'}), /Unknown skill prompt/);
});
