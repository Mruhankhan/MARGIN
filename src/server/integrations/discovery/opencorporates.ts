import "server-only";

/**
 * Company-registry search through OpenCorporates (https://api.opencorporates.com).
 * Registry data confirms that a legal entity exists and where it is registered. It says
 * nothing about capabilities, prices or quality, and Margin never presents it as such.
 */
export interface RegistryCompany {
  name: string;
  companyNumber: string;
  jurisdiction: string;
  status: string | null;
  incorporated: string | null;
  address: string | null;
  url: string;
}

export const openCorporatesConfigured = () => Boolean(process.env.OPENCORPORATES_API_TOKEN);

export class DiscoveryUnavailableError extends Error {}

export async function searchCompanies(query: string, jurisdiction?: string): Promise<RegistryCompany[]> {
  const token = process.env.OPENCORPORATES_API_TOKEN;
  if (!token) throw new DiscoveryUnavailableError("No company registry is connected (OPENCORPORATES_API_TOKEN is not set).");
  const q = new URLSearchParams({ q: query.slice(0, 120), per_page: "10", api_token: token });
  if (jurisdiction) q.set("jurisdiction_code", jurisdiction);
  let res: Response;
  try {
    res = await fetch(`${process.env.OPENCORPORATES_API_URL || "https://api.opencorporates.com/v0.4"}/companies/search?${q}`, { signal: AbortSignal.timeout(10_000), headers: { accept: "application/json" } });
  } catch {
    throw new DiscoveryUnavailableError("The company registry could not be reached. Try again later.");
  }
  if (!res.ok) throw new DiscoveryUnavailableError(`The company registry returned an error (HTTP ${res.status}).`);
  const body = (await res.json()) as { results?: { companies?: { company: Record<string, string | null> }[] } };
  return (body.results?.companies ?? []).map(({ company: c }) => ({
    name: String(c.name ?? ""),
    companyNumber: String(c.company_number ?? ""),
    jurisdiction: String(c.jurisdiction_code ?? ""),
    status: c.current_status ?? null,
    incorporated: c.incorporation_date ?? null,
    address: c.registered_address_in_full ?? null,
    url: String(c.opencorporates_url ?? ""),
  }));
}
