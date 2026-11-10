/**
 * Serializa transações numa única conexão: a próxima só começa quando a
 * anterior termina (COMMIT ou ROLLBACK). Usado por todos os drivers.
 */
export class TxQueue {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly begin: () => Promise<void>,
    private readonly commit: () => Promise<void>,
    private readonly rollback: () => Promise<void>,
  ) {}

  run<T>(fn: () => Promise<T>): Promise<T> {
    const step = async () => {
      await this.begin();
      try {
        const result = await fn();
        await this.commit();
        return result;
      } catch (err) {
        await this.rollback();
        throw err;
      }
    };
    const p = this.tail.then(step, step);
    this.tail = p.catch(() => undefined);
    return p;
  }

  /** Espera a fila esvaziar. */
  idle(): Promise<void> {
    return this.tail.then(() => undefined);
  }
}
