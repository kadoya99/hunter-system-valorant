/**
 * Hybrid Logical Clock: ordena eventos de dispositivos com relógios diferentes.
 * Formato serializado: "<ms 15 dígitos>-<contador 5 dígitos>-<deviceId>".
 * Ordenar as strings em ordem alfabética dá a ordem causal.
 * Vai ser usado de verdade na sincronização (Fase 8), mas já entra em todo evento.
 */
export class Hlc {
  private lastMs = 0;
  private counter = 0;

  constructor(private readonly deviceId: string) {}

  /** Gera um carimbo novo para um evento local. */
  tick(physicalMs: number): string {
    if (physicalMs > this.lastMs) {
      this.lastMs = physicalMs;
      this.counter = 0;
    } else {
      this.counter++;
    }
    return this.format();
  }

  /** Ajusta o relógio ao receber um evento remoto (Fase 8). */
  receive(remote: string, physicalMs: number): void {
    const [msStr, ctrStr] = remote.split("-");
    const rMs = Number(msStr);
    const rCtr = Number(ctrStr);
    const maxMs = Math.max(this.lastMs, rMs, physicalMs);
    if (maxMs === this.lastMs && maxMs === rMs) this.counter = Math.max(this.counter, rCtr) + 1;
    else if (maxMs === this.lastMs) this.counter++;
    else if (maxMs === rMs) this.counter = rCtr + 1;
    else this.counter = 0;
    this.lastMs = maxMs;
  }

  private format(): string {
    return `${String(this.lastMs).padStart(15, "0")}-${String(this.counter).padStart(5, "0")}-${this.deviceId}`;
  }
}
