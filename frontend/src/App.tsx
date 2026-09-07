import { useState } from 'react';
import { AddressSearch } from './components/AddressSearch';
import { RiskMap } from './components/RiskMap';
import {
  fetchPropertyRiskProfile,
  type FireDangerClass,
  type FireRiskTier,
  type PropertyRiskProfile,
} from './lib/api';

// Colors match CWFIS's own published legend for this layer, not an invented scale.
const FIRE_DANGER_STYLES: Record<FireDangerClass, string> = {
  Low: 'bg-blue-100 text-blue-800',
  Moderate: 'bg-green-100 text-green-800',
  High: 'bg-yellow-100 text-yellow-800',
  'Very High': 'bg-orange-100 text-orange-800',
  Extreme: 'bg-red-100 text-red-800',
};

// This scale is ours, not an official one — see fireHistory.ts for the
// hand-set, empirically-checked-but-not-calibrated thresholds behind it.
const FIRE_HISTORY_STYLES: Record<FireRiskTier, string> = {
  Low: 'bg-neutral-100 text-neutral-700',
  Moderate: 'bg-yellow-100 text-yellow-800',
  Elevated: 'bg-orange-100 text-orange-800',
  High: 'bg-red-100 text-red-800',
};

function NotAvailableBadge({ label, reason }: { label: string; reason: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-neutral-300 px-2 py-0.5 font-mono text-xs uppercase text-neutral-500">
      {label} N/A — {reason}
    </span>
  );
}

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
          Milestone 1 — address to geocode, plus two real connectors: BC floodplain data and CWFIS fire danger.
        </p>
      </header>

      <AddressSearch onSearch={handleSearch} loading={loading} />

      {error && (
        <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>
      )}

      {profile && (
        <div className="rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm">
          <div className="font-medium text-neutral-900">{profile.geocode.matchedName}</div>
          <div className="mt-1 flex flex-wrap gap-2">
            {profile.flood.available ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                In a designated floodplain — {profile.flood.features[0]?.floodplainName ?? 'unnamed study area'}
              </span>
            ) : (
              <NotAvailableBadge label="Flood" reason={profile.flood.reason} />
            )}

            {profile.wildfire.available ? (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${FIRE_DANGER_STYLES[profile.wildfire.dangerClass]}`}
                title={`Canada's Forest Fire Danger Rating (CFFDRS), from CWFIS. Combines today's temperature, humidity, wind, and drought codes into one scale: Low, Moderate, High, Very High, Extreme. Recalculated daily — this reading is as of ${new Date(profile.wildfire.asOf).toLocaleDateString('en-CA')}.`}
              >
                Today's fire danger: {profile.wildfire.dangerClass}
              </span>
            ) : (
              <NotAvailableBadge label="Fire danger" reason={profile.wildfire.reason} />
            )}

            {profile.fireHistory.available ? (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${FIRE_HISTORY_STYLES[profile.fireHistory.tier]}`}
                title={`${profile.fireHistory.fireCount} recorded fire(s) within ${profile.fireHistory.radiusKm} km since ${profile.fireHistory.recordStartYear} · ${profile.fireHistory.totalHectares.toLocaleString()} ha total`}
              >
                Fire history: {profile.fireHistory.tier} ({profile.fireHistory.fireCount} fire
                {profile.fireHistory.fireCount === 1 ? '' : 's'} within {profile.fireHistory.radiusKm} km since{' '}
                {profile.fireHistory.recordStartYear})
              </span>
            ) : (
              <NotAvailableBadge label="Fire history" reason={profile.fireHistory.reason} />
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
