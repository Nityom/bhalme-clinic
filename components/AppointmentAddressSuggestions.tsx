import { hospitalConfig } from "@/config/hospital";

export function AppointmentAddressSuggestions({ id, value, records }: {
  id: string;
  value: string;
  records?: ReadonlyArray<{ address?: string | null }>;
}) {
  const { city, state } = hospitalConfig.address;
  const query = value.trim().toLowerCase();
  const addresses = new Map<string, string>();
  for (const record of records ?? []) {
    const address = record.address?.trim();
    if (!address || query.length < 2 || !address.toLowerCase().includes(query)) continue;
    const key = address.toLowerCase();
    if (!addresses.has(key)) addresses.set(key, address);
  }
  const clinicArea = [city, state].filter(Boolean).join(", ");
  if (clinicArea && clinicArea.toLowerCase().includes(query)) addresses.set(clinicArea.toLowerCase(), clinicArea);

  const suggestions = [...addresses.values()]
    .sort((a, b) => Number(b.toLowerCase().startsWith(query)) - Number(a.toLowerCase().startsWith(query)))
    .slice(0, 8);

  return (
    <datalist id={id}>
      {suggestions.map(address => <option key={address} value={address} />)}
    </datalist>
  );
}
