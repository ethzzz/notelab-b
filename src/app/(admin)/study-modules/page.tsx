"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import {
  Alert,
  Button,
  Card,
  Drawer,
  Empty,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Segmented,
  Select,
  Space,
  Switch,
  Table,
  Tabs,
  Tag,
} from "antd"
import type { ColumnsType } from "antd/es/table"
import {
  BookOpen,
  Code2,
  Database,
  ExternalLink,
  FileText,
  FolderSync,
  ListTree,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react"
import { api, apiJson, postJson } from "@/lib/api"
import { toast } from "@/lib/toast"

type StudyItemRow = {
  id: number
  module_id: number
  stage_name: string
  item_key: string
  title: string
  article_url: string
  est_minutes: number
  sort_order: number
  enabled: number
  source_type?: string
  source_ref?: string
  code_lang?: string
  has_content?: number
  has_code?: number
  has_quiz?: number
}

type StudyModuleRow = {
  id: number
  code: string
  title: string
  group_name: string
  module_kind?: string
  runner?: string
  icon: string
  accent_color: string
  description: string
  overview_url: string
  sort_order: number
  enabled: number
  item_count: number
  content_count?: number
  total_minutes: number
  items: StudyItemRow[]
}

type ContentEditorDraft = {
  item: StudyItemRow
  source_type: string
  source_ref: string
  content_md: string
  code_sample: string
  code_lang: string
  quiz_json: string
}

const GROUP_OPTIONS = [
  "后端与运维",
  "前端核心",
  "进阶方向",
  "AI 与数据",
  "编程语言",
  "项目实践",
  "面试冲刺",
]

const KIND_OPTIONS = [
  { label: "系统路线 (roadmap)", value: "roadmap" },
  { label: "编程语言 (language)", value: "language" },
]

const RUNNER_OPTIONS = [
  { label: "仅展示代码 (none)", value: "none" },
  { label: "浏览器 JS/TS Worker (worker)", value: "worker" },
]

const SAMPLE_IMPORT_JSON = JSON.stringify(
  {
    modules: [
      {
        code: "rust",
        title: "Rust 系统编程实战",
        group_name: "后端与运维",
        module_kind: "roadmap",
        runner: "none",
        icon: "🦀",
        accent_color: "#ea580c",
        description: "从所有权、生命周期到异步 Tokio 与 CLI 工程交付。",
        overview_url: "/blog/roadmaps/",
        sort_order: 30,
        items: [
          {
            stage_name: "阶段一 · 所有权地基",
            item_key: "rust-01",
            title: "01 · 环境搭建与 Cargo 工作流",
            article_url: "/blog/roadmaps/",
            est_minutes: 25,
            sort_order: 10,
          },
        ],
      },
    ],
  },
  null,
  2,
)

const EMPTY_MODULE_DRAFT = {
  id: null as number | null,
  code: "",
  title: "",
  group_name: "后端与运维",
  module_kind: "roadmap",
  runner: "none",
  icon: "🧭",
  accent_color: "#3b82f6",
  description: "",
  overview_url: "",
  sort_order: 10,
  enabled: true,
}

const EMPTY_ITEM_DRAFT = {
  id: null as number | null,
  stage_name: "阶段一 · 基础",
  item_key: "",
  title: "",
  article_url: "",
  est_minutes: 25,
  sort_order: 10,
  enabled: true,
}

export default function StudyModulesAdminPage() {
  const [modules, setModules] = useState<StudyModuleRow[]>([])
  const [kindFilter, setKindFilter] = useState<"all" | "roadmap" | "language">("all")
  const [redisOk, setRedisOk] = useState<boolean | null>(null)
  const [loading, setLoading] = useState(false)
  const [denied, setDenied] = useState(false)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [syncingBlog, setSyncingBlog] = useState(false)
  const [migratingLangs, setMigratingLangs] = useState(false)

  // 模块编辑弹窗
  const [modModalOpen, setModModalOpen] = useState(false)
  const [modDraft, setModDraft] = useState(EMPTY_MODULE_DRAFT)
  const [modSaving, setModSaving] = useState(false)

  // 章节抽屉与元信息编辑弹窗
  const [openModuleId, setOpenModuleId] = useState<number | null>(null)
  const [itemModalOpen, setItemModalOpen] = useState(false)
  const [itemDraft, setItemDraft] = useState(EMPTY_ITEM_DRAFT)
  const [itemSaving, setItemSaving] = useState(false)

  // 在线正文 / 代码 / 测验编辑器抽屉
  const [editorLoading, setEditorLoading] = useState(false)
  const [editorSaving, setEditorSaving] = useState(false)
  const [editorDraft, setEditorDraft] = useState<ContentEditorDraft | null>(null)

  // 批量导入弹窗
  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState("")
  const [importBusy, setImportBusy] = useState(false)

  const loadModules = useCallback(async () => {
    setLoading(true)
    try {
      const r = await api("/api/study-admin/modules")
      setDenied(r.status === 403)
      if (r.status === 403) return
      if (!r.ok) {
        const err = await r.json().catch(() => null)
        throw new Error(err?.error || `HTTP ${r.status}`)
      }
      const data = await r.json()
      setModules(Array.isArray(data.modules) ? data.modules : [])
      setRedisOk(typeof data.redis_ok === "boolean" ? data.redis_ok : null)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "加载学习模块失败")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadModules()
  }, [loadModules])

  const activeModule = useMemo(
    () => modules.find((m) => m.id === openModuleId) ?? null,
    [modules, openModuleId],
  )

  const filteredModules = useMemo(() => {
    if (kindFilter === "all") return modules
    return modules.filter((m) =>
      kindFilter === "language" ? m.module_kind === "language" : m.module_kind !== "language",
    )
  }, [modules, kindFilter])

  const stats = useMemo(() => {
    let roadmapCount = 0
    let langCount = 0
    let totalItems = 0
    let totalContent = 0
    for (const m of modules) {
      if (m.module_kind === "language") langCount++
      else roadmapCount++
      totalItems += m.item_count || 0
      totalContent += m.content_count || 0
    }
    return { roadmapCount, langCount, totalItems, totalContent }
  }, [modules])

  // ---------------- 统一内容同步 / 迁移 ----------------

  const handleSyncBlog = async (moduleId?: number) => {
    setSyncingBlog(true)
    try {
      const res = await postJson(
        "/api/study-admin/sync-blog",
        moduleId ? { module_id: moduleId } : {},
      )
      const miss = Array.isArray(res.missing) ? res.missing.length : 0
      toast.success(
        `博客正文同步完成：更新 ${res.synced ?? 0} 篇，跳过 ${res.skipped ?? 0} 篇${
          miss > 0 ? `，未匹配 ${miss} 篇` : ""
        }`,
      )
      await loadModules()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "同步博客正文失败")
    } finally {
      setSyncingBlog(false)
    }
  }

  const handleMigrateLanguages = async () => {
    setMigratingLangs(true)
    try {
      const res = await postJson("/api/study-admin/migrate-languages", {})
      toast.success(
        `编程语言课程迁入完成：${res.migrated_modules ?? 0} 门语言、${res.migrated_items ?? 0} 课时已入库并刷新缓存`,
      )
      await loadModules()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "迁移编程语言课程失败")
    } finally {
      setMigratingLangs(false)
    }
  }

  // ---------------- 模块 CRUD ----------------

  const openCreateModule = () => {
    const nextSort = modules.length ? Math.max(...modules.map((m) => m.sort_order)) + 10 : 10
    setModDraft({ ...EMPTY_MODULE_DRAFT, sort_order: nextSort })
    setModModalOpen(true)
  }

  const openEditModule = (row: StudyModuleRow) => {
    setModDraft({
      id: row.id,
      code: row.code,
      title: row.title,
      group_name: row.group_name,
      module_kind: row.module_kind === "language" ? "language" : "roadmap",
      runner: row.runner || "none",
      icon: row.icon || "🧭",
      accent_color: row.accent_color || "#3b82f6",
      description: row.description || "",
      overview_url: row.overview_url || "",
      sort_order: row.sort_order ?? 0,
      enabled: row.enabled !== 0,
    })
    setModModalOpen(true)
  }

  const saveModule = async () => {
    if (!modDraft.code.trim() || !modDraft.title.trim()) {
      toast.error("请填写模块标识（code）和标题")
      return
    }
    setModSaving(true)
    try {
      const payload = {
        code: modDraft.code.trim(),
        title: modDraft.title.trim(),
        group_name: modDraft.group_name.trim() || "后端与运维",
        module_kind: modDraft.module_kind,
        runner: modDraft.runner,
        icon: modDraft.icon.trim() || "🧭",
        accent_color: modDraft.accent_color.trim() || "#3b82f6",
        description: modDraft.description.trim(),
        overview_url: modDraft.overview_url.trim(),
        sort_order: modDraft.sort_order,
        enabled: modDraft.enabled,
      }
      if (modDraft.id == null) {
        await postJson("/api/study-admin/modules", payload)
        toast.success("已新建学习模块")
      } else {
        await apiJson(`/api/study-admin/modules/${modDraft.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
        toast.success("已更新学习模块")
      }
      setModModalOpen(false)
      await loadModules()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "保存失败")
    } finally {
      setModSaving(false)
    }
  }

  const toggleModuleEnabled = async (row: StudyModuleRow, checked: boolean) => {
    setBusyId(row.id)
    try {
      await apiJson(`/api/study-admin/modules/${row.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: row.code,
          title: row.title,
          group_name: row.group_name,
          module_kind: row.module_kind || "roadmap",
          runner: row.runner || "none",
          icon: row.icon,
          accent_color: row.accent_color,
          description: row.description,
          overview_url: row.overview_url,
          sort_order: row.sort_order,
          enabled: checked,
        }),
      })
      toast.success(checked ? "已上架到 C 端" : "已从 C 端隐藏")
      await loadModules()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "切换状态失败")
    } finally {
      setBusyId(null)
    }
  }

  const deleteModule = async (id: number) => {
    setBusyId(id)
    try {
      await apiJson(`/api/study-admin/modules/${id}`, { method: "DELETE" })
      if (openModuleId === id) setOpenModuleId(null)
      toast.success("已删除学习模块")
      await loadModules()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "删除失败")
    } finally {
      setBusyId(null)
    }
  }

  // ---------------- 章节 CRUD ----------------

  const openCreateItem = () => {
    if (!activeModule) return
    const items = activeModule.items || []
    const lastStage = items.length ? items[items.length - 1].stage_name : "阶段一 · 基础"
    const nextSort = items.length ? Math.max(...items.map((x) => x.sort_order)) + 10 : 10
    const nextKey = `${activeModule.code}-${String(items.length + 1).padStart(2, "0")}`
    setItemDraft({
      ...EMPTY_ITEM_DRAFT,
      stage_name: lastStage,
      item_key: nextKey,
      sort_order: nextSort,
    })
    setItemModalOpen(true)
  }

  const openEditItem = (row: StudyItemRow) => {
    setItemDraft({
      id: row.id,
      stage_name: row.stage_name,
      item_key: row.item_key,
      title: row.title,
      article_url: row.article_url || "",
      est_minutes: row.est_minutes || 25,
      sort_order: row.sort_order ?? 0,
      enabled: row.enabled !== 0,
    })
    setItemModalOpen(true)
  }

  const saveItem = async () => {
    if (!activeModule) return
    if (!itemDraft.title.trim()) {
      toast.error("请填写章节标题")
      return
    }
    setItemSaving(true)
    try {
      const payload = {
        stage_name: itemDraft.stage_name.trim() || "基础阶段",
        item_key: itemDraft.item_key.trim(),
        title: itemDraft.title.trim(),
        article_url: itemDraft.article_url.trim(),
        est_minutes: itemDraft.est_minutes,
        sort_order: itemDraft.sort_order,
        enabled: itemDraft.enabled,
      }
      if (itemDraft.id == null) {
        await postJson(`/api/study-admin/modules/${activeModule.id}/items`, payload)
        toast.success("已新增章节")
      } else {
        await apiJson(`/api/study-admin/items/${itemDraft.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
        toast.success("已更新章节")
      }
      setItemModalOpen(false)
      await loadModules()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "保存章节失败")
    } finally {
      setItemSaving(false)
    }
  }

  const deleteItem = async (id: number) => {
    try {
      await apiJson(`/api/study-admin/items/${id}`, { method: "DELETE" })
      toast.success("已删除章节")
      await loadModules()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "删除章节失败")
    }
  }

  // ---------------- 在线内容编辑器 ----------------

  const openContentEditor = async (row: StudyItemRow) => {
    setEditorLoading(true)
    setEditorDraft({
      item: row,
      source_type: row.source_type || "admin",
      source_ref: row.source_ref || "",
      content_md: "",
      code_sample: "",
      code_lang: row.code_lang || "",
      quiz_json: "[]",
    })
    try {
      const data = await apiJson(`/api/study-admin/items/${row.id}`)
      const d = data?.item || {}
      let prettyQuiz = "[]"
      if (typeof d.quiz_json === "string" && d.quiz_json.trim()) {
        try {
          prettyQuiz = JSON.stringify(JSON.parse(d.quiz_json), null, 2)
        } catch {
          prettyQuiz = d.quiz_json
        }
      }
      setEditorDraft({
        item: row,
        source_type: String(d.source_type || row.source_type || "admin"),
        source_ref: String(d.source_ref || row.source_ref || ""),
        content_md: String(d.content_md || ""),
        code_sample: String(d.code_sample || ""),
        code_lang: String(d.code_lang || row.code_lang || ""),
        quiz_json: prettyQuiz,
      })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "加载章节正文失败")
      setEditorDraft(null)
    } finally {
      setEditorLoading(false)
    }
  }

  const saveContentEditor = async () => {
    if (!editorDraft) return
    let normalizedQuiz = "[]"
    const rawQuiz = editorDraft.quiz_json.trim()
    if (rawQuiz) {
      try {
        const parsed = JSON.parse(rawQuiz)
        if (!Array.isArray(parsed)) {
          toast.error("随堂测验必须是 JSON 数组")
          return
        }
        normalizedQuiz = JSON.stringify(parsed)
      } catch {
        toast.error("随堂测验 JSON 语法错误，请检查格式")
        return
      }
    }

    setEditorSaving(true)
    try {
      const row = editorDraft.item
      await apiJson(`/api/study-admin/items/${row.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stage_name: row.stage_name,
          item_key: row.item_key,
          title: row.title,
          article_url: row.article_url,
          est_minutes: row.est_minutes,
          sort_order: row.sort_order,
          enabled: row.enabled !== 0,
          source_type: editorDraft.source_type,
          source_ref: editorDraft.source_ref,
          content_md: editorDraft.content_md,
          code_sample: editorDraft.code_sample,
          code_lang: editorDraft.code_lang.trim(),
          quiz_json: normalizedQuiz,
        }),
      })
      toast.success("已保存正文与测验，并刷新 C 端 Redis 缓存")
      setEditorDraft(null)
      await loadModules()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "保存正文失败")
    } finally {
      setEditorSaving(false)
    }
  }

  // ---------------- 批量导入 ----------------

  const submitImport = async () => {
    let parsed: unknown
    try {
      parsed = JSON.parse(importText)
    } catch {
      toast.error("JSON 格式不正确，请检查引号和逗号")
      return
    }
    setImportBusy(true)
    try {
      const res = await postJson("/api/study-admin/import", parsed)
      toast.success(`导入成功：${res.imported_modules} 个模块、${res.imported_items} 个章节`)
      setImportOpen(false)
      setImportText("")
      await loadModules()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "导入失败")
    } finally {
      setImportBusy(false)
    }
  }

  // ---------------- 表格列定义 ----------------

  const moduleColumns: ColumnsType<StudyModuleRow> = [
    {
      title: "学习模块",
      key: "title",
      render: (_, row) => (
        <div className="flex items-start gap-2.5">
          <span
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-base"
            style={{ backgroundColor: `${row.accent_color || "#3b82f6"}22` }}
          >
            {row.icon || "🧭"}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 font-medium text-zinc-900 dark:text-zinc-100">
              <span>{row.title}</span>
              <Tag className="m-0 font-mono text-xs">{row.code}</Tag>
              {row.module_kind === "language" ? (
                <Tag color="purple" className="m-0">
                  编程语言
                </Tag>
              ) : (
                <Tag color="geekblue" className="m-0">
                  系统路线
                </Tag>
              )}
              {row.runner === "worker" && (
                <Tag color="cyan" className="m-0">
                  可运行
                </Tag>
              )}
            </div>
            {row.description && (
              <div className="mt-0.5 line-clamp-1 text-xs text-zinc-500 dark:text-zinc-400">
                {row.description}
              </div>
            )}
          </div>
        </div>
      ),
    },
    {
      title: "分组",
      dataIndex: "group_name",
      width: 115,
      render: (v: string) => <Tag color="blue">{v}</Tag>,
    },
    {
      title: "章节 / 正文同步",
      key: "stats",
      width: 185,
      render: (_, row) => {
        const synced = row.content_count ?? 0
        const total = row.item_count ?? 0
        const allSynced = total > 0 && synced >= total
        return (
          <div className="text-xs text-zinc-600 dark:text-zinc-300">
            <div>
              {total} 节 · 约 {row.total_minutes} 分钟
            </div>
            <div className="mt-0.5">
              <Tag color={allSynced ? "green" : synced > 0 ? "orange" : "default"} className="m-0 text-[11px]">
                正文 {synced}/{total}
              </Tag>
            </div>
          </div>
        )
      },
    },
    {
      title: "排序",
      dataIndex: "sort_order",
      width: 75,
    },
    {
      title: "C 端上架",
      dataIndex: "enabled",
      width: 90,
      render: (v: number, row) => (
        <Switch
          size="small"
          checked={v !== 0}
          loading={busyId === row.id}
          onChange={(checked) => void toggleModuleEnabled(row, checked)}
        />
      ),
    },
    {
      title: "操作",
      key: "actions",
      width: 245,
      render: (_, row) => (
        <Space size="small">
          <Button
            size="small"
            type="primary"
            ghost
            icon={<ListTree className="h-3.5 w-3.5" />}
            onClick={() => setOpenModuleId(row.id)}
          >
            章节 ({row.item_count})
          </Button>
          <Button
            size="small"
            icon={<Pencil className="h-3.5 w-3.5" />}
            onClick={() => openEditModule(row)}
          >
            编辑
          </Button>
          <Popconfirm
            title="确认删除该学习模块？"
            description="其下章节与用户学习进度将一并清除，且不可恢复。"
            okText="删除"
            cancelText="取消"
            okButtonProps={{ danger: true }}
            onConfirm={() => void deleteModule(row.id)}
          >
            <Button size="small" danger icon={<Trash2 className="h-3.5 w-3.5" />} />
          </Popconfirm>
        </Space>
      ),
    },
  ]

  const itemColumns: ColumnsType<StudyItemRow> = [
    {
      title: "阶段",
      dataIndex: "stage_name",
      width: 170,
      render: (v: string) => <Tag>{v}</Tag>,
    },
    {
      title: "章节标题与内容状态",
      key: "title",
      render: (_, row) => (
        <div>
          <div className="font-medium text-zinc-900 dark:text-zinc-100">{row.title}</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-zinc-500">
            <span className="font-mono">{row.item_key}</span>
            {row.has_content ? (
              <Tag color="green" className="m-0 text-[11px]">
                正文已入库
              </Tag>
            ) : (
              <Tag className="m-0 text-[11px]">无正文</Tag>
            )}
            {row.has_code ? (
              <Tag color="cyan" className="m-0 text-[11px]">
                示例 {row.code_lang || ""}
              </Tag>
            ) : null}
            {row.has_quiz ? (
              <Tag color="purple" className="m-0 text-[11px]">
                随堂测验
              </Tag>
            ) : null}
            {row.article_url && (
              <a
                href={row.article_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-blue-600 hover:underline dark:text-blue-400"
              >
                博客 <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>
      ),
    },
    {
      title: "预计",
      dataIndex: "est_minutes",
      width: 75,
      render: (v: number) => `${v}m`,
    },
    {
      title: "状态",
      dataIndex: "enabled",
      width: 70,
      render: (v: number) => (v !== 0 ? <Tag color="green">启用</Tag> : <Tag>隐藏</Tag>),
    },
    {
      title: "操作",
      key: "ops",
      width: 185,
      render: (_, row) => (
        <Space size="small">
          <Button
            size="small"
            type="primary"
            ghost
            icon={<FileText className="h-3.5 w-3.5" />}
            onClick={() => void openContentEditor(row)}
          >
            正文
          </Button>
          <Button
            size="small"
            icon={<Pencil className="h-3.5 w-3.5" />}
            onClick={() => openEditItem(row)}
          />
          <Popconfirm
            title="确认删除该章节？"
            okText="删除"
            cancelText="取消"
            okButtonProps={{ danger: true }}
            onConfirm={() => void deleteItem(row.id)}
          >
            <Button size="small" danger icon={<Trash2 className="h-3.5 w-3.5" />} />
          </Popconfirm>
        </Space>
      ),
    },
  ]

  if (denied) {
    return (
      <div className="p-6">
        <Alert type="error" showIcon message="无权限访问学习路线配置（403）" />
      </div>
    )
  }

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-lg font-semibold text-zinc-900 dark:text-zinc-100">
              <BookOpen className="h-5 w-5 text-blue-500" />
              <span>统一学习内容管理</span>
              <Tag color="geekblue">系统路线 {stats.roadmapCount}</Tag>
              <Tag color="purple">编程语言 {stats.langCount}</Tag>
              <Tag>
                正文已入库 {stats.totalContent}/{stats.totalItems} 节
              </Tag>
              {redisOk !== null && (
                <Tag color={redisOk ? "green" : "orange"}>
                  Redis：{redisOk ? "在线加速" : "降级 MySQL"}
                </Tag>
              )}
            </div>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              博客 Git 负责写长文、后台一键同步入库并支持在线微调 Markdown / 代码示例 / 随堂测验，C 端分栏阅读器按节从 Redis 极速消费。
            </p>
          </div>
          <Space wrap>
            <Button
              icon={<FolderSync className="h-4 w-4" />}
              loading={syncingBlog}
              onClick={() => void handleSyncBlog()}
            >
              从博客同步正文
            </Button>
            <Popconfirm
              title="将旧版 10 门编程语言 JSON 课程迁入统一表？"
              description="幂等更新，不影响已有用户的随堂测验进度，完成后 C 端自动切换至统一阅读器。"
              okText="开始迁入"
              cancelText="取消"
              onConfirm={() => void handleMigrateLanguages()}
            >
              <Button icon={<Database className="h-4 w-4" />} loading={migratingLangs}>
                迁入旧编程语言课
              </Button>
            </Popconfirm>
            <Button icon={<Upload className="h-4 w-4" />} onClick={() => setImportOpen(true)}>
              JSON 导入
            </Button>
            <Button icon={<RefreshCw className="h-4 w-4" />} onClick={() => void loadModules()}>
              刷新
            </Button>
            <Button type="primary" icon={<Plus className="h-4 w-4" />} onClick={openCreateModule}>
              新建模块
            </Button>
          </Space>
        </div>

        <div className="mt-3 pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between flex-wrap gap-2">
          <Segmented
            value={kindFilter}
            onChange={(v) => setKindFilter(v as "all" | "roadmap" | "language")}
            options={[
              { label: `全部模块 (${modules.length})`, value: "all" },
              { label: `🗺️ 系统路线 (${stats.roadmapCount})`, value: "roadmap" },
              { label: `💻 编程语言 (${stats.langCount})`, value: "language" },
            ]}
          />
          <span className="text-xs text-zinc-400">
            提示：点模块右侧「章节」即可在线编辑单节 Markdown 正文、示例代码与随堂题
          </span>
        </div>
      </Card>

      <Card styles={{ body: { padding: 0 } }}>
        <Table<StudyModuleRow>
          rowKey="id"
          loading={loading}
          columns={moduleColumns}
          dataSource={filteredModules}
          pagination={false}
          locale={{ emptyText: <Empty description="暂无学习模块，点击右上角新建或导入" /> }}
        />
      </Card>

      {/* 新建 / 编辑模块弹窗 */}
      <Modal
        open={modModalOpen}
        title={modDraft.id == null ? "新建学习模块" : "编辑学习模块"}
        okText="保存"
        cancelText="取消"
        confirmLoading={modSaving}
        onOk={() => void saveModule()}
        onCancel={() => setModModalOpen(false)}
      >
        <div className="space-y-3 pt-2">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-300">
                模块标识 (code) *
              </div>
              <Input
                placeholder="如 golang / lang-go"
                value={modDraft.code}
                onChange={(e) => setModDraft((d) => ({ ...d, code: e.target.value }))}
              />
            </div>
            <div>
              <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-300">
                模块类型
              </div>
              <Select
                className="w-full"
                value={modDraft.module_kind}
                options={KIND_OPTIONS}
                onChange={(v) => setModDraft((d) => ({ ...d, module_kind: v }))}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-300">
                所属分组
              </div>
              <Select
                className="w-full"
                value={modDraft.group_name}
                options={GROUP_OPTIONS.map((g) => ({ label: g, value: g }))}
                onChange={(v) => setModDraft((d) => ({ ...d, group_name: v }))}
              />
            </div>
            <div>
              <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-300">
                代码运行器
              </div>
              <Select
                className="w-full"
                value={modDraft.runner}
                options={RUNNER_OPTIONS}
                onChange={(v) => setModDraft((d) => ({ ...d, runner: v }))}
              />
            </div>
          </div>
          <div>
            <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-300">
              模块标题 *
            </div>
            <Input
              placeholder="如 Go 从零到独立开发服务"
              value={modDraft.title}
              onChange={(e) => setModDraft((d) => ({ ...d, title: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-300">图标</div>
              <Input
                placeholder="🐹"
                value={modDraft.icon}
                onChange={(e) => setModDraft((d) => ({ ...d, icon: e.target.value }))}
              />
            </div>
            <div>
              <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-300">主题色</div>
              <Input
                placeholder="#3b82f6"
                value={modDraft.accent_color}
                onChange={(e) => setModDraft((d) => ({ ...d, accent_color: e.target.value }))}
              />
            </div>
            <div>
              <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-300">排序值</div>
              <InputNumber
                className="w-full"
                value={modDraft.sort_order}
                onChange={(v) => setModDraft((d) => ({ ...d, sort_order: Number(v ?? 0) }))}
              />
            </div>
          </div>
          <div>
            <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-300">
              博客路线总览链接（可选）
            </div>
            <Input
              placeholder="/blog/golang-roadmap/"
              value={modDraft.overview_url}
              onChange={(e) => setModDraft((d) => ({ ...d, overview_url: e.target.value }))}
            />
          </div>
          <div>
            <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-300">简介</div>
            <Input.TextArea
              rows={2}
              value={modDraft.description}
              onChange={(e) => setModDraft((d) => ({ ...d, description: e.target.value }))}
            />
          </div>
          <div className="flex items-center gap-2 pt-1">
            <Switch
              checked={modDraft.enabled}
              onChange={(checked) => setModDraft((d) => ({ ...d, enabled: checked }))}
            />
            <span className="text-xs text-zinc-600 dark:text-zinc-300">上架到 C 端学习路线</span>
          </div>
        </div>
      </Modal>

      {/* 章节管理抽屉 */}
      <Drawer
        open={activeModule !== null}
        width={940}
        title={
          activeModule ? (
            <div className="flex items-center gap-2">
              <span>{activeModule.icon}</span>
              <span>{activeModule.title}</span>
              <Tag className="font-mono">{activeModule.code}</Tag>
            </div>
          ) : null
        }
        extra={
          <Space>
            {activeModule && activeModule.module_kind !== "language" && (
              <Button
                size="small"
                icon={<FolderSync className="h-3.5 w-3.5" />}
                loading={syncingBlog}
                onClick={() => void handleSyncBlog(activeModule.id)}
              >
                同步本模块博客正文
              </Button>
            )}
            <Button
              type="primary"
              size="small"
              icon={<Plus className="h-3.5 w-3.5" />}
              onClick={openCreateItem}
            >
              新增章节
            </Button>
          </Space>
        }
        onClose={() => setOpenModuleId(null)}
      >
        {activeModule && (
          <Table<StudyItemRow>
            rowKey="id"
            size="small"
            columns={itemColumns}
            dataSource={activeModule.items || []}
            pagination={false}
            locale={{ emptyText: <Empty description="该模块下还没有章节" /> }}
          />
        )}
      </Drawer>

      {/* 在线正文 / 示例代码 / 随堂测验编辑器 */}
      <Drawer
        open={editorDraft !== null}
        width={960}
        title={
          editorDraft ? (
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-blue-500" />
              <span className="truncate">{editorDraft.item.title}</span>
              <Tag className="font-mono">{editorDraft.item.item_key}</Tag>
            </div>
          ) : null
        }
        extra={
          <Space>
            <Button onClick={() => setEditorDraft(null)}>取消</Button>
            <Button
              type="primary"
              loading={editorSaving}
              disabled={editorLoading}
              onClick={() => void saveContentEditor()}
            >
              保存并刷新缓存
            </Button>
          </Space>
        }
        onClose={() => setEditorDraft(null)}
      >
        {editorDraft && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-zinc-50 p-3 dark:bg-zinc-900">
              <div>
                <div className="mb-1 text-xs text-zinc-500">内容来源类型</div>
                <Select
                  className="w-full"
                  size="small"
                  value={editorDraft.source_type}
                  options={[
                    { label: "博客同步 (blog)", value: "blog" },
                    { label: "后台维护 (admin)", value: "admin" },
                    { label: "交互编程语言 (legacy)", value: "legacy" },
                  ]}
                  onChange={(v) => setEditorDraft((d) => (d ? { ...d, source_type: v } : d))}
                />
              </div>
              <div>
                <div className="mb-1 text-xs text-zinc-500">来源引用（博客 slug / 文件名）</div>
                <Input
                  size="small"
                  placeholder="如 golang-roadmap-01-toolchain"
                  value={editorDraft.source_ref}
                  onChange={(e) =>
                    setEditorDraft((d) => (d ? { ...d, source_ref: e.target.value } : d))
                  }
                />
              </div>
            </div>

            <Tabs
              defaultActiveKey="md"
              items={[
                {
                  key: "md",
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5" />
                      Markdown 正文 ({editorDraft.content_md.length} 字)
                    </span>
                  ),
                  children: (
                    <div className="space-y-2">
                      <div className="text-xs text-zinc-500">
                        支持标准 Markdown、表格、带文件名代码块（<code>```go title=&quot;main.go&quot;</code>）与 GitHub Alert（<code>&gt; [!TIP]</code> / <code>&gt; [!WARNING]</code>）。
                      </div>
                      <Input.TextArea
                        rows={22}
                        className="font-mono text-xs leading-6"
                        disabled={editorLoading}
                        placeholder="输入或粘贴章节 Markdown 正文…"
                        value={editorDraft.content_md}
                        onChange={(e) =>
                          setEditorDraft((d) => (d ? { ...d, content_md: e.target.value } : d))
                        }
                      />
                    </div>
                  ),
                },
                {
                  key: "code",
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <Code2 className="h-3.5 w-3.5" />
                      动手示例代码
                    </span>
                  ),
                  children: (
                    <div className="space-y-3">
                      <div className="w-56">
                        <div className="mb-1 text-xs text-zinc-500">代码语言标识 (code_lang)</div>
                        <Input
                          placeholder="如 go / javascript / typescript / python / rust"
                          value={editorDraft.code_lang}
                          onChange={(e) =>
                            setEditorDraft((d) => (d ? { ...d, code_lang: e.target.value } : d))
                          }
                        />
                      </div>
                      <Input.TextArea
                        rows={18}
                        className="font-mono text-xs leading-6"
                        disabled={editorLoading}
                        placeholder="输入本节独立动手示例代码（可选）…"
                        value={editorDraft.code_sample}
                        onChange={(e) =>
                          setEditorDraft((d) => (d ? { ...d, code_sample: e.target.value } : d))
                        }
                      />
                    </div>
                  ),
                },
                {
                  key: "quiz",
                  label: "随堂测验 JSON",
                  children: (
                    <div className="space-y-2">
                      <div className="text-xs text-zinc-500">
                        格式：<code>[{`{"q":"题干","options":["A","B","C","D"],"answer":0,"explain":"解析"}`}]</code>
                      </div>
                      <Input.TextArea
                        rows={18}
                        className="font-mono text-xs leading-6"
                        disabled={editorLoading}
                        value={editorDraft.quiz_json}
                        onChange={(e) =>
                          setEditorDraft((d) => (d ? { ...d, quiz_json: e.target.value } : d))
                        }
                      />
                    </div>
                  ),
                },
              ]}
            />
          </div>
        )}
      </Drawer>

      {/* 新建 / 编辑章节元信息弹窗 */}
      <Modal
        open={itemModalOpen}
        title={itemDraft.id == null ? "新增学习章节" : "编辑章节信息"}
        okText="保存"
        cancelText="取消"
        confirmLoading={itemSaving}
        onOk={() => void saveItem()}
        onCancel={() => setItemModalOpen(false)}
      >
        <div className="space-y-3 pt-2">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-300">
                所属阶段
              </div>
              <Input
                placeholder="如 阶段一 · 地基与值语义"
                value={itemDraft.stage_name}
                onChange={(e) => setItemDraft((d) => ({ ...d, stage_name: e.target.value }))}
              />
            </div>
            <div>
              <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-300">
                章节标识 (item_key)
              </div>
              <Input
                placeholder="同模块唯一，如 golang-01"
                value={itemDraft.item_key}
                onChange={(e) => setItemDraft((d) => ({ ...d, item_key: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-300">
              章节标题 *
            </div>
            <Input
              placeholder="如 01 · 环境与工具链"
              value={itemDraft.title}
              onChange={(e) => setItemDraft((d) => ({ ...d, title: e.target.value }))}
            />
          </div>
          <div>
            <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-300">
              关联博客原文 URL（用于一键同步与原文跳转）
            </div>
            <Input
              placeholder="/blog/posts/golang-roadmap-01-toolchain/"
              value={itemDraft.article_url}
              onChange={(e) => setItemDraft((d) => ({ ...d, article_url: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-300">
                预计耗时（分钟）
              </div>
              <InputNumber
                className="w-full"
                min={1}
                max={600}
                value={itemDraft.est_minutes}
                onChange={(v) => setItemDraft((d) => ({ ...d, est_minutes: Number(v ?? 25) }))}
              />
            </div>
            <div>
              <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-300">
                排序值
              </div>
              <InputNumber
                className="w-full"
                value={itemDraft.sort_order}
                onChange={(v) => setItemDraft((d) => ({ ...d, sort_order: Number(v ?? 0) }))}
              />
            </div>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <Switch
              checked={itemDraft.enabled}
              onChange={(checked) => setItemDraft((d) => ({ ...d, enabled: checked }))}
            />
            <span className="text-xs text-zinc-600 dark:text-zinc-300">在 C 端展示该章节</span>
          </div>
        </div>
      </Modal>

      {/* JSON 批量导入弹窗 */}
      <Modal
        open={importOpen}
        width={680}
        title="JSON 批量导入学习模块与章节"
        okText="开始导入"
        cancelText="取消"
        confirmLoading={importBusy}
        onOk={() => void submitImport()}
        onCancel={() => setImportOpen(false)}
      >
        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>按 code / item_key 幂等更新，不会丢失已有用户的学习进度。</span>
            <Button size="small" type="link" onClick={() => setImportText(SAMPLE_IMPORT_JSON)}>
              填入示例模板
            </Button>
          </div>
          <Input.TextArea
            rows={14}
            className="font-mono text-xs"
            placeholder='{"modules": [{"code": "...", "title": "...", "items": [...]}]}'
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  )
}
