/**
 * What the functions that let any visitor start a model call have in common
 * (demo-extract, ask-dan). Each call costs money, so each function takes one
 * of the day's calls from the database before it makes one, and makes none
 * when it can't.
 *
 * No remote imports, so the handlers can be tested without a network. The
 * live client and model call are built in public-ai-deps.ts.
 */
import type { LeadDb } from './leads.ts';

export interface PublicAiDb extends LeadDb {
  rpc(
    name: string,
    args: Record<string, unknown>
  ): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export interface PublicAiDeps {
  db: PublicAiDb;
  /** One model answer, as text. Rejects when no model gave one. */
  generate(system: string, prompt: string): Promise<string>;
}

/**
 * The most calls one feature may make in a UTC day, across all visitors. Set
 * the variable to 0 to switch the feature off. A value that isn't a whole
 * number counts as 0: a typo must not lift the cap.
 */
export function dailyCap(variable: string, fallback: number): number {
  const value = Deno.env.get(variable)?.trim();
  if (!value) return fallback;
  if (/^\d{1,6}$/.test(value)) return Number(value);
  console.error(`${variable} is not a whole number, so no calls are allowed`);
  return 0;
}

/**
 * Takes one of today's calls. False when they are used up. Throws when the
 * database can't say; the caller must then not call a model.
 */
export async function claimDailyCall(
  db: PublicAiDb,
  feature: string,
  cap: number
): Promise<boolean> {
  const { data, error } = await db.rpc('claim_ai_call', { p_feature: feature, p_daily_cap: cap });
  if (error) throw new Error(`Claiming a model call failed: ${error.message}`);
  return data === true;
}
