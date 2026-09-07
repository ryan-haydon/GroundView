import { useState } from 'react';
import { AddressSearch } from './components/AddressSearch';
import { RiskMap } from './components/RiskMap';
import { fetchPropertyRiskProfile, type PropertyRiskProfile } from './lib/api';

export default function App() {
  const [profile, setProfile] = useState<PropertyRiskProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSearch(address: string) {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchPropertyRiskProfile(address);
      setProfile(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto flex h-screen max-w-5xl flex-col gap-4 p-6">
      <header>
        <h1 className="text-2xl font-semibold text-neutral-900">GroundView</h1>
        <p className="text-sm text-neutral-500">
          Milestone 1 — address to geocode to BC floodplain layer. One real connector, proven end to end.
        </p>
      </header>

      <AddressSearch onSearch={handleSearch} loading={loading} />

      {error && (
        <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>
      )}

      {profile && (
        <div className="rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm">
          <div className="font-medium text-neutral-900">{profile.geocode.matchedName}</div>
          <div className="mt-1">
            {profile.flood.available ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                In a designated floodplain — {profile.flood.features[0]?.floodplainName ?? 'unnamed study area'}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-neutral-300 px-2 py-0.5 font-mono text-xs uppercase text-neutral-500">
                N/A — {profile.flood.reason}
              </span>
            )}
          </div>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-neutral-200">
        <RiskMap profile={profile} />
      </div>
    </div>
  );
}
