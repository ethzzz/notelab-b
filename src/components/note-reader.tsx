"use client"
/**
 * B 端笔记 / PRD 统一阅读器（阅读体验与 C 端 /tools/md-reader 保持一致）：
 * - 独立 Marked 实例（gfm: true, breaks: false）+ DOMPurify 消毒（允许任务列表 checkbox、禁内联 style）
 * - 正文通过 articleRef 命令式写入与 DOM 增强（标题锚点 / 宽表横滚 / 深底 highlight.js 代码块与复制 / 破图兜底 / 外链新开）
 * - 顶部阅读进度条（短文/滚底自动满 100%）+ 右侧 Sticky 自动目录（H1–H3，滚到底高亮末项，宽窄屏均可开关）
 * - 文内搜索（TreeWalker <mark> 高亮 + 上/下一个跳转 + 500 处上限 + Enter/Shift+Enter/Esc）
 * - 打印 / 存 PDF（仅输出正文区域，隐藏后台外壳/工具栏/搜索高亮/代码栏）
 * - 支持两种来源：已入库笔记（编辑 / 下载 / 新标签页）与本地直开 .md 文件（保存为笔记 / 转为编辑 / 切换本地 .md）
 * - 保留 B 端实用体验：图片点击灯箱放大、一键复制 Markdown 源码、回到顶部悬浮钮、亮/深双主题适配
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type MouseEvent } from "react"
import { createPortal } from "react-dom"
import DOMPurify from "dompurify"
import { Marked } from "marked"
import hljs from "highlight.js/lib/common"
import {
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  PenLine,
  Printer,
  Save,
  Search,
  X,
} from "lucide-react"
import { copyText } from "@/lib/clipboard"
import { toast } from "@/lib/toast"
import styles from "./note-reader.module.css"

export type ReaderDocType = "note" | "prd"

export type NoteViewData = {
  /** 已入库文档为正整数；本地直开未入库的 .md 文档为 null */
  id: number | null
  title: string
  md: string
  updated_at: string
  created_at?: string
  size_bytes?: number
  /** 是否为本地直接打开的 .md 文件 */
  isLocalFile?: boolean
  /** 本地原始文件名（含 .md 后缀） */
  fileName?: string
}

type TocItem = { id: string; text: string; level: number }

const MAX_MARKS = 500

/** 独立 Marked 实例，避免污染全局 marked（编辑器实时预览仍需 breaks: true） */
const readerMarked = new Marked({ gfm: true, breaks: false })

