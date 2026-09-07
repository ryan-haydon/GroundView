import { useState } from 'react';
import { AddressSearch } from './components/AddressSearch';
import { InfoTooltip } from './components/InfoTooltip';
import { RiskMap } from './components/RiskMap';
import {
  fetchNearestFirstResponder,
  fetchPropertyRiskProfile,
  FIRST_RESPONDER_COLORS,
  type CrimeResult,
  type FireHistoryResult,
  type FireRiskTier,
  type FirstResponderResult,
  type FirstResponderType,
  type FloodResult,
  type PropertyRiskProfile,
  type ZoningResult,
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

// The dashed pill is the visible "this is missing data" signal — deliberately
// styled to look nothing like a real value badge, so an empty layer can't be
// misread as "no risk" (per the design brief's own open question about this
// exact confusion). The reason lives in the hover card, same interaction
// pattern as every other badge in this row, rather than crammed into the
// pill's own text.
function NaPill({ text }: { text: string }) {
  return (
    <span className="inline-block rounded-full border border-dashed border-neutral-300 bg-neutral-50 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide text-neutral-400">
      {text}
    </span>
  );
}

function NotAvailableBadge({ label, reason, pillText = 'N/A' }: { label: string; reason: string; pillText?: string }) {
  return (
    <InfoTooltip
      trigger={
        <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-2 py-0.5 text-xs font-medium text-neutral-600">
          {label}: <NaPill text={pillText} />
        </span>
      }
    >
      <p className="mb-1.5 text-[13px] font-semibold text-neutral-900">Why this isn't available</p>
      <p className="text-neutral-600">{reason}</p>
    </InfoTooltip>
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

// StatCan's national baseline is a real anchor (CSI = 100 in 2006); these
// specific colour cutoffs around it are ours, calibrated against real BC
// geographies (Victoria ~75, Vancouver ~84, BC ~92, Kamloops ~126) — a
// display convenience, not an official classification.
function crimeSeverityStyle(value: number): string {
  if (value <= 85) return 'bg-neutral-100 text-neutral-700';
  if (value <= 115) return 'bg-yellow-100 text-yellow-800';
  if (value <= 160) return 'bg-orange-100 text-orange-800';
  return 'bg-red-100 text-red-800';
}

function trendArrow(current: number, prior: number | null): string {
  if (prior == null) return '';
  if (current > prior) return '↑';
  if (current < prior) return '↓';
  return '→';
}

function CrimeBadge({ crime }: { crime: CrimeResult }) {
  if (!crime.available) {
    return <NotAvailableBadge label="Crime" reason={crime.reason} />;
  }

  return (
    <InfoTooltip
      trigger={
        <span
          className={`inline-flex cursor-help items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${crimeSeverityStyle(crime.severityIndex)}`}
        >
          Crime Risk Score: {crime.severityIndex.toLocaleString()}
        </span>
      }
    >
      <p className="mb-2 text-[13px] font-semibold text-neutral-900">What these numbers mean</p>
      <p className="mb-2.5">
        The Crime Severity Index (CSI) sounds like a severity-only measure, but it isn't —{' '}
        <strong className="text-neutral-900">it already reflects frequency</strong>. Statistics Canada's own
        methodology: count of each offence type × a severity weight, summed and per-capita normalized. National
        baseline (2006) = 100. More incidents genuinely raise it, they're just weighted by seriousness rather than
        counted equally. What CSI can still hide: a lot of minor crime and a few severe incidents can land on the
        same number. The rate below is the plain, unweighted count for exactly that case.
      </p>

      {crime.isProvincialFallback && (
        <p className="mb-2.5 rounded-md bg-neutral-50 px-2 py-1.5 text-neutral-600">
          This address isn't in one of BC's 7 named metro areas in these datasets, so these are the{' '}
          <strong className="text-neutral-900">province-wide British Columbia figures</strong> — coarser than a
          metro-area number, shown here because they're the closest real data available.
        </p>
      )}

      <div className="mb-2.5 space-y-1.5 rounded-md bg-neutral-50 px-2 py-1.5">
        <p>
          <strong className="text-neutral-900">{crime.geographyName}</strong>, {crime.year} — Severity Index:{' '}
          <strong className="text-neutral-900">{crime.severityIndex.toLocaleString()}</strong>
          {crime.severityIndexPriorValue != null && (
            <>
              {' '}
              ({trendArrow(crime.severityIndex, crime.severityIndexPriorValue)} from{' '}
              {crime.severityIndexPriorValue.toLocaleString()})
            </>
          )}
        </p>
        <p>
          Raw incident rate: <strong className="text-neutral-900">{crime.ratePer100k.toLocaleString()}</strong> per
          100,000 population
          {crime.ratePer100kPriorValue != null && (
            <>
              {' '}
              ({trendArrow(crime.ratePer100k, crime.ratePer100kPriorValue)} from{' '}
              {crime.ratePer100kPriorValue.toLocaleString()})
            </>
          )}
        </p>
      </div>

      <p className="text-[11px] text-neutral-400">
        Metro-area coverage only exists for Vancouver, Victoria, Kelowna, Abbotsford-Mission, Kamloops, Chilliwack,
        and Nanaimo — everywhere else in BC uses the provincial figures. Source: Statistics Canada, tables 35-10-0026
        and 35-10-0177.
      </p>
    </InfoTooltip>
  );
}

function ZoningBadge({ zoning }: { zoning: ZoningResult }) {
  if (!zoning.available) {
    return <NotAvailableBadge label="Zoning" reason={zoning.reason} pillText="No Zoning Data Available" />;
  }

  return (
    <InfoTooltip
      trigger={
        <span className="inline-flex cursor-help items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-800">
          Zoning: {zoning.zoneCode}
        </span>
      }
    >
      <p className="mb-2 text-[13px] font-semibold text-neutral-900">What this means</p>
      <p className="mb-2.5">
        Zoning is set by each municipality's own bylaw, not a provincial standard — this comes directly from{' '}
        <strong className="text-neutral-900">{zoning.municipality}'s</strong> own GIS system, not a hand-built code
        lookup. Some cities publish a plain-language classification alongside the code; others only expose the code
        itself.
      </p>

      <div className="mb-2.5 rounded-md bg-sky-50 px-2 py-1.5">
        <p>
          <strong className="text-neutral-900">{zoning.zoneCode}</strong>
          {zoning.zoneDescription && <> — {zoning.zoneDescription}</>}
        </p>
      </div>

      <p className="text-[11px] text-neutral-400">
        Currently covers 6 BC municipalities only: Vancouver, Surrey, Burnaby, Richmond, Coquitlam, and Abbotsford —
        each with its own zoning bylaw. Source: {zoning.source}.
      </p>
    </InfoTooltip>
  );
}

// A property's own risk badges come from BC/federal sources; these three
// come from a different, on-demand dataset (BC First Responders, GeoBC) —
// see FirstResponderResult in lib/api.ts for why they're fetched per click
// rather than bundled into the initial lookup.
const FIRST_RESPONDER_TYPES: FirstResponderType[] = ['POLICE', 'FIRE', 'AMBULANCE'];

const FIRST_RESPONDER_LABELS: Record<FirstResponderType, string> = {
  POLICE: 'Nearest Police Station',
  FIRE: 'Nearest Fire Hall',
  AMBULANCE: 'Nearest Ambulance',
};

function formatDrivingMinutes(minutes: number): string {
  return minutes < 1 ? 'under 1 min' : `${Math.round(minutes)} min`;
}

function FirstResponderButton({
  type,
  loading,
  result,
  onClick,
}: {
  type: FirstResponderType;
  loading: boolean;
  result: FirstResponderResult | undefined;
  onClick: () => void;
}) {
  return (
    <div className="flex min-w-[220px] flex-col gap-1">
      <button
        type="button"
        onClick={onClick}
        disabled={loading}
        className="inline-flex items-center gap-1.5 self-start rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-xs font-medium text-neutral-700 shadow-sm hover:bg-neutral-50 disabled:cursor-wait disabled:opacity-60"
      >
        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: FIRST_RESPONDER_COLORS[type] }} />
        {loading ? 'Calculating…' : FIRST_RESPONDER_LABELS[type]}
      </button>
      {result &&
        (result.available ? (
          <p className="text-[11px] leading-snug text-neutral-600">
            <strong className="text-neutral-900">{result.facility.name}</strong>
            <br />
            {result.drivingKm.toFixed(1)} km / {formatDrivingMinutes(result.drivingMinutes)} driving (
            {result.straightLineKm.toFixed(1)} km straight-line)
          </p>
        ) : (
          <p className="text-[11px] text-red-600">{result.reason}</p>
        ))}
    </div>
  );
}

export default function App() {
  const [profile, setProfile] = useState<PropertyRiskProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Only one "nearest ___" result is ever shown at a time — see
  // handleFindResponder. Keyed by type as well as result so the button row
  // knows which button (if any) the current result belongs to.
  const [activeResponder, setActiveResponder] = useState<{ type: FirstResponderType; result: FirstResponderResult } | null>(
    null,
  );
  const [responderLoading, setResponderLoading] = useState<FirstResponderType | null>(null);

  async function handleSearch(address: string) {
    setLoading(true);
    setError(null);
    setActiveResponder(null);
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

  // Replaces whatever the previous click showed, rather than accumulating —
  // clicking a second (or the same) button clears the prior marker/route
  // from the map instead of overlaying it, per explicit request: separate
  // "nearest ___" results overlaid on the same map read as clutter, not as
  // useful comparison.
  async function handleFindResponder(type: FirstResponderType) {
    if (!profile) return;
    setResponderLoading(type);
    try {
      const result = await fetchNearestFirstResponder(profile.geocode.lat, profile.geocode.lng, type);
      setActiveResponder({ type, result });
    } catch (err) {
      setActiveResponder({
        type,
        result: {
          available: false,
          reason: err instanceof Error ? err.message : 'Request failed',
          source: '',
        },
      });
    } finally {
      setResponderLoading(null);
    }
  }

  return (
    <div className="mx-auto flex h-screen max-w-5xl flex-col gap-4 p-6">
      <header>
        <h1 className="text-2xl font-semibold text-neutral-900">GroundView</h1>
        <p className="text-sm text-neutral-500">
          Milestone 1 — address to geocode, plus real connectors: BC floodplain data, historical wildfire
          frequency/severity, and Statistics Canada's Crime Severity Index.
        </p>
      </header>

      <AddressSearch onSearch={handleSearch} loading={loading} />

      {error && (
        <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>
      )}

      {profile && (
        <div className="rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm">
          <div className="font-medium text-neutral-900">{profile.geocode.matchedName}</div>
          {!profile.geocode.source.startsWith('NRCan') && (
            <p className="mt-0.5 text-[11px] text-neutral-400">
              Located via {profile.geocode.source} — the primary geocoder had no result for this address.
            </p>
          )}
          <div className="mt-1 flex flex-wrap gap-2">
            <FloodBadge flood={profile.flood} />
            <FireHistoryBadge fireHistory={profile.fireHistory} />
            <CrimeBadge crime={profile.crime} />
            <ZoningBadge zoning={profile.zoning} />
          </div>
        </div>
      )}

      {profile && (
        <div className="rounded-md border border-neutral-200 bg-white px-3 py-2">
          <p className="mb-2 text-xs font-medium text-neutral-500">Emergency response distance</p>
          <div className="flex flex-wrap gap-4">
            {FIRST_RESPONDER_TYPES.map((type) => (
              <FirstResponderButton
                key={type}
                type={type}
                loading={responderLoading === type}
                result={activeResponder?.type === type ? activeResponder.result : undefined}
                onClick={() => handleFindResponder(type)}
              />
            ))}
          </div>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-neutral-200">
        <RiskMap profile={profile} responder={activeResponder} />
      </div>
    </div>
  );
}
