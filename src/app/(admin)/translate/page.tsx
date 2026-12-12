"use client"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  Alert, AutoComplete, Button, Card, Empty, Input, InputNumber, Modal, Popconfirm,
  Select, Space, Spin, Table, Tabs, Tag,
} from "antd"
import {
  ArrowLeft, ListPlus, Pencil, Plus, Sparkles, Trash2, Upload, Wand2,
} from "lucide-react"
import { api, apiJson, postJson } from "@/lib/api"
import { toast } from "@/lib/toast"
import {
  MAX_ZH_LEN, SCENARIOS, STATUS_COLOR, STATUS_LABEL, TIER_COLOR, TIER_LABEL,
  splitZhPreview, type GroupRow, type SentenceRow,
} from "@/lib/translate"

const TIER_OPTIONS = [
  { value: 1, label: TIER_LABEL[1] },
  { value: 2, label: TIER_LABEL[2] },
  { value: 3, label: TIER_LABEL[3] },
]

type GroupDetail = {
  group: GroupRow
  sentences: SentenceRow[]
  tier_counts: Record<string, number>
}

export default function TranslateAdminPage() {
  // ---------------- 组列表 ----------------
  const [groups, setGroups] = useState<GroupRow[]>([])
  const [loading, setLoading] = useState(false)
  const [denied, setDenied] = useState(false)

  // ---------------- 组详情 ----------------
  const [openGroupId, setOpenGroupId] = useState<number | null>(null)
  const [detail, setDetail] = useState<GroupDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const detailRequest = useRef<AbortController | null>(null)
  const selectedChapter = useRef<number | null>(null)

  // ---------------- 新建组 ----------------
  const [chapterFormOpen, setChapterFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [savingChapter, setSavingChapter] = useState(false)
  const [activeTier, setActiveTier] = useState(1)
  const [newGroup, setNewGroup] = useState({ title: "", scenario: "", note: "" })

  // ---------------- 手动加句 / 编辑句子 ----------------
  const [sentOpen, setSentOpen] = useState(false)
  const [sentDraft, setSentDraft] = useState<{ id: number | null; zh_text: string; tier: number; ref_en: string; sort_order: number | null }>(
    { id: null, zh_text: "", tier: 1, ref_en: "", sort_order: null },
  )

  // ---------------- 批量导入 ----------------
  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState("")
  const [importTier, setImportTier] = useState(1)
  const [importBusy, setImportBusy] = useState(false)

  // ---------------- AI 生成 ----------------
  const [genOpen, setGenOpen] = useState(false)
  const [genForm, setGenForm] = useState({ prompt: "", t1: 0, t2: 0, t3: 0 })
  const [genBusy, setGenBusy] = useState(false)
  const [genResult, setGenResult] = useState<SentenceRow[] | null>(null)
  const [genWarning, setGenWarning] = useState("")

  const [busyId, setBusyId] = useState<number | null>(null)

  const loadGroups = useCallback(async () => {
    setLoading(true)
    try {
      const response = await api("/api/admin/translate/groups")
      setDenied(response.status === 403)
      if (response.status === 403) return
      if (!response.ok) throw new Error("加载章节失败")
      const data: { groups: GroupRow[] } = await response.json()
      setGroups(data.groups)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "加载章节失败")
    } finally {
      setLoading(false)
    }
  }, [])

  const loadDetail = useCallback((id: number) => {
    if (selectedChapter.current !== id) return
    detailRequest.current?.abort()
    const controller = new AbortController()
    detailRequest.current = controller
    setDetailLoading(true)
    apiJson<GroupDetail>(`/api/admin/translate/groups/${id}`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setDetail(result) })
      .catch((e: Error) => { if (!controller.signal.aborted) toast.error(e.message || "加载章节失败") })
      .finally(() => { if (!controller.signal.aborted) setDetailLoading(false) })
  }, [])

  useEffect(() => { loadGroups() }, [loadGroups])
  useEffect(() => {
    if (openGroupId != null) loadDetail(openGroupId)
    return () => detailRequest.current?.abort()
  }, [openGroupId, loadDetail])

  const sentences = useMemo(() => detail?.sentences || [], [detail])

  // ================= 组操作 =================

  function openChapterForm(chapter?: GroupRow) {
    setEditingId(chapter?.id ?? null)
    setNewGroup({ title: chapter?.title ?? "", scenario: chapter?.scenario ?? "", note: chapter?.note ?? "" })
    setChapterFormOpen(true)
  }

  async function saveChapter() {
    const title = newGroup.title.trim()
    const scenario = newGroup.scenario.trim()
    if (!title || !scenario) { toast.warning("请填写章节标题和场景"); return }
    setSavingChapter(true)
    const body = { ...newGroup, title, scenario }
    try {
      if (editingId === null) {
        const created = await postJson("/api/admin/translate/groups", body)
        openGroup(created.id)
        toast.success("已创建章节草稿")
      } else {
        await apiJson(`/api/admin/translate/groups/${editingId}`, {
          method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        })
        if (openGroupId === editingId) loadDetail(editingId)
        toast.success("章节信息已保存")
      }
      setChapterFormOpen(false)
      loadGroups()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存失败")
    } finally {
      setSavingChapter(false)
    }
  }

  function openGroup(id: number) {
    selectedChapter.current = id
    setDetail(null)
    setActiveTier(1)
    setOpenGroupId(id)
  }

  function backToList() {
    selectedChapter.current = null
    setOpenGroupId(null)
    setDetail(null)
    loadGroups()
  }

  async function setPublication(chapter: GroupRow, published: boolean) {
    setBusyId(chapter.id)
    try {
      await apiJson(`/api/admin/translate/groups/${chapter.id}/publication`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ published }),
      })
      toast.success(published ? "章节已发布，C 端可以练习" : "章节已下架")
      loadGroups()
      if (openGroupId === chapter.id) loadDetail(chapter.id)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "更新发布状态失败")
    } finally {
      setBusyId(null)
    }
  }

  async function removeGroup(g: GroupRow) {
    setBusyId(g.id)
    try {
      await apiJson(`/api/admin/translate/groups/${g.id}`, { method: "DELETE" })
      toast.success(`「${g.title}」已删除`)
      if (openGroupId === g.id) backToList()
      loadGroups()
    } catch (e: any) { toast.error(e.message || "删除失败") }
    setBusyId(null)
  }

  // ================= 句子操作 =================

  function openAddSentence(tier = 1) {
    setSentDraft({ id: null, zh_text: "", tier, ref_en: "", sort_order: null })
    setSentOpen(true)
  }

  function openEditSentence(s: SentenceRow) {
    setSentDraft({ id: s.id, zh_text: s.zh_text, tier: s.tier, ref_en: s.ref_en || "", sort_order: s.sort_order })
    setSentOpen(true)
  }

  async function saveSentence() {
    const zh = sentDraft.zh_text.trim()
    if (!zh) { toast.warning("中文原句不能为空"); return }
    if (!detail) return
    const gid = detail.group.id
    try {
      if (sentDraft.id == null) {
        const body: Record<string, unknown> = { zh_text: zh, tier: sentDraft.tier }
        if (sentDraft.ref_en.trim()) body.ref_en = sentDraft.ref_en.trim()
        if (sentDraft.sort_order != null) body.sort_order = sentDraft.sort_order
        const j = await postJson(`/api/admin/translate/groups/${gid}/sentences`, body)
        toast.success("句子已添加")
        if (j.warning) toast.warning(j.warning)
      } else {
        await apiJson(`/api/admin/translate/sentences/${sentDraft.id}`, {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            zh_text: zh, tier: sentDraft.tier, ref_en: sentDraft.ref_en.trim(),
            sort_order: sentDraft.sort_order,
          }),
        })
        toast.success("句子已更新")
      }
      setSentOpen(false)
      loadDetail(gid)
      loadGroups()
    } catch (e: any) { toast.error(e.message || "保存失败") }
  }

  async function removeSentence(s: SentenceRow) {
    if (!detail) return
    try {
      await apiJson(`/api/admin/translate/sentences/${s.id}`, { method: "DELETE" })
      toast.success("句子已删除")
      loadDetail(detail.group.id)
      loadGroups()
    } catch (e: any) { toast.error(e.message || "删除失败") }
  }

  // ================= 批量导入 =================

  const preview = useMemo(() => splitZhPreview(importText), [importText])
  const previewLong = preview.sentences.filter((s) => s.length > MAX_ZH_LEN).length

  async function doImport() {
    if (!detail) return
    if (!importText.trim()) { toast.warning("请粘贴要导入的文本"); return }
    setImportBusy(true)
    try {
      const j = await postJson(`/api/admin/translate/groups/${detail.group.id}/import`, {
        text: importText, tier: importTier,
      })
      toast.success(`已导入 ${j.imported} 句${j.skipped ? `，跳过 ${j.skipped} 条（空/重复/过短）` : ""}`)
      if (j.warning) toast.warning(j.warning)
      setImportOpen(false)
      setImportText("")
      loadDetail(detail.group.id)
      loadGroups()
    } catch (e: any) { toast.error(e.message || "导入失败") }
    setImportBusy(false)
  }

  // ================= AI 生成 =================

  async function doGenerate() {
    if (!detail) return
    const counts = { t1: genForm.t1, t2: genForm.t2, t3: genForm.t3 }
    if (counts.t1 + counts.t2 + counts.t3 === 0) { toast.warning("请至少设置一种难度的数量"); return }
    setGenBusy(true)
    setGenResult(null)
    setGenWarning("")
    try {
      const j = await postJson(`/api/admin/translate/groups/${detail.group.id}/generate`, {
        prompt: genForm.prompt, counts,
      })
      setGenResult(j.sentences || [])
      setGenWarning(j.warning || "")
      toast.success(`AI 已生成 ${j.generated} 句并入库`)
      loadDetail(detail.group.id)
      loadGroups()
    } catch (e: any) {
      toast.error(e.message || "生成失败")
      setGenWarning(e.message || "生成失败")
    }
    setGenBusy(false)
  }

  async function discardGenerated(s: SentenceRow) {
    if (!detail) return
    try {
      await apiJson(`/api/admin/translate/sentences/${s.id}`, { method: "DELETE" })
      setGenResult((rows) => (rows || []).filter((r) => r.id !== s.id))
      loadDetail(detail.group.id)
      loadGroups()
    } catch (e: any) { toast.error(e.message || "删除失败") }
  }

  // ================= 渲染 =================

  if (denied) {
    return (
      <Card>
        <Empty description="当前账号无权管理翻译章节" />
      </Card>
    )
  }

  function publicationButton(chapter: GroupRow, count: number) {
    if (chapter.status === "used") {
      return <Popconfirm title="下架后 C 端将隐藏本章，已保存的练习记录会保留" okText="下架" cancelText="取消"
        onConfirm={() => setPublication(chapter, false)}>
        <Button size="small" loading={busyId === chapter.id}>下架</Button>
      </Popconfirm>
    }
    return <Button size="small" type="primary" disabled={!count} loading={busyId === chapter.id}
      onClick={() => setPublication(chapter, true)}>发布</Button>
  }

  const scenes = [...new Set(groups.map((group) => group.scenario?.trim() || "综合练习"))]
  const groupColumns = [
    {
      title: "章节", dataIndex: "title",
      render: (title: string, chapter: GroupRow) => (
        <Button type="link" className="!px-0" onClick={() => openGroup(chapter.id)}>{title}</Button>
      ),
    },
    {
      title: "场景", dataIndex: "scenario",
      filters: scenes.map((scene) => ({ text: scene, value: scene })),
      onFilter: (value: unknown, chapter: GroupRow) => (chapter.scenario?.trim() || "综合练习") === value,
      render: (scene: string) => scene?.trim() || "综合练习",
    },
    {
      title: "状态", dataIndex: "status", width: 116,
      render: (status: GroupRow["status"]) => <Tag color={STATUS_COLOR[status]}>{STATUS_LABEL[status]}</Tag>,
    },
    { title: "题目数", dataIndex: "sentence_count", width: 88, align: "center" as const },
    {
      title: "操作", key: "op", width: 240, align: "right" as const,
      render: (_: unknown, chapter: GroupRow) => (
        <Space size={4} wrap>
          <Button size="small" onClick={() => openChapterForm(chapter)}>编辑章节</Button>
          {publicationButton(chapter, chapter.sentence_count)}
          <Popconfirm title="删除章节及其中的全部题目？" okText="删除" cancelText="取消" okButtonProps={{ danger: true }}
            onConfirm={() => removeGroup(chapter)}>
            <Button size="small" danger aria-label="删除章节" icon={<Trash2 size={12} />} loading={busyId === chapter.id} />
          </Popconfirm>
        </Space>
      ),
    },
  ]

  const sentenceColumns = [
    {
      title: "中文原句", dataIndex: "zh_text",
      render: (v: string) => (
        <span className={v.length > MAX_ZH_LEN ? "text-amber-600 dark:text-amber-400" : ""}>
          {v}
          {v.length > MAX_ZH_LEN && <span className="ml-1 text-[10px]">（{v.length} 字，偏长）</span>}
        </span>
      ),
    },
    {
      title: "参考译文", dataIndex: "ref_en",
      render: (v: string | null) => v
        ? <span className="text-xs text-zinc-500 dark:text-zinc-400">{v}</span>
        : <span className="text-xs text-zinc-400">—</span>,
    },
    { title: "排序", dataIndex: "sort_order", width: 70, align: "center" as const },
    {
      title: "操作", key: "op", width: 120, align: "right" as const,
      render: (_: unknown, s: SentenceRow) => (
        <Space size={4}>
          <Button size="small" icon={<Pencil size={12} />} onClick={() => openEditSentence(s)} />
          <Popconfirm title="删除这句？" okText="删除" cancelText="取消" okButtonProps={{ danger: true }}
            onConfirm={() => removeSentence(s)}>
            <Button size="small" danger icon={<Trash2 size={12} />} />
          </Popconfirm>
        </Space>
      ),
    },
  ]

  const chapterForm = (
    <Modal open={chapterFormOpen} title={editingId === null ? "新建场景章节" : "编辑章节"}
      okText="保存" cancelText="取消" confirmLoading={savingChapter}
      onOk={saveChapter} onCancel={() => setChapterFormOpen(false)} width={520}>
      <div className="mt-3 flex flex-col gap-3">
        <label className="flex flex-col gap-1">
          章节标题
          <Input maxLength={120} value={newGroup.title} placeholder="如：机场值机与登机"
            onChange={(e) => setNewGroup({ ...newGroup, title: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1">
          场景
          <AutoComplete value={newGroup.scenario}
            options={[...new Set([...scenes, ...SCENARIOS])].map((scene) => ({ value: scene }))}
            filterOption={(text, option) => Boolean(option?.value.toLowerCase().includes(text.toLowerCase()))}
            onChange={(scenario) => setNewGroup({ ...newGroup, scenario: scenario.slice(0, 60) })} placeholder="选择或输入场景" />
        </label>
        <label className="flex flex-col gap-1">
          备注（可选）
          <Input.TextArea rows={2} maxLength={255} value={newGroup.note}
            onChange={(e) => setNewGroup({ ...newGroup, note: e.target.value })} />
        </label>
      </div>
    </Modal>
  )

  if (detail) {
    const chapter = detail.group
    return (
      <div className="flex flex-col gap-3">
        <Card
          title={
            <Space wrap>
              <Button icon={<ArrowLeft size={14} />} onClick={backToList}>章节列表</Button>
              <span>{chapter.title}</span>
              <Tag color={STATUS_COLOR[chapter.status]}>{STATUS_LABEL[chapter.status]}</Tag>
            </Space>
          }
          extra={
            <Space wrap>
              <Button size="small" onClick={() => openChapterForm(chapter)}>编辑章节</Button>
              {publicationButton(chapter, sentences.length)}
            </Space>
          }
        >
          <p className="mb-3 text-sm text-zinc-500 dark:text-zinc-400">
            {chapter.scenario || "综合练习"}{chapter.note && ` · ${chapter.note}`}
          </p>
          <Tabs activeKey={String(activeTier)} onChange={(key) => setActiveTier(Number(key))}
            items={TIER_OPTIONS.map(({ value, label }) => ({
              key: String(value), label: `${label} · ${detail.tier_counts[String(value)] ?? 0}`,
            }))}
            tabBarExtraContent={
              <Space wrap>
                <Button icon={<Plus size={14} />} onClick={() => openAddSentence(activeTier)}>手动加题</Button>
                <Button icon={<Upload size={14} />} onClick={() => { setImportTier(activeTier); setImportOpen(true) }}>批量导入</Button>
                <Button icon={<Sparkles size={14} />} onClick={() => {
                  setGenForm({ prompt: "", t1: activeTier === 1 ? 4 : 0, t2: activeTier === 2 ? 4 : 0, t3: activeTier === 3 ? 3 : 0 })
                  setGenResult(null)
                  setGenWarning("")
                  setGenOpen(true)
                }}>AI 生成</Button>
              </Space>
            } />
          <Table rowKey="id" size="middle" loading={detailLoading} columns={sentenceColumns}
            dataSource={sentences.filter((row) => row.tier === activeTier)}
            pagination={{ pageSize: 20 }} scroll={{ x: 620 }}
            locale={{ emptyText: "当前难度还没有题目" }} />
        </Card>
        {chapterForm}

        {/* 手动加句 / 编辑句子 */}
        <Modal open={sentOpen} title={sentDraft.id == null ? "手动加句" : `编辑句子 #${sentDraft.id}`}
          okText="保存" cancelText="取消" onOk={saveSentence} onCancel={() => setSentOpen(false)} width={560}>
          <div className="mt-3 flex flex-col gap-3">
            <div>
              <div className="mb-1 text-xs text-zinc-500">中文原句（建议 10-{MAX_ZH_LEN} 字）</div>
              <Input.TextArea rows={3} maxLength={255} showCount value={sentDraft.zh_text}
                placeholder="如：如果明天下雨，我们就把会议改到下周举行。"
                onChange={(e) => setSentDraft({ ...sentDraft, zh_text: e.target.value })} />
            </div>
            <div className="flex gap-3">
              <div className="flex-1">
                <div className="mb-1 text-xs text-zinc-500">难度</div>
                <Select className="w-full" value={sentDraft.tier} options={TIER_OPTIONS}
                  onChange={(v) => setSentDraft({ ...sentDraft, tier: v })} />
              </div>
              <div className="flex-1">
                <div className="mb-1 text-xs text-zinc-500">排序（留空自动排到该难度末尾）</div>
                <InputNumber className="!w-full" min={0} max={999} value={sentDraft.sort_order}
                  onChange={(v) => setSentDraft({ ...sentDraft, sort_order: v })} />
              </div>
            </div>
            <div>
              <div className="mb-1 text-xs text-zinc-500">参考英文译文（可选，仅供判分对照）</div>
              <Input.TextArea rows={2} maxLength={500} value={sentDraft.ref_en}
                placeholder="如：If it rains tomorrow, we will postpone the meeting to next week."
                onChange={(e) => setSentDraft({ ...sentDraft, ref_en: e.target.value })} />
            </div>
          </div>
        </Modal>

        {/* 批量导入 */}
        <Modal open={importOpen} title="批量导入句子" okText={`导入 ${preview.sentences.length} 句`}
          cancelText="取消" confirmLoading={importBusy} onOk={doImport} onCancel={() => setImportOpen(false)} width={680}>
          <div className="mt-3 flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <span className="text-xs text-zinc-500">导入到难度</span>
              <Select className="w-40" value={importTier} options={TIER_OPTIONS} onChange={setImportTier} />
            </div>
            <Input.TextArea rows={7} value={importText} onChange={(e) => setImportText(e.target.value)}
              placeholder={"粘贴一段中文文本，按句末标点（。！？；…）与换行自动切分：\n我每天早上七点起床。\n今天天气很好，我们去公园散步吧！"} />
            <div className="text-xs text-zinc-500 dark:text-zinc-400">
              切分预览：共 {preview.sentences.length} 句
              {preview.skipped > 0 && <span className="ml-1 text-amber-600">（将跳过 {preview.skipped} 条：空/重复/过短）</span>}
              {previewLong > 0 && <span className="ml-1 text-amber-600">（{previewLong} 句超过 {MAX_ZH_LEN} 字，仍会入库）</span>}
            </div>
            {preview.sentences.length > 0 && (
              <div className="max-h-52 overflow-y-auto rounded-lg border border-zinc-200 p-2 dark:border-zinc-700">
                {preview.sentences.map((s, i) => (
                  <div key={i} className="flex gap-2 py-0.5 text-xs">
                    <span className="w-6 shrink-0 text-right text-zinc-400">{i + 1}</span>
                    <span className={s.length > MAX_ZH_LEN ? "text-amber-600" : ""}>{s}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="text-xs text-zinc-400">入库时会再次去重（与本章已有句子相同的自动跳过）。</div>
          </div>
        </Modal>

        {/* AI 生成 */}
        <Modal open={genOpen} title="AI 批量生成句子" width={720} maskClosable={!genBusy}
          onCancel={() => { if (!genBusy) setGenOpen(false) }}
          footer={
            <Space>
              <Button onClick={() => setGenOpen(false)} disabled={genBusy}>关闭</Button>
              <Button type="primary" icon={<Wand2 size={14} />} loading={genBusy} onClick={doGenerate}>
                {genBusy ? "生成中（约 1-2 分钟）…" : (genResult ? "重新生成" : "开始生成")}
              </Button>
            </Space>
          }>
          <div className="mt-3 flex flex-col gap-3">
            <p className="text-sm">出题场景：{chapter.scenario || chapter.title}</p>
            <div>
              <div className="mb-1 text-xs text-zinc-500">提示词（可选，补充出题要求）</div>
              <Input.TextArea rows={2} maxLength={500} value={genForm.prompt}
                onChange={(e) => setGenForm({ ...genForm, prompt: e.target.value })}
                placeholder="如：围绕值机、安检、登机、行李与航班延误，句子要贴近真实口语场景" />
            </div>
            <div className="flex flex-wrap items-end gap-3">
              {TIER_OPTIONS.map((o) => {
                const key = `t${o.value}` as "t1" | "t2" | "t3"
                return (
                  <div key={key}>
                    <div className="mb-1 text-xs text-zinc-500">{o.label}（句数）</div>
                    <InputNumber min={0} max={10} value={genForm[key]}
                      onChange={(v) => setGenForm({ ...genForm, [key]: v ?? 0 })} />
                  </div>
                )
              })}
              <span className="pb-1 text-xs text-zinc-400">合计 {genForm.t1 + genForm.t2 + genForm.t3} 句</span>
            </div>
            {genBusy && (
              <div className="flex items-center justify-center gap-2 py-6 text-xs text-zinc-500">
                <Spin size="small" /> AI 正在按难度出题（10-50 字中文 + 参考英文），通常需要 1-2 分钟，请勿关闭…
              </div>
            )}
            {genWarning && !genBusy && <Alert type="warning" showIcon message={genWarning} />}
            {genResult && genResult.length > 0 && !genBusy && (
              <div>
                <div className="mb-1 text-xs text-zinc-500">
                  生成结果预览（已入库，可删除不要的句子）：{genResult.length} 句
                </div>
                <div className="max-h-64 overflow-y-auto rounded-lg border border-zinc-200 p-2 dark:border-zinc-700">
                  {genResult.map((s) => (
                    <div key={s.id} className="flex items-start gap-2 border-b border-zinc-100 py-1.5 last:border-0 dark:border-zinc-800">
                      <Tag color={TIER_COLOR[s.tier]}>{TIER_LABEL[s.tier]}</Tag>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm">{s.zh_text}</div>
                        {s.ref_en && <div className="text-xs text-zinc-500 dark:text-zinc-400">{s.ref_en}</div>}
                      </div>
                      <Button size="small" danger type="text" icon={<Trash2 size={12} />} onClick={() => discardGenerated(s)} />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Modal>
      </div>
    )
  }

  if (openGroupId !== null) {
    return <Card loading={detailLoading}>
      <Button icon={<ArrowLeft size={14} />} onClick={backToList}>章节列表</Button>
      {!detailLoading && <Button onClick={() => loadDetail(openGroupId)}>重试加载</Button>}
    </Card>
  }

  return (
    <Card
      title={<span className="inline-flex items-center gap-2"><ListPlus size={17} /> 翻译章节管理</span>}
      extra={<Button type="primary" icon={<Plus size={14} />} onClick={() => openChapterForm()}>新建场景章节</Button>}
    >
      <Table rowKey="id" size="middle" loading={loading} columns={groupColumns} dataSource={groups}
        pagination={{ pageSize: 20, showSizeChanger: true }} scroll={{ x: 660 }}
        locale={{ emptyText: "还没有翻译章节" }} />
      {chapterForm}
    </Card>
  )
}
