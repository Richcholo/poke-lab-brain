import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {benchmark, competitiveCorpus, replay, runCorpusWorker} from './pokebench.mjs';
import {corpusBaseline} from './v4-baseline.mjs';

try {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--author-controlled') {
    console.log(JSON.stringify(await competitiveCorpus(await corpusBaseline(), {authorOnly: true}), null, 2));
  } else if (args.length === 4 && args[0] === '--corpus-worker') {
    await runCorpusWorker(...args.slice(1));
  } else {
    assert.ok(args.length === 0 || (args.length === 3 && args[0] === '--replay' && args[1] === '--v1-root'),
      'Usage: node scripts/pokebench-cli.mjs [--replay --v1-root <isolated-v1-archive> | --author-controlled | --corpus-worker <runtime> <corpus> <output>]');
    const report = args.length ? await replay({v1Root: resolve(args[2])}) : await benchmark();
    console.log(JSON.stringify(report, null, 2));
    if (!(report.releaseReady ?? (report.deterministic && report.pinnedBaselineMatches)) ||
        report.derivedCorpus?.candidate?.failed > 0 ||
        report.derivedCorpus?.formats?.some(row => row.regressions.known > 0)) process.exitCode = 1;
  }
} catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
