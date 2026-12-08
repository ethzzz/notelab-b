"use client"

// 运动仪表盘（仅超级管理员可见）：
// 承载独立打包的双 HTML 静态产物（/app-dashboard/controller.html 与 mask.html）。
// 双层防护：
//   1. B 端菜单与页面守卫：MenuTree + PageRoutes + PermGuard.SUPER_ONLY_PAGES；
//   2. nginx 静态资源门禁：location ^~ /app-dashboard/ 经 /_admin_super_auth 校验超管会话。
import { useState } from "react"
import { Button, Segmented, Space, Tag } from "antd"
import { ExternalLink, RefreshCw, ShieldCheck } from "lucide-react"
import AdminPage from "@/components/admin/AdminPage"

type EntryMode = "controller" | "mask" | "mask-transparent"

const ENTRY_URL: Record<EntryMode, string> = {
  controller: "/app-dashboard/controller.html",
  mask: "/app-dashboard/mask.html",
  "mask-transparent": "/app-dashboard/mask.html?transparent=1",
}

export default function AppDashboardAdminPage() {
  const [mode, setMode] = useState<EntryMode>("controller")
  const [reloadKey, setReloadKey] = useState(0)

  const src = ENTRY_URL[mode]

  return (
    <AdminPage
      title={
        <span className="inline-flex items-center gap-2">
          <span>运动仪表盘</span>
          <Tag color="gold" className="!m-0 inline-flex items-center gap-1">
            <ShieldCheck className="w-3 h-3" />
            仅超管
          </Tag>
        </span>
      }
      description="Insta360 风格 2D（react-konva）+ 3D 全息（Three.js）双入口仪表盘（mask.html / controller.html）。"
      extra={
        <Space wrap>
          <Segmented
            value={mode}
            onChange={(v) => setMode(v as EntryMode)}
            options={[
              { label: "控制器 (controller)", value: "controller" },
              { label: "画布主体 (mask)", value: "mask" },
              { label: "透明叠层", value: "mask-transparent" },
            ]}
          />
          <Button icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={() => setReloadKey((k) => k + 1)}>
            刷新
          </Button>
          <Button
            type="primary"
            icon={<ExternalLink className="w-3.5 h-3.5" />}
            href={src}
            target="_blank"
            rel="noreferrer"
          >
            新窗口打开
          </Button>
        </Space>
      }
    >
      <div
        className="w-full overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800 bg-[#07090f]"
        style={{ height: "calc(100vh - 188px)", minHeight: 680 }}
      >
        <iframe
          key={`${mode}-${reloadKey}`}
          src={src}
          title="运动仪表盘"
          className="block w-full h-full border-0"
        />
      </div>
    </AdminPage>
  )
}
