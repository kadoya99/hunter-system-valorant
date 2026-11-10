/**
 * UUIDv7 (RFC 9562): os 48 primeiros bits são o horário em ms, o resto é aleatório.
 * Ordena por tempo e pode ser gerado offline em qualquer dispositivo sem colidir.
 */
export function uuidv7(nowMs: number = Date.now(), random?: Uint8Array): string {
  const rnd = random ?? globalThis.crypto.getRandomValues(new Uint8Array(10));
  if (rnd.length < 10) throw new Error("uuidv7: precisa de 10 bytes aleatórios");
  const b = new Uint8Array(16);
  const ts = nowMs.toString(16).padStart(12, "0");
  for (let i = 0; i < 6; i++) b[i] = parseInt(ts.slice(i * 2, i * 2 + 2), 16);
  b[6] = 0x70 | (rnd[0]! & 0x0f); // versão 7
  b[7] = rnd[1]!;
  b[8] = 0x80 | (rnd[2]! & 0x3f); // variante RFC
  for (let i = 9; i < 16; i++) b[i] = rnd[i - 6]!;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
