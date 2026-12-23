import {createHash} from 'node:crypto';
import {result, type Source} from './contracts.js';

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(',')}}`;
  return JSON.stringify(value)!;
}
export function evidenceResult<T extends object>(data: T, sources: Source[], limitations: string[] = [], status = 'ok') {
  const evidenceTable: Record<string, object> = {};
  function intern(value: unknown): unknown {
    if (value === null || typeof value !== 'object') return value;
    const compact = Array.isArray(value) ? value.map(intern)
      : Object.fromEntries(Object.entries(value).map(([key, child]) => [key, intern(child)]));
    const text = canonical(compact);
    if (text.length < 300) return compact;
    const evidenceRef = createHash('sha256').update(text).digest('hex');
    evidenceTable[evidenceRef] = compact;
    return {evidenceRef};
  }
  function walk(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(walk);
    if (value === null || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, key === 'evidence' ? intern(child) : walk(child)]));
  }
  return result({...walk(data) as T, evidenceTable}, sources, limitations, status);
}
