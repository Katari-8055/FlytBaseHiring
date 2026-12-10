/**
 * Optional AI-vision judge for questions rules cannot decide. It is OFF: no model is configured and
 * nothing is sent anywhere. A rule that is unsure therefore stays INCONCLUSIVE.
 */
export const judge = {
  enabled: false,
  calls: [] as { question: string; costUsd: number }[],
  async ask(_question: string, _screenshot: Buffer): Promise<'yes' | 'no' | 'unsure'> {
    return 'unsure';
  },
};
