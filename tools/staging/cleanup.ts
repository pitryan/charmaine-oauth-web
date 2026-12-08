export interface CleanupAction {
  // Static diagnostic label only; never a credential or third-party error.
  label: string;
  run: () => Promise<unknown>;
}

export async function finishCleanup(
  actions: CleanupAction[],
  onSuccess?: () => void,
): Promise<void> {
  const failed: string[] = [];
  // Keep dependency order, but a failure must not suppress later attempts.
  for (const action of actions) {
    try {
      await action.run();
    } catch {
      failed.push(action.label);
    }
  }
  if (failed.length) {
    throw new Error(`Staging cleanup incomplete: ${failed.join(", ")}`);
  }
  onSuccess?.();
}