function mdToHtml(md: string): string {
  try {
    const raw = readerMarked.parse(md, { async: false }) as string
    return DOMPurify.sanitize(raw, {
      ADD_TAGS: ["input"],
      ADD_ATTR: ["checked", "disabled", "id", "align", "start"],
      FORBID_ATTR: ["style"],
    })
  } catch {
    return "<p>Markdown 解析失败，请检查文档内容。</p>"
  }
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(2)} MB`
}

/** 中英混排的粗略字数与阅读时长（与 C 端一致：中文 350 字/分、英文 220 词/分） */
function docStats(text: string) {
  const cjk = (text.match(/[\u3400-\u4dbf\u4e00-\u9fff]/g) || []).length
  const latin = (text.replace(/[\u3400-\u4dbf\u4e00-\u9fff]/g, " ").match(/[A-Za-z0-9][A-Za-z0-9_'’-]*/g) || []).length
  const minutes = Math.max(1, Math.round(cjk / 350 + latin / 220))
  return { total: cjk + latin, minutes }
}

function slugify(text: string): string {
  const s = text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-")
    .slice(0, 60)
  return s || "section"
}

/** 打印 / 存 PDF：仅输出当前文章正文，隐藏后台侧栏/顶栏/工具栏/代码栏/搜索高亮 */
const PRINT_CSS = `
@page { size: A4; margin: 18mm 16mm; }
@layer base {
  @media print {
    html, body { margin: 0 !important; padding: 0 !important; height: auto !important; background: #fff !important; }
    body * { visibility: hidden !important; }
    [data-note-reader-article], [data-note-reader-article] * { visibility: visible !important; }
    body *:has([data-note-reader-article]) {
      position: static !important; overflow: visible !important;
      margin: 0 !important; padding: 0 !important; border: 0 !important;
      height: auto !important; min-height: 0 !important; max-height: none !important;
      background: transparent !important; box-shadow: none !important;
    }
    body *:has([data-note-reader-article]) > *:not([data-note-reader-article]):not(:has([data-note-reader-article])):not(style) {
      display: none !important;
    }
    [data-note-reader-article] {
      width: 100% !important; max-width: none !important;
      font-size: 11.5pt !important; color: #000 !important;
    }
    [data-note-reader-article] a { color: #000 !important; text-decoration: underline; }
    [data-note-reader-article] mark { background: transparent !important; color: inherit !important; }
    [data-note-reader-article] [data-code-bar] { display: none !important; }
    [data-note-reader-article] pre,
    [data-note-reader-article] table,
    [data-note-reader-article] img { break-inside: avoid; }
  }
}
`

export default function NoteReader({
  view,
  entity,
  icon: Icon,
  onBack,
  onEdit,
  onDownload,
  onOpenNewTab,
  onSaveLocal,
  savingLocal = false,
  onOpenLocalFile,
}: {
  view: NoteViewData
  type?: ReaderDocType
  entity: string
  icon: ComponentType<{ size?: number; className?: string }>
  onBack: () => void
  onEdit?: () => void
  onDownload?: () => void
  onOpenNewTab?: () => void
  /** 本地 .md 预览态：直接保存入库 */
  onSaveLocal?: () => void
  savingLocal?: boolean
  /** 本地 .md 预览态：快速切换打开另一份本地 .md */
  onOpenLocalFile?: () => void
}) {
  const [toc, setToc] = useState<TocItem[]>([])
  const [tocOpenMobile, setTocOpenMobile] = useState(false)
  const [tocCollapsedDesktop, setTocCollapsedDesktop] = useState(false)
  const [activeHead, setActiveHead] = useState(0)
  const [progress, setProgress] = useState(0)
  const [showBackTop, setShowBackTop] = useState(false)

  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [matches, setMatches] = useState({ count: 0, active: 0, capped: false })

  const [copiedMd, setCopiedMd] = useState(false)
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null)

  const articleRef = useRef<HTMLElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const tocElsRef = useRef<HTMLElement[]>([])
  const marksRef = useRef<HTMLElement[]>([])
  const copyTimer = useRef<number | null>(null)
  const copyMdTimer = useRef<number | null>(null)

  const isEmpty = !view.md.trim()
  const html = useMemo(() => (isEmpty ? "" : mdToHtml(view.md)), [isEmpty, view.md])
  const stats = useMemo(() => docStats(view.md), [view.md])
  const byteSize = useMemo(
    () => (view.size_bytes != null ? view.size_bytes : new Blob([view.md]).size),
    [view.md, view.size_bytes],
  )
  const displayTitle = view.isLocalFile && view.fileName ? view.fileName : view.title

  useEffect(
    () => () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
      if (copyMdTimer.current !== null) window.clearTimeout(copyMdTimer.current)
    },
    [],
  )

  // 切换文档时复位搜索与移动端目录
  useEffect(() => {
    setSearchOpen(false)
    setQuery("")
    setTocOpenMobile(false)
    setLightbox(null)
  }, [view.id, view.fileName, view.title, view.md])

  // 灯箱按 Esc 关闭
  useEffect(() => {
    if (!lightbox) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightbox(null)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [lightbox])

  /* ---------------- 正文写入 + DOM 增强（对齐 C 端） ---------------- */
  useEffect(() => {
    const article = articleRef.current
    if (!article || isEmpty) {
      setToc([])
      tocElsRef.current = []
      return
    }

    // 命令式写入 innerHTML，避免 React 重渲染冲掉目录锚点、代码高亮和搜索标记
    article.innerHTML = html

    // 破图兜底：本地 .md 里的相对路径图片常无法加载，第一时间挂 capture 监听
    const replaceBroken = (img: HTMLImageElement) => {
      if (!img.isConnected) return
      const span = document.createElement("span")
      span.className = styles.imgFallback
      span.textContent = `图片无法加载${img.alt ? `：${img.alt}` : ""}`
      img.replaceWith(span)
    }
    const onImgError = (e: Event) => {
      if (e.target instanceof HTMLImageElement) replaceBroken(e.target)
    }
    article.addEventListener("error", onImgError, true)

    // 外链新标签页安全打开
    article.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((a) => {
      const href = a.getAttribute("href") || ""
      if (/^https?:\/\//i.test(href)) {
        a.target = "_blank"
        a.rel = "noopener noreferrer nofollow"
      }
    })

    // 标题分配稳定 id，并收集 H1–H3 为目录
    const used = new Set<string>()
    const items: TocItem[] = []
    const els: HTMLElement[] = []
    article.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6").forEach((h) => {
      const level = Number(h.tagName.slice(1))
      const base = h.id || slugify(h.textContent || "")
      let id = base
      let n = 2
      while (used.has(id)) id = `${base}-${n++}`
      used.add(id)
      h.id = id
      if (level <= 3) {
        items.push({ id, text: (h.textContent || "").trim() || "(无标题)", level })
        els.push(h)
      }
    })
    tocElsRef.current = els
    setToc(items)

    // 宽表格横向滚动包装
    article.querySelectorAll("table").forEach((table) => {
      const wrap = document.createElement("div")
      wrap.className = styles.tableWrap
      table.replaceWith(wrap)
      wrap.append(table)
    })

    // 代码块：固定深底 + highlight.js 高亮 + 语言栏 + 一键复制按钮
    article.querySelectorAll<HTMLElement>("pre > code").forEach((code) => {
      const pre = code.parentElement
      if (!pre) return
      const lang = (code.className.match(/language-([\w-]+)/i)?.[1] || "").toLowerCase()
      const text = code.textContent || ""
      if (lang && text.length <= 200_000 && hljs.getLanguage(lang)) {
        code.innerHTML = hljs.highlight(text, { language: lang, ignoreIllegals: true }).value
        code.classList.add("hljs")
      }
      const wrap = document.createElement("div")
      wrap.className = styles.codeBlock
      wrap.dataset.codeBlock = "1"
      const bar = document.createElement("div")
      bar.className = styles.codeBar
      bar.dataset.codeBar = "1"
      const label = document.createElement("span")
      label.className = styles.codeLang
      label.textContent = lang || "text"
      const copy = document.createElement("button")
      copy.type = "button"
      copy.className = styles.codeCopy
      copy.dataset.copyCode = "1"
      copy.textContent = "复制"
      bar.append(label, copy)
      pre.replaceWith(wrap)
      wrap.append(bar, pre)
    })

    // 图片：坏图立即兜底，其余延迟加载并允许点击放大灯箱
    article.querySelectorAll<HTMLImageElement>("img").forEach((img) => {
      if (img.complete && img.naturalWidth === 0) {
        replaceBroken(img)
        return
      }
      img.loading = "lazy"
      img.decoding = "async"
    })

    return () => article.removeEventListener("error", onImgError, true)
  }, [html, isEmpty])

  /* ---------------- 阅读进度 + 目录高亮跟随 ---------------- */
  useEffect(() => {
    const article = articleRef.current
    if (!article || isEmpty) {
      setProgress(0)
      setShowBackTop(false)
      return
    }
    let raf = 0

    const update = () => {
      raf = 0
      const st = window.scrollY
      const viewport = window.innerHeight
      const articleTop = article.getBoundingClientRect().top + st
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - viewport)
      const denom = Math.max(1, article.offsetHeight - viewport)
      // 文档不足一屏或滚动到最底部时进度收满 100%
      const pct =
        article.offsetHeight <= viewport + 1 || st >= maxScroll - 1
          ? 100
          : Math.round(((st - articleTop) / denom) * 100)
      setProgress(Math.max(0, Math.min(100, pct)))
      setShowBackTop(st > 420)

      // 56px Admin Header + 余量
      const threshold = 156
      let activeIdx = 0
      tocElsRef.current.forEach((el, i) => {
        if (el.getBoundingClientRect().top <= threshold) activeIdx = i
      })
      if (pct >= 99 && tocElsRef.current.length) activeIdx = tocElsRef.current.length - 1
      setActiveHead(activeIdx)
    }

    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update)
    }

    window.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("resize", onScroll)
    update()
    return () => {
      if (raf) cancelAnimationFrame(raf)
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("resize", onScroll)
    }
  }, [isEmpty, toc])

  /* ---------------- 文内搜索（对齐 C 端 TreeWalker + <mark>） ---------------- */
  const clearMarks = useCallback(() => {
    const article = articleRef.current
    if (!article) return
    for (const mark of marksRef.current) {
      const parent = mark.parentNode
      if (parent) parent.replaceChild(document.createTextNode(mark.textContent || ""), mark)
    }
    marksRef.current = []
    article.normalize()
  }, [])

  const jumpToMatch = useCallback((index: number) => {
    const marks = marksRef.current
    if (!marks.length) return
    const i = ((index % marks.length) + marks.length) % marks.length
    marks.forEach((m, j) => m.classList.toggle(styles.hitActive, j === i))
    setMatches((v) => ({ ...v, active: i + 1 }))
    marks[i].scrollIntoView({ block: "center", behavior: "smooth" })
  }, [])

  useEffect(() => {
    clearMarks()
    setMatches({ count: 0, active: 0, capped: false })
    if (isEmpty || !query.trim()) return
    const article = articleRef.current
    if (!article) return

    const needle = query.trim()
    const lower = needle.toLowerCase()
    const marks: HTMLElement[] = []
    const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const p = node.parentElement
        if (!p || p.closest("script,style,noscript,[data-code-bar]")) return NodeFilter.FILTER_REJECT
        return node.nodeValue && node.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
      },
    })
    const nodes: Text[] = []
    while (walker.nextNode()) nodes.push(walker.currentNode as Text)

    for (const node of nodes) {
      if (marks.length >= MAX_MARKS) break
      const text = node.nodeValue || ""
      const hay = text.toLowerCase()
      let idx = hay.indexOf(lower)
      if (idx < 0) continue
      let last = 0
      const frag = document.createDocumentFragment()
      while (idx >= 0 && marks.length < MAX_MARKS) {
        frag.append(text.slice(last, idx))
        const mark = document.createElement("mark")
        mark.className = styles.hit
        mark.textContent = text.slice(idx, idx + needle.length)
        frag.append(mark)
        marks.push(mark)
        last = idx + needle.length
        idx = hay.indexOf(lower, last)
      }
      frag.append(text.slice(last))
      node.replaceWith(frag)
    }

    marksRef.current = marks
    setMatches({ count: marks.length, active: marks.length ? 1 : 0, capped: marks.length >= MAX_MARKS })
    if (marks.length) jumpToMatch(0)
  }, [clearMarks, html, isEmpty, jumpToMatch, query])

  useEffect(() => {
    if (searchOpen) searchRef.current?.focus()
  }, [searchOpen])

  const closeSearch = useCallback(() => {
    setSearchOpen(false)
    setQuery("")
  }, [])

  const goHeading = useCallback((id: string) => {
    const el = articleRef.current?.querySelector<HTMLElement>(`#${CSS.escape(id)}`)
    el?.scrollIntoView({ block: "start", behavior: "smooth" })
    setTocOpenMobile(false)
  }, [])

  const toggleToc = useCallback(() => {
    if (typeof window !== "undefined" && window.innerWidth >= 1280) {
      setTocCollapsedDesktop((v) => !v)
    } else {
      setTocOpenMobile((v) => !v)
    }
  }, [])

  const onCopySource = useCallback(async () => {
    const ok = await copyText(view.md || "")
    if (ok) {
      setCopiedMd(true)
      toast.success("已复制 Markdown 源码")
      if (copyMdTimer.current !== null) window.clearTimeout(copyMdTimer.current)
      copyMdTimer.current = window.setTimeout(() => setCopiedMd(false), 1800)
    } else {
      toast.error("复制失败")
    }
  }, [view.md])

  const onArticleClick = (e: MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement
    // 1. 代码块复制按钮
    const btn = target.closest<HTMLButtonElement>("[data-copy-code]")
    if (btn) {
      const block = btn.closest<HTMLElement>("[data-code-block]")
      const code = block?.querySelector("code")
      if (!code) return
      void copyText(code.textContent || "").then((ok) => {
        btn.textContent = ok ? "已复制" : "复制失败"
        if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
        copyTimer.current = window.setTimeout(() => {
          btn.textContent = "复制"
        }, 1500)
      })
      return
    }
    // 2. 图片点击灯箱放大
    if (target instanceof HTMLImageElement && target.src) {
      setLightbox({ src: target.src, alt: target.alt || "" })
    }
  }

  return (
    <div className={styles.root} data-note-reader-root>
      <style>{PRINT_CSS}</style>

      {/* 顶部细阅读进度条 */}
      <div className={styles.progress} aria-hidden="true">
        <span className={styles.progressBar} style={{ width: `${progress}%` }} />
      </div>

      {/* 工具栏：左返回 + 标题/元信息，右阅读与文档操作 */}
      <div className={styles.toolbar}>
        <div className={styles.fileMeta}>
          <button type="button" className={styles.btn} onClick={onBack}>
            <ArrowLeft size={14} /> 返回列表
          </button>
          <Icon size={16} className={styles.fileIcon} />
          <span className={styles.fileName} title={displayTitle}>
            {displayTitle}
          </span>
          {view.isLocalFile && <span className={styles.localBadge}>本地 .md</span>}
          <span className={styles.fileStats}>
            {formatBytes(byteSize)} · {stats.total.toLocaleString()} 字 · 约 {stats.minutes} 分钟
            {!view.isLocalFile && view.updated_at ? ` · 更新于 ${view.updated_at}` : ""}
          </span>
        </div>

        <div className={styles.tools}>
          <button
            type="button"
            className={tocOpenMobile ? `${styles.btn} ${styles.btnActive}` : styles.btn}
            onClick={toggleToc}
            aria-pressed={tocOpenMobile || !tocCollapsedDesktop}
          >
            目录
          </button>
          <button
            type="button"
            className={searchOpen ? `${styles.btn} ${styles.btnActive}` : styles.btn}
            onClick={() => {
              if (searchOpen) closeSearch()
              else setSearchOpen(true)
            }}
            aria-pressed={searchOpen}
          >
            <Search size={14} /> 搜索
          </button>
          <button type="button" className={styles.btn} onClick={() => window.print()}>
            <Printer size={14} /> 打印 / 存 PDF
          </button>
          <button type="button" className={styles.btn} onClick={onCopySource}>
            {copiedMd ? <Check size={14} /> : <Copy size={14} />}
            {copiedMd ? "已复制" : "复制源码"}
          </button>

          {view.isLocalFile ? (
            <>
              {onOpenLocalFile && (
                <button type="button" className={styles.btn} onClick={onOpenLocalFile}>
                  <FolderOpen size={14} /> 打开 .md
                </button>
              )}
              {onEdit && (
                <button type="button" className={styles.btn} onClick={onEdit}>
                  <PenLine size={14} /> 转为编辑
                </button>
              )}
              {onSaveLocal && (
                <button
                  type="button"
                  className={styles.btnPrimary}
                  disabled={savingLocal}
                  onClick={onSaveLocal}
                >
                  <Save size={14} /> {savingLocal ? "保存中…" : `保存为${entity}`}
                </button>
              )}
            </>
          ) : (
            <>
              {onOpenNewTab && (
                <button type="button" className={styles.btn} onClick={onOpenNewTab}>
                  <ExternalLink size={14} /> 新标签页
                </button>
              )}
              {onDownload && (
                <button type="button" className={styles.btn} onClick={onDownload}>
                  <Download size={14} /> 下载
                </button>
              )}
              {onEdit && (
                <button type="button" className={styles.btnPrimary} onClick={onEdit}>
                  <PenLine size={14} /> 编辑
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* 文内搜索栏 */}
      {searchOpen && (
        <div className={styles.searchBar}>
          <Search size={14} className={styles.searchIcon} aria-hidden="true" />
          <input
            ref={searchRef}
            className={styles.searchInput}
            value={query}
            placeholder="在正文中搜索…"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault()
                if (matches.count) jumpToMatch(e.shiftKey ? matches.active - 2 : matches.active)
              } else if (e.key === "Escape") {
                e.preventDefault()
                closeSearch()
              }
            }}
          />
          <span className={styles.searchCount}>
            {matches.count ? `${matches.active}/${matches.count}` : query.trim() ? "无命中" : ""}
            {matches.capped ? "（仅标记前 500 处）" : ""}
          </span>
          <button
            type="button"
            className={styles.iconBtn}
            aria-label="上一个匹配"
            disabled={!matches.count}
            onClick={() => jumpToMatch(matches.active - 2)}
          >
            <ChevronUp size={15} />
          </button>
          <button
            type="button"
            className={styles.iconBtn}
            aria-label="下一个匹配"
            disabled={!matches.count}
            onClick={() => jumpToMatch(matches.active)}
          >
            <ChevronDown size={15} />
          </button>
          <button type="button" className={styles.iconBtn} aria-label="关闭搜索" onClick={closeSearch}>
            <X size={15} />
          </button>
        </div>
      )}

      {/* 正文 + 右侧 Sticky 目录 */}
      {isEmpty ? (
        <div className={styles.emptyArticle}>这篇{entity}还是空的，点右上角「编辑」开始写点什么吧。</div>
      ) : (
        <div className={styles.layout} data-toc-collapsed={tocCollapsedDesktop ? "true" : "false"}>
          <article
            ref={articleRef}
            className={styles.article}
            data-note-reader-article
            onClick={onArticleClick}
          />
          <aside className={styles.toc} data-open={tocOpenMobile ? "true" : "false"}>
            <div className={styles.tocHead}>目录</div>
            {toc.length ? (
              <ol className={styles.tocList}>
                {toc.map((h, i) => (
                  <li key={h.id} data-level={h.level}>
                    <button
                      type="button"
                      className={i === activeHead ? `${styles.tocLink} ${styles.tocActive}` : styles.tocLink}
                      onClick={() => goHeading(h.id)}
                    >
                      {h.text}
                    </button>
                  </li>
                ))}
              </ol>
            ) : (
              <p className={styles.tocEmpty}>本文没有一至三级标题</p>
            )}
          </aside>
        </div>
      )}

      {/* 回到顶部悬浮钮 */}
      {showBackTop && (
        <button
          type="button"
          className={styles.backTop}
          aria-label="回到顶部"
          title="回到顶部"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        >
          <ArrowUp size={16} />
        </button>
      )}

      {/* 图片灯箱 */}
      {lightbox &&
        typeof document !== "undefined" &&
        createPortal(
          <div className={styles.lightbox} role="dialog" aria-modal="true" onClick={() => setLightbox(null)}>
            <button
              type="button"
              className={styles.lightboxClose}
              aria-label="关闭图片预览"
              onClick={() => setLightbox(null)}
            >
              <X size={18} />
            </button>
            <img
              src={lightbox.src}
              alt={lightbox.alt}
              className={styles.lightboxImg}
              onClick={(e) => e.stopPropagation()}
            />
            {lightbox.alt && <div className={styles.lightboxCaption}>{lightbox.alt}</div>}
          </div>,
          document.body,
        )}
    </div>
  )
}
