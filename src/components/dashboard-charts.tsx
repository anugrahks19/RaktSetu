import type { Metrics } from "@/server/operations";

export type DashboardValue = { label: string; value: number | string; detail?: string };
export type ChartPoint = { label: string; value: number };

export function DashboardMetrics({ items }: { items: DashboardValue[] }) {
  return <dl className="dashboard-metrics">{items.map(({ label, value, detail }) => <div key={label} className="dashboard-kpi">
    <dt>{label}</dt><dd>{value}</dd>{detail && <dd className="dashboard-kpi-note">{detail}</dd>}
  </div>)}</dl>;
}

export function DashboardBars({ title, points, tone = "rose", vertical = false }: {
  title: string; points: ChartPoint[]; tone?: "rose" | "teal" | "indigo"; vertical?: boolean;
}) {
  const max = Math.max(1, ...points.map(point => point.value));
  return <section className={"panel dashboard-chart chart-" + tone} aria-label={title}>
    <h2>{title}</h2>
    {points.length === 0 ? <p className="muted">No records to chart yet.</p> : <ul className={vertical ? "chart-columns" : "chart-bars"}>
      {points.map(({ label, value }) => <li key={label}>
        <span>{label}</span>
        <div className="chart-track" aria-hidden="true"><div className="chart-fill" style={vertical ? { height: 100 * value / max + "%" } : { width: 100 * value / max + "%" }}/></div>
        <strong>{value.toLocaleString("en-IN")}</strong>
      </li>)}
    </ul>}
  </section>;
}

export function InstitutionCharts({ institutions }: { institutions: { city: string; active: boolean; outreach?: boolean }[] }) {
  const active = institutions.filter(item => item.active).length;
  const cities = [...new Set(institutions.map(item => item.city))].sort();
  return <div className="stack">
    <DashboardMetrics items={[
      { label: "Institutions", value: institutions.length }, { label: "Active", value: active },
      { label: "Suspended", value: institutions.length - active }, { label: "Cities represented", value: cities.length },
    ]}/>
    <div className="dashboard-charts">
      <DashboardBars title="Institution access" points={[{ label: "Active", value: active }, { label: "Suspended", value: institutions.length - active }]}/>
      <DashboardBars title="Institutions by city" tone="indigo" points={cities.map(city => ({
        label: city, value: institutions.filter(item => item.city === city).length,
      }))}/>
      {institutions.some(item => item.outreach !== undefined) && <DashboardBars title="Donor outreach" tone="teal" points={[
        { label: "Enabled", value: institutions.filter(item => item.active && item.outreach).length },
        { label: "Paused", value: institutions.filter(item => !item.active || !item.outreach).length },
      ]}/>}
    </div>
  </div>;
}

export function CoordinationCharts({ data, bloodCentre }: { data: Metrics; bloodCentre?: boolean }) {
  return <div className="dashboard-charts">
    <DashboardBars title="Request status" points={[
      { label: "Awaiting verification", value: data.awaiting }, { label: "Other active", value: Math.max(0, data.active - data.awaiting) },
      { label: "Fulfilled", value: data.fulfilled }, { label: "Other closed", value: Math.max(0, data.total - data.active - data.fulfilled) },
    ]}/>
    {bloodCentre ? <DashboardBars title="Donor outreach" tone="teal" points={[
      { label: "Responded", value: data.donorResponses }, { label: "No response recorded", value: Math.max(0, data.invites - data.donorResponses) },
    ]}/> : <DashboardBars title="Clinical queue indicators" tone="indigo" points={[
      { label: "Verified", value: data.verified }, { label: "Active urgent", value: data.urgent }, { label: "Duplicate flags", value: data.duplicates },
    ]}/>}
  </div>;
}
