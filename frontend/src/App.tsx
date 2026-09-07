import { useState } from 'react';
import { AddressSearch } from './components/AddressSearch';
import { InfoTooltip } from './components/InfoTooltip';
import { RiskMap } from './components/RiskMap';
import {
  fetchNearestFirstResponder,
  fetchPropertyRiskProfile,
  fetchWalkability,
  FIRST_RESPONDER_COLORS,
  type CrimeResult,
  type FireHistoryResult,
  type FireRiskTier,
  type FirstResponderResult,
  type FirstResponderType,
  type FloodResult,
  type PropertyRiskProfile,
  type WalkabilityResult,
  type ZoningResult,
} from './lib/api';

// v1 per the design brief: agent and homeowner are the two lowest-
// complexity roles, built first. Underwriter and municipal planner are real
// designed roles too, deliberately deferred — see the brief's "Deferred to
// a later phase" section — so they render as disabled cards below, not
// omitted entirely.
type Role = 'agent' | 'homeowner';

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
          disabled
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

// Shared between the Agent view's Zoning & Development panel and (via a
// dedicated insight card) the Homeowner view — same underlying
// WalkabilityResult, matching the design brief's placement of "Walkability
// Index" as one more kv line under zoning for the agent, and its own tile
// for the homeowner.
function WalkabilityRow({ walkability, loading }: { walkability: WalkabilityResult | null; loading: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-neutral-100 py-1.5">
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

// Agent-specific layout: a disclosure-relevant reading of the same
// flood/fire data every role sees, plus zoning. Comps deliberately show as
// an explicit placeholder, not fabricated numbers — MLS®-sourced comps are
// a real, licensed paid connector in the design brief's data model that
// this build doesn't implement, and a wrong guess here is worse than an
// honest "not built."
function AgentPanel({
  profile,
  walkability,
  walkabilityLoading,
}: {
  profile: PropertyRiskProfile;
  walkability: WalkabilityResult | null;
  walkabilityLoading: boolean;
}) {
  const fire = profile.fireHistory;
  const flood = profile.flood;
  const zoning = profile.zoning;

  const fireRow: { status: 'flag' | 'clear' | 'unknown'; detail: string } = !fire.available
    ? { status: 'unknown', detail: 'no data' }
    : fire.tier === 'Elevated' || fire.tier === 'High'
      ? { status: 'flag', detail: 'flag in writing (s.59)' }
      : { status: 'clear', detail: 'no elevated concern' };

  const floodRow: { status: 'flag' | 'note' | 'unknown'; detail: string } = !flood.available
    ? { status: 'unknown', detail: 'no study on file' }
    : { status: 'note', detail: 'not mandatory, worth noting' };

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <p className="mb-2 text-xs font-medium text-neutral-500">Disclosure Watch</p>
        <div className="divide-y divide-neutral-100 rounded-md border border-neutral-200 bg-white px-3">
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
        <p className="mt-1.5 text-[11px] leading-snug text-neutral-400">
          BC's Property Disclosure Statement isn't legally mandatory, but a licensee aware of a material latent
          defect has an independent duty under the Real Estate Services Rules (s.59) to disclose it in writing.
        </p>
      </div>

      <div>
        <p className="mb-2 text-xs font-medium text-neutral-500">Zoning &amp; Development</p>
        <div className="rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs">
          {zoning.available ? (
            <>
              <div className="flex items-center justify-between gap-2 border-b border-neutral-100 py-1.5">
                <span className="text-neutral-400">Current zoning</span>
                <span className="text-right text-neutral-800">
                  {zoning.zoneCode}
                  {zoning.zoneDescription && ` — ${zoning.zoneDescription}`}
                </span>
              </div>
              <WalkabilityRow walkability={walkability} loading={walkabilityLoading} />
              <p className="pt-1.5 text-[11px] leading-snug text-neutral-400">
                BC's 2024 Bill 44 (SSMUH) may allow small-scale multi-unit housing on many single-family-zoned lots —
                eligibility depends on lot size and other factors this connector doesn't check. Confirm with{' '}
                {zoning.municipality} directly.
              </p>
            </>
          ) : (
            <div className="flex items-center gap-2 py-1">
              <NaPill text="No Zoning Data Available" />
              <span className="text-[11px] text-neutral-400">{zoning.reason}</span>
            </div>
          )}
        </div>

        <p className="mb-2 mt-3 text-xs font-medium text-neutral-500">Comparable Sales</p>
        <div className="rounded-md border border-dashed border-neutral-300 bg-neutral-50 px-3 py-2 text-[11px] leading-snug text-neutral-400">
          Requires a licensed MLS®-sourced comps feed — a real paid connector in this project's data model, not
          implemented in this build.
        </div>
      </div>
    </div>
  );
}

type InsightTone = 'low' | 'moderate' | 'elevated';

const INSIGHT_TONE_STYLES: Record<InsightTone, { border: string; value: string }> = {
  low: { border: 'border-l-emerald-500', value: 'text-emerald-700' },
  moderate: { border: 'border-l-amber-500', value: 'text-amber-700' },
  elevated: { border: 'border-l-red-500', value: 'text-red-700' },
};

function insightToneFromFireTier(tier: FireRiskTier): InsightTone {
  if (tier === 'Low') return 'low';
  if (tier === 'Moderate') return 'moderate';
  return 'elevated'; // Elevated or High
}

// Same 85/160 outer thresholds as crimeSeverityStyle's badge colouring, but
// collapsed to 3 tones instead of 4 — this card grid uses the same
// low/moderate/elevated vocabulary as the wildfire and flood cards next to
// it, not the badge row's separate yellow/orange split.
function insightToneFromCrimeScore(value: number): InsightTone {
  if (value <= 85) return 'low';
  if (value <= 160) return 'moderate';
  return 'elevated';
}

// Inverted direction from the hazard cards: for walkability, HIGHER is
// better, so a high score maps to the "low concern" (green) tone and a low
// score to "elevated concern" (red) — same 3-colour vocabulary, opposite
// end of the scale carries the good news.
function insightToneFromWalkabilityScore(score: number): InsightTone {
  if (score >= 70) return 'low';
  if (score >= 40) return 'moderate';
  return 'elevated';
}

function InsightCard({ label, value, tone, note }: { label: string; value: string; tone: InsightTone; note: string }) {
  const styles = INSIGHT_TONE_STYLES[tone];
  return (
    <div className={`rounded-md border border-neutral-200 border-l-4 bg-white px-3 py-2.5 ${styles.border}`}>
      <p className="mb-1 font-mono text-[10px] uppercase tracking-wide text-neutral-400">{label}</p>
      <p className={`mb-1 text-lg font-semibold ${styles.value}`}>{value}</p>
      <p className="text-[11px] leading-snug text-neutral-500">{note}</p>
    </div>
  );
}

function UnavailableInsightCard({ label, reason }: { label: string; reason: string }) {
  return (
    <div className="rounded-md border border-dashed border-neutral-300 bg-neutral-50 px-3 py-2.5">
      <p className="mb-1.5 font-mono text-[10px] uppercase tracking-wide text-neutral-400">{label}</p>
      <NaPill text="N/A" />
      <p className="mt-1.5 text-[11px] leading-snug text-neutral-400">{reason}</p>
    </div>
  );
}

// Distinct from UnavailableInsightCard (which means "the query failed or
// there's no coverage") — this means "still waiting," specifically for
// walkability, which fetches separately and can take 15-30+ seconds on a
// slow Overpass day (see fetchWalkability in lib/api.ts).
function LoadingInsightCard({ label }: { label: string }) {
  return (
    <div className="rounded-md border border-neutral-200 bg-white px-3 py-2.5">
      <p className="mb-1.5 font-mono text-[10px] uppercase tracking-wide text-neutral-400">{label}</p>
      <p className="text-[11px] text-neutral-400">Checking…</p>
    </div>
  );
}

// Homeowner-specific layout: bigger, plain-language insight cards instead
// of the agent view's compact badge row — matching the brief's explicit
// homeowner treatment. No zoning here (matches the brief; zoning is an
// agent/investor concern), and no valuation/earthquake cards — those need
// connectors this build doesn't have, and a placeholder number for a home's
// value would be a materially worse kind of guess than an omitted card.
function HomeownerPanel({
  profile,
  walkability,
  walkabilityLoading,
}: {
  profile: PropertyRiskProfile;
  walkability: WalkabilityResult | null;
  walkabilityLoading: boolean;
}) {
  const fire = profile.fireHistory;
  const flood = profile.flood;
  const crime = profile.crime;
  const showFiresmartTip = fire.available && (fire.tier === 'Elevated' || fire.tier === 'High');

  return (
    <div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {fire.available ? (
          <InsightCard
            label="Wildfire"
            value={fire.tier}
            tone={insightToneFromFireTier(fire.tier)}
            note={`${fire.fireCount} recorded fire${fire.fireCount === 1 ? '' : 's'} within ${fire.radiusKm} km since ${fire.recordStartYear}.`}
          />
        ) : (
          <UnavailableInsightCard label="Wildfire" reason={fire.reason} />
        )}

        {flood.available ? (
          <InsightCard
            label="Flood"
            value="In floodplain"
            tone="elevated"
            note="Falls inside a BC-mapped floodplain study area — see the map for the exact boundary."
          />
        ) : (
          <UnavailableInsightCard label="Flood" reason={`${flood.reason} — not the same as confirmed flood-free.`} />
        )}

        {crime.available ? (
          <InsightCard
            label="Crime"
            value={crime.severityIndex.toLocaleString()}
            tone={insightToneFromCrimeScore(crime.severityIndex)}
            note={`${crime.geographyName}, ${crime.year} Crime Severity Index — national baseline (2006) = 100.`}
          />
        ) : (
          <UnavailableInsightCard label="Crime" reason={crime.reason} />
        )}

        {walkabilityLoading || !walkability ? (
          <LoadingInsightCard label="Walkability" />
        ) : walkability.available ? (
          <InsightCard
            label="Walkability"
            value={`${walkability.score} / 100`}
            tone={insightToneFromWalkabilityScore(walkability.score)}
            note={`${walkability.intersectionCount} intersections, ${walkability.amenityCount} nearby amenities within ${walkability.radiusM}m. Our own index, not Walk Score.`}
          />
        ) : (
          <UnavailableInsightCard label="Walkability" reason={walkability.reason} />
        )}
      </div>

      {showFiresmartTip && (
        <div className="mt-3 rounded-md bg-teal-50 px-3 py-2 text-[12px] leading-snug text-teal-900">
          <strong>What this could mean for insurance:</strong> homes in wildfire-prone areas that follow FireSmart
          Canada's Home Ignition Zone guidance — clearing flammable brush close to the structure — often qualify for
          meaningfully better rates. This property's vegetation clearance isn't verified in public records; worth
          checking before you shop for coverage.
        </div>
      )}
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

  async function handleSearch(address: string) {
    setLoading(true);
    setError(null);
    setActiveResponder(null);
    setWalkability(null);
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

  if (!role) {
    return <RolePicker onSelect={setRole} />;
  }

  return (
    <div className="mx-auto flex h-screen max-w-5xl flex-col gap-4 p-6">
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
              role === 'agent' ? 'border border-neutral-300 text-neutral-600' : 'bg-emerald-100 text-emerald-800'
            }`}
          >
            {role === 'agent' ? 'Agent View' : 'Homeowner View'}
          </span>
          <button
            type="button"
            onClick={() => {
              setRole(null);
              setProfile(null);
              setActiveResponder(null);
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
        <div className="rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm">
          <div className="font-medium text-neutral-900">{profile.geocode.matchedName}</div>
          {!profile.geocode.source.startsWith('NRCan') && (
            <p className="mt-0.5 text-[11px] text-neutral-400">
              Located via {profile.geocode.source} — the primary geocoder had no result for this address.
            </p>
          )}

          {role === 'agent' ? (
            <>
              <div className="mt-1 flex flex-wrap gap-2">
                <FloodBadge flood={profile.flood} />
                <FireHistoryBadge fireHistory={profile.fireHistory} />
                <CrimeBadge crime={profile.crime} />
                <ZoningBadge zoning={profile.zoning} />
              </div>
              <div className="mt-3 border-t border-neutral-100 pt-3">
                <AgentPanel profile={profile} walkability={walkability} walkabilityLoading={walkabilityLoading} />
              </div>
            </>
          ) : (
            <div className="mt-2">
              <HomeownerPanel profile={profile} walkability={walkability} walkabilityLoading={walkabilityLoading} />
            </div>
          )}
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
