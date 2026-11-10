import { uuidv7 } from "./ids.ts";

/** Toda leitura de horário passa por aqui. Nos testes usamos um relógio falso. */
export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  next(): string;
}

export const systemClock: Clock = { now: () => new Date() };
export const uuidGenerator: IdGenerator = { next: () => uuidv7() };

/** Relógio controlável para testes: avance o tempo sem esperar. */
export class FakeClock implements Clock {
  private t: number;
  constructor(start: string | Date) {
    this.t = new Date(start).getTime();
  }
  now(): Date {
    return new Date(this.t);
  }
  advanceMinutes(min: number): void {
    this.t += min * 60_000;
  }
  advanceDays(days: number): void {
    this.t += days * 86_400_000;
  }
}
