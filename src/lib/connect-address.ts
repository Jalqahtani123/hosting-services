/** What players type to join (pure — unit-tested). The numeric address always includes the port. */
export type ConnectAddresses = { domain: string | null; numeric: string | null; masked: boolean };

export function connectAddresses(server: { subdomain: string | null; numericIp: string | null; port: number | null }, domainSuffix: string): ConnectAddresses {
  const domain = server.subdomain ? `${server.subdomain}.${domainSuffix}`.toLowerCase() : null;
  const masked = !!server.numericIp && server.numericIp.includes("*");
  const numeric = server.numericIp && server.port ? `${server.numericIp}:${server.port}` : null;
  return { domain, numeric, masked };
}
