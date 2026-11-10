/** Erro de regra de negócio. `code` é estável e pode ser traduzido pela UI. */
export class DomainError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "DomainError";
  }
}
