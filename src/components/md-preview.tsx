"use client"
// Markdown **渲染**（预览）—— 与编辑器拆开，理由有两条，都不是洁癖：
//   1) 查看态 / 列表页只需要渲染，不需要编辑器。两者同文件时，「只想渲染」的页面
//      会被一起拖进编辑器那条依赖链（现在多了 turndown）；
//   2) 渲染是**可以 SSR** 的轻量逻辑，而编辑器必须 ssr:false ——
//      混在一个模块里就没法规格化地「只懒加载编辑器」。
//
// 预览长什么样只有这一处定义：编辑器（md-editor-impl）与阅读器（note-reader）都从这里取，
// 所以改排版只改 MD_BODY_CSS、改渲染规则只改 parseMarkdown。
import DOMPurify from "dompurify"
import { Marked, Renderer, marked } from "marked"
import { useMemo, type MouseEvent } from "react"
import { highlightToHtml } from "@/components/doc/highlight"
import { copyText } from "@/lib/clipboard"
import { toast } from "@/lib/toast"

marked.setOptions({ gfm: true, breaks: true })

export type MdHeading = {
	id: string
	depth: number
	text: string
}

export type MdStats = {
	words: number
	minutes: number
	codeBlocks: number
	headings: number
}

export type MdDocument = {
	html: string
	headings: MdHeading[]
	stats: MdStats
}

const CALLOUT_META: Record<string, { kind: string; icon: string; label: string }> = {
	NOTE: { kind: "note", icon: "ℹ", label: "说明" },
	TIP: { kind: "tip", icon: "✦", label: "技巧" },
	IMPORTANT: { kind: "important", icon: "◆", label: "重要" },
	WARNING: { kind: "warning", icon: "▲", label: "注意" },
	CAUTION: { kind: "caution", icon: "✕", label: "警示" },
}

const CALLOUT_RE = /^(\s*<p>)\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:<br\s*\/?>|\r?\n|[ \t]*)([\s\S]*?)(<\/p>)/i

const defaultTableRenderer = new Renderer()

function stripHtmlTags(html: string): string {
	return html.replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim()
}

function makeHeadingId(text: string, used: Set<string>): string {
	const base =
		text
			.trim()
			.toLowerCase()
			.replace(/[^\u4e00-\u9fa5a-z0-9\s-]/g, "")
			.replace(/\s+/g, "-")
			.replace(/-+/g, "-")
			.replace(/^-|-$/g, "") || "section"
	let id = `md-${base}`
	let n = 2
	while (used.has(id)) id = `md-${base}-${n++}`
	used.add(id)
	return id
}

