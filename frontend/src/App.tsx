import { useState } from 'react';
import { AddressSearch } from './components/AddressSearch';
import { InfoTooltip } from './components/InfoTooltip';
import { RiskMap } from './components/RiskMap';
import {
  fetchPropertyRiskProfile,
  type FireHistoryResult,
  type FireRiskTier,
  type FloodResult,
  type PropertyRiskProfile,
} from './lib/api';

// This scale is ours, not an official one — see fireHistory.ts for the
// hand-set, empirically-checked-but-not-calibrated thresholds behind it.
const FIRE_HISTORY_STYLES: Record<FireRiskTier, string> = {
  Low: 'bg-neutral-100 text-neutral-700',
  Moderate: 'bg-yellow-100 text-yellow-800',
  Elevated: 'bg-orange-100 text-orange-800',
  High: 'bg-red-100 text-red-800',
};

const FIRE_HISTORY_DOT: Record<FireRiskTier, string> = {
  Low: 'bg-neutral-400',
  Moderate: 'bg-yellow-500',
  Elevated: 'bg-orange-500',
  High: 'bg-red-500',
};

// Mirrors the thresholds in backend/src/connectors/fireHistory.ts —
// keep these two in sync if the model changes.
const FIRE_HISTORY_THRESHOLDS: Array<{ tier: FireRiskTier; label: string }> = [
  { tier: 'Low', label: 'up to 5 ha/yr' },
  { tier: 'Moderate', label: 'up to 50 ha/yr' },
  { tier: 'Elevated', label: 'up to 300 ha/yr' },
  { tier: 'High', label: 'over 300 ha/yr' },
];

function NotAvailableBadge({ label, reason }: { label: string; reason: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-neutral-300 px-2 py-0.5 font-mono text-xs uppercase text-neutral-500">
      {label} N/A — {reason}
    </span>
  );
}

function FireHistoryBadge({ fireHistory }: { fireHistory: FireHistoryResult }) {
  if (!fireHistory.available) {
    return <NotAvailableBadge label="Fire history" reason={fireHistory.reason} />;
  }

  return (
    <InfoTooltip
      trigger={
        <span
          className={`inline-flex cursor-help items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${FIRE_HISTORY_STYLES[fireHistory.tier]}`}
        >
          Fire History Score: {fireHistory.tier}
        </span>
      }
    >
      <p className="mb-2 text-[13px] font-semibold text-neutral-900">How this score is calculated</p>
      <p className="mb-2.5">
        <strong className="text-neutral-900">Frequency</strong> (fire count) and{' '}
        <strong className="text-neutral-900">severity</strong> (hectares burned) combined — not frequency alone. The
        score is hectares burned per year within {fireHistory.radiusKm} km, since {fireHistory.recordStartYear}.
      </p>

      <ul className="mb-2.5 divide-y divide-neutral-100 rounded-md border border-neutral-100">
        {FIRE_HISTORY_THRESHOLDS.map(({ tier, label }) => (
          <li
            key={tier}
            className={`flex items-center justify-between px-2 py-1 ${
              tier === fireHistory.tier ? 'bg-neutral-50 font-medium text-neutral-900' : ''
            }`}
          >
            <span className="flex items-center gap-1.5">
              <span className={`h-1.5 w-1.5 rounded-full ${FIRE_HISTORY_DOT[tier]}`} />
              {tier}
            </span>
            <span className="font-mono text-[11px]">{label}</span>
          </li>
        ))}
      </ul>

      <p className="mb-2.5 rounded-md bg-neutral-50 px-2 py-1.5">
        This property: <strong className="text-neutral-900">{fireHistory.annualizedHaPerYear.toLocaleString()} ha/yr</strong>{' '}
        from {fireHistory.fireCount} fire{fireHistory.fireCount === 1 ? '' : 's'} totalling{' '}
        {fireHistory.totalHectares.toLocaleString()} ha → <strong className="text-neutral-900">{fireHistory.tier}</strong>.
      </p>

      <p className="text-[11px] text-neutral-400">
        Hand-set thresholds, checked against real BC examples — not a statistically calibrated model. Source:
        National Fire Database (NRCan).
      </p>
    </InfoTooltip>
  );
}

function FloodBadge({ flood }: { flood: FloodResult }) {
  if (flood.available) {
    const floodplainName = flood.features[0]?.floodplainName ?? 'unnamed study area';
    return (
      <InfoTooltip
        trigger={
          <span className="inline-flex cursor-help items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
            Flood Plain: Yes
          </span>
        }
      >
        <p className="mb-2 text-[13px] font-semibold text-neutral-900">What this means</p>
        <p className="mb-2.5">
          This location falls inside a floodplain area formally designated in BC's official mapped floodplain
          dataset. It's a direct match against a surveyed boundary — a{' '}
          <strong className="text-neutral-900">yes/no check, not a computed score</strong> like the fire history
          rating.
        </p>

        <p className="mb-2.5 rounded-md bg-amber-50 px-2 py-1.5">
          Matched study area: <strong className="text-neutral-900">{floodplainName}</strong>
        </p>

        <p className="text-[11px] text-neutral-400">
          Checked against the parcel's location plus a ~500m buffer (to absorb geocoding imprecision), tested as a
          real polygon intersection, not just a bounding-box overlap. Source: "Mapped Floodplains in BC" — BC Data
          Catalogue / BC Geographic Warehouse.
        </p>
      </InfoTooltip>
    );
  }

  return (
    <InfoTooltip
      trigger={
        <span className="inline-flex cursor-help items-center gap-1 rounded-full border border-dashed border-neutral-300 px-2 py-0.5 text-xs font-medium text-neutral-500">
          Flood Plain: No
        </span>
      }
    >
      <p className="mb-2 text-[13px] font-semibold text-neutral-900">What this means</p>
      <p className="mb-2.5">
        <strong className="text-neutral-900">"No" means no floodplain study was found here — not that the property
        is confirmed flood-free.</strong> BC's mapped floodplain dataset only covers the ~130 areas where a formal
        study has actually been done; it isn't a complete province-wide survey. An unstudied area and a
        confirmed-clear area look identical in this data.
      </p>

      <p className="mb-2.5 rounded-md bg-neutral-50 px-2 py-1.5 text-neutral-600">Reason: {flood.reason}</p>

      <p className="text-[11px] text-neutral-400">
        Checked as a real polygon intersection against the parcel's location plus a ~500m buffer. Source: "Mapped
        Floodplains in BC" — BC Data Catalogue / BC Geographic Warehouse.
      </p>
    </InfoTooltip>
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
          Milestone 1 — address to geocode, plus two real connectors: BC floodplain data and historical wildfire
          frequency/severity.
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
            <FloodBadge flood={profile.flood} />
            <FireHistoryBadge fireHistory={profile.fireHistory} />
          </div>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-neutral-200">
        <RiskMap profile={profile} />
      </div>
    </div>
  );
}
