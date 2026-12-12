"use client"

import { useCallback, useEffect, useState } from "react"
import { Alert, Button, Card, Descriptions, Empty, Space, Tag } from "antd"
import { RefreshCw } from "lucide-react"
import { apiJson } from "@/lib/api"

type GatewayStatus = {
  configured: boolean
  defaultAlias: string
  translateAlias?: string
  models: string[]
  error: string
}

export default function LlmPlatformsPage() {
  const [status, setStatus] = useState<GatewayStatus | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  const load = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      setStatus(await apiJson<GatewayStatus>("/api/admin/llm-platforms"))
    } catch (e) {
      setError(e instanceof Error ? e.message : "读取模型网关状态失败")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const defaultMissing = status?.configured && !status.error && !status.models.includes(status.defaultAlias)
  const translateAlias = status?.translateAlias || ""
  const translateMissing = Boolean(
    status?.configured && !status.error && translateAlias && translateAlias !== status.defaultAlias && !status.models.includes(translateAlias),
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="m-0 text-xl font-semibold">模型与平台</h1>
        <Button icon={<RefreshCw size={14} />} loading={loading} onClick={() => void load()}>刷新</Button>
      </div>
      {(error || status?.error) && (
        <Alert showIcon type="error" message="读取模型网关失败" description={error || status?.error} />
      )}
      {defaultMissing && (
        <Alert showIcon type="warning" message={`项目未获授权访问默认别名 ${status.defaultAlias}`} />
      )}
      {translateMissing && (
        <Alert
          showIcon
          type="warning"
          message={`项目未获授权访问翻译练习别名 ${translateAlias}`}
          description="每日英语翻译练习将自动降级为本地对照判分（不会消耗默认路由）；在 model-gateway 创建该路由并授权，或通过 MODEL_GATEWAY_TRANSLATE_ALIAS 指定已有免费路由后生效。"
        />
      )}
      <Card title="Model Gateway" size="small" loading={loading && !status}>
        <Descriptions size="small" column={1}>
          <Descriptions.Item label="项目配置">
            {status ? (status.configured ? "已配置" : "待配置") : "—"}
          </Descriptions.Item>
          <Descriptions.Item label="默认别名">{status?.defaultAlias ?? "—"}</Descriptions.Item>
          <Descriptions.Item label="翻译练习别名">
            {translateAlias || "—"}
            <span className="ml-2 text-xs text-zinc-400">（环境变量 MODEL_GATEWAY_TRANSLATE_ALIAS 可覆盖）</span>
          </Descriptions.Item>
        </Descriptions>
        <p className="mb-0 text-sm text-zinc-500">供应商、模型路由和项目授权在 model-gateway 管理。</p>
      </Card>
      <Card title="项目授权别名" size="small" loading={loading && !status}>
        {status?.models.length ? (
          <Space wrap>
            {status.models.map((alias) => (
              <Tag
                key={alias}
                color={alias === status.defaultAlias ? "blue" : alias === translateAlias ? "green" : undefined}
              >
                {alias}
              </Tag>
            ))}
          </Space>
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无授权别名" />
        )}
      </Card>
    </div>
  )
}
