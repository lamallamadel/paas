/** The image of an app: once, or twice when the cluster does not run the one of the contract. */
export function imageRows(contract: string, live: string | null | undefined): Array<[string, string]> {
  return !live || live === contract
    ? [["Référence", contract]]
    : [
        ["Dans le contrat", contract],
        ["Dans le cluster", live],
      ];
}
