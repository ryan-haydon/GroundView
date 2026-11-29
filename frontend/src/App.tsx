import { useState, type ReactNode } from 'react';
import { AddressSearch } from './components/AddressSearch';
import { InfoTooltip } from './components/InfoTooltip';
import { RiskMap } from './components/RiskMap';
import {
  CHILDCARE_COLOR,
  type ChildcareResult,
  fetchNearbyChildcare,
  fetchNearestFirstResponder,
  fetchPropertyRiskProfile,
  fetchWalkability,
  FIRST_RESPONDER_COLORS,
  LIQUOR_STORE_COLOR,
  type AssessedValueResult,
  type CrimeResult,
  type FireHistoryResult,
  type FireRiskTier,
  type FirstResponderResult,
  type FirstResponderType,
  type FloodResult,
  type LiquorStoresResult,
  type NearbyPermit,
  type NearbyPermitsResult,
  type PropertyRiskProfile,
  SCHOOLS_COLOR,
  type SchoolsResult,
  type SeismicResult,
  type SeismicRiskTier,
  type WalkabilityResult,
  type ZoningResult,
} from './lib/api';

// v1 per the design brief: agent, homeowner, and underwriter are built.
// Municipal planner is a real designed role too, deliberately deferred —
// see the brief's "Deferred to a later phase" section — so it renders as a
// disabled card below, not omitted entirely.
type Role = 'agent' | 'homeowner' | 'underwriter';

function RoleCard({
  title,
  description,
  selected,
  disabled,
  onClick,
}: {
  title: string;
  description: string;
  selected?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`flex flex-col items-start gap-1.5 rounded-lg border p-4 text-left transition ${
        selected
          ? 'border-teal-600 bg-teal-50 ring-1 ring-teal-600'
          : disabled
            ? 'cursor-not-allowed border-neutral-200 bg-neutral-50'
            : 'border-neutral-200 bg-white hover:border-neutral-300 hover:bg-neutral-50'
      }`}
    >
      {disabled && (
        <span className="rounded-full bg-neutral-200 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide text-neutral-500">
          Coming later
        </span>
      )}
      <span className={`text-sm font-semibold ${selected ? 'text-teal-900' : disabled ? 'text-neutral-400' : 'text-neutral-900'}`}>
        {title}
      </span>
      <span className={`text-xs leading-snug ${disabled ? 'text-neutral-400' : 'text-neutral-500'}`}>{description}</span>
    </button>
  );
}

// The role picker is the router: everything downstream is the same lookup
// (one PropertyRiskProfile), just weighted and laid out differently — see
// RoleBadgeRow/DisclosureWatch/HomeownerInsights below for the actual
// per-role emphasis.
function RolePicker({ onSelect }: { onSelect: (role: Role) => void }) {
  return (
    <div className="mx-auto flex h-screen max-w-3xl flex-col justify-center gap-6 p-6">
      <header>
        <h1 className="text-2xl font-semibold text-neutral-900">GroundView</h1>
        <p className="mt-1.5 text-sm text-neutral-500">
          Real BC property-risk data — flood, fire history, crime, zoning, and emergency-response distance. Who's
          this lookup for?
        </p>
      </header>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <RoleCard
          title="Underwriter"
          description="Full hazard detail, structural data, insurability indicators."
          onClick={() => onSelect('underwriter')}
        />
        <RoleCard
          title="Real Estate Agent"
          description="Disclosure watch, zoning, and emergency-response distance."
          onClick={() => onSelect('agent')}
        />
        <RoleCard
          title="Homeowner / Buyer"
          description="Plain-language safety snapshot for this address."
          onClick={() => onSelect('homeowner')}
        />
        <RoleCard
          title="Municipal Planner"
          description="Jurisdiction-wide hazard exposure and infrastructure gaps."
          disabled
        />
      </div>
    </div>
  );
}

// Shared Low/Moderate/Elevated/High colour vocabulary — used by both the
// fire history and seismic badges below, since both are hand-set,
// empirically-checked-but-not-calibrated hazard tiers with the same four
// severity levels (see fireHistory.ts and seismic.ts for each one's own
// thresholds). FireRiskTier and SeismicRiskTier are structurally identical
// string unions, so either type indexes this fine.
const HAZARD_TIER_STYLES: Record<FireRiskTier, string> = {
  Low: 'bg-neutral-100 text-neutral-700',
  Moderate: 'bg-yellow-100 text-yellow-800',
  Elevated: 'bg-orange-100 text-orange-800',
  High: 'bg-red-100 text-red-800',
};

