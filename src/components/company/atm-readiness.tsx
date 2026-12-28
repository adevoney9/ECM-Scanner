import { daysSince, fmtCompact, fmtDate, fmtMoneyCompact, fmtNumber } from "@/lib/format";
import type { AssetSummary, EdgarCompany } from "@/lib/types";
import { Metric } from "@/components/ui/metric";

const BABY_SHELF_THRESHOLD = 75_000_000;
const SHELF_LIFE_DAYS = 3 * 365; // Rule 415(a)(5): shelf registrations last three years

/**
 * Key ATM-suitability numbers, combining live market data (Yahoo) with reported financials (EDGAR XBRL).
 */
export function AtmReadiness({ summary, edgar }: { summary?: AssetSummary; edgar?: EdgarCompany }) {
  const m = edgar?.metrics;

  // Public float: live float shares × price is more current than the 10-K cover-page figure.
  const liveFloat =
    summary?.floatShares != null && summary.price != null ? summary.floatShares * summary.price : null;
  const publicFloat = liveFloat ?? m?.publicFloat?.value ?? null;
  const floatSource = liveFloat != null ? "Float shares × price" : m?.publicFloat ? `10-K cover, ${fmtDate(m.publicFloat.asOf)}` : undefined;
  const babyShelf = publicFloat != null && publicFloat < BABY_SHELF_THRESHOLD;

  const cash = m?.cash?.value ?? summary?.totalCash ?? null;
  const cashHint = m?.cash ? `${m.cashBreakdown ? `${m.cashBreakdown}, ` : ""}as of ${fmtDate(m.cash.asOf)}` : summary?.totalCash != null ? "Yahoo Finance" : undefined;

  const burn = m?.monthlyOperatingBurn ?? null;
  const runway = m?.runwayMonths ?? null;

  const avgVolume = summary?.avgVolume ?? null;
  const avgDollarVolume = avgVolume != null && summary?.price != null ? avgVolume * summary.price : null;

  const shelf = edgar?.signals.lastShelf ?? null;
  const shelfAge = shelf ? daysSince(shelf.filingDate) : null;

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
      <Metric label="Market cap" value={fmtMoneyCompact(summary?.marketCap)} hint={summary?.exchange ?? undefined} />
      <Metric label="Public float (est.)" value={fmtMoneyCompact(publicFloat)} hint={floatSource} />
      <Metric
        label="S-3 baby shelf"
        value={publicFloat == null ? "—" : babyShelf ? "Limited" : "Unlimited"}
        tone={publicFloat == null ? undefined : babyShelf ? "warn" : "up"}
        hint={
          publicFloat == null
            ? "Needs float data"
            : babyShelf
              ? `≈ ${fmtMoneyCompact(publicFloat / 3)} / 12 mo cap`
              : "Float ≥ $75M"
        }
      />
      <Metric
        label="Avg daily volume"
        value={avgVolume == null ? "—" : fmtCompact(avgVolume)}
        hint={avgVolume == null ? undefined : "Shares per day, 3-month avg"}
      />
      <Metric
        label="Avg daily $ traded"
        value={fmtMoneyCompact(avgDollarVolume)}
        hint={avgDollarVolume == null ? undefined : "Avg volume × current price"}
      />
      <Metric label="Cash & investments" value={fmtMoneyCompact(cash)} hint={cashHint} />
      <Metric
        label="Monthly op. burn"
        value={burn === 0 ? "Positive" : fmtMoneyCompact(burn)}
        tone={burn === 0 ? "up" : undefined}
        hint={m?.burnPeriod ? `Avg over period to ${fmtDate(m.burnPeriod.end)}` : undefined}
      />
      <Metric
        label="Runway"
        value={runway == null ? (burn === 0 ? "n/a" : "—") : `${fmtNumber(runway, 1)} mo`}
        tone={runway == null ? undefined : runway < 6 ? "down" : runway < 12 ? "warn" : "up"}
        hint={runway != null ? "Cash ÷ monthly burn" : undefined}
      />
      <Metric
        label="Last S-3 shelf"
        value={shelf ? fmtDate(shelf.filingDate) : "None"}
        tone={shelf ? (shelfAge! > SHELF_LIFE_DAYS ? "down" : undefined) : "warn"}
        hint={shelf ? (shelfAge! > SHELF_LIFE_DAYS ? "Older than 3 years" : shelf.form) : "No S-3 in recent filings"}
      />
      <Metric
        label="424B filings (12 mo)"
        value={edgar ? edgar.signals.prospectusSupplements12m : "—"}
        hint={
          edgar?.signals.lastProspectusSupplement
            ? `Last ${fmtDate(edgar.signals.lastProspectusSupplement.filingDate)}`
            : undefined
        }
      />
    </div>
  );
}
