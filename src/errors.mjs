export class PromptError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PromptError';
  }
}
