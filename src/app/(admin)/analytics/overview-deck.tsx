import { useEffect, useRef, useState, type ReactNode } from "react"
import { FullscreenExitOutlined, FullscreenOutlined } from "@ant-design/icons"
import { Button, ConfigProvider, Spin, theme } from "antd"
import { GaugeChart } from "echarts/charts"
import { use, type EChartsCoreOption } from "echarts/core"
import Chart from "@/components/dashboard/chart"
import styles from "./overview-deck.module.css"

use([GaugeChart])

type Retention = { cohort: number; retained: number; rate: number | null } | null
type OverviewDeckData = {
  dau: number; wau: number; mau: number; newUsers: number; events: number
  retentionD1: Retention; retentionD7: Retention
}

const number = new Intl.NumberFormat("zh-CN")

function RetentionDial({ title, stat, color }: { title: string; stat?: Retention; color: string }) {
  const rate = stat?.rate ?? null
  const option: EChartsCoreOption = {
    animation: false,
    series: [{
      type: "gauge", startAngle: 218, endAngle: -38, min: 0, max: 100, splitNumber: 5,
      radius: "87%", center: ["50%", "56%"],
      axisLine: { roundCap: true, lineStyle: { width: 9, color: [[1, "#223a50"]] } },
      progress: { show: true, width: 9, roundCap: true, itemStyle: { color, shadowBlur: 15, shadowColor: color } },
      axisTick: { show: true, distance: 4, length: 3, lineStyle: { color: "#54738e", width: 1 } },
      splitLine: { distance: 4, length: 6, lineStyle: { color: "#718ba4", width: 1 } },
      axisLabel: { show: false },
      pointer: { show: false }, anchor: { show: false }, detail: { show: false },
      data: [{ value: rate ?? 0 }],
    }],
  }

  return (
    <div className={styles.dial}>
      <div aria-hidden="true"><Chart option={option} height={156} /></div>
      <div className={styles.dialValue}>
        <strong>{rate == null ? "—" : rate.toFixed(1)}{rate != null && <small>%</small>}</strong>
        <span>{title}</span>
      </div>
      <span className={styles.dialCount}>{stat ? `${stat.retained} / ${stat.cohort} 人` : "暂无留存数据"}</span>
    </div>
  )
}

export function OverviewDeck({ overview, controls, loading, children }: {
  overview: OverviewDeckData | null
  controls: ReactNode
  loading: boolean
  children: ReactNode
}) {
  const deck = useRef<HTMLElement>(null)
  const [fullscreen, setFullscreen] = useState(false)

  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === deck.current)
    document.addEventListener("fullscreenchange", sync)
    return () => document.removeEventListener("fullscreenchange", sync)
  }, [])

  const show = (value?: number) => value == null ? "—" : number.format(value)

  return (
    <section ref={deck} className={styles.deck} aria-label="运营数据表盘">
      <ConfigProvider theme={{ algorithm: theme.darkAlgorithm, token: { colorPrimary: "#40e3fd", colorBgContainer: "#122235", colorBorder: "#31506b" } }}>
        <header className={styles.header}>
          <h2>运营数据表盘</h2>
          <div className={styles.controls}>
            {controls}
            <Button
              icon={fullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
              onClick={() => {
                const action = fullscreen ? document.exitFullscreen?.() : deck.current?.requestFullscreen?.()
                void action?.catch(() => {})
              }}
            >{fullscreen ? "退出全屏" : "全屏"}</Button>
          </div>
        </header>
        <Spin spinning={loading}>
          <div className={styles.body}>
            <div className={styles.overview}>
              <section className={styles.activity} aria-label="活跃用户">
                <div className={styles.orbit} aria-hidden="true" />
                <span className={styles.caption}>今日活跃用户</span>
                <strong className={styles.dau}>{show(overview?.dau)}<small>人</small></strong>
                <dl className={styles.counts}>
                  <div><dt>周活跃</dt><dd>{show(overview?.wau)}</dd></div>
                  <div><dt>月活跃</dt><dd>{show(overview?.mau)}</dd></div>
                  <div><dt>今日新增</dt><dd>{show(overview?.newUsers)}</dd></div>
                </dl>
              </section>
              <section className={styles.retention} aria-label="留存率">
                <RetentionDial title="次日留存" stat={overview?.retentionD1} color="#53e7fc" />
                <RetentionDial title="7 日留存" stat={overview?.retentionD7} color="#b1a0ff" />
              </section>
            </div>
            <section className={styles.trend} aria-label="运营趋势">
              <header className={styles.trendHead}><h3>运营趋势</h3><span>区间事件 <strong>{show(overview?.events)}</strong></span></header>
              {children}
            </section>
          </div>
        </Spin>
      </ConfigProvider>
    </section>
  )
}
