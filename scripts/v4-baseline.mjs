import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const digest = value => createHash('sha256').update(value).digest('hex');
const stats = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const reasons = scenarios => ({missing_evidence: scenarios, missing_history: 0, unsupported_mechanics: 0, unavailable_format: 0, execution_limit: 0});
const counts = (records, scenarios, complete = 0) => ({records, scenarios, complete, evaluable: 0, incomplete: scenarios - complete, certified: 0, unresolved: scenarios});

export async function corpusBaseline(directory = root) {
  const source = JSON.parse(await readFile(resolve(directory, 'benchmarks/default-profiles.json'), 'utf8'));
  const replay = JSON.parse(await readFile(resolve(directory, 'benchmarks/replay.json'), 'utf8'));
  assert.equal(source.localManifest, '.local/replay/default-profiles.json', 'Unexpected frozen corpus path');
  assert.equal(source.profiles.reduce((sum, profile) => sum + profile.scenarios, 0), source.scenarios, 'Frozen scenario denominator differs');
  assert.equal(source.profiles.reduce((sum, profile) => sum + profile.records, 0), source.records, 'Frozen record denominator differs');
  const pins = {metadata: digest(JSON.stringify(source)), replay: digest(JSON.stringify(replay)),
    manifest: source.sha256, bytes: source.bytes, importables: replay.samples.map(({id, sha256, bytes}) => ({id, sha256, bytes}))};
  const audited = {basis: 'Recorded incomplete corpus; not a current execution or independent mechanics certification.',
    total: counts(source.records, source.scenarios),
    formats: source.profiles.map(({format, records, scenarios}) => ({format, ...counts(records, scenarios), unresolvedReasons: reasons(scenarios)}))};
  const unresolved = [];
  let current = null;
  try {
    const bytes = await readFile(resolve(directory, source.localManifest));
    assert.equal(bytes.length, source.bytes, 'Frozen local corpus byte length differs');
    assert.equal(digest(bytes), source.sha256, 'Frozen local corpus hash differs');
    assert.deepEqual(replay.samples.map(({id, format, sha256}) => [id, format, sha256]),
      source.samples.map(({id, format, sourceSha256}) => [id, format, sourceSha256]), 'Frozen sample identities differ');
    for (const sample of replay.samples) {
      assert.match(sample.localFile, /^imports\/[a-z0-9-]+\.txt$/, 'Invalid frozen importable path');
      const imported = await readFile(resolve(directory, '.local/replay', sample.localFile));
      assert.equal(imported.length, sample.bytes, 'Frozen importable byte length differs');
      assert.equal(digest(imported), sample.sha256, 'Frozen importable hash differs');
    }
    const manifest = JSON.parse(bytes);
    assert.equal(manifest.records.length, source.records, 'Frozen corpus record count differs');
    const formats = source.profiles.map(profile => {
      const records = manifest.records.filter(record => record.format === profile.format);
      const rows = records.flatMap(record => record.data.scenarios);
      assert.equal(records.length, profile.records, 'Frozen format record count differs');
      assert.equal(rows.length, profile.scenarios, 'Frozen format scenario count differs');
      const missingFields = {};
      const complete = rows.filter(row => {
        const missing = ['species', 'level', 'nature', 'ability', 'item'].filter(key => row.threat?.[key] == null);
        for (const key of ['evs', 'ivs']) for (const stat of stats) {
          if (!Number.isInteger(row.threat?.[key]?.[stat])) missing.push(`${key}.${stat}`);
        }
        if (!Array.isArray(row.threat?.moves) || !row.threat.moves.includes(row.move)) missing.push('moves');
        if (!row.move) missing.push('move');
        if (!row.field) missing.push('field');
        for (const field of missing) missingFields[field] = (missingFields[field] ?? 0) + 1;
        return missing.length === 0;
      }).length;
      return {format: profile.format, ...counts(records.length, rows.length, complete), missingFields, unresolvedReasons: reasons(rows.length)};
    });
    current = {execution: 'not_performed',
      total: counts(source.records, source.scenarios, formats.reduce((sum, format) => sum + format.complete, 0)), formats};
    if (!current.total.complete) unresolved.push({reason: 'missing_evidence', scope: 'competitive_corpus',
      message: 'No complete source sets are available for a measured coverage gain.'});
  } catch (error) {
    if (error?.code !== 'ENOENT' && error?.code !== 'ERR_ASSERTION' && !(error instanceof SyntaxError)) throw error;
    unresolved.push({reason: 'missing_evidence', scope: 'competitive_corpus',
      message: error?.code === 'ENOENT' ? 'Pinned local corpus/importable input is missing; audited accounting is retained.'
        : 'Pinned local corpus/importable input differs or is invalid; audited accounting is retained.'});
  }
  const report = {schemaVersion: 1, status: unresolved.length ? 'unresolved' : 'recorded', releaseReady: false, pins, audited, current, unresolved,
    limitations: ['Source completeness is measured from explicit set fields; missing EV/IV entries and other source fields are never inferred.',
      'No corpus battle execution or independent result certification is performed by this baseline; evaluable and certified counts remain zero.',
      'Unresolved reason counts use missing_evidence until independent execution establishes a more specific failure; zero other reasons does not prove support.']};
  return {...report, identity: digest(JSON.stringify(report))};
}
