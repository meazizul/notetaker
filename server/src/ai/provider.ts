export class AiError extends Error {}

export type JsonRequest = { system: string; prompt: string; schema: object; model?: string };
export type TextRequest = { system: string; prompt: string; model?: string };

export interface AiProvider {
  /** Returns an object matching the given JSON schema. */
  json<T>(request: JsonRequest): Promise<T>;
  /** Streams a text answer; resolves with the full text. */
  stream(request: TextRequest, onText: (text: string) => void): Promise<string>;
}
