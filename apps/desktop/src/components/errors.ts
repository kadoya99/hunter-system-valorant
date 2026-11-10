import { DomainError } from "@hunter/core";

/** Mensagem legível para o jogador. Erros inesperados não vazam detalhes técnicos. */
export function errorMessage(err: unknown): string {
  if (err instanceof DomainError) return err.message;
  console.error(err);
  return "Algo deu errado ao gravar. Nada foi alterado.";
}
