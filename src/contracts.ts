import {z} from 'zod';

export const name = z.string().trim().min(1).max(100);
export const query = z.string().trim().min(1).max(200);
export const limit = z.number().int().min(1).max(20).default(10);
export const format = z.string().regex(/^gen[1-9][a-z0-9]{1,60}$/);
export const stats = (max: number) => z.strictObject({
  hp: z.number().int().min(0).max(max).optional(),
  atk: z.number().int().min(0).max(max).optional(),
  def: z.number().int().min(0).max(max).optional(),
  spa: z.number().int().min(0).max(max).optional(),
  spd: z.number().int().min(0).max(max).optional(),
  spe: z.number().int().min(0).max(max).optional(),
});
// Numeric legality is a finding; transport bounds still prevent unbounded inputs.
export const member = z.strictObject({
  species: name,
  item: z.string().trim().max(100).optional(),
  ability: name.optional(),
  moves: z.array(name).max(4).optional(),
  level: z.number().int().min(-1000).max(1000).optional(),
  nature: name.optional(),
  evs: stats(10000).optional(),
  statPoints: stats(10000).optional().describe('Champions only. Supply all six stat investments in points, up to 32 each and 66 total.'),
  ivs: stats(10000).optional(),
  teraType: name.optional(),
});
export const roster = z.array(member).max(6);
export type Member = z.infer<typeof member>;
export type Source = {url: string; retrievedAt: string; snapshot: string; generation?: number; format?: string};
export function result<T extends object, S extends string = string>(data: T, sources: Source[], limitations: string[] = [], status: S = 'ok' as S) {
  return {status, data, sources, limitations};
}
export const baselineLimitations = [
  'Gen 9 National Dex-style 6v6 singles, not official National Dex AG validation.',
  'Format legality and tier banlists are not checked.',
];
