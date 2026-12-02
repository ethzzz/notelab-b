"use client"

import { useMemo, useState } from "react"
import { Checkbox } from "antd"
import type { EChartsCoreOption } from "echarts/core"
import { useTheme } from "@/components/AntdProvider"
import Chart from "@/components/dashboard/chart"
import { categoryAxis, gridStyle, PALETTE, tooltipStyle, valueAxis } from "@/components/dashboard/palette"

export type TrendData = {
  days: number
  from: string
  activeSeries: { day: string; dau?: number; events?: number }[]
  newSeries: { day: string; n?: number }[]
}

const METRICS = [
  { value: "dau", label: "日活用户", color: PALETTE[0] },
  { value: "new", label: "新用户", color: PALETTE[4] },
  { value: "events", label: "事件量", color: PALETTE[3] },
] as const

type Metric = (typeof METRICS)[number]["value"]

const metricOptions = METRICS.map(({ label, value, color }) => ({
  value,
  label: (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden="true" className="size-2 rounded-full" style={{ backgroundColor: color }} />
      {label}
    </span>
  ),
}))

function alignDays(data: TrendData | null) {
  if (!data) return []
  const active = new Map(data.activeSeries.map((point) => [point.day.slice(0, 10), point]))
  const newcomers = new Map(data.newSeries.map((point) => [point.day.slice(0, 10), point.n]))
  // API 给的是日历日期，按 UTC 逐日推进可避免浏览器时区的夏令时跳过或重复一天。
  const cursor = new Date(`${data.from.slice(0, 10)}T00:00:00Z`)
  return Array.from({ length: data.days }, () => {
    const day = cursor.toISOString().slice(0, 10)
    cursor.setUTCDate(cursor.getUTCDate() + 1)
    return {
      day,
      dau: active.get(day)?.dau ?? null,
      new: newcomers.get(day) ?? null,
      events: active.get(day)?.events ?? null,
    }
  })
}

export function AnalyticsTrendChart({ data }: { data: TrendData | null }) {
  const { mode } = useTheme()
  const [selected, setSelected] = useState<Metric[]>(["dau", "new"])
  const days = useMemo(() => alignDays(data), [data])
  const metrics = METRICS.filter(({ value }) => selected.includes(value))
  const showPeople = selected.some((metric) => metric !== "events")
  const showEvents = selected.includes("events")
  const twoAxes = showPeople && showEvents
  const empty = !metrics.some(({ value }) => days.some((day) => day[value] != null))
  const dayAxis = categoryAxis(mode, days.map(({ day }) => day))
  const countAxis = valueAxis(mode)
  const option: EChartsCoreOption = {
    animation: false,
    grid: { ...gridStyle(), right: twoAxes ? 20 : 16, top: 38 },
    tooltip: { ...tooltipStyle(mode), trigger: "axis", confine: true },
    xAxis: { ...dayAxis, axisLabel: { ...dayAxis.axisLabel, hideOverlap: true } },
    yAxis: [
      { ...countAxis, name: showPeople ? "人数" : "次数", nameTextStyle: { color: countAxis.axisLabel.color } },
      ...(twoAxes ? [{ ...countAxis, name: "次数", position: "right", nameTextStyle: { color: countAxis.axisLabel.color }, splitLine: { show: false } }] : []),
    ],
    series: metrics.map(({ value, label, color }) => ({
      type: "line",
      name: label,
      yAxisIndex: twoAxes && value === "events" ? 1 : 0,
      data: days.map((day) => day[value]),
      connectNulls: false,
      symbolSize: 5,
      itemStyle: { color },
      lineStyle: { width: 2 },
    })),
  }

  return (
    <>
      <Checkbox.Group<Metric> aria-label="趋势指标" options={metricOptions} value={selected} onChange={setSelected} />
      <div className="mt-2" role="img" aria-label="区间内每日运营指标趋势">
        {/* 空态使用独立容器，旧图表销毁时只会清理自己挂载的 DOM。 */}
        <Chart
          key={empty ? "empty" : "trend"}
          option={option}
          empty={empty}
          emptyText={selected.length ? "区间内暂无数据" : "请选择趋势指标"}
        />
      </div>
    </>
  )
}
