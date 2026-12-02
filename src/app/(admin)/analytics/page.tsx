"use client"

// 数据看板（PRD-P0 §6.2 · /admin/analytics）
//
// 设计取舍：
// - 指标口径全部来自后端 /api/analytics/*（服务端同一时区算 day），前端只负责画。
// - 「无 Cookie 同意横幅」的说明直接写在页面上（用户有权知道，PRD §4.5.4）。
//
// ⚠️ LLM 依赖：无 —— key 全挂时本页照常出数。

import { useEffect, useState } from "react"
import { Alert, Button, Card, Col, Row, Segmented, Spin, Statistic, Table, Tabs, Tag } from "antd"
import AdminPage from "@/components/admin/AdminPage"
import { apiJson } from "@/lib/api"
import { AnalyticsTrendChart, type TrendData } from "./trend-chart"

type RetentionRow = { day: string; cohort: number; retained: number }
type Rate = { cohort: number; retained: number; rate: number | null } | null
type Overview = TrendData & {
  dau: number; newUsers: number; events: number; wau: number; mau: number
  retentionD1: Rate; retentionD7: Rate
  retentionD1Matrix: RetentionRow[]; retentionD7Matrix: RetentionRow[]
}
type TopItem = { event: string; count: number; users: number; pct: number; prev: number; delta: number | null }
type FunnelStep = { key: string; label: string; count: number; fromPrev: number | null }
type PageItem = { path: string; pv: number; p50: number | null; p95: number | null }
type AnalyticsQuery = { days: number }
type AnalyticsData = {
  overview: Overview
  top: TopItem[]
  funnel: FunnelStep[]
  pages: PageItem[]
}
type AnalyticsResult = { query: AnalyticsQuery; data: AnalyticsData | null }

const RANGES = [
  { label: "7 天", value: 7 },
  { label: "30 天", value: 30 },
  { label: "90 天", value: 90 },
]

async function fetchAnalytics(days: number, signal: AbortSignal): Promise<AnalyticsData> {
  const init = { signal }
  const [overview, top, funnel, pages] = await Promise.all([
    apiJson<{ data: Overview }>(`/api/analytics/overview?days=${days}`, init),
    apiJson<{ data: { items: TopItem[] } }>(`/api/analytics/top?days=${days}&limit=20`, init),
    apiJson<{ data: { steps: FunnelStep[] } }>(`/api/analytics/funnel?days=${days}`, init),
    apiJson<{ data: { items: PageItem[] } }>(`/api/analytics/pages?days=${days}`, init),
  ])
  return {
    overview: overview.data,
    top: top.data?.items ?? [],
    funnel: funnel.data?.steps ?? [],
    pages: pages.data?.items ?? [],
  }
}

