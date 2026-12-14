/** Port pool configuration (env) — Java TCP ports and matching Bedrock UDP ports. */

function num(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : fallback;
}

export function portPoolConfig() {
  const start = num(process.env.PORT_RANGE_START, 25565);
  const end = Math.max(start, num(process.env.PORT_RANGE_END, 25600));
  return { start, end, bedrockStart: num(process.env.BEDROCK_PORT_RANGE_START, 19132), publicIp: process.env.PUBLIC_IP ?? null };
}

/** Bedrock UDP port paired with a Java port: same offset inside the range, so it's unique whenever the Java port is. */
export function bedrockPortFor(javaPort: number, rangeFrom: number, bedrockStart: number): number {
  return bedrockStart + Math.max(0, javaPort - rangeFrom);
}