function safeLangLabel(raw?: string): string {
	return String(raw || "").trim().toLowerCase().replace(/[^a-z0-9+#.-]/g, "").slice(0, 20)
}

/** 估算中英混排字数与阅读时长（用于阅读器头部元信息） */
export function computeMdStats(md: string, headingsCount = 0, codeBlocks = 0): MdStats {
	const plain = (md || "")
		.replace(/```[\s\S]*?```/g, " ")
		.replace(/`[^`]*`/g, " ")
		.replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/[#>*_~\-|]/g, " ")
	const cjk = (plain.match(/[\u4e00-\u9fa5\u3040-\u30ff\uac00-\ud7af]/g) || []).length
	const latin = (plain.replace(/[\u4e00-\u9fa5\u3040-\u30ff\uac00-\ud7af]/g, " ").match(/[a-zA-Z0-9_]+/g) || []).length
	const words = cjk + latin
	const minutes = words === 0 ? 0 : Math.max(1, Math.ceil(words / 350))
	return { words, minutes, codeBlocks, headings: headingsCount }
}

/**
 * 完整解析 Markdown：返回消毒后的 HTML + 目录标题列表 + 字数/时长统计。
 *
 * ⚠️ 约束：每个 Markdown 顶层块仍严格产出 **1 个顶层 DOM 元素**
 *    （code → `<div class="md-code">`, table → `<div class="md-table-wrap">`,
 *     callout → `<blockquote class="md-callout ...">`），确保 md-editor-impl 的
 *    `computeBlockStarts` 块级滚动同步 1:1 对齐。
 */
export function renderMdDocument(md: string): MdDocument {
	const src = md || ""
	const headings: MdHeading[] = []
	const usedIds = new Set<string>()
	let codeBlocks = 0

	try {
		const instance = new Marked({ gfm: true, breaks: true })
		instance.use({
			renderer: {
				heading(token) {
					const inner = this.parser.parseInline(token.tokens)
					const plain = stripHtmlTags(inner) || token.text.trim()
					const id = makeHeadingId(plain, usedIds)
					headings.push({ id, depth: token.depth, text: plain })
					return `<h${token.depth} id="${id}">${inner}</h${token.depth}>\n`
				},
				code({ text, lang }) {
					codeBlocks += 1
					const { html: highlighted, lang: resolved } = highlightToHtml(text, lang)
					const displayLang = safeLangLabel(lang) || resolved || "text"
					const cls = `hljs${resolved ? ` language-${resolved}` : ""}`
					return (
						`<div class="md-code" data-lang="${displayLang}">` +
						`<div class="md-code-head">` +
						`<span class="md-code-left">` +
						`<span class="md-code-dots" aria-hidden="true"><i></i><i></i><i></i></span>` +
						`<span class="md-code-lang">${displayLang}</span>` +
						`</span>` +
						`<button type="button" class="md-code-copy" data-copy>复制</button>` +
						`</div>` +
						`<pre><code class="${cls}">${highlighted}</code></pre>` +
						`</div>\n`
					)
				},
				blockquote(token) {
					const inner = this.parser.parse(token.tokens)
					const m = inner.match(CALLOUT_RE)
					if (m) {
						const meta = CALLOUT_META[m[2].toUpperCase()]
						if (meta) {
							const restFirst = m[3].trim() ? `${m[1]}${m[3]}${m[4]}` : ""
							const body = restFirst + inner.slice(m[0].length)
							return (
								`<blockquote class="md-callout md-callout-${meta.kind}" data-callout="${meta.kind}">` +
								`<div class="md-callout-title"><span class="md-callout-icon" aria-hidden="true">${meta.icon}</span><span>${meta.label}</span></div>` +
								`<div class="md-callout-body">${body}</div>` +
								`</blockquote>\n`
							)
						}
					}
					return `<blockquote>\n${inner}</blockquote>\n`
				},
				table(token) {
					const tableHtml = defaultTableRenderer.table.call(this, token)
					return `<div class="md-table-wrap">${tableHtml}</div>\n`
				},
			},
		})

		const rawHtml = instance.parse(src) as string
		const html =
			typeof DOMPurify?.sanitize === "function"
				? DOMPurify.sanitize(rawHtml, {
						ADD_ATTR: ["data-copy", "data-lang", "data-callout", "aria-hidden"],
					})
				: ""
		return {
			html,
			headings,
			stats: computeMdStats(src, headings.length, codeBlocks),
		}
	} catch {
		return {
			html: "",
			headings: [],
			stats: computeMdStats(src, 0, 0),
		}
	}
}

/** md → 消毒后的 HTML（供编辑器实时预览等纯 HTML 场景使用） */
export function renderMd(md: string): string {
	return renderMdDocument(md).html
}

/**
 * 每个**顶层块**在源码里的起始行（1 基），用于编辑区与预览的滚动联动。
 *
 * 为什么不做「滚动百分比同步」：Markdown 源码行数与渲染后的高度**不是线性关系** ——
 * 一段长文本源码 1 行、渲染后折成 4 行；一个 30 行的代码块两边都占 30 行。
 * 按百分比同步，长文会越滚越偏。按「块」对齐，误差最多一个块。
 *
 * ⚠️ 返回数组必须与渲染出的**顶层子元素**一一对应，所以要跳过不产生 DOM 的 token：
 *    `space`（空行）与 `def`（链接定义）。渲染侧按同样顺序给元素打 `data-src-line`。
 * ⚠️ `html` 块可能一次产出多个元素，会让后续索引错位 —— 笔记里极少见，暂不处理。
 */
export function computeBlockStarts(md: string): number[] {
	const nl = (s: string) => (s.match(/\n/g) ?? []).length
	let tokens: { type: string; raw: string }[] = []
	try {
		tokens = marked.lexer(md || "") as unknown as { type: string; raw: string }[]
	} catch (e) {
		// 不静默：返回空会让编辑器的滚动联动失去全部块锚点（退化成比例同步）
		console.warn("[md-preview] computeBlockStarts 解析失败：", e)
		return []
	}
	const out: number[] = []
	let line = 1
	for (const t of tokens) {
		if (t.type === "space" || t.type === "def") {
			line += nl(t.raw)
			continue
		}
		out.push(line)
		line += nl(t.raw)
	}
	return out
}

/**
 * 预览区排版与配色样式（深浅色主题自适应 + 支持外层阅读主题通过 CSS 变量覆盖）。
 *
 * 设计要点：
 * - 告别纯黑白灰：标题带渐变色装饰线/左色条、行内代码用玫瑰品红高辨识度点缀、
 *   代码块带彩色语法高亮与语义语言标、GFM Callout 五色提示卡、表格微着色表头与斑马纹。
 * - 所有颜色均走 CSS 变量，既可直接独立用于编辑态预览，也可由 NoteReader 一键切换多套阅读纸感主题。
 */
export const MD_BODY_CSS = `
.md-body{
  --md-accent:#4f46e5;
  --md-accent-2:#0ea5e9;
  --md-accent-soft:rgba(79,70,229,.08);
  --md-accent-border:rgba(79,70,229,.28);
  --md-text:#27272a;
  --md-head:#18181b;
  --md-h3:#3730a3;
  --md-h4:#0f766e;
  --md-muted:#64748b;
  --md-line:rgba(100,116,139,.18);
  --md-line-strong:rgba(100,116,139,.28);
  --md-inline-bg:rgba(219,39,119,.08);
  --md-inline-fg:#be185d;
  --md-inline-border:rgba(219,39,119,.18);
  --md-code-bg:#f8fafc;
  --md-code-head:#f1f5f9;
  --md-code-border:rgba(100,116,139,.2);
  --md-quote-bg:linear-gradient(90deg,rgba(79,70,229,.07),rgba(14,165,233,.03) 75%,transparent);
  --md-quote-text:#475569;
  --md-table-head:rgba(79,70,229,.07);
  --md-table-stripe:rgba(100,116,139,.035);
  --md-table-hover:rgba(79,70,229,.055);
  --md-mark-bg:rgba(250,204,21,.34);
  --md-mark-fg:#713f12;
  font-size:var(--md-font-size,15px);
  line-height:1.82;
  color:var(--md-text);
  word-break:break-word;
  letter-spacing:.008em;
}
.dark .md-body{
  --md-accent:#818cf8;
  --md-accent-2:#38bdf8;
  --md-accent-soft:rgba(129,140,248,.14);
  --md-accent-border:rgba(129,140,248,.38);
  --md-text:#e4e4e7;
  --md-head:#f4f4f5;
  --md-h3:#c7d2fe;
  --md-h4:#5eead4;
  --md-muted:#94a3b8;
  --md-line:rgba(255,255,255,.11);
  --md-line-strong:rgba(255,255,255,.2);
  --md-inline-bg:rgba(244,114,182,.14);
  --md-inline-fg:#f472b6;
  --md-inline-border:rgba(244,114,182,.26);
  --md-code-bg:#161b22;
  --md-code-head:#1e2530;
  --md-code-border:rgba(255,255,255,.12);
  --md-quote-bg:linear-gradient(90deg,rgba(129,140,248,.13),rgba(56,189,248,.04) 75%,transparent);
  --md-quote-text:#cbd5e1;
  --md-table-head:rgba(129,140,248,.13);
  --md-table-stripe:rgba(255,255,255,.028);
  --md-table-hover:rgba(129,140,248,.1);
  --md-mark-bg:rgba(250,204,21,.24);
  --md-mark-fg:#fef08a;
}

/* ---- 标题层级：渐变下划线 / 左色条 / 色彩区分 ---- */
.md-body h1,.md-body h2,.md-body h3,.md-body h4,.md-body h5,.md-body h6{
  color:var(--md-head);
  line-height:1.38;
  scroll-margin-top:84px;
}
.md-body h1{
  position:relative;
  font-size:1.72em;
  font-weight:750;
  letter-spacing:-.02em;
  margin:1.35em 0 .6em;
  padding-bottom:.38em;
}
.md-body h1::after{
  content:"";
  position:absolute;
  left:0;right:0;bottom:0;
  height:2px;
  border-radius:999px;
  background:linear-gradient(90deg,var(--md-accent),var(--md-accent-2) 48%,var(--md-line) 100%);
}
.md-body h1:first-child,.md-body h2:first-child,.md-body h3:first-child{margin-top:.15em}
.md-body h2{
  position:relative;
  font-size:1.36em;
  font-weight:700;
  letter-spacing:-.012em;
  margin:1.75em 0 .62em;
  padding:0 0 .32em 13px;
  border-bottom:1px solid var(--md-line);
}
.md-body h2::before{
  content:"";
  position:absolute;
  left:0;
  top:.18em;
  bottom:.48em;
  width:4px;
  border-radius:999px;
  background:linear-gradient(180deg,var(--md-accent),var(--md-accent-2));
}
.md-body h3{
  font-size:1.15em;
  font-weight:650;
  color:var(--md-h3);
  margin:1.4em 0 .45em;
  padding-left:2px;
}
.md-body h4{
  font-size:1.02em;
  font-weight:650;
  color:var(--md-h4);
  margin:1.15em 0 .35em;
}
.md-body h5,.md-body h6{
  font-size:.95em;
  font-weight:600;
  color:var(--md-muted);
  margin:1em 0 .3em;
}

/* ---- 正文 / 段落 / 行内强调 ---- */
.md-body p{margin:.72em 0}
.md-body strong{font-weight:680;color:var(--md-head)}
.md-body em{font-style:italic}
.md-body del{color:var(--md-muted);text-decoration-color:rgba(244,63,94,.55)}
.md-body mark{background:var(--md-mark-bg);color:var(--md-mark-fg);padding:.08em .35em;border-radius:4px}
.md-body kbd{
  display:inline-block;
  padding:.1em .45em;
  font-size:.82em;
  line-height:1.4;
  font-family:ui-monospace,SFMono-Regular,Consolas,monospace;
  color:var(--md-head);
  background:var(--md-code-head);
  border:1px solid var(--md-line-strong);
  border-bottom-width:2px;
  border-radius:5px;
  box-shadow:inset 0 -1px 0 var(--md-line);
}

/* ---- 链接 ---- */
.md-body a{
  color:var(--md-accent);
  text-decoration:underline;
  text-decoration-color:var(--md-accent-border);
  text-underline-offset:3px;
  text-decoration-thickness:1.5px;
  transition:color .14s,background .14s,text-decoration-color .14s;
  border-radius:3px;
}
.md-body a:hover{
  color:var(--md-accent-2);
  text-decoration-color:currentColor;
  background:var(--md-accent-soft);
}

/* ---- 列表 & 任务列表 ---- */
.md-body ul,.md-body ol{padding-left:1.55em;margin:.6em 0}
/* Tailwind 的 preflight 把 list-style 重置成 none 了 —— 不显式恢复，列表会变成一坨缩进文字 */
.md-body ul{list-style:disc}
.md-body ol{list-style:decimal}
.md-body ul ul{list-style:circle;margin:.25em 0}
.md-body ul ul ul{list-style:square}
.md-body li{margin:.32em 0}
.md-body li>p{margin:.25em 0}
.md-body li::marker{color:var(--md-accent);font-weight:600}
.md-body input[type=checkbox]{
  margin-right:.48em;
  width:14px;height:14px;
  vertical-align:-2px;
  accent-color:var(--md-accent);
  cursor:default;
}

/* ---- 普通引用块 ---- */
.md-body blockquote{
  margin:1em 0;
  padding:.72em 1.05em;
  border-left:3.5px solid var(--md-accent);
  background:var(--md-quote-bg);
  color:var(--md-quote-text);
  border-radius:0 10px 10px 0;
}
.md-body blockquote>:first-child{margin-top:0}
.md-body blockquote>:last-child{margin-bottom:0}

/* ---- GFM Callout 五色提示卡 ---- */
.md-body blockquote.md-callout{
  padding:11px 15px;
  border-left-width:4px;
  border-radius:0 10px 10px 0;
  border-top:1px solid transparent;
  border-right:1px solid transparent;
  border-bottom:1px solid transparent;
  color:var(--md-text);
}
.md-body .md-callout-title{
  display:flex;
  align-items:center;
  gap:7px;
  font-size:.88em;
  font-weight:700;
  letter-spacing:.02em;
  margin-bottom:5px;
}
.md-body .md-callout-icon{
  display:inline-flex;
  align-items:center;
  justify-content:center;
  width:18px;height:18px;
  border-radius:999px;
  font-size:11px;
  line-height:1;
}
.md-body .md-callout-body>:first-child{margin-top:0}
.md-body .md-callout-body>:last-child{margin-bottom:0}

.md-body blockquote.md-callout-note{border-color:rgba(59,130,246,.22);border-left-color:#3b82f6;background:rgba(59,130,246,.07)}
.md-body .md-callout-note .md-callout-title{color:#1d4ed8}
.md-body .md-callout-note .md-callout-icon{background:rgba(59,130,246,.16);color:#1d4ed8}
.dark .md-body blockquote.md-callout-note{background:rgba(59,130,246,.12);border-color:rgba(96,165,250,.24);border-left-color:#60a5fa}
.dark .md-body .md-callout-note .md-callout-title,.dark .md-body .md-callout-note .md-callout-icon{color:#93c5fd}

.md-body blockquote.md-callout-tip{border-color:rgba(16,185,129,.24);border-left-color:#10b981;background:rgba(16,185,129,.07)}
.md-body .md-callout-tip .md-callout-title{color:#047857}
.md-body .md-callout-tip .md-callout-icon{background:rgba(16,185,129,.16);color:#047857}
.dark .md-body blockquote.md-callout-tip{background:rgba(16,185,129,.12);border-color:rgba(52,211,153,.24);border-left-color:#34d399}
.dark .md-body .md-callout-tip .md-callout-title,.dark .md-body .md-callout-tip .md-callout-icon{color:#6ee7b7}

.md-body blockquote.md-callout-important{border-color:rgba(139,92,246,.24);border-left-color:#8b5cf6;background:rgba(139,92,246,.07)}
.md-body .md-callout-important .md-callout-title{color:#6d28d9}
.md-body .md-callout-important .md-callout-icon{background:rgba(139,92,246,.16);color:#6d28d9}
.dark .md-body blockquote.md-callout-important{background:rgba(139,92,246,.13);border-color:rgba(167,139,250,.26);border-left-color:#a78bfa}
.dark .md-body .md-callout-important .md-callout-title,.dark .md-body .md-callout-important .md-callout-icon{color:#c4b5fd}

.md-body blockquote.md-callout-warning{border-color:rgba(245,158,11,.28);border-left-color:#f59e0b;background:rgba(245,158,11,.08)}
.md-body .md-callout-warning .md-callout-title{color:#b45309}
.md-body .md-callout-warning .md-callout-icon{background:rgba(245,158,11,.18);color:#b45309}
.dark .md-body blockquote.md-callout-warning{background:rgba(245,158,11,.12);border-color:rgba(251,191,36,.26);border-left-color:#fbbf24}
.dark .md-body .md-callout-warning .md-callout-title,.dark .md-body .md-callout-warning .md-callout-icon{color:#fcd34d}

.md-body blockquote.md-callout-caution{border-color:rgba(244,63,94,.26);border-left-color:#f43f5e;background:rgba(244,63,94,.07)}
.md-body .md-callout-caution .md-callout-title{color:#be123c}
.md-body .md-callout-caution .md-callout-icon{background:rgba(244,63,94,.16);color:#be123c}
.dark .md-body blockquote.md-callout-caution{background:rgba(244,63,94,.12);border-color:rgba(251,113,133,.26);border-left-color:#fb7185}
.dark .md-body .md-callout-caution .md-callout-title,.dark .md-body .md-callout-caution .md-callout-icon{color:#fda4af}

/* ---- 行内代码 ---- */
.md-body :not(pre)>code{
  background:var(--md-inline-bg);
  color:var(--md-inline-fg);
  border:1px solid var(--md-inline-border);
  padding:.12em .42em;
  border-radius:5px;
  font-size:.87em;
  font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;
  word-break:break-word;
}

/* ---- 代码块容器：顶部彩色圆点 + 语言标签 + 一键复制 ---- */
.md-body .md-code{
  margin:1.05em 0;
  border:1px solid var(--md-code-border);
  border-radius:11px;
  overflow:hidden;
  background:var(--md-code-bg);
  box-shadow:0 2px 10px rgba(15,23,42,.04);
}
.dark .md-body .md-code{box-shadow:0 4px 14px rgba(0,0,0,.22)}
.md-body .md-code-head{
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:10px;
  padding:7px 12px;
  background:var(--md-code-head);
  border-bottom:1px solid var(--md-code-border);
}
.md-body .md-code-left{display:inline-flex;align-items:center;gap:9px;min-width:0}
.md-body .md-code-dots{display:inline-flex;align-items:center;gap:5px}
.md-body .md-code-dots i{display:inline-block;width:9px;height:9px;border-radius:999px;font-style:normal}
.md-body .md-code-dots i:nth-child(1){background:#f87171}
.md-body .md-code-dots i:nth-child(2){background:#fbbf24}
.md-body .md-code-dots i:nth-child(3){background:#34d399}
.md-body .md-code-lang{
  display:inline-flex;
  align-items:center;
  padding:1px 8px;
  border-radius:999px;
  font-size:11px;
  font-weight:600;
  font-family:ui-monospace,SFMono-Regular,Consolas,monospace;
  letter-spacing:.03em;
  color:var(--md-accent);
  background:var(--md-accent-soft);
}
.md-body .md-code-copy{
  border:1px solid var(--md-line-strong);
  background:transparent;
  color:var(--md-muted);
  border-radius:6px;
  padding:2px 10px;
  font-size:11.5px;
  line-height:1.5;
  cursor:pointer;
  transition:all .14s ease;
}
.md-body .md-code-copy:hover{
  border-color:var(--md-accent);
  color:var(--md-accent);
  background:var(--md-accent-soft);
}
.md-body .md-code-copy.is-copied{
  border-color:rgba(16,185,129,.5);
  color:#059669;
  background:rgba(16,185,129,.12);
}
.dark .md-body .md-code-copy.is-copied{color:#34d399;background:rgba(16,185,129,.18)}
.md-body .md-code pre{
  margin:0;
  padding:14px 16px;
  overflow:auto;
  background:transparent;
  border:0;
  border-radius:0;
  line-height:1.65;
}
.md-body pre{
  background:var(--md-code-bg);
  border:1px solid var(--md-code-border);
  padding:14px 16px;
  border-radius:10px;
  overflow:auto;
  margin:1em 0;
  line-height:1.65;
}
.md-body pre code{
  background:none;
  border:none;
  padding:0;
  font-size:.865em;
  color:inherit;
  font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;
}

/* ---- 表格：横向溢出保护 + 微着色表头 + 斑马纹 + 悬浮高亮 ---- */
.md-body .md-table-wrap{
  margin:1.05em 0;
  overflow-x:auto;
  border:1px solid var(--md-line-strong);
  border-radius:10px;
}
.md-body table{border-collapse:collapse;width:100%;margin:0;font-size:.93em}
.md-body .md-table-wrap table{border:none}
.md-body th,.md-body td{
  border-bottom:1px solid var(--md-line);
  border-right:1px solid var(--md-line);
  padding:.55em .85em;
  text-align:left;
  vertical-align:top;
}
.md-body th:last-child,.md-body td:last-child{border-right:none}
.md-body tbody tr:last-child td{border-bottom:none}
.md-body thead th{
  background:var(--md-table-head);
  color:var(--md-head);
  font-weight:650;
  white-space:nowrap;
  border-bottom:1px solid var(--md-accent-border);
}
.md-body tbody tr:nth-child(2n){background:var(--md-table-stripe)}
.md-body tbody tr{transition:background .12s ease}
.md-body tbody tr:hover{background:var(--md-table-hover)}

/* ---- 图片 & 分割线 ---- */
.md-body img{
  display:block;
  max-width:100%;
  height:auto;
  margin:1em auto;
  border-radius:10px;
  border:1px solid var(--md-line);
  box-shadow:0 4px 16px rgba(15,23,42,.08);
  transition:transform .18s ease,box-shadow .18s ease;
}
.md-body.md-zoomable img{cursor:zoom-in}
.md-body.md-zoomable img:hover{transform:translateY(-1px);box-shadow:0 8px 24px rgba(15,23,42,.14)}
.dark .md-body img{box-shadow:0 6px 20px rgba(0,0,0,.35)}
.md-body hr{
  border:none;
  height:1px;
  margin:1.8em 0;
  background:linear-gradient(90deg,transparent,var(--md-accent-border) 25%,var(--md-accent-border) 75%,transparent);
}

/* ---- highlight.js 语法着色（亮色） ---- */
.md-body .hljs-comment,.md-body .hljs-quote{color:#64748b;font-style:italic}
.md-body .hljs-keyword,.md-body .hljs-selector-tag,.md-body .hljs-literal,.md-body .hljs-doctag{color:#cf222e;font-weight:500}
.md-body .hljs-string,.md-body .hljs-regexp,.md-body .hljs-addition{color:#0a3069}
.md-body .hljs-number,.md-body .hljs-symbol,.md-body .hljs-bullet{color:#0550ae}
.md-body .hljs-title,.md-body .hljs-section,.md-body .hljs-name{color:#8250df}
.md-body .hljs-attr,.md-body .hljs-attribute,.md-body .hljs-variable,.md-body .hljs-template-variable{color:#953800}
.md-body .hljs-type,.md-body .hljs-built_in,.md-body .hljs-class .hljs-title{color:#b45309}
.md-body .hljs-tag{color:#116329}
.md-body .hljs-meta{color:#64748b}
.md-body .hljs-deletion{color:#82071e;background:rgba(255,129,130,.14)}
.md-body .hljs-addition{background:rgba(46,160,67,.12)}
.md-body .hljs-emphasis{font-style:italic}
.md-body .hljs-strong{font-weight:700}

/* ---- highlight.js 语法着色（深色） ---- */
.dark .md-body .hljs-comment,.dark .md-body .hljs-quote{color:#8b949e}
.dark .md-body .hljs-keyword,.dark .md-body .hljs-selector-tag,.dark .md-body .hljs-literal,.dark .md-body .hljs-doctag{color:#ff7b72}
.dark .md-body .hljs-string,.dark .md-body .hljs-regexp,.dark .md-body .hljs-addition{color:#a5d6ff}
.dark .md-body .hljs-number,.dark .md-body .hljs-symbol,.dark .md-body .hljs-bullet{color:#79c0ff}
.dark .md-body .hljs-title,.dark .md-body .hljs-section,.dark .md-body .hljs-name{color:#d2a8ff}
.dark .md-body .hljs-attr,.dark .md-body .hljs-attribute,.dark .md-body .hljs-variable,.dark .md-body .hljs-template-variable{color:#ffa657}
.dark .md-body .hljs-type,.dark .md-body .hljs-built_in,.dark .md-body .hljs-class .hljs-title{color:#fbbf24}
.dark .md-body .hljs-tag{color:#7ee787}
.dark .md-body .hljs-meta{color:#8b949e}
.dark .md-body .hljs-deletion{color:#ffa198;background:rgba(248,81,73,.16)}
.dark .md-body .hljs-addition{color:#7ee787;background:rgba(46,160,67,.18)}

/* 选中文本：必须显式接管，不能交给浏览器默认。
   深色主题下 Chrome 的默认高亮是中性灰（约 #6c6c6c），而次要文字本身偏灰，
   两者叠在一起对比度极低。这里用主色半透明底 + 强制正文色，保证深浅色高对比度。
   ⚠️ 与编辑器无关：CodeMirror 的选中态由 md-editor-impl 的 CM_CSS 管（.cm-selectionBackground）。 */
.md-body ::selection{background-color:rgba(99,102,241,.28);color:#18181b}
.dark .md-body ::selection{background-color:rgba(129,140,248,.34);color:#f4f4f5}
`

/** 事件委托处理代码块复制（可供 MdPreview 和编辑器预览共用） */
export async function handleMdCodeCopyClick(e: MouseEvent<HTMLElement>): Promise<boolean> {
	const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-copy]")
	if (!btn) return false
	const codeEl = btn.closest(".md-code")?.querySelector("pre code")
	const text = codeEl?.textContent ?? ""
	if (!text) return true
	const ok = await copyText(text)
	if (ok) {
		btn.textContent = "已复制"
		btn.classList.add("is-copied")
		window.setTimeout(() => {
			btn.textContent = "复制"
			btn.classList.remove("is-copied")
		}, 1500)
	} else {
		toast.error("复制失败，请手动选中")
	}
	return true
}

/** 纯预览（查看态） */
export function MdPreview({
	value,
	html: preRenderedHtml,
	maxHeight,
	className = "",
	onImageClick,
}: {
	value?: string
	/** 外部已经调用 renderMdDocument 时可直接传入，避免重复解析 */
	html?: string
	maxHeight?: number | string
	className?: string
	/** 传入后点击正文图片触发回调（如打开灯箱放大） */
	onImageClick?: (src: string, alt: string) => void
}) {
	const computedHtml = useMemo(
		() => (preRenderedHtml !== undefined ? preRenderedHtml : renderMd(value || "")),
		[preRenderedHtml, value],
	)

	function onClick(e: MouseEvent<HTMLDivElement>) {
		const target = e.target as HTMLElement
		if (target.closest("[data-copy]")) {
			void handleMdCodeCopyClick(e)
			return
		}
		if (onImageClick) {
			const img = target.closest<HTMLImageElement>("img")
			if (img && img.src) {
				onImageClick(img.src, img.alt || "")
			}
		}
	}

	return (
		<>
			<style>{MD_BODY_CSS}</style>
			<div
				className={`md-body px-1${onImageClick ? " md-zoomable" : ""}${className ? ` ${className}` : ""}`}
				style={maxHeight ? { maxHeight, overflow: "auto" } : undefined}
				onClick={onClick}
				dangerouslySetInnerHTML={{ __html: computedHtml }}
			/>
		</>
	)
}
