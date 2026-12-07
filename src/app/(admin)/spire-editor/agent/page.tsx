"use client"

/**
 * 爬塔工坊 · AI 数值设计 + 确定性仿真对局 Multi-Agent 工作台（/admin/spire-editor/agent）
 *
 * 三角色协作闭环：
 *   1. Designer Agent：根据流派主题生成符合跨端契约的新角色 + 特色卡组；
 *   2. Simulator Tool（Java 确定性引擎）：跑 200+ 局全幕基准战斗，测算各幕胜率、残血率、峰值爆发与冷板凳卡；
 *   3. Critic Agent：读取仿真数据，达标则签发收敛，失衡则自动回调费用/数值并再次仿真验证。
 *
 * 收敛后一键合并进 `useSpire()` 工坊草稿，再点击顶栏「保存并应用」/「发布到 C 端」即可生效。
 */

import { useCallback, useRef, useState } from "react"
import {
  Alert, Button, Card, Col, Input, InputNumber, Progress, Row, Slider, Space, Tag, Typography,
} from "antd"
import { Play, Square, Sparkles, CheckCircle2, RefreshCw, Download } from "lucide-react"
import { SpireCardView } from "@/components/SpireCardView"
import { sanitizeCard, sanitizeCharacter, type CardDef, type CharacterDef } from "@/lib/spire-engine"
import { postJson } from "@/lib/api"
import { toast } from "@/lib/toast"
import { useSpire } from "../_shared/store"

const { Text, Paragraph } = Typography

interface DesignPackage {
  character: CharacterDef
  cards: CardDef[]
  rationale?: string
}

interface TierSim {
  key: string
  label: string
  act: number
  runs: number
  wins: number
  win_rate: number
  avg_turns: number
  avg_hp_left_pct: number
  max_turn_burst: number
}

interface CardUsage {
  id: string
  name: string
  cost: number
  total_plays: number
  avg_per_battle: number
}

interface SimReport {
  character_id: string
  character_name: string
  runs_per_tier: number
  total_battles: number
  target_act1_boss_band: [number, number]
  verdict: "balanced" | "overpowered" | "underpowered" | "needs_tuning" | string
  warnings: string[]
  act1_normal_win_rate: number
  act1_elite_win_rate: number
  act1_boss_win_rate: number
  act2_boss_win_rate: number
  act3_boss_win_rate: number
  max_turn_burst: number
  tiers: TierSim[]
  card_usage: CardUsage[]
  underused_cards: string[]
  duration_ms: number
}

interface TimelineStep {
  id: string
  round: number
  agent: "designer" | "simulator" | "critic"
  title: string
  detail?: string
  approved?: boolean
  adjustments?: string[]
  simulation?: SimReport
}

const PRESETS: { label: string; theme: string; cards: number }[] = [
  {
    label: "🩸 血怒自伤流",
    theme: "围绕「自伤换能量 + 永久力量叠层 + 低血量吸血续航」设计 1 个绯红狂战角色与 5 张特色卡，追求高风险高回报的爆发体验。",
    cards: 5,
  },
  {
    label: "🛡️ 铁壁反击流",
    theme: "围绕「回合初自动格挡 + 高性价比护甲过牌 + 易伤/虚弱双控」设计 1 个重装守望者角色与 5 张特色卡，主打稳健运营磨死 BOSS。",
    cards: 5,
  },
  {
    label: "⚡ 零费连击流",
    theme: "围绕「每打 N 张牌回能量 + 0 费多段打击 + 临时力量爆发」设计 1 个影舞刺客角色与 6 张特色卡，手感轻快但不要破坏第 1 幕平衡。",
    cards: 6,
  },
]

const VERDICT_META: Record<string, { color: string; label: string }> = {
  balanced: { color: "success", label: "数值平衡" },
  overpowered: { color: "error", label: "偏强 / 超模" },
  underpowered: { color: "warning", label: "偏弱 / 生存不足" },
  needs_tuning: { color: "gold", label: "存在冷板凳卡" },
}

