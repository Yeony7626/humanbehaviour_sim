/** Unknown/missing run records are not evidence that a plan had no people. */
export function hasEmptyPopulation(records: readonly { population?: { generated?: number } }[]): boolean {
  return records.length > 0 && records.every(record => record.population?.generated === 0);
}