export default function AnalyticsPage() {
  const [query, setQuery] = useState<AnalyticsQuery>({ days: 30 })
  const [result, setResult] = useState<AnalyticsResult | null>(null)
  const current = result?.query === query ? result : null
  const overview = current?.data?.overview ?? null
  const top = current?.data?.top ?? []
  const funnel = current?.data?.funnel ?? []
  const pages = current?.data?.pages ?? []

  useEffect(() => {
    const controller = new AbortController()
    fetchAnalytics(query.days, controller.signal).then(
      (data) => { if (!controller.signal.aborted) setResult({ query, data }) },
      () => { if (!controller.signal.aborted) setResult({ query, data: null }) },
    )
    return () => controller.abort()
  }, [query])

  function exportCsv() {
    const rows: string[][] = [["类型", "键", "值1", "值2"]]
    for (const p of overview?.activeSeries || []) rows.push(["日活", String(p.day), String(p.dau ?? ""), String(p.events ?? "")])
    for (const t of top) rows.push(["事件", t.event, String(t.count), String(t.pct)])
    for (const pg of pages) rows.push(["页面", pg.path, String(pg.pv), String(pg.p50 ?? "")])
    const csv = "\ufeff" + rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n")
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }))
    const a = document.createElement("a")
    a.href = url
    a.download = `analytics-${query.days}d.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <AdminPage
      title="数据看板"
      description="全站埋点（PRD-P0）· 只写 localStorage/sessionStorage，不写 Cookie、不引第三方统计脚本，因此无需 Cookie 同意横幅"
      extra={
        <>
          <Segmented options={RANGES} value={query.days} onChange={(days) => setQuery({ days })} />
          <Button onClick={exportCsv} disabled={!current?.data}>导出 CSV</Button>
        </>
      }
    >
      {current && !current.data ? (
        <Alert
          type="error"
          title="读取统计数据失败"
          action={<Button size="small" onClick={() => setQuery({ ...query })}>重试</Button>}
        />
      ) : <Spin spinning={!current}>
        <Row gutter={[12, 12]}>
          <Col xs={12} md={6}>
            <Card size="small"><Statistic title="DAU（今日）" value={overview?.dau ?? 0} /></Card>
          </Col>
          <Col xs={12} md={6}>
            <Card size="small"><Statistic title="新用户（今日）" value={overview?.newUsers ?? 0} /></Card>
          </Col>
          <Col xs={12} md={6}>
            <Card size="small">
              <Statistic title="次日留存" value={overview?.retentionD1?.rate ?? 0} suffix="%" precision={1} />
              <div className="mt-1 text-xs text-zinc-400">
                {overview?.retentionD1 ? `${overview.retentionD1.retained}/${overview.retentionD1.cohort} 人` : "—"}
              </div>
            </Card>
          </Col>
          <Col xs={12} md={6}>
            <Card size="small">
              <Statistic title="7 日留存" value={overview?.retentionD7?.rate ?? 0} suffix="%" precision={1} />
              <div className="mt-1 text-xs text-zinc-400">
                {overview?.retentionD7 ? `${overview.retentionD7.retained}/${overview.retentionD7.cohort} 人` : "—"}
              </div>
            </Card>
          </Col>
        </Row>

        <Card size="small" className="mt-3" title="趋势">
          <AnalyticsTrendChart data={overview} />
          <div className="mt-2 text-xs text-zinc-400">
            WAU {overview?.wau ?? 0} · MAU {overview?.mau ?? 0} · 区间事件总量 {overview?.events ?? 0}
          </div>
        </Card>

        <Card size="small" className="mt-3">
          <Tabs
            items={[
              {
                key: "top",
                label: "功能使用",
                children: (
                  <Table<TopItem>
                    size="small"
                    rowKey="event"
                    pagination={false}
                    dataSource={top}
                    columns={[
                      { title: "事件", dataIndex: "event" },
                      { title: "次数", dataIndex: "count", width: 100, sorter: (a, b) => a.count - b.count },
                      { title: "触达人数", dataIndex: "users", width: 110 },
                      { title: "占比", dataIndex: "pct", width: 100, render: (v: number) => `${v}%` },
                      {
                        title: "环比", dataIndex: "delta", width: 110,
                        render: (v: number | null) =>
                          v == null ? <span className="text-zinc-400">—</span>
                            : <Tag color={v >= 0 ? "green" : "red"}>{v >= 0 ? "+" : ""}{v}%</Tag>,
                      },
                    ]}
                  />
                ),
              },
              {
                key: "funnel",
                label: "漏斗",
                children: (
                  <div className="flex flex-col gap-2">
                    {funnel.map((s, i) => (
                      <div key={s.key} className="flex items-center gap-3">
                        <span className="w-24 text-sm text-zinc-500">{s.label}</span>
                        <div className="h-5 flex-1 rounded bg-zinc-100 dark:bg-zinc-800">
                          <div
                            className="h-5 rounded bg-sky-500"
                            style={{ width: `${funnel[0]?.count ? Math.max(2, (s.count / funnel[0].count) * 100) : 0}%` }}
                          />
                        </div>
                        <span className="w-16 text-right text-sm tabular-nums">{s.count}</span>
                        <span className="w-20 text-right text-xs text-zinc-400">
                          {i === 0 ? "" : s.fromPrev == null ? "—" : `${s.fromPrev}%`}
                        </span>
                      </div>
                    ))}
                    {!funnel.length && <span className="text-sm text-zinc-400">区间内暂无漏斗数据</span>}
                  </div>
                ),
              },
              {
                key: "retention",
                label: "留存",
                children: (
                  <Row gutter={12}>
                    <Col xs={24} md={12}>
                      <RetentionTable title="次日留存（按活跃日）" rows={overview?.retentionD1Matrix || []} />
                    </Col>
                    <Col xs={24} md={12}>
                      <RetentionTable title="7 日留存（按活跃日）" rows={overview?.retentionD7Matrix || []} />
                    </Col>
                  </Row>
                ),
              },
              {
                key: "pages",
                label: "页面",
                children: (
                  <Table<PageItem>
                    size="small"
                    rowKey="path"
                    pagination={false}
                    dataSource={pages}
                    columns={[
                      { title: "路径", dataIndex: "path" },
                      { title: "PV", dataIndex: "pv", width: 90, sorter: (a, b) => a.pv - b.pv },
                      { title: "停留 p50", dataIndex: "p50", width: 120, render: ms },
                      { title: "停留 p95", dataIndex: "p95", width: 120, render: ms },
                    ]}
                  />
                ),
              },
            ]}
          />
        </Card>
      </Spin>}
    </AdminPage>
  )
}

function ms(v: number | null): string {
  if (v == null) return "—"
  if (v < 1000) return `${v} ms`
  return `${(v / 1000).toFixed(1)} s`
}

function RetentionTable({ title, rows }: { title: string; rows: RetentionRow[] }) {
  return (
    <>
      <div className="mb-2 text-sm text-zinc-500">{title}</div>
      <Table<RetentionRow>
        size="small"
        rowKey="day"
        pagination={false}
        scroll={{ y: 240 }}
        dataSource={rows}
        columns={[
          { title: "活跃日", dataIndex: "day", render: (v: string) => String(v).slice(0, 10) },
          { title: "人数", dataIndex: "cohort", width: 80 },
          { title: "留存", dataIndex: "retained", width: 80 },
          {
            title: "留存率", width: 100,
            render: (_: unknown, r: RetentionRow) =>
              r.cohort ? `${Math.round((r.retained / r.cohort) * 1000) / 10}%` : "—",
          },
        ]}
      />
    </>
  )
}