export default function SpireAgentPage() {
  const { cards: storeCards, chars: storeChars, setCards, setChars } = useSpire()

  const [theme, setTheme] = useState(PRESETS[0].theme)
  const [cardCount, setCardCount] = useState(5)
  const [maxRounds, setMaxRounds] = useState(2)
  const [runsPerTier, setRunsPerTier] = useState(40)
  const [targetBand, setTargetBand] = useState<[number, number]>([55, 80])

  const [running, setRunning] = useState(false)
  const [simBusy, setSimBusy] = useState(false)
  const [phaseHint, setPhaseHint] = useState("")
  const [error, setError] = useState("")
  const [timeline, setTimeline] = useState<TimelineStep[]>([])
  const [finalDesign, setFinalDesign] = useState<DesignPackage | null>(null)
  const [finalSim, setFinalSim] = useState<SimReport | null>(null)
  const [converged, setConverged] = useState<boolean | null>(null)
  const [imported, setImported] = useState(false)

  const abortRef = useRef<AbortController | null>(null)

  const handleRun = useCallback(async () => {
    const trimmed = theme.trim()
    if (!trimmed) {
      toast.error("请先输入流派主题或点选一个预设")
      return
    }
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl

    setRunning(true)
    setError("")
    setPhaseHint("正在启动 Multi-Agent 工作流…")
    setTimeline([])
    setFinalDesign(null)
    setFinalSim(null)
    setConverged(null)
    setImported(false)

    try {
      const res = await fetch("/api/spire-agent/run", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          theme: trimmed,
          card_count: cardCount,
          max_rounds: maxRounds,
          runs_per_tier: runsPerTier,
          target_min_pct: targetBand[0],
          target_max_pct: targetBand[1],
        }),
        signal: ctrl.signal,
      })

      if (!res.ok) {
        let msg = `请求失败（HTTP ${res.status}）`
        try {
          const data = (await res.json()) as { error?: string }
          if (data?.error) msg = data.error
        } catch {
          // ignore
        }
        throw new Error(msg)
      }

      const reader = res.body?.getReader()
      if (!reader) throw new Error("浏览器不支持 SSE 流式读取")

      const decoder = new TextDecoder("utf-8")
      let buffer = ""

      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })

        let sep: number
        while ((sep = buffer.indexOf("\n\n")) !== -1) {
          const block = buffer.slice(0, sep)
          buffer = buffer.slice(sep + 2)
          const dataLines = block
            .split(/\r?\n/)
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5).trim())
          if (!dataLines.length) continue
          try {
            const ev = JSON.parse(dataLines.join("\n")) as Record<string, any>
            if (ev.type === "phase") {
              setPhaseHint(`第 ${ev.round} 轮 · ${ev.message}`)
            } else if (ev.type === "designer_done") {
              const d = ev.design as DesignPackage
              setFinalDesign(d)
              setTimeline((prev) => [
                ...prev,
                {
                  id: `designer-${ev.round}-${prev.length}`,
                  round: ev.round,
                  agent: "designer",
                  title: `Designer Agent 产出初稿：${d.character.icon} ${d.character.name} + ${d.cards.length} 张特色卡`,
                  detail: d.rationale || "",
                },
              ])
            } else if (ev.type === "simulation_done") {
              const sim = ev.simulation as SimReport
              setFinalSim(sim)
              setTimeline((prev) => [
                ...prev,
                {
                  id: `sim-${ev.round}-${prev.length}`,
                  round: ev.round,
                  agent: "simulator",
                  title: `Simulator Tool 完成 ${sim.total_battles} 局仿真（${sim.duration_ms}ms）· 一幕 BOSS 胜率 ${sim.act1_boss_win_rate}%`,
                  simulation: sim,
                },
              ])
            } else if (ev.type === "critic_done") {
              if (ev.revised_design) setFinalDesign(ev.revised_design as DesignPackage)
              setTimeline((prev) => [
                ...prev,
                {
                  id: `critic-${ev.round}-${prev.length}`,
                  round: ev.round,
                  agent: "critic",
                  title: ev.approved ? "Critic Agent 签发通过（数值已收敛）" : "Critic Agent 诊断失衡并提交调参修订",
                  detail: ev.diagnosis || "",
                  approved: Boolean(ev.approved),
                  adjustments: Array.isArray(ev.adjustments) ? ev.adjustments : [],
                },
              ])
            } else if (ev.type === "done") {
              if (ev.final_design) setFinalDesign(ev.final_design as DesignPackage)
              if (ev.final_simulation) setFinalSim(ev.final_simulation as SimReport)
              setConverged(Boolean(ev.converged))
              setPhaseHint(ev.error ? "执行中止" : `全部完成 · 共 ${ev.rounds} 轮${ev.duration_ms ? `（${(ev.duration_ms / 1000).toFixed(1)}s）` : ""}`)
            } else if (ev.type === "error") {
              setError(ev.message || "执行出错")
            }
          } catch {
            // ignore bad chunk
          }
        }
      }
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") {
        setError(e instanceof Error ? e.message : "Multi-Agent 执行失败")
      }
    } finally {
      setRunning(false)
    }
  }, [theme, cardCount, maxRounds, runsPerTier, targetBand])

  const handleStop = useCallback(() => {
    abortRef.current?.abort()
    setRunning(false)
    setPhaseHint("已手动停止")
  }, [])

  /** 零模型消耗：把当前方案直接丢给 Java 确定性仿真器再跑一遍 */
  const handleReSimulate = useCallback(async () => {
    if (!finalDesign) return
    setSimBusy(true)
    try {
      const report = (await postJson("/api/spire-agent/simulate", {
        character: finalDesign.character,
        cards: finalDesign.cards,
        runs_per_tier: runsPerTier,
        target_min_pct: targetBand[0],
        target_max_pct: targetBand[1],
      })) as SimReport
      setFinalSim(report)
      toast.success(`已完成 ${report.total_battles} 局确定性仿真（${report.duration_ms}ms）`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "本地仿真失败")
    } finally {
      setSimBusy(false)
    }
  }, [finalDesign, runsPerTier, targetBand])

  /** 一键导入工坊草稿（合并进 SpireStoreProvider，不覆盖其他切片） */
  const handleImportDraft = useCallback(() => {
    if (!finalDesign) return
    const cleanCards = finalDesign.cards.map(sanitizeCard).filter(Boolean) as CardDef[]
    const mergedCards = [
      ...storeCards.filter((c) => !cleanCards.some((nc) => nc.id === c.id)),
      ...cleanCards,
    ]
    const cleanChar = sanitizeCharacter(finalDesign.character, mergedCards)
    if (!cleanChar) {
      toast.error("角色数据结构校验未通过，无法导入")
      return
    }
    setCards(mergedCards)
    setChars((prev) => [...prev.filter((ch) => ch.id !== cleanChar.id), cleanChar])
    setImported(true)
    toast.success(`已导入「${cleanChar.name}」与 ${cleanCards.length} 张卡到工坊草稿，请点击右上角「保存并应用」落库`)
  }, [finalDesign, storeCards, setCards, setChars])

  const verdictMeta = finalSim ? VERDICT_META[finalSim.verdict] || { color: "default", label: finalSim.verdict } : null

  return (
    <div className="flex flex-col gap-4">
      {/* 配置与主题输入 */}
      <Card
        size="small"
        title={
          <Space>
            <Sparkles size={16} />
            <span>Multi-Agent 流派设计与仿真闭环（Designer → Simulator → Critic）</span>
          </Space>
        }
        extra={phaseHint ? <Tag color={running ? "processing" : "default"}>{phaseHint}</Tag> : null}
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Text type="secondary" className="text-xs">一键预设：</Text>
            {PRESETS.map((p) => (
              <Button
                key={p.label}
                size="small"
                disabled={running}
                onClick={() => {
                  setTheme(p.theme)
                  setCardCount(p.cards)
                }}
              >
                {p.label}
              </Button>
            ))}
          </div>

          <Input.TextArea
            rows={3}
            value={theme}
            disabled={running}
            maxLength={1000}
            showCount
            onChange={(e) => setTheme(e.target.value)}
            placeholder="输入想设计的流派主题、机制关键词与手感诉求，例如：围绕护甲转化与低费过牌设计 1 个新角色 + 5 张特色卡…"
          />

          <Row gutter={[16, 12]} align="middle">
            <Col xs={12} sm={6} md={4}>
              <Text type="secondary" className="text-xs block mb-1">生成卡牌数</Text>
              <InputNumber min={3} max={8} value={cardCount} disabled={running} onChange={(v) => setCardCount(v ?? 5)} className="w-full" />
            </Col>
            <Col xs={12} sm={6} md={4}>
              <Text type="secondary" className="text-xs block mb-1">最大调优轮次</Text>
              <InputNumber min={1} max={3} value={maxRounds} disabled={running} onChange={(v) => setMaxRounds(v ?? 2)} className="w-full" />
            </Col>
            <Col xs={12} sm={6} md={4}>
              <Text type="secondary" className="text-xs block mb-1">每幕仿真局数</Text>
              <InputNumber min={20} max={120} step={10} value={runsPerTier} disabled={running} onChange={(v) => setRunsPerTier(v ?? 40)} className="w-full" />
            </Col>
            <Col xs={24} sm={12} md={8}>
              <Text type="secondary" className="text-xs block mb-1">
                第 1 幕 BOSS 目标胜率区间：{targetBand[0]}% ~ {targetBand[1]}%
              </Text>
              <Slider range min={25} max={95} value={targetBand} disabled={running} onChange={(v) => setTargetBand([v[0], v[1]])} />
            </Col>
            <Col xs={24} md={4} className="flex justify-end gap-2">
              {running ? (
                <Button danger icon={<Square size={14} />} onClick={handleStop}>停止</Button>
              ) : (
                <Button type="primary" icon={<Play size={14} />} onClick={handleRun}>启动闭环</Button>
              )}
            </Col>
          </Row>
        </div>
      </Card>

      {error && <Alert type="error" showIcon message={error} />}

      <Row gutter={[16, 16]}>
        {/* 左栏：Multi-Agent 多轮协作轨迹 */}
        <Col xs={24} lg={11}>
          <Card size="small" title="🧭 多智能体协作与调参轨迹" extra={<Text type="secondary">{timeline.length} 个阶段</Text>}>
            {timeline.length === 0 ? (
              <div className="py-8 text-center text-xs text-zinc-400">
                点击「启动闭环」后，这里会实时流式展示：
                <br />
                ① Designer Agent 构思角色与卡组 → ② Simulator 确定性跑 200 局 → ③ Critic 诊断并回调数值
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {timeline.map((step) => (
                  <div
                    key={step.id}
                    className="rounded-lg border border-zinc-200 dark:border-zinc-700 p-3 bg-zinc-50/60 dark:bg-zinc-900/40"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <Space size={6}>
                        <Tag color={step.agent === "designer" ? "blue" : step.agent === "simulator" ? "cyan" : step.approved ? "green" : "orange"}>
                          R{step.round} · {step.agent.toUpperCase()}
                        </Tag>
                        <Text strong className="text-xs">{step.title}</Text>
                      </Space>
                    </div>
                    {step.detail && (
                      <Paragraph className="!mb-1 text-xs text-zinc-600 dark:text-zinc-300">{step.detail}</Paragraph>
                    )}
                    {step.adjustments && step.adjustments.length > 0 && (
                      <ul className="m-0 pl-4 text-xs text-amber-700 dark:text-amber-300 space-y-0.5">
                        {step.adjustments.map((adj, idx) => <li key={idx}>{adj}</li>)}
                      </ul>
                    )}
                    {step.simulation && (
                      <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                        <div className="rounded bg-white dark:bg-zinc-800 px-2 py-1 border border-zinc-200/70 dark:border-zinc-700">
                          <span className="text-zinc-400 block">1幕普通</span>
                          <strong>{step.simulation.act1_normal_win_rate}%</strong>
                        </div>
                        <div className="rounded bg-white dark:bg-zinc-800 px-2 py-1 border border-zinc-200/70 dark:border-zinc-700">
                          <span className="text-zinc-400 block">1幕 BOSS</span>
                          <strong>{step.simulation.act1_boss_win_rate}%</strong>
                        </div>
                        <div className="rounded bg-white dark:bg-zinc-800 px-2 py-1 border border-zinc-200/70 dark:border-zinc-700">
                          <span className="text-zinc-400 block">峰值爆发</span>
                          <strong>{step.simulation.max_turn_burst} 伤</strong>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </Col>

        {/* 右栏：最终方案预览 + 仿真遥测 + 一键入草稿 */}
        <Col xs={24} lg={13}>
          <Card
            size="small"
            title={
              <Space>
                <span>🎴 最终方案预览与数值遥测</span>
                {verdictMeta && <Tag color={verdictMeta.color}>{verdictMeta.label}</Tag>}
                {converged === true && <Tag icon={<CheckCircle2 size={12} />} color="success">已收敛</Tag>}
              </Space>
            }
            extra={
              finalDesign && (
                <Space>
                  <Button size="small" icon={<RefreshCw size={13} />} loading={simBusy} onClick={handleReSimulate}>
                    重跑仿真
                  </Button>
                  <Button
                    size="small"
                    type="primary"
                    icon={<Download size={13} />}
                    onClick={handleImportDraft}
                  >
                    {imported ? "已导入草稿（可覆盖）" : "一键导入工坊草稿"}
                  </Button>
                </Space>
              )
            }
          >
            {!finalDesign ? (
              <div className="py-12 text-center text-xs text-zinc-400">
                等待 Designer Agent 产出角色与卡牌方案…
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {/* 角色概要 */}
                <div className="rounded-lg border border-zinc-200 dark:border-zinc-700 p-3">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span className="text-2xl">{finalDesign.character.icon}</span>
                    <Text strong className="text-base">{finalDesign.character.name}</Text>
                    <Tag>{finalDesign.character.id}</Tag>
                    <Tag color="red">❤️ {finalDesign.character.maxHp} HP</Tag>
                    <Tag color="blue">初始卡组 {finalDesign.character.startDeck.length} 张</Tag>
                  </div>
                  <Text type="secondary" className="text-xs block mb-2">{finalDesign.character.desc}</Text>
                  <div className="flex flex-wrap gap-2 text-xs">
                    {finalDesign.character.passives.map((p, idx) => (
                      <Tag key={idx} color="purple">
                        被动：{p.icon} {p.name}（{p.kind}={p.value}）
                      </Tag>
                    ))}
                    <Tag color="geekblue">
                      技能：{finalDesign.character.skill.icon} {finalDesign.character.skill.name}（CD {finalDesign.character.skill.cooldown} / 值 {finalDesign.character.skill.value}）
                    </Tag>
                  </div>
                </div>

                {/* 卡牌视觉预览 */}
                <div>
                  <Text strong className="text-xs block mb-2">特色自定义卡牌（{finalDesign.cards.length} 张）</Text>
                  <div className="flex flex-wrap gap-3">
                    {finalDesign.cards.map((c) => (
                      <SpireCardView key={c.id} def={c} small />
                    ))}
                  </div>
                </div>

                {/* 各幕仿真胜率与单卡统计 */}
                {finalSim && (
                  <div className="flex flex-col gap-3">
                    {finalSim.warnings.length > 0 && (
                      <Alert
                        type={finalSim.verdict === "balanced" ? "info" : "warning"}
                        showIcon
                        message="仿真平衡提示"
                        description={
                          <ul className="m-0 pl-4 text-xs">
                            {finalSim.warnings.map((w, i) => <li key={i}>{w}</li>)}
                          </ul>
                        }
                      />
                    )}

                    <div>
                      <Text strong className="text-xs block mb-2">
                        全幕基准胜率（共 {finalSim.total_battles} 局 · 耗时 {finalSim.duration_ms}ms · 峰值爆发 {finalSim.max_turn_burst}）
                      </Text>
                      <div className="flex flex-col gap-2">
                        {finalSim.tiers.map((t) => (
                          <div key={t.key} className="flex items-center gap-3 text-xs">
                            <span className="w-44 shrink-0 text-zinc-600 dark:text-zinc-300">{t.label}</span>
                            <Progress
                              percent={t.win_rate}
                              size="small"
                              className="flex-1 !mb-0"
                              status={t.key === "act1_boss" && (t.win_rate < targetBand[0] || t.win_rate > targetBand[1]) ? "exception" : "normal"}
                            />
                            <span className="w-28 shrink-0 text-right text-zinc-400">
                              均 {t.avg_turns} 回合 · 残血 {t.avg_hp_left_pct}%
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <Text strong className="text-xs block mb-1.5">单卡场均打出频次（冷板凳检测）</Text>
                      <div className="flex flex-wrap gap-2">
                        {finalSim.card_usage.map((cu) => (
                          <Tag key={cu.id} color={cu.avg_per_battle < 0.25 ? "orange" : "default"}>
                            {cu.name}（{cu.cost}费）：{cu.avg_per_battle} 次/局
                          </Tag>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </Card>
        </Col>
      </Row>
    </div>
  )
}
