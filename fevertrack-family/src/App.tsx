import { Activity, Pill, Thermometer, TrendingDown } from 'lucide-react';
import seedJson from '../data/demo_seed_orian.json';
import { summarizeFever } from './domain/feverAnalytics';
import { allDoseWindows, DOSE_STATUS_LABEL_HE } from './domain/medicationEngine';
import { loadDemoSeed, type DemoSeed } from './domain/seed';

// Phase 1 shell: proves the pure domain layer runs in the browser on the demo episode.
// The full dashboard (KPIs, live timers, SVG chart) arrives in Phase 2.
const { child, episode } = loadDemoSeed(seedJson as unknown as DemoSeed);
const NOW = Date.parse('2026-12-19T14:30:00+02:00');

export default function App() {
  const s = summarizeFever(episode.readings, episode, NOW);
  const windows = allDoseWindows(episode.medications, child.drugRules, NOW);
  const fmt = (t: number) =>
    new Date(t).toLocaleString('he-IL', { weekday: 'short', hour: '2-digit', minute: '2-digit' });

  return (
    <main className="mx-auto max-w-3xl p-4">
      <header className="mb-4 flex items-center gap-2">
        <Thermometer className="text-teal-700" />
        <h1 className="text-xl font-bold">FeverTrack Family · חום ותרופות למשפחה</h1>
      </header>
      <p className="mb-4 text-sm text-slate-600">
        {child.name} · {episode.title} · מצב דמו (שלב 1: מנוע הדומיין)
      </p>
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Card icon={<Activity size={16} />} label="מדידה אחרונה" value={`${s.latest?.maxTemp.toFixed(1)}°`} />
        <Card icon={<Thermometer size={16} />} label="שיא" value={`${s.peak?.maxTemp.toFixed(1)}°`} />
        <Card
          icon={<TrendingDown size={16} />}
          label="מגמה (OLS)"
          value={s.trend ? `${s.trend.startTemp.toFixed(2)}→${s.trend.endTemp.toFixed(2)} (${s.trend.slopePer24h.toFixed(2)}°/יממה)` : '—'}
        />
        {Object.values(windows).map((w) => (
          <Card
            key={w.drugType}
            icon={<Pill size={16} color={child.drugRules[w.drugType].color} />}
            label={child.drugRules[w.drugType].brandHe}
            value={`${DOSE_STATUS_LABEL_HE[w.status]} · ${w.dosesIn24h}/${w.maxDosesPer24h} ב-24ש׳`}
            sub={w.lastDoseAt ? `אחרונה: ${fmt(w.lastDoseAt)}` : 'טרם ניתן'}
          />
        ))}
      </section>
      <p className="mt-6 text-xs text-slate-500">
        כלי מעקב וסדר בלבד — לא אבחון ולא המלצת מינון. יש לאמת מרווחים ומינונים מול העלון או רופא/ת הילדים.
      </p>
    </main>
  );
}

function Card(props: { icon: React.ReactNode; label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      <div className="flex items-center gap-1 text-xs text-slate-500">
        {props.icon}
        {props.label}
      </div>
      <div className="mt-1 text-sm font-semibold">{props.value}</div>
      {props.sub && <div className="text-xs text-slate-500">{props.sub}</div>}
    </div>
  );
}