const HAZARD_TIER_DOT: Record<FireRiskTier, string> = {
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

// Mirrors the thresholds in backend/src/connectors/seismic.ts — keep these
// two in sync if the model changes.
const SEISMIC_THRESHOLDS: Array<{ tier: SeismicRiskTier; label: string }> = [
  { tier: 'Low', label: 'up to 0.15g' },
  { tier: 'Moderate', label: 'up to 0.35g' },
  { tier: 'Elevated', label: 'up to 0.65g' },
  { tier: 'High', label: 'over 0.65g' },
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
          className={`inline-flex cursor-help items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${HAZARD_TIER_STYLES[fireHistory.tier]}`}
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
              <span className={`h-1.5 w-1.5 rounded-full ${HAZARD_TIER_DOT[tier]}`} />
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

function SeismicBadge({ seismic }: { seismic: SeismicResult }) {
  if (!seismic.available) {
    return <NotAvailableBadge label="Seismic hazard" reason={seismic.reason} />;
  }

  return (
    <InfoTooltip
      trigger={
        <span
          className={`inline-flex cursor-help items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${HAZARD_TIER_STYLES[seismic.tier]}`}
        >
          Seismic Hazard: {seismic.tier}
        </span>
      }
    >
      <p className="mb-2 text-[13px] font-semibold text-neutral-900">How this score is calculated</p>
      <p className="mb-2.5">
        Peak ground acceleration (PGA) from Natural Resources Canada's live seismic hazard model — the same
        government-maintained model structural engineers use for real building design, not an estimate. Calculated
        at Site Class C (a generic firm-ground reference; this doesn't reflect this property's actual soil) for a{' '}
        <strong className="text-neutral-900">{seismic.probabilityLabel}</strong> chance of exceedance — the
        building code's own primary design probability.
      </p>

      <ul className="mb-2.5 divide-y divide-neutral-100 rounded-md border border-neutral-100">
        {SEISMIC_THRESHOLDS.map(({ tier, label }) => (
          <li
            key={tier}
            className={`flex items-center justify-between px-2 py-1 ${
              tier === seismic.tier ? 'bg-neutral-50 font-medium text-neutral-900' : ''
            }`}
          >
            <span className="flex items-center gap-1.5">
              <span className={`h-1.5 w-1.5 rounded-full ${HAZARD_TIER_DOT[tier]}`} />
              {tier}
            </span>
            <span className="font-mono text-[11px]">{label}</span>
          </li>
        ))}
      </ul>

      <p className="mb-2.5 rounded-md bg-neutral-50 px-2 py-1.5">
        This property: <strong className="text-neutral-900">{seismic.pga.toFixed(3)}g</strong> PGA at Site Class{' '}
        {seismic.siteClass} → <strong className="text-neutral-900">{seismic.tier}</strong>.
      </p>

      <p className="text-[11px] text-neutral-400">
        Hand-set thresholds, checked against real BC examples (Prince George/Kelowna/Kamloops ≈ Low, Chilliwack ≈
        Moderate, Vancouver/Nanaimo ≈ Elevated, Victoria/Tofino ≈ High) — not an official risk classification.
        Source: {seismic.source}.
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

// Same 85/115/160 breakpoints as crimeSeverityStyle, just the dot-only
// version for the Underwriter view's Hazard Detail rows (DisclosureRow-
// style dot + label + value), which needs a plain colour, not a full badge
// className.
function crimeSeverityDot(value: number): string {
  if (value <= 85) return 'bg-neutral-400';
  if (value <= 115) return 'bg-yellow-500';
  if (value <= 160) return 'bg-orange-500';
  return 'bg-red-500';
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

// Same low/moderate/elevated colour vocabulary as crimeSeverityStyle, but
// INVERTED direction: for walkability, higher is better, so a high score
// gets the "good" (green) colour and a low score gets the "concern" (red)
// one — opposite end of the scale carries the good news. Breakpoints are
// the same 70/40 split used elsewhere in this app for walkability tone.
function walkabilityStyle(score: number): string {
  if (score >= 70) return 'bg-emerald-100 text-emerald-800';
  if (score >= 40) return 'bg-yellow-100 text-yellow-800';
  return 'bg-red-100 text-red-800';
}

// Same badge/hover-card format as every other property attribute in this
// app (FloodBadge, FireHistoryBadge, CrimeBadge) — used on both the Agent
// view's Zoning & Development row and, as a full badge, the Homeowner
// view's badge row. Walkability fetches separately from the rest of the
// profile and can take several seconds to resolve (see fetchWalkability in
// lib/api.ts), so it needs its own transient "Checking…" pill that the
// other badges don't.
function WalkabilityBadge({ walkability, loading }: { walkability: WalkabilityResult | null; loading: boolean }) {
  if (loading || !walkability) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-2 py-0.5 text-xs font-medium text-neutral-500">
        Walkability: <span className="text-neutral-400">Checking…</span>
      </span>
    );
  }

  if (!walkability.available) {
    return <NotAvailableBadge label="Walkability" reason={walkability.reason} />;
  }

  return (
    <InfoTooltip
      trigger={
        <span
          className={`inline-flex cursor-help items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${walkabilityStyle(walkability.score)}`}
        >
          Walkability Index: {walkability.score} / 100
        </span>
      }
    >
      <p className="mb-2 text-[13px] font-semibold text-neutral-900">How this score is calculated</p>
      <p className="mb-2.5">
        Our own index computed from OpenStreetMap — deliberately{' '}
        <strong className="text-neutral-900">not the Walk Score product</strong> (its free tier is personal-use
        only; this is our own methodology on data that's actually open). Two real signals within{' '}
        {walkability.radiusM}m of the point: real street-to-street{' '}
        <strong className="text-neutral-900">intersection density</strong> and nearby{' '}
        <strong className="text-neutral-900">amenity count</strong> (shops, food, pharmacies, banks, parks, transit
        stops), blended into one 0-100 score. Higher is more walkable.
      </p>

      <div className="mb-2.5 space-y-1.5 rounded-md bg-neutral-50 px-2 py-1.5">
        <p>
          Real intersections within {walkability.radiusM}m:{' '}
          <strong className="text-neutral-900">{walkability.intersectionCount}</strong>
        </p>
        <p>
          Amenities within {walkability.radiusM}m:{' '}
          <strong className="text-neutral-900">{walkability.amenityCount}</strong>
        </p>
      </div>

      <p className="text-[11px] text-neutral-400">
        Hand-set reference points, not a statistically calibrated model — anchored on real BC extremes (downtown
        Vancouver ≈ 100, Grand Forks ≈ 27). "Intersection" means a genuine street-to-street crossing, not any node
        two OSM ways happen to share — footpaths and cycleways are excluded. Source: {walkability.source}.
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

function DisclosureRow({
  status,
  label,
  detail,
}: {
  status: 'flag' | 'note' | 'clear' | 'unknown';
  label: string;
  detail: string;
}) {
  const dotColor = {
    flag: 'bg-amber-500',
    note: 'bg-sky-500',
    clear: 'bg-emerald-500',
    unknown: 'bg-neutral-300',
  }[status];
  return (
    <div className="flex items-center gap-2 py-1.5 text-xs">
      <span className={`h-1.5 w-1.5 flex-none rounded-full ${dotColor}`} />
      <span className="flex-1 text-neutral-700">{label}</span>
      <span className="flex-none font-mono text-[10px] text-neutral-400">{detail}</span>
    </div>
  );
}

// A compact kv-row for the Agent view's Zoning & Development card — matches
// the design brief's placement of "Walkability Index" as one more line under
// zoning. The Homeowner view shows the same WalkabilityResult as a full
// badge instead (WalkabilityBadge above), matching that view's badge-row
// format for every other property attribute. No border of its own — the
// card it lives in wraps every row in one shared divide-y list instead, so
// there's never a dangling border under whichever row happens to be last.
function WalkabilityRow({ walkability, loading }: { walkability: WalkabilityResult | null; loading: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 py-1.5">
      <span className="text-neutral-400">Walkability Index</span>
      {loading || !walkability ? (
        <span className="text-right text-[11px] text-neutral-400">Checking…</span>
      ) : walkability.available ? (
        <span className="text-right font-mono text-neutral-800">{walkability.score} / 100</span>
      ) : (
        <NaPill text="N/A" />
      )}
    </div>
  );
}

// A sidebar card's title plus an optional "ⓘ" trigger for the same styled
// hover card used everywhere else in this app (InfoTooltip) — keeps each
// card's own body down to just the numbers/status a reader scans for, with
// the explanatory prose one hover away instead of printed inline. Used by
// every card in the Agent view's sidebar.
function PanelHeading({ title, info }: { title: string; info?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-1.5">
      <p className="text-xs font-medium text-neutral-500">{title}</p>
      {info && (
        <InfoTooltip
          align="right"
          trigger={
            <span className="flex h-3.5 w-3.5 cursor-help items-center justify-center rounded-full border border-neutral-300 text-[9px] font-semibold leading-none text-neutral-400 hover:border-neutral-400 hover:text-neutral-600">
              i
            </span>
          }
        >
          {info}
        </InfoTooltip>
      )}
    </div>
  );
}

// A disclosure-relevant reading of the same flood/fire data every role
// sees. The "why" (BC's Property Disclosure Statement / Real Estate
// Services Rules s.59) lives behind the heading's info icon instead of as
// printed body text — this card sits in a narrow sidebar next to the map,
// where a full paragraph would either wrap awkwardly or crowd the rows a
// reader actually scans.
function DisclosureWatchCard({ profile }: { profile: PropertyRiskProfile }) {
  const fire = profile.fireHistory;
  const flood = profile.flood;

  const fireRow: { status: 'flag' | 'clear' | 'unknown'; detail: string } = !fire.available
    ? { status: 'unknown', detail: 'no data' }
    : fire.tier === 'Elevated' || fire.tier === 'High'
      ? { status: 'flag', detail: 'flag in writing (s.59)' }
      : { status: 'clear', detail: 'no elevated concern' };

  const floodRow: { status: 'flag' | 'note' | 'unknown'; detail: string } = !flood.available
    ? { status: 'unknown', detail: 'no study on file' }
    : { status: 'note', detail: 'not mandatory, worth noting' };

  return (
    <div className="rounded-md border border-neutral-200 bg-white px-3 py-2.5">
      <PanelHeading
        title="Disclosure Watch"
        info={
          <p className="text-neutral-600">
            BC's Property Disclosure Statement isn't legally mandatory, but a licensee aware of a material latent
            defect has an independent duty under the Real Estate Services Rules (s.59) to disclose it in writing.
          </p>
        }
      />
      <div className="divide-y divide-neutral-100">
        <DisclosureRow
          status={fireRow.status}
          label={`Wildfire history${fire.available ? `: ${fire.tier}` : ''}`}
          detail={fireRow.detail}
        />
        <DisclosureRow
          status={floodRow.status}
          label={`Flood${flood.available ? ': in mapped floodplain' : ''}`}
          detail={floodRow.detail}
        />
      </div>
    </div>
  );
}

// Comps deliberately show as an explicit placeholder, not fabricated
// numbers — MLS®-sourced comps are a real, licensed paid connector in the
// design brief's data model that this build doesn't implement, and a wrong
// guess here is worse than an honest "not built." Same NaPill + info-icon
// pattern as NotAvailableBadge, just without a WalkabilityResult/etc. to
// key off of — this one's unavailable by design, not by a failed query.
function ComparableSalesCard() {
  return (
    <div className="rounded-md border border-dashed border-neutral-300 bg-neutral-50 px-3 py-2.5">
      <PanelHeading
        title="Comparable Sales"
        info={
          <p className="text-neutral-600">
            Requires a licensed MLS®-sourced comps feed — a real paid connector in this project's data model, not
            implemented in this build.
          </p>
        }
      />
      <NaPill text="Not Available" />
    </div>
  );
}

// How precisely the map pin was placed, in plain language — the raw
// geocoder source string ("Photon (fallback — NRCan Geolocator had no
// confident match…)") is accurate but reads like an error to a non-engineer.
// NRCan's street-level matches (category "Street", an interpolated centroid)
// genuinely are only approximate — the pin sits on the street, not the lot —
// which is worth saying, since every hazard lookup is run at that point.
function locationPrecisionNote(geocode: PropertyRiskProfile['geocode']): string | null {
  if (!geocode.source.startsWith('NRCan')) {
    return geocode.category === 'House'
      ? 'Pin placed at the house (address matched via Photon / OpenStreetMap).'
      : 'Address matched via Photon / OpenStreetMap — pin may be approximate.';
  }
  if (geocode.category === 'Street') {
    return 'Approximate pin — matched to the street, not the exact lot (NRCan Geolocator).';
  }
  return null;
}

// "833 W PENDER STREET, Vancouver, BC V6C 1K7" -> "833 W Pender Street" —
// the source data's street segment is upper-case; this is a display-only
// cosmetic fix (word-casing), never a reinterpretation of what the address
// says. Trailing city/province/postal is dropped since every permit in the
// list is already known to be near this property.
function titleCaseStreet(address: string): string {
  const street = address.split(',')[0] ?? address;
  return street
    .toLowerCase()
    .split(' ')
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

function formatPermitDate(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-CA', { year: 'numeric', month: 'short' });
}

// Agent-facing list of recently ISSUED building permits near the property —
// see NearbyPermitsResult in lib/api.ts for why this is "issued," not
// "pending/rezoning applications" (the framing this feature was requested
// under; no such dataset exists yet for any BC municipality checked).
// Capped server-side to the PERMIT_CAP highest-value matches — `totalCount`
// (the real, uncapped count) is always shown alongside so "12 shown" never
// silently passes as "12 total."
function NearbyPermitsSection({
  nearbyPermits,
  selectedPermit,
  onSelectPermit,
}: {
  nearbyPermits: NearbyPermitsResult;
  selectedPermit: NearbyPermit | null;
  onSelectPermit: (permit: NearbyPermit) => void;
}) {
  if (!nearbyPermits.available) {
    return (
      <div className="mt-1 border-t border-neutral-100 pt-2">
        <div className="flex items-center gap-2 py-1">
          <NaPill text="No Permit Data Available" />
          <span className="text-[11px] text-neutral-400">{nearbyPermits.reason}</span>
        </div>
      </div>
    );
  }

  const shown = nearbyPermits.permits.slice(0, 5);
  const remaining = nearbyPermits.totalCount - shown.length;

  return (
    <div className="mt-1 border-t border-neutral-100 pt-2">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-neutral-500">Recent building permits</span>
        <span className="text-[11px] text-neutral-400">
          {nearbyPermits.totalCount} within {nearbyPermits.radiusM}m, last {nearbyPermits.windowYears}yr
        </span>
      </div>
      {shown.length === 0 ? (
        <p className="py-1 text-[11px] leading-snug text-neutral-400">
          No permits issued within {nearbyPermits.radiusM}m in the last {nearbyPermits.windowYears} years.
        </p>
      ) : (
        <ul className="space-y-1">
          {shown.map((p) => {
            const isSelected = selectedPermit?.permitNumber === p.permitNumber;
            return (
              <li key={p.permitNumber}>
                <button
                  type="button"
                  onClick={() => onSelectPermit(p)}
                  title={p.description}
                  className={`flex w-full items-start justify-between gap-2 rounded px-1 py-0.5 text-left transition-colors ${
                    isSelected ? 'bg-emerald-50' : 'hover:bg-neutral-50'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-neutral-800">
                      {p.typeOfWork} — {titleCaseStreet(p.address)}
                    </p>
                    <p className="text-[10px] text-neutral-400">{formatPermitDate(p.issueDate)}</p>
                  </div>
                  <span className="flex-none text-right text-neutral-600">{formatCurrency(p.projectValue)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {remaining > 0 && (
        <p className="mt-1.5 text-[10px] text-neutral-400">+ {remaining} more issued nearby, not shown</p>
      )}
    </div>
  );
}

function ZoningDevelopmentCard({
  zoning,
  walkability,
  walkabilityLoading,
  nearbyPermits,
  selectedPermit,
  onSelectPermit,
}: {
  zoning: ZoningResult;
  walkability: WalkabilityResult | null;
  walkabilityLoading: boolean;
  nearbyPermits: NearbyPermitsResult;
  selectedPermit: NearbyPermit | null;
  onSelectPermit: (permit: NearbyPermit) => void;
}) {
  return (
    <div className="rounded-md border border-neutral-200 bg-white px-3 py-2.5 text-xs">
      <PanelHeading
        title="Zoning & Development"
        info={
          zoning.available ? (
            <div className="space-y-1.5">
              <p className="text-neutral-600">
                BC's 2024 Bill 44 (SSMUH) may allow small-scale multi-unit housing on many single-family-zoned lots —
                eligibility depends on lot size and other factors this connector doesn't check. Confirm with{' '}
                {zoning.municipality} directly.
              </p>
              <p className="text-neutral-600">
                "Recent building permits" below are permits already{' '}
                <strong className="text-neutral-900">issued</strong> by the city, not pending or in-progress
                applications — no BC municipality publishes pending applications as open data yet. Click a permit to
                plot it on the map.
              </p>
            </div>
          ) : undefined
        }
      />
      {zoning.available ? (
        <div className="divide-y divide-neutral-100">
          <div className="flex items-center justify-between gap-2 py-1.5">
            <span className="text-neutral-400">Current zoning</span>
            <span className="text-right text-neutral-800">
              {zoning.zoneCode}
              {zoning.zoneDescription && ` — ${zoning.zoneDescription}`}
            </span>
          </div>
          <WalkabilityRow walkability={walkability} loading={walkabilityLoading} />
        </div>
      ) : (
        <div className="flex items-center gap-2 py-1">
          <NaPill text="No Zoning Data Available" />
          <span className="text-[11px] text-neutral-400">{zoning.reason}</span>
        </div>
      )}
      <NearbyPermitsSection
        nearbyPermits={nearbyPermits}
        selectedPermit={selectedPermit}
        onSelectPermit={onSelectPermit}
      />
    </div>
  );
}

// A DisclosureRow-style dot + label + value line, plus a wrapped detail
// line underneath — Underwriter's Hazard Detail card wants the full
// underlying number for every hazard, not just the collapsed tier the
// other roles' badges lead with.
function HazardRow({ dotColor, label, value, detail }: { dotColor: string; label: string; value: string; detail: string }) {
  return (
    <div className="py-1.5">
      <div className="flex items-center gap-2">
        <span className={`h-1.5 w-1.5 flex-none rounded-full ${dotColor}`} />
        <span className="flex-1 text-neutral-400">{label}</span>
        <span className="text-right text-neutral-800">{value}</span>
      </div>
      <p className="mt-0.5 pl-3.5 text-[11px] leading-snug text-neutral-400">{detail}</p>
    </div>
  );
}

// Underwriter-only: the same four hazard connectors every role sees, but
// with the real underlying number for each instead of a collapsed tier —
// "full hazard detail" per the role picker's own description. When a
// connector is unavailable, the detail line shows its actual `reason`
// rather than a bare dash, same "always say why" posture as NotAvailableBadge.
function HazardDetailCard({ profile }: { profile: PropertyRiskProfile }) {
  const { flood, fireHistory, seismic, crime } = profile;

  return (
    <div className="rounded-md border border-neutral-200 bg-white px-3 py-2.5 text-xs">
      <PanelHeading title="Hazard Detail" />
      <div className="divide-y divide-neutral-100">
        <HazardRow
          dotColor={flood.available ? 'bg-amber-500' : 'bg-neutral-300'}
          label="Flood"
          value={flood.available ? 'In mapped floodplain' : 'No study on file'}
          detail={
            flood.available
              ? flood.features[0]?.floodplainName?.trim() || flood.features[0]?.featureName || 'unnamed study area'
              : flood.reason
          }
        />
        <HazardRow
          dotColor={fireHistory.available ? HAZARD_TIER_DOT[fireHistory.tier] : 'bg-neutral-300'}
          label="Wildfire history"
          value={fireHistory.available ? fireHistory.tier : 'N/A'}
          detail={
            fireHistory.available
              ? `${fireHistory.annualizedHaPerYear.toLocaleString()} ha/yr · ${fireHistory.fireCount} fire${fireHistory.fireCount === 1 ? '' : 's'}, ${fireHistory.totalHectares.toLocaleString()} ha total · within ${fireHistory.radiusKm}km since ${fireHistory.recordStartYear}`
              : fireHistory.reason
          }
        />
        <HazardRow
          dotColor={seismic.available ? HAZARD_TIER_DOT[seismic.tier] : 'bg-neutral-300'}
          label="Seismic hazard"
          value={seismic.available ? seismic.tier : 'N/A'}
          detail={
            seismic.available
              ? `${seismic.pga.toFixed(3)}g PGA at Site Class ${seismic.siteClass} · ${seismic.probabilityLabel}`
              : seismic.reason
          }
        />
        <HazardRow
          dotColor={crime.available ? crimeSeverityDot(crime.severityIndex) : 'bg-neutral-300'}
          label="Crime"
          value={crime.available ? crime.severityIndex.toLocaleString() : 'N/A'}
          detail={
            crime.available
              ? `${crime.ratePer100k.toLocaleString()} incidents/100k · ${crime.geographyName}, ${crime.year}${crime.isProvincialFallback ? ' (provincial fallback)' : ''}`
              : crime.reason
          }
        />
      </div>
    </div>
  );
}

function formatCurrency(value: number): string {
  return `$${value.toLocaleString()}`;
}

// Underwriter-only. "Structural" is mostly an honest gap, disclosed via the
// info icon rather than glossed over: year built (Vancouver's assessed-
// value connector only) is the one real structural attribute any connector
// in this app has — no construction type, square footage, or roof age
// exists anywhere in this build's data. Zoning sits here too, not just in
// the Agent view — occupancy/permitted-use class is real underwriting input.
function AssessmentStructuralCard({
  assessedValue,
  zoning,
}: {
  assessedValue: AssessedValueResult;
  zoning: ZoningResult;
}) {
  return (
    <div className="rounded-md border border-neutral-200 bg-white px-3 py-2.5 text-xs">
      <PanelHeading
        title="Assessment & Structural"
        info={
          <p className="text-neutral-600">
            No construction type, square footage, roof age, or other structural attributes are available from any
            connector in this build — only what BC Assessment's own municipal data and zoning classification
            provide. An invented structural attribute would be worse than this honest gap.
          </p>
        }
      />
      <div className="divide-y divide-neutral-100">
        <div className="flex items-center justify-between gap-2 py-1.5">
          <span className="text-neutral-400">Assessed value</span>
          <span className="text-right text-neutral-800">
            {assessedValue.available ? formatCurrency(assessedValue.totalValue) : 'N/A'}
          </span>
        </div>
        {assessedValue.available ? (
          <>
            <div className="flex items-center justify-between gap-2 py-1.5">
              <span className="text-neutral-400">Land / Improvements</span>
              <span className="text-right font-mono text-neutral-800">
                {formatCurrency(assessedValue.landValue)} / {formatCurrency(assessedValue.improvementValue)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 py-1.5">
              <span className="text-neutral-400">Assessment year</span>
              <span className="text-right text-neutral-800">{assessedValue.assessmentYear}</span>
            </div>
            <div className="flex items-center justify-between gap-2 py-1.5">
              <span className="text-neutral-400">Year built</span>
              <span className="text-right text-neutral-800">{assessedValue.yearBuilt ?? 'N/A'}</span>
            </div>
          </>
        ) : (
          <p className="py-1.5 text-[11px] leading-snug text-neutral-400">{assessedValue.reason}</p>
        )}
        <div className="flex items-center justify-between gap-2 py-1.5">
          <span className="text-neutral-400">Zoning</span>
          <span className="text-right text-neutral-800">
            {zoning.available
              ? `${zoning.zoneCode}${zoning.zoneDescription ? ` — ${zoning.zoneDescription}` : ''}`
              : 'N/A'}
          </span>
        </div>
      </div>
    </div>
  );
}

// Same three "nearest ___" buttons as before, just stacked vertically for
// the sidebar column instead of side-by-side — a narrow column reads better
// as a list than as flex-wrapped buttons fighting for width.
function EmergencyResponseCard({
  activeResponder,
  responderLoading,
  onFindResponder,
}: {
  activeResponder: { type: FirstResponderType; result: FirstResponderResult } | null;
  responderLoading: FirstResponderType | null;
  onFindResponder: (type: FirstResponderType) => void;
}) {
  return (
    <div className="rounded-md border border-neutral-200 bg-white px-3 py-2.5">
      <p className="mb-2 text-xs font-medium text-neutral-500">Emergency Response Distance</p>
      <div className="flex flex-col gap-2.5">
        {FIRST_RESPONDER_TYPES.map((type) => (
          <FirstResponderButton
            key={type}
            type={type}
            loading={responderLoading === type}
            result={activeResponder?.type === type ? activeResponder.result : undefined}
            onClick={() => onFindResponder(type)}
          />
        ))}
      </div>
    </div>
  );
}

// Homeowner-only: the badge row's Fire History tier already says "Elevated"
// or "High" in plain sight, so this only adds the one piece of context a
// badge can't — what an elevated tier might mean for insurance shopping.
function FireSmartTip({ fireHistory }: { fireHistory: FireHistoryResult }) {
  if (!fireHistory.available || (fireHistory.tier !== 'Elevated' && fireHistory.tier !== 'High')) return null;
  return (
    <div className="mt-3 rounded-md bg-teal-50 px-3 py-2 text-[12px] leading-snug text-teal-900">
      <strong>What this could mean for insurance:</strong> homes in wildfire-prone areas that follow FireSmart
      Canada's Home Ignition Zone guidance — clearing flammable brush close to the structure — often qualify for
      meaningfully better rates. This property's vegetation clearance isn't verified in public records; worth
      checking before you shop for coverage.
    </div>
  );
}

// Homeowner-only, sitting beside the Emergency Response Distance box at the
// same height — per explicit request, the schools toggle moves out of the
// map's own floating button stack (where it still lives for Agent/
// Underwriter) into its own explicit box here, since a homeowner looking up
// "what schools are nearby" is looking up a property attribute, not
// stumbling across a map layer. Floodplains and crime overlay deliberately
// stay as floating map buttons for every role, unchanged — only schools
// moved, per the request. `showSchools`/`onToggleSchools` drive RiskMap's
// externally-controlled mode (see RiskMapProps.showSchools).
//
// Childcare joins schools here, per a later request — same 3km radius, same
// "click a dot for more info" interaction, but a genuinely different data
// shape underneath: schools are free bundled data, already resolved by the
// time this card renders, while childcare is a real, separate network call
// (BC's live "Child Care Map Data" WFS service, confirmed live at 2-3
// seconds per query — see ChildcareResult in lib/api.ts) that only runs the
// first time this button is actually clicked, via App.tsx's
// handleToggleChildcare. `childcare === null` means "not fetched yet," not
// "fetched and empty" — those are different states, rendered differently
// below.
//
// Liquor stores joins the two above, per a third request — back to schools'
// bundled shape, not childcare's, even though "same as we did for Childcare"
// was the ask: the published BC Liquor Store Locations dataset ships with NO
// coordinates at all and has no companion live geospatial layer either
// (checked live), so the 201 addresses were geocoded once, offline (see
// backend/scripts/geocodeLiquorStores.ts), and bundled as
// backend/data/bc-liquor-stores.csv — once geocoded there's nothing slow
// left to call per request, so this behaves exactly like schools
// (`liquorStores` always resolved, `showLiquorStores` just a visibility
// toggle), not like childcare.
function NearbyAmenitiesCard({
  schools,
  showSchools,
  onToggleSchools,
  childcare,
  childcareLoading,
  showChildcare,
  onToggleChildcare,
  liquorStores,
  showLiquorStores,
  onToggleLiquorStores,
}: {
  schools: SchoolsResult;
  showSchools: boolean;
  onToggleSchools: () => void;
  childcare: ChildcareResult | null;
  childcareLoading: boolean;
  showChildcare: boolean;
  onToggleChildcare: () => void;
  liquorStores: LiquorStoresResult;
  showLiquorStores: boolean;
  onToggleLiquorStores: () => void;
}) {
  return (
    <div className="rounded-md border border-neutral-200 bg-white px-3 py-2">
      <p className="mb-2 text-xs font-medium text-neutral-500">Nearby Amenities</p>
      <div className="flex flex-col items-start gap-2">
        {schools.available ? (
          schools.schools.length > 0 ? (
            <InfoTooltip
              side="right"
              trigger={
                <button
                  type="button"
                  onClick={onToggleSchools}
                  className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium shadow-sm ${
                    showSchools
                      ? 'text-white shadow-sm'
                      : 'border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50'
                  }`}
                  style={showSchools ? { borderColor: SCHOOLS_COLOR, backgroundColor: SCHOOLS_COLOR } : undefined}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: showSchools ? '#fff' : SCHOOLS_COLOR }}
                  />
                  {showSchools ? 'Hide' : 'Show'} nearby schools
                </button>
              }
            >
              <p className="text-neutral-600">
                {schools.schools.length} public and independent school{schools.schools.length === 1 ? '' : 's'}{' '}
                within {schools.radiusKm}km (straight-line), from Statistics Canada's Open Database of Educational
                Facilities. Click a dot on the map for its name, type, and distance — not attendance-zone boundaries,
                and not a ranking (BC has no open province-wide catchment data, and the one well-known BC school
                ranking is copyrighted).
              </p>
            </InfoTooltip>
          ) : (
            <p className="text-[11px] text-neutral-400">No public or independent schools found within {schools.radiusKm}km.</p>
          )
        ) : (
          <p className="text-[11px] text-neutral-400">{schools.reason}</p>
        )}

        {childcareLoading ? (
          <button
            type="button"
            disabled
            className="flex items-center gap-1.5 self-start rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-xs font-medium text-neutral-700 shadow-sm disabled:cursor-wait disabled:opacity-60"
          >
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: CHILDCARE_COLOR }} />
            Loading…
          </button>
        ) : childcare === null ? (
          <button
            type="button"
            onClick={onToggleChildcare}
            className="flex items-center gap-1.5 self-start rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-xs font-medium text-neutral-700 shadow-sm hover:bg-neutral-50"
          >
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: CHILDCARE_COLOR }} />
            Show Nearby Childcare
          </button>
        ) : childcare.available ? (
          childcare.centres.length > 0 ? (
            <InfoTooltip
              side="right"
              trigger={
                <button
                  type="button"
                  onClick={onToggleChildcare}
                  className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium shadow-sm ${
                    showChildcare
                      ? 'text-white shadow-sm'
                      : 'border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50'
                  }`}
                  style={showChildcare ? { borderColor: CHILDCARE_COLOR, backgroundColor: CHILDCARE_COLOR } : undefined}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: showChildcare ? '#fff' : CHILDCARE_COLOR }}
                  />
                  {showChildcare ? 'Hide' : 'Show'} Nearby Childcare
                </button>
              }
            >
              <p className="text-neutral-600">
                {childcare.centres.length} licensed child care centre{childcare.centres.length === 1 ? '' : 's'}{' '}
                within {childcare.radiusKm}km (straight-line), from BC's Child Care Map Data — ministry-funded
                licensed facilities only, updated daily. Click a dot on the map for its name, service type, vacancy
                status, and contact info.
              </p>
            </InfoTooltip>
          ) : (
            <p className="text-[11px] text-neutral-400">No licensed child care found within {childcare.radiusKm}km.</p>
          )
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleChildcare}
              className="flex items-center gap-1.5 self-start rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-xs font-medium text-neutral-700 shadow-sm hover:bg-neutral-50"
            >
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: CHILDCARE_COLOR }} />
              Show Nearby Childcare
            </button>
            <span className="text-[11px] text-neutral-400">{childcare.reason}</span>
          </div>
        )}

        {liquorStores.available ? (
          liquorStores.stores.length > 0 ? (
            <InfoTooltip
              side="right"
              trigger={
                <button
                  type="button"
                  onClick={onToggleLiquorStores}
                  className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium shadow-sm ${
                    showLiquorStores
                      ? 'text-white shadow-sm'
                      : 'border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50'
                  }`}
                  style={
                    showLiquorStores
                      ? { borderColor: LIQUOR_STORE_COLOR, backgroundColor: LIQUOR_STORE_COLOR }
                      : undefined
                  }
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: showLiquorStores ? '#fff' : LIQUOR_STORE_COLOR }}
                  />
                  {showLiquorStores ? 'Hide' : 'Show'} Nearby Liquor Stores
                </button>
              }
            >
              <p className="text-neutral-600">
                {liquorStores.stores.length} BC Liquor Store{liquorStores.stores.length === 1 ? '' : 's'} within{' '}
                {liquorStores.radiusKm}km (straight-line), from BC's own store list. Click a dot on the map for its
                name, address, and phone number.
              </p>
            </InfoTooltip>
          ) : (
            <p className="text-[11px] text-neutral-400">No BC Liquor Stores found within {liquorStores.radiusKm}km.</p>
          )
        ) : (
          <p className="text-[11px] text-neutral-400">{liquorStores.reason}</p>
        )}
      </div>
    </div>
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
    <div className="flex w-full flex-col gap-1">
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
  const [role, setRole] = useState<Role | null>(null);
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
  // Fetched separately from the main profile, not awaited before it renders
  // — see fetchWalkability in lib/api.ts for why (Overpass can take
  // 15-30+ seconds on a bad day, and shouldn't gate every other connector).
  const [walkability, setWalkability] = useState<WalkabilityResult | null>(null);
  const [walkabilityLoading, setWalkabilityLoading] = useState(false);
  // The permit most recently clicked in the sidebar list, if any — same
  // "only one at a time" pattern and same per-search reset as activeResponder.
  const [selectedPermit, setSelectedPermit] = useState<NearbyPermit | null>(null);
  // Homeowner-only "Nearby Amenities" box's schools toggle — lifted up here
  // (instead of living inside RiskMap, like floodplains/crime overlay still
  // do) so the button can render in its own box beside Emergency Response
  // Distance rather than floating over the map. Not reset per search, same
  // as RiskMap's own showSchoolsRef used to carry it forward — a toggle
  // choice staying on across searches, not snapping back to hidden.
  const [showSchools, setShowSchools] = useState(false);
  // Liquor stores is bundled data like schools (see LiquorStoresResult in
  // lib/api.ts), not a lazy fetch like childcare — `profile.liquorStores` is
  // always already resolved by the time this toggle exists, so same as
  // showSchools, this is a pure visibility toggle, not reset per search.
  const [showLiquorStores, setShowLiquorStores] = useState(false);
  // Childcare's own version of the same idea, but NOT carried forward across
  // searches like showSchools is — unlike schools, childcare data isn't
  // free/bundled, so `childcare` can hold real data fetched for a PREVIOUS
  // address. Leaving showChildcare on across a new search would show that
  // stale address's centres, or a stale error, against the new property. See
  // handleSearch's reset below and handleToggleChildcare's lazy-fetch logic.
  const [childcare, setChildcare] = useState<ChildcareResult | null>(null);
  const [childcareLoading, setChildcareLoading] = useState(false);
  const [showChildcare, setShowChildcare] = useState(false);

  async function handleSearch(address: string) {
    setLoading(true);
    setError(null);
    setActiveResponder(null);
    setSelectedPermit(null);
    setWalkability(null);
    setChildcare(null);
    setShowChildcare(false);
    try {
      const result = await fetchPropertyRiskProfile(address);
      setProfile(result);
      setLoading(false);
      setWalkabilityLoading(true);
      try {
        const walkabilityResult = await fetchWalkability(result.geocode.lat, result.geocode.lng);
        setWalkability(walkabilityResult);
      } catch (err) {
        setWalkability({
          available: false,
          reason: err instanceof Error ? err.message : 'Request failed',
          source: '',
        });
      } finally {
        setWalkabilityLoading(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setProfile(null);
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

  // Toggling off, or toggling back on after a successful fetch, is free —
  // just flips showChildcare. The live WFS query (confirmed at 2-3 seconds)
  // only runs the first time this is clicked for the current address, or
  // again after a failed fetch (childcare?.available is false, so this
  // falls through to refetch rather than "toggling on" an error) — same
  // "loaded once, then just toggle visibility" shape as RiskMap's own
  // crime-overlay toggle.
  async function handleToggleChildcare() {
    if (!profile) return;
    if (showChildcare) {
      setShowChildcare(false);
      return;
    }
    if (childcare?.available) {
      setShowChildcare(true);
      return;
    }
    setChildcareLoading(true);
    try {
      const result = await fetchNearbyChildcare(profile.geocode.lat, profile.geocode.lng);
      setChildcare(result);
      if (result.available) setShowChildcare(true);
    } catch (err) {
      setChildcare({
        available: false,
        reason: err instanceof Error ? err.message : 'Request failed',
        source: '',
      });
    } finally {
      setChildcareLoading(false);
    }
  }

  if (!role) {
    return <RolePicker onSelect={setRole} />;
  }

  return (
    <div className="mx-auto flex h-screen max-w-6xl flex-col gap-4 p-6">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-neutral-900">GroundView</h1>
          <p className="text-sm text-neutral-500">
            Real BC property-risk data — flood, fire history, crime, zoning, and emergency-response distance.
          </p>
        </div>
        <div className="flex flex-none items-center gap-2 pt-1">
          <span
            className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${
              role === 'agent'
                ? 'border border-neutral-300 text-neutral-600'
                : role === 'homeowner'
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-indigo-100 text-indigo-800'
            }`}
          >
            {role === 'agent' ? 'Agent View' : role === 'homeowner' ? 'Homeowner View' : 'Underwriter View'}
          </span>
          <button
            type="button"
            onClick={() => {
              setRole(null);
              setProfile(null);
              setActiveResponder(null);
              setSelectedPermit(null);
            }}
            className="whitespace-nowrap text-xs text-neutral-400 underline hover:text-neutral-600"
          >
            Change role
          </button>
        </div>
      </header>

      <AddressSearch onSearch={handleSearch} loading={loading} />

      {error && (
        <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>
      )}

      {profile && (
        <div className="flex-none rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm">
          <div className="font-medium text-neutral-900">{profile.geocode.matchedName}</div>
          {locationPrecisionNote(profile.geocode) && (
            <p className="mt-0.5 text-[11px] text-neutral-400">{locationPrecisionNote(profile.geocode)}</p>
          )}

          <div className="mt-2 flex flex-wrap gap-2">
            <FloodBadge flood={profile.flood} />
            <FireHistoryBadge fireHistory={profile.fireHistory} />
            <SeismicBadge seismic={profile.seismic} />
            <CrimeBadge crime={profile.crime} />
            {role === 'homeowner' ? (
              <WalkabilityBadge walkability={walkability} loading={walkabilityLoading} />
            ) : (
              <ZoningBadge zoning={profile.zoning} />
            )}
          </div>

          {role === 'homeowner' && <FireSmartTip fireHistory={profile.fireHistory} />}
        </div>
      )}

      {profile &&
        (role === 'homeowner' ? (
          <>
            <div className="flex-none grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-md border border-neutral-200 bg-white px-3 py-2">
                <p className="mb-2 text-xs font-medium text-neutral-500">Emergency Response Distance</p>
                <div className="flex flex-col items-start gap-2">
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
              <NearbyAmenitiesCard
                schools={profile.schools}
                showSchools={showSchools}
                onToggleSchools={() => setShowSchools((prev) => !prev)}
                childcare={childcare}
                childcareLoading={childcareLoading}
                showChildcare={showChildcare}
                onToggleChildcare={handleToggleChildcare}
                liquorStores={profile.liquorStores}
                showLiquorStores={showLiquorStores}
                onToggleLiquorStores={() => setShowLiquorStores((prev) => !prev)}
              />
            </div>

            <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-neutral-200">
              <RiskMap
                profile={profile}
                responder={activeResponder}
                showSchools={showSchools}
                childcare={childcare}
                showChildcare={showChildcare}
                showLiquorStores={showLiquorStores}
              />
            </div>
          </>
        ) : (
          // The map is the primary surface for both these views — everything
          // else is reference detail that lives beside it in a scrollable
          // sidebar, not stacked above it pushing it down to a sliver. See
          // PanelHeading for how each card keeps its explanatory prose out
          // of the way too. Agent and Underwriter share this shell and only
          // the sidebar's cards differ.
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="min-h-0 overflow-hidden rounded-lg border border-neutral-200 lg:col-span-2">
              <RiskMap profile={profile} responder={activeResponder} selectedPermit={selectedPermit} />
            </div>
            <div className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-0.5 lg:col-span-1">
              <EmergencyResponseCard
                activeResponder={activeResponder}
                responderLoading={responderLoading}
                onFindResponder={handleFindResponder}
              />
              {role === 'agent' ? (
                <>
                  <DisclosureWatchCard profile={profile} />
                  <ZoningDevelopmentCard
                    zoning={profile.zoning}
                    walkability={walkability}
                    walkabilityLoading={walkabilityLoading}
                    nearbyPermits={profile.nearbyPermits}
                    selectedPermit={selectedPermit}
                    onSelectPermit={setSelectedPermit}
                  />
                  <ComparableSalesCard />
                </>
              ) : (
                <>
                  <HazardDetailCard profile={profile} />
                  <AssessmentStructuralCard assessedValue={profile.assessedValue} zoning={profile.zoning} />
                </>
              )}
            </div>
          </div>
        ))}
    </div>
  );
}
