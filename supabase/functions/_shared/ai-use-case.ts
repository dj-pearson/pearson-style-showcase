/**
 * Which jobs an ai_model_configs row takes. use_case is a comma-separated list
 * compared token by token: a substring test makes 'call_extraction' an 'all'.
 */
interface UseCaseRow {
  use_case?: string | null;
}

const takes = (row: UseCaseRow, token: string) =>
  (row.use_case ?? '').split(',').some((name) => name.trim() === token);

/** The rows for one job: those tagged for it, else 'all', else general or untagged. */
export function configsForUseCase<T extends UseCaseRow>(configs: T[], useCase: string): T[] {
  const tagged = configs.filter((row) => takes(row, useCase));
  if (tagged.length > 0) return tagged;
  const all = configs.filter((row) => takes(row, 'all'));
  if (all.length > 0) return all;
  return configs.filter((row) => !row.use_case?.trim() || takes(row, 'general'));
}
