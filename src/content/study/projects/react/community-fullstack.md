---
title: 社区社群全栈：从 0 到 1
route: react
direction: 全栈
level: L4
weeks: 8-12
hours: 60-90
requires: react:5-6
tags: Node.js, Express, MySQL, Redis, 架构, 社群
summary: 按真实开发顺序，从仓库初始化、基础设施、认证、帖子、点赞、信息流、通知、审核、会员，一路做到完整前端、搜索、支付回调与对账、测试、Docker/K8s 部署和高并发演进；每一步都有命令、完整关键代码和验收。
---

## 项目说明

这个项目按「能跟着做出来」组织，不是架构综述。

- 业务：社区/社群（发帖、评论、点赞、关注、信息流、通知、审核、会员）。
- 后端：Node.js 20 + TypeScript + Express 5 + Prisma + MySQL 8 + Redis 7 + BullMQ。
- 前端：React 18 + Vite + TanStack Query。
- 交付：Docker Compose（单机）→ K8s（多副本）；GitHub Actions 做门禁。
- 原则：**先跑通闭环，再加缓存、队列和治理**。

每一步都有：

1. **目标**：这一步结束能做什么；
2. **命令**：复制即用；
3. **代码**：关键文件完整代码；
4. **为什么**：为什么这样设计；
5. **验收**：curl 或命令；
6. **常见错误**：这一步最容易踩的坑。

> 代码里的 `BigInt` 会在 `app.ts` 统一转字符串，避免 `res.json` 报 `Do not know how to serialize a BigInt`。

## 需求（用户故事）

- 用户：注册、登录、刷新、登出、个人资料。
- 内容：发帖、评论、回复、点赞、关注。
- 信息流：关注流，游标分页。
- 通知：点赞、评论、关注；未读/已读；SSE 实时。
- 治理：审核、举报、封禁、审计。
- 商业化：会员套餐、订单、权益。
- 搜索：帖子、用户。
- 运营后台：审核、举报、用户管理。

## 接口契约

统一前缀 `/api/v1`；统一响应：

```json
{ "code": "OK", "data": {} }
```

成功响应的 `traceId` 统一放在响应头 `x-trace-id`（由 `trace` 中间件写入）；错误体里也带一份，方便用户报错时直接提供。

错误：

```json
{ "code": "POST_NOT_FOUND", "message": "Post not found", "details": {}, "traceId": "..." }
```

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/auth/register` | 注册 |
| POST | `/auth/login` | 登录 |
| POST | `/auth/refresh` | 刷新 |
| POST | `/auth/logout` | 登出 |
| GET | `/users/me` | 当前用户 |
| PATCH | `/users/me` | 改资料 |
| POST | `/users/:id/follow` | 关注 |
| DELETE | `/users/:id/follow` | 取关 |
| GET | `/feed` | 关注流 |
| POST | `/posts` | 发帖 |
| GET | `/posts` | 已发布列表 |
| GET | `/posts/:id` | 详情 |
| DELETE | `/posts/:id` | 删除 |
| POST | `/posts/:id/like` | 点赞 |
| DELETE | `/posts/:id/like` | 取消 |
| GET | `/posts/:id/comments` | 评论列表 |
| POST | `/posts/:id/comments` | 发评论 |
| GET | `/notifications` | 通知列表 |
| GET | `/notifications/unread-count` | 未读数 |
| POST | `/notifications/read` | 标记已读 |
| GET | `/notifications/stream` | SSE |
| POST | `/reports` | 举报 |
| GET | `/admin/posts` | 待审核 |
| POST | `/admin/posts/:id/approve` | 通过 |
| POST | `/admin/posts/:id/reject` | 驳回 |
| GET | `/admin/reports` | 举报列表 |
| POST | `/admin/reports/:id/resolve` | 处理 |
| GET | `/plans` | 套餐 |
| POST | `/orders` | 下单（需 `Idempotency-Key`） |
| GET | `/orders/:id` | 订单状态 |
| POST | `/orders/:id/mock-pay` | 模拟支付 |
| POST | `/orders/:id/refund` | 退款（需 `refund:handle`） |
| POST | `/payments/callback` | 支付回调（签名，免登录） |
| POST | `/uploads/presign` | 直传签名 |
| GET | `/search?q=` | 搜索 |
| GET | `/admin/users` | 用户列表 |
| POST | `/admin/users/:id/ban` | 封禁 |

分页：游标 `?cursor=<createdAt>_<id>&limit=20`；后台用页码。

## 验收标准

- [ ] 注册 → 登录 → 刷新 → 登出；
- [ ] 关注/取关幂等；
- [ ] 发帖进入待审核，通过后进入信息流；
- [ ] 重复点赞不重复计数；
- [ ] 信息流游标分页不重不漏；
- [ ] 点赞/评论/关注产生通知，自己操作自己不通知；
- [ ] SSE 断线重连能补未读；
- [ ] 举报 → 处理 → 审计闭环；
- [ ] 重复下单只产生一单；
- [ ] 支付回调重放不重复发权益，金额不一致被拒；
- [ ] 前端完整闭环：登录守卫、信息流、发帖、上传、通知、搜索、会员、审核；
- [ ] 有单测、集成、e2e、压测；
- [ ] Docker Compose 部署、Nginx 反代、SSE 不缓冲；
- [ ] K8s 多副本滚动更新，readiness/liveness、迁移 Job、HPA、PDB 齐备；
- [ ] 有日志、指标、健康检查、优雅退出；
- [ ] 每个关键取舍有 ADR（背景/决策/代价/回滚）。

## 关键决策

:::hint 先定这六个决策
1. **模块化单体**：社区边界还在变，先保证事务和部署简单；后续按模块拆。
2. **信息流先拉后推**：拉模式简单；推模式适合关注多、读多写少的场景。
3. **Outbox + 队列**：点赞和通知解耦，事件不丢，失败可重试。
4. **点赞靠唯一约束**：并发下「先查再插」会重复，唯一键才是幂等的根。
5. **access + refresh 轮换**：access 短、refresh 可撤销，解决 JWT 登出问题。
6. **搜索先 MySQL**：数据量不大先用索引；规模上来再上 Meilisearch/ES。
:::

## 阶段一：骨架与基础设施

### 1.1 初始化 monorepo

**目标**：一个 pnpm workspace，包含 `apps/api`、`apps/web`、`packages/shared`。

```bash
mkdir community && cd community
git init
pnpm init
```

`pnpm-workspace.yaml`：

```yaml
packages:
  - apps/*
  - packages/*
```

根 `package.json`：

```json
{
  "name": "community",
  "private": true,
  "scripts": {
    "dev": "pnpm --filter api dev",
    "build": "pnpm -r build",
    "test": "pnpm -r test",
    "lint": "pnpm -r lint"
  },
  "devDependencies": {
    "typescript": "^5.6.0",
    "tsx": "^4.19.0",
    "@types/node": "^22.0.0",
    "eslint": "^9.0.0",
    "prettier": "^3.3.0"
  }
}
```

`tsconfig.base.json`：

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "outDir": "dist"
  }
}
```

**为什么**：monorepo 让前后端共享类型和契约，统一 lint/test/build；代价是依赖管理更复杂。

**验收**：`pnpm -v` 正常，目录结构存在。

### 1.2 起 MySQL / Redis / MinIO

`infra/docker-compose.yml`：

```yaml
services:
  mysql:
    image: mysql:8.0
    environment:
      MYSQL_ROOT_PASSWORD: root
      MYSQL_DATABASE: community
    ports: ["3306:3306"]
    volumes: ["mysql-data:/var/lib/mysql"]

  redis:
    image: redis:7
    ports: ["6379:6379"]

  minio:
    image: minio/minio
    command: server /data --console-address ":9001"
    environment:
      MINIO_ROOT_USER: minio
      MINIO_ROOT_PASSWORD: minio123
    ports: ["9000:9000", "9001:9001"]
    volumes: ["minio-data:/data"]

volumes:
  mysql-data:
  minio-data:
```

```bash
docker compose -f infra/docker-compose.yml up -d
docker compose -f infra/docker-compose.yml ps
```

**验收**：

```bash
docker exec -it $(docker ps -qf name=mysql) mysql -uroot -proot -e "select 1"
docker exec -it $(docker ps -qf name=redis) redis-cli ping
```

**常见错误**：3306/6379/9000 被本机服务占用；先停冲突服务或改端口。

### 1.3 最小 Express 服务

`apps/api/package.json`：

```json
{
  "name": "api",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/server.ts",
    "build": "tsc -p tsconfig.json",
    "start": "node dist/server.js",
    "test": "vitest run"
  },
  "dependencies": {
    "express": "^5.0.0",
    "zod": "^3.23.0",
    "dotenv": "^16.4.0"
  },
  "devDependencies": {
    "@types/express": "^5.0.0",
    "typescript": "^5.6.0",
    "tsx": "^4.19.0",
    "vitest": "^2.1.0"
  }
}
```

`apps/api/tsconfig.json`：

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "rootDir": "src",
    "outDir": "dist"
  },
  "include": ["src"]
}
```

```bash
pnpm install
```

`apps/api/src/app.ts`：

```ts
import express from 'express';
import { healthRouter } from './common/health.js';

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/health', healthRouter);
  return app;
}
```

`apps/api/src/common/health.ts`：

```ts
import { Router } from 'express';

export const healthRouter = Router();

healthRouter.get('/', (req, res) => {
  res.json({ status: 'ok', ts: Date.now() });
});
```

`apps/api/src/server.ts`：

```ts
import 'dotenv/config';
import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 3000);
createApp().listen(port, () => {
  console.log(`API listening on ${port}`);
});
```

```bash
pnpm --filter api dev
curl http://127.0.0.1:3000/health
```

**为什么**：先确认 Node、TS、Express、端口都正常，再叠复杂度。

### 1.4 配置、日志、错误、trace

`apps/api/src/common/config/index.ts`：

```ts
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string(),
  REDIS_URL: z.string(),
  JWT_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  ACCESS_TTL: z.string().default('15m'),
  REFRESH_TTL_DAYS: z.coerce.number().default(7),
  WEB_ORIGIN: z.string().default('http://localhost:5173'),
});

export const config = schema.parse(process.env);
```

`apps/api/.env.example`：

```env
NODE_ENV=development
PORT=3000
DATABASE_URL="mysql://root:root@127.0.0.1:3306/community"
REDIS_URL="redis://127.0.0.1:6379"
JWT_SECRET="replace-with-32-char-random-string"
JWT_REFRESH_SECRET="replace-with-another-32-char-random-string"
WEB_ORIGIN="http://localhost:5173"
```

`apps/api/src/common/logger.ts`：

```ts
import pino from 'pino';

export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'password',
      'passwordHash',
      'token',
    ],
    censor: '[REDACTED]',
  },
});
```

`apps/api/src/common/errors.ts`：

```ts
export class AppError extends Error {
  constructor(
    public code: string,
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const errors = {
  unauthorized: () => new AppError('UNAUTHORIZED', 401, 'Login required'),
  forbidden: () => new AppError('FORBIDDEN', 403, 'No permission'),
  notFound: (code = 'NOT_FOUND') => new AppError(code, 404, 'Not found'),
  conflict: (code: string, message: string) => new AppError(code, 409, message),
  validation: (details: unknown) =>
    new AppError('VALIDATION_ERROR', 400, 'Invalid request', details),
};
```

`apps/api/src/common/middleware.ts`：

```ts
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import { AppError } from './errors.js';
import { logger } from './logger.js';

export function trace(req: Request, res: Response, next: NextFunction) {
  const traceId = req.header('x-trace-id') ?? randomUUID();
  (req as any).traceId = traceId;
  res.setHeader('x-trace-id', traceId);
  next();
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
) {
  if (res.headersSent) return next(err);
  const traceId = (req as any).traceId;

  if (err instanceof AppError) {
    res.status(err.status).json({
      code: err.code,
      message: err.message,
      details: err.details,
      traceId,
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      code: 'VALIDATION_ERROR',
      message: 'Invalid request',
      details: err.flatten(),
      traceId,
    });
    return;
  }

  logger.error({ err, traceId }, 'unhandled error');
  res.status(500).json({
    code: 'INTERNAL_ERROR',
    message: 'Internal error',
    traceId,
  });
}
```

`AppError` 控制器里直接 `throw errors.forbidden()`；`asyncHandler` 把 rejected Promise 交给错误中间件。

**为什么**：统一错误结构、traceId、日志脱敏；前端只处理一种错误格式。

**验收**：访问不存在的路由返回统一 JSON；日志有 traceId。

### 1.5 Prisma 与迁移

```bash
pnpm --filter api add @prisma/client
pnpm --filter api add -D prisma
pnpm --filter api exec prisma init
```

`apps/api/prisma/schema.prisma`：

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "mysql"
  url      = env("DATABASE_URL")
}

enum UserStatus { active banned deleted }
enum PostStatus { draft pending published rejected deleted }
enum CommentStatus { pending published rejected deleted }
enum LikeTarget { post comment }
enum NotificationType { like comment follow system }
enum ReportStatus { pending resolved rejected }
enum OrderStatus { pending paid cancelled refunded }

model User {
  id           BigInt     @id @default(autoincrement())
  email        String?    @unique
  passwordHash String
  nickname     String
  avatarUrl    String?
  bio          String?
  status       UserStatus @default(active)
  createdAt    DateTime   @default(now())
  updatedAt    DateTime   @updatedAt

  @@index([createdAt])
  @@map("users")
}

model RefreshToken {
  id        BigInt    @id @default(autoincrement())
  userId    BigInt
  tokenHash String    @unique
  expiresAt DateTime
  revokedAt DateTime?
  createdAt DateTime  @default(now())

  @@index([userId])
  @@map("refresh_tokens")
}

model Role {
  id          BigInt @id @default(autoincrement())
  code        String @unique
  name        String
  permissions RolePermission[]
  users       UserRole[]

  @@map("roles")
}

model Permission {
  id     BigInt @id @default(autoincrement())
  code   String @unique
  name   String
  roles  RolePermission[]

  @@map("permissions")
}

model RolePermission {
  roleId       BigInt
  permissionId BigInt
  role         Role       @relation(fields: [roleId], references: [id])
  permission   Permission @relation(fields: [permissionId], references: [id])

  @@id([roleId, permissionId])
  @@map("role_permissions")
}

model UserRole {
  userId BigInt
  roleId BigInt
  role   Role   @relation(fields: [roleId], references: [id])

  @@id([userId, roleId])
  @@map("user_roles")
}

model Post {
  id           BigInt     @id @default(autoincrement())
  authorId     BigInt
  title        String?
  content      String     @db.Text
  status       PostStatus @default(pending)
  likeCount    Int        @default(0)
  commentCount Int        @default(0)
  createdAt    DateTime   @default(now())
  deletedAt    DateTime?

  @@index([authorId, createdAt])
  @@index([status, createdAt])
  @@map("posts")
}

model Comment {
  id        BigInt        @id @default(autoincrement())
  postId    BigInt
  authorId  BigInt
  parentId  BigInt?
  content   String        @db.VarChar(2000)
  status    CommentStatus @default(published)
  createdAt DateTime      @default(now())
  deletedAt DateTime?

  @@index([postId, createdAt])
  @@map("comments")
}

model Like {
  id         BigInt     @id @default(autoincrement())
  userId     BigInt
  targetType LikeTarget
  targetId   BigInt
  createdAt  DateTime   @default(now())

  @@unique([userId, targetType, targetId])
  @@index([targetType, targetId])
  @@map("likes")
}

model Follow {
  followerId BigInt
  followeeId BigInt
  createdAt  DateTime @default(now())

  @@id([followerId, followeeId])
  @@index([followeeId])
  @@map("follows")
}

model Notification {
  id         BigInt           @id @default(autoincrement())
  userId     BigInt
  type       NotificationType
  actorId    BigInt?
  targetType String?
  targetId   BigInt?
  payload    Json?
  readAt     DateTime?
  createdAt  DateTime         @default(now())

  @@index([userId, createdAt])
  @@index([userId, readAt])
  @@map("notifications")
}

model Report {
  id         BigInt       @id @default(autoincrement())
  reporterId BigInt
  targetType String
  targetId   BigInt
  reason     String
  status     ReportStatus @default(pending)
  handledBy  BigInt?
  createdAt  DateTime     @default(now())

  @@index([status, createdAt])
  @@map("reports")
}

model ModerationRecord {
  id         BigInt   @id @default(autoincrement())
  targetType String
  targetId   BigInt
  action     String
  operatorId BigInt
  reason     String?
  createdAt  DateTime @default(now())

  @@map("moderation_records")
}

model Plan {
  id          BigInt @id @default(autoincrement())
  code        String @unique
  name        String
  priceCents  Int
  durationDays Int
  status      String @default("active")

  @@map("plans")
}

model Order {
  id             BigInt      @id @default(autoincrement())
  userId         BigInt
  planId         BigInt
  amountCents    Int
  status         OrderStatus @default(pending)
  idempotencyKey String      @unique
  createdAt      DateTime    @default(now())
  paidAt         DateTime?

  @@index([userId, createdAt])
  @@map("orders")
}

model Entitlement {
  id        BigInt   @id @default(autoincrement())
  userId    BigInt
  type      String
  expiresAt DateTime
  createdAt DateTime @default(now())

  @@index([userId, type])
  @@map("entitlements")
}

model OutboxEvent {
  id          BigInt   @id @default(autoincrement())
  type        String
  payload     Json
  status      String   @default("pending")
  retryCount  Int      @default(0)
  createdAt   DateTime @default(now())
  processedAt DateTime?

  @@index([status, createdAt])
  @@map("outbox_events")
}

model IdempotencyKey {
  key         String   @id
  userId      BigInt
  requestHash String
  response    Json?
  status      String   @default("processing")
  createdAt   DateTime @default(now())
  expiresAt   DateTime

  @@map("idempotency_keys")
}
```

```bash
pnpm --filter api exec prisma migrate dev --name init
pnpm --filter api exec prisma generate
```

`apps/api/package.json` 加 seed 配置：

```json
"prisma": { "seed": "tsx prisma/seed.ts" }
```

`apps/api/src/common/db.ts`：

```ts
import { PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient({
  log: ['warn', 'error'],
});
```

**为什么单例**：每个请求 new PrismaClient 会耗尽连接池。

**验收**：`prisma studio` 能看到表；`prisma migrate status` 正常。

## 阶段二：认证与权限

### 2.1 注册、登录、刷新、登出

```bash
pnpm --filter api add argon2 jsonwebtoken cookie-parser cors
pnpm --filter api add -D @types/jsonwebtoken @types/cookie-parser @types/cors
```

`apps/api/src/modules/auth/token.service.ts`：

```ts
import jwt from 'jsonwebtoken';
import { randomBytes, createHash } from 'node:crypto';
import { config } from '../../common/config/index.js';
import { prisma } from '../../common/db.js';

export type AccessPayload = { sub: string; roles: string[] };

export function signAccess(userId: bigint, roles: string[]) {
  return jwt.sign(
    { sub: userId.toString(), roles },
    config.JWT_SECRET,
    { expiresIn: config.ACCESS_TTL },
  );
}

export function verifyAccess(token: string): AccessPayload {
  return jwt.verify(token, config.JWT_SECRET) as AccessPayload;
}

export function newRefreshToken() {
  return randomBytes(48).toString('base64url');
}

export function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export async function saveRefresh(userId: bigint, token: string) {
  const expiresAt = new Date(
    Date.now() + config.REFRESH_TTL_DAYS * 24 * 3600 * 1000,
  );
  await prisma.refreshToken.create({
    data: { userId, tokenHash: hashToken(token), expiresAt },
  });
  return expiresAt;
}
```

`apps/api/src/modules/auth/auth.service.ts`：

```ts
import argon2 from 'argon2';
import { prisma } from '../../common/db.js';
import { errors } from '../../common/errors.js';
import {
  signAccess, newRefreshToken, hashToken, saveRefresh,
} from './token.service.js';

export async function register(input: {
  email: string;
  password: string;
  nickname: string;
}) {
  const exists = await prisma.user.findUnique({ where: { email: input.email } });
  if (exists) throw errors.conflict('EMAIL_EXISTS', 'Email already registered');

  const passwordHash = await argon2.hash(input.password);
  const user = await prisma.user.create({
    data: {
      email: input.email,
      passwordHash,
      nickname: input.nickname,
    },
  });

  return user;
}

export async function login(email: string, password: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || user.status !== 'active') {
    throw errors.unauthorized();
  }
  const ok = await argon2.verify(user.passwordHash, password);
  if (!ok) throw errors.unauthorized();

  const roles = await prisma.userRole.findMany({
    where: { userId: user.id },
    include: { role: true },
  });

  const roleCodes = roles.map(r => r.role.code).filter(Boolean);
  const accessToken = signAccess(user.id, roleCodes);
  const refreshToken = newRefreshToken();
  await saveRefresh(user.id, refreshToken);

  return { user, accessToken, refreshToken };
}

export async function refresh(oldToken: string) {
  const record = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashToken(oldToken) },
  });
  if (!record || record.revokedAt || record.expiresAt < new Date()) {
    throw errors.unauthorized();
  }

  await prisma.refreshToken.update({
    where: { id: record.id },
    data: { revokedAt: new Date() },
  });

  const roles = await prisma.userRole.findMany({
    where: { userId: record.userId },
    include: { role: true },
  });
  const roleCodes = roles.map(r => r.role.code).filter(Boolean);

  const accessToken = signAccess(record.userId, roleCodes);
  const refreshToken = newRefreshToken();
  await saveRefresh(record.userId, refreshToken);

  return { accessToken, refreshToken };
}

export async function logout(token: string) {
  await prisma.refreshToken.updateMany({
    where: { tokenHash: hashToken(token), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
```

`apps/api/src/modules/auth/auth.controller.ts`：

```ts
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../common/middleware.js';
import { errors } from '../../common/errors.js';
import { config } from '../../common/config/index.js';
import * as service from './auth.service.js';

export const authRouter = Router();

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(64),
  nickname: z.string().min(1).max(24),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

function setRefreshCookie(res, token: string) {
  res.cookie('refresh_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/v1/auth',
    maxAge: config.REFRESH_TTL_DAYS * 24 * 3600 * 1000,
  });
}

authRouter.post('/register', asyncHandler(async (req, res) => {
  const input = registerSchema.parse(req.body);
  const user = await service.register(input);
  res.status(201).json({ code: 'OK', data: { id: user.id.toString() } });
}));

authRouter.post('/login', asyncHandler(async (req, res) => {
  const input = loginSchema.parse(req.body);
  const { user, accessToken, refreshToken } = await service.login(
    input.email, input.password,
  );
  setRefreshCookie(res, refreshToken);
  res.json({
    code: 'OK',
    data: {
      accessToken,
      user: { id: user.id.toString(), nickname: user.nickname },
    },
  });
}));

authRouter.post('/refresh', asyncHandler(async (req, res) => {
  const token = req.cookies?.refresh_token;
  if (!token) throw errors.unauthorized();
  const { accessToken, refreshToken } = await service.refresh(token);
  setRefreshCookie(res, refreshToken);
  res.json({ code: 'OK', data: { accessToken } });
}));

authRouter.post('/logout', asyncHandler(async (req, res) => {
  const token = req.cookies?.refresh_token;
  if (token) await service.logout(token);
  res.clearCookie('refresh_token', { path: '/api/v1/auth' });
  res.json({ code: 'OK', data: {} });
}));
```

`apps/api/src/modules/auth/auth.middleware.ts`：

```ts
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../../common/config/index.js';
import { errors } from '../../common/errors.js';

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) return next(errors.unauthorized());

  try {
    const payload = jwt.verify(token, config.JWT_SECRET) as any;
    (req as any).user = {
      id: BigInt(payload.sub),
      roles: payload.roles ?? [],
    };
    next();
  } catch {
    next(errors.unauthorized());
  }
}
```

**为什么 refresh 放 httpOnly Cookie**：JS 读不到，降低 XSS 窃取风险；access 放内存/请求头。

**验收**：

```bash
curl -i -X POST http://127.0.0.1:3000/api/v1/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":"a@test.com","password":"Passw0rd!","nickname":"A"}'

curl -i -c /tmp/c.txt -X POST http://127.0.0.1:3000/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"a@test.com","password":"Passw0rd!"}'

curl -i -b /tmp/c.txt -X POST http://127.0.0.1:3000/api/v1/auth/refresh
```

**常见错误**：`JWT_SECRET` 少于 32 字符启动即失败；refresh Cookie 的 `path` 要和接口前缀一致。

### 2.2 RBAC：权限码与中间件

`apps/api/src/modules/auth/rbac.ts`：

```ts
import { prisma } from '../../common/db.js';
import { errors } from '../../common/errors.js';

export async function permissionsOf(userId: bigint): Promise<Set<string>> {
  const rows = await prisma.$queryRaw<{ code: string }[]>`
    SELECT DISTINCT p.code
    FROM user_roles ur
    JOIN role_permissions rp ON rp.roleId = ur.roleId
    JOIN permissions p ON p.id = rp.permissionId
    WHERE ur.userId = ${userId}
  `;
  return new Set(rows.map(r => r.code));
}

export function requirePermission(code: string) {
  return async (req: any, res: any, next: any) => {
    try {
      if (!req.user) throw errors.unauthorized();
      const perms = await permissionsOf(req.user.id);
      if (!perms.has(code)) throw errors.forbidden();
      next();
    } catch (e) {
      next(e);
    }
  };
}
```

**为什么**：权限码是唯一来源；前端隐藏只是体验，后端必须校验。生产可把权限缓存进 Redis，变更时失效。

`apps/api/prisma/seed.ts`：

```ts
import 'dotenv/config';
import argon2 from 'argon2';
import { prisma } from '../src/common/db.js';

const PERMISSIONS = [
  ['post:review', '审核帖子'],
  ['report:handle', '处理举报'],
  ['user:ban', '封禁用户'],
  ['admin:access', '后台访问'],
  ['refund:handle', '处理退款'],
];

async function main() {
  for (const [code, name] of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { code },
      create: { code, name },
      update: { name },
    });
  }

  const adminRole = await prisma.role.upsert({
    where: { code: 'admin' },
    create: { code: 'admin', name: '管理员' },
    update: {},
  });

  for (const [code] of PERMISSIONS) {
    const p = await prisma.permission.findUnique({ where: { code } });
    if (p) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: adminRole.id, permissionId: p.id } },
        create: { roleId: adminRole.id, permissionId: p.id },
        update: {},
      });
    }
  }

  const admin = await prisma.user.upsert({
    where: { email: 'admin@test.com' },
    create: {
      email: 'admin@test.com',
      passwordHash: await argon2.hash('Admin123!'),
      nickname: 'admin',
    },
    update: {},
  });

  await prisma.userRole.upsert({
    where: { userId_roleId: { userId: admin.id, roleId: adminRole.id } },
    create: { userId: admin.id, roleId: adminRole.id },
    update: {},
  });
}

main().finally(() => prisma.$disconnect());
```

```bash
pnpm --filter api exec prisma db seed
```

**验收**：admin 登录后能访问后台接口；普通用户 403。

### 2.3 用户与关注

`apps/api/src/modules/users/users.routes.ts`：

```ts
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../common/db.js';
import { asyncHandler } from '../../common/middleware.js';
import { errors } from '../../common/errors.js';
import { requireAuth } from '../auth/auth.middleware.js';

export const usersRouter = Router();
usersRouter.use(requireAuth);

usersRouter.get('/me', asyncHandler(async (req: any, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!user) throw errors.notFound('USER_NOT_FOUND');
  res.json({
    code: 'OK',
    data: {
      id: user.id.toString(),
      nickname: user.nickname,
      avatarUrl: user.avatarUrl,
      bio: user.bio,
    },
  });
}));

usersRouter.patch('/me', asyncHandler(async (req: any, res) => {
  const schema = z.object({
    nickname: z.string().min(1).max(24).optional(),
    bio: z.string().max(255).optional(),
    // 只允许 http(s)：z.string().url() 本身会放行 javascript: 等协议
    avatarUrl: z.string().url().refine(v => /^https?:\/\//.test(v), {
      message: 'avatarUrl must be http(s)',
    }).optional(),
  });
  const input = schema.parse(req.body);

  const user = await prisma.user.update({
    where: { id: req.user.id },
    data: input,
  });

  res.json({ code: 'OK', data: { id: user.id.toString() } });
}));

usersRouter.post('/:id/follow', asyncHandler(async (req: any, res) => {
  const followeeId = BigInt(req.params.id);
  if (followeeId === req.user.id) {
    throw errors.validation({ message: 'cannot follow yourself' });
  }

  await prisma.$transaction(async tx => {
    const created = await tx.follow.createMany({
      data: [{ followerId: req.user.id, followeeId }],
      skipDuplicates: true,
    });

    if (created.count === 1) {
      await tx.outboxEvent.create({
        data: {
          type: 'user.followed',
          payload: {
            followerId: req.user.id.toString(),
            followeeId: followeeId.toString(),
          },
        },
      });
    }
  });

  res.json({ code: 'OK', data: {} });
}));

usersRouter.delete('/:id/follow', asyncHandler(async (req: any, res) => {
  await prisma.follow.deleteMany({
    where: { followerId: req.user.id, followeeId: BigInt(req.params.id) },
  });
  res.json({ code: 'OK', data: {} });
}));
```

**为什么 upsert + deleteMany**：重复关注/取关幂等，不报错。

**验收**：连续两次关注，`follows` 表只有一行。

## 阶段三：社区核心

### 3.1 发帖

`apps/api/src/modules/posts/posts.routes.ts`：

```ts
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../common/db.js';
import { asyncHandler } from '../../common/middleware.js';
import { errors } from '../../common/errors.js';
import { requireAuth } from '../auth/auth.middleware.js';

export const postsRouter = Router();
postsRouter.use(requireAuth);

const createSchema = z.object({
  title: z.string().max(200).optional(),
  content: z.string().min(1).max(20000),
});

postsRouter.post('/', asyncHandler(async (req: any, res) => {
  const input = createSchema.parse(req.body);

  const post = await prisma.$transaction(async tx => {
    const created = await tx.post.create({
      data: {
        authorId: req.user.id,
        title: input.title,
        content: input.content,
        status: 'pending',
      },
    });

    await tx.outboxEvent.create({
      data: {
        type: 'post.created',
        payload: {
          postId: created.id.toString(),
          authorId: req.user.id.toString(),
        },
      },
    });

    return created;
  });

  res.status(201).json({
    code: 'OK',
    data: { id: post.id.toString(), status: post.status },
  });
}));

postsRouter.get('/', asyncHandler(async (_req: any, res) => {
  const posts = await prisma.post.findMany({
    where: { status: 'published' },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });

  res.json({
    code: 'OK',
    data: posts.map(p => ({
      id: p.id.toString(),
      title: p.title,
      content: p.content,
      likeCount: p.likeCount,
      commentCount: p.commentCount,
      createdAt: p.createdAt,
    })),
  });
}));

postsRouter.get('/:id', asyncHandler(async (req: any, res) => {
  const id = BigInt(req.params.id);
  const post = await prisma.post.findFirst({
    where: {
      id,
      OR: [{ status: 'published' }, { authorId: req.user.id }],
    },
  });
  if (!post) throw errors.notFound('POST_NOT_FOUND');

  res.json({
    code: 'OK',
    data: {
      id: post.id.toString(),
      title: post.title,
      content: post.content,
      status: post.status,
      likeCount: post.likeCount,
      commentCount: post.commentCount,
      createdAt: post.createdAt,
    },
  });
}));

postsRouter.delete('/:id', asyncHandler(async (req: any, res) => {
  const id = BigInt(req.params.id);
  const result = await prisma.post.updateMany({
    where: { id, authorId: req.user.id, deletedAt: null },
    data: { status: 'deleted', deletedAt: new Date() },
  });
  if (result.count === 0) throw errors.notFound('POST_NOT_FOUND');
  res.json({ code: 'OK', data: {} });
}));
```

**为什么 pending**：先审核再发布；Outbox 与帖子同事务，事件不丢。

**验收**：发帖后 `posts.status = pending`，`outbox_events` 有一条 pending。

### 3.2 评论

`apps/api/src/modules/comments/comments.routes.ts`：

```ts
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../common/db.js';
import { asyncHandler } from '../../common/middleware.js';
import { errors } from '../../common/errors.js';
import { requireAuth } from '../auth/auth.middleware.js';

export const commentsRouter = Router();
commentsRouter.use(requireAuth);

const createSchema = z.object({
  content: z.string().min(1).max(2000),
  parentId: z.string().optional(),
});

commentsRouter.post('/posts/:postId/comments', asyncHandler(async (req: any, res) => {
  const postId = BigInt(req.params.postId);
  const input = createSchema.parse(req.body);

  const post = await prisma.post.findUnique({ where: { id: postId } });
  if (!post || post.status !== 'published') {
    throw errors.notFound('POST_NOT_FOUND');
  }

  const comment = await prisma.$transaction(async tx => {
    const created = await tx.comment.create({
      data: {
        postId,
        authorId: req.user.id,
        parentId: input.parentId ? BigInt(input.parentId) : null,
        content: input.content,
      },
    });

    await tx.post.update({
      where: { id: postId },
      data: { commentCount: { increment: 1 } },
    });

    await tx.outboxEvent.create({
      data: {
        type: 'comment.created',
        payload: {
          commentId: created.id.toString(),
          postId: postId.toString(),
          authorId: req.user.id.toString(),
        },
      },
    });

    return created;
  });

  res.status(201).json({ code: 'OK', data: { id: comment.id.toString() } });
}));

commentsRouter.get('/posts/:postId/comments', asyncHandler(async (req: any, res) => {
  const postId = BigInt(req.params.postId);
  const limit = Math.min(Number(req.query.limit ?? 20), 50);

  const comments = await prisma.comment.findMany({
    where: { postId, status: 'published', deletedAt: null },
    orderBy: { createdAt: 'asc' },
    take: limit,
  });

  res.json({
    code: 'OK',
    data: comments.map(c => ({
      id: c.id.toString(),
      parentId: c.parentId?.toString() ?? null,
      content: c.content,
      authorId: c.authorId.toString(),
      createdAt: c.createdAt,
    })),
  });
}));
```

**为什么同事务**：评论和计数不能一个成功一个失败；通知走 Outbox。

### 3.3 点赞

`apps/api/src/modules/likes/likes.routes.ts`：

```ts
import { Router } from 'express';
import { prisma } from '../../common/db.js';
import { asyncHandler } from '../../common/middleware.js';
import { requireAuth } from '../auth/auth.middleware.js';

export const likesRouter = Router();
likesRouter.use(requireAuth);

likesRouter.post('/posts/:postId/like', asyncHandler(async (req: any, res) => {
  const postId = BigInt(req.params.postId);

  await prisma.$transaction(async tx => {
    const created = await tx.like.createMany({
      data: [{ userId: req.user.id, targetType: 'post', targetId: postId }],
      skipDuplicates: true,
    });

    if (created.count === 1) {
      await tx.post.update({
        where: { id: postId },
        data: { likeCount: { increment: 1 } },
      });
      await tx.outboxEvent.create({
        data: {
          type: 'post.liked',
          payload: {
            postId: postId.toString(),
            userId: req.user.id.toString(),
          },
        },
      });
    }
  });

  res.json({ code: 'OK', data: {} });
}));

likesRouter.delete('/posts/:postId/like', asyncHandler(async (req: any, res) => {
  const postId = BigInt(req.params.postId);

  await prisma.$transaction(async tx => {
    const deleted = await tx.like.deleteMany({
      where: { userId: req.user.id, targetType: 'post', targetId: postId },
    });

    if (deleted.count === 1) {
      await tx.post.update({
        where: { id: postId },
        data: { likeCount: { decrement: 1 } },
      });
    }
  });

  res.json({ code: 'OK', data: {} });
}));
```

**为什么唯一约束 + `skipDuplicates`**：并发下两个请求都插入，只有一个 count=1，计数只加一次。

**验收**：连续点赞两次，`like_count` 只加 1。

### 3.4 信息流

`apps/api/src/modules/feed/feed.routes.ts`：

```ts
import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../../common/db.js';
import { asyncHandler } from '../../common/middleware.js';
import { requireAuth } from '../auth/auth.middleware.js';

export const feedRouter = Router();
feedRouter.use(requireAuth);

function parseCursor(cursor?: string) {
  if (!cursor) return null;
  const [at, id] = cursor.split('_');
  if (!at || !id) return null;
  return { at: new Date(at), id: BigInt(id) };
}

feedRouter.get('/', asyncHandler(async (req: any, res) => {
  const limit = Math.min(Number(req.query.limit ?? 20), 50);
  const cursor = parseCursor(req.query.cursor as string | undefined);

  const cursorClause = cursor
    ? Prisma.sql`AND (p.createdAt < ${cursor.at} OR (p.createdAt = ${cursor.at} AND p.id < ${cursor.id}))`
    : Prisma.empty;

  const rows = await prisma.$queryRaw<any[]>`
    SELECT p.id, p.title, p.content, p.likeCount, p.commentCount, p.createdAt
    FROM posts p
    JOIN follows f ON f.followeeId = p.authorId
    WHERE f.followerId = ${req.user.id}
      AND p.status = 'published'
      ${cursorClause}
    ORDER BY p.createdAt DESC, p.id DESC
    LIMIT ${limit + 1}
  `;

  const hasMore = rows.length > limit;
  const items = rows.slice(0, limit);
  const last = items.at(-1);

  res.json({
    code: 'OK',
    data: {
      items: items.map(p => ({
        id: p.id.toString(),
        title: p.title,
        content: p.content,
        likeCount: Number(p.likeCount),
        commentCount: Number(p.commentCount),
        createdAt: p.createdAt,
      })),
      nextCursor: hasMore && last
        ? `${new Date(last.createdAt).toISOString()}_${last.id}`
        : null,
    },
  });
}));
```

> 这里用 `Prisma.sql` 拼条件、`Prisma.empty` 拼空条件；不要把 `$queryRaw` 嵌套在模板里。游标是 `(createdAt, id)` 复合条件，不用 `OFFSET`。

**为什么游标**：`OFFSET` 越翻越慢；游标稳定且不重不漏。

**验收**：连续翻页，id 不重复；最后一页 `nextCursor=null`。

## 阶段四：通知与治理

### 4.1 Outbox Worker + BullMQ

```bash
pnpm --filter api add bullmq ioredis
```

`apps/api/src/common/queue.ts`：

```ts
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { config } from './config/index.js';

const connection = new IORedis(config.REDIS_URL, {
  maxRetriesPerRequest: null,
});

export const notificationQueue = new Queue('notifications', { connection });
export { connection as redisConnection };
```

`apps/api/src/modules/notifications/outbox.worker.ts`：

```ts
import { prisma } from '../../common/db.js';
import { notificationQueue } from '../../common/queue.js';
import { logger } from '../../common/logger.js';

export function startOutboxWorker() {
  setInterval(async () => {
    try {
      await prisma.$transaction(async tx => {
        const events = await tx.$queryRaw<any[]>`
          SELECT id, type, payload
          FROM outbox_events
          WHERE status = 'pending'
          ORDER BY id ASC
          LIMIT 50
          FOR UPDATE SKIP LOCKED
        `;

        for (const event of events) {
          await notificationQueue.add(event.type, event.payload, {
            jobId: event.id.toString(),
            removeOnComplete: true,
          });
          await tx.outboxEvent.update({
            where: { id: event.id },
            data: { status: 'processing' },
          });
        }
      });
    } catch (err) {
      logger.error({ err }, 'outbox worker failed');
    }
  }, 1000);
}
```

> `FOR UPDATE SKIP LOCKED` 需要包在事务里；生产建议用 Prisma `$transaction` + 原生 SQL，或专用的 outbox 库。

### 4.2 通知消费者与 SSE

`apps/api/src/modules/notifications/notification.worker.ts`：

```ts
import { Worker } from 'bullmq';
import { prisma } from '../../common/db.js';
import { redisConnection } from '../../common/queue.js';

export function startNotificationWorker() {
  new Worker('notifications', async job => {
    if (job.name === 'user.followed') {
      const { followerId, followeeId } = job.data as any;

      const n = await prisma.notification.create({
        data: {
          userId: BigInt(followeeId),
          type: 'follow',
          actorId: BigInt(followerId),
          targetType: 'user',
          targetId: BigInt(followerId),
          payload: { followerId },
        },
      });

      await redisConnection.publish(
        `notify:${followeeId}`,
        JSON.stringify({ id: n.id.toString(), type: n.type, createdAt: n.createdAt }),
      );
      return;
    }

    if (!['post.liked', 'comment.created'].includes(job.name)) return;

    const { postId, userId, commentId } = job.data as any;

    const post = await prisma.post.findUnique({ where: { id: BigInt(postId) } });
    if (!post) return;

    // 自己操作自己不通知
    if (post.authorId === BigInt(userId)) return;

    const n = await prisma.notification.create({
      data: {
        userId: post.authorId,
        type: job.name === 'post.liked' ? 'like' : 'comment',
        actorId: BigInt(userId),
        targetType: 'post',
        targetId: post.id,
        payload: { postId, commentId },
      },
    });

    await redisConnection.publish(
      `notify:${post.authorId}`,
      JSON.stringify({
        id: n.id.toString(),
        type: n.type,
        postId,
        createdAt: n.createdAt,
      }),
    );
  }, { connection: redisConnection });
}
```

`apps/api/src/modules/notifications/stream.routes.ts`：

```ts
import { Router } from 'express';
import { requireAuth } from '../auth/auth.middleware.js';
import { redisConnection } from '../../common/queue.js';

export const streamRouter = Router();

streamRouter.get('/notifications/stream', requireAuth, async (req: any, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders?.();

  const sub = redisConnection.duplicate();
  await sub.subscribe(`notify:${req.user.id}`);

  sub.on('message', (_, message) => {
    res.write(`event: notification\ndata: ${message}\n\n`);
  });

  const heartbeat = setInterval(() => res.write(': ping\n\n'), 15000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sub.quit();
  });
});
```

`apps/api/src/modules/notifications/notifications.routes.ts`：

```ts
import { Router } from 'express';
import { prisma } from '../../common/db.js';
import { asyncHandler } from '../../common/middleware.js';
import { requireAuth } from '../auth/auth.middleware.js';

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.get('/', asyncHandler(async (req: any, res) => {
  const items = await prisma.notification.findMany({
    where: { userId: req.user.id },
    orderBy: { createdAt: 'desc' },
    take: 30,
  });

  res.json({
    code: 'OK',
    data: items.map(n => ({
      id: n.id.toString(),
      type: n.type,
      readAt: n.readAt,
      payload: n.payload,
      createdAt: n.createdAt,
    })),
  });
}));

notificationsRouter.post('/read', asyncHandler(async (req: any, res) => {
  await prisma.notification.updateMany({
    where: { userId: req.user.id, readAt: null },
    data: { readAt: new Date() },
  });
  res.json({ code: 'OK', data: {} });
}));

// 角标只关心数量，不要为了一个数字把最近 30 条全拉到前端
notificationsRouter.get('/unread-count', asyncHandler(async (req: any, res) => {
  const count = await prisma.notification.count({
    where: { userId: req.user.id, readAt: null },
  });
  res.json({ code: 'OK', data: { count } });
}));
```

**为什么**：Outbox 保证事件不丢；BullMQ 重试；Redis pub/sub 支持多实例；SSE 比 WebSocket 简单。

**验收**：A 点赞 B 的帖子，B 的 SSE 收到通知；A 点赞自己的帖子不通知。

### 4.3 审核与举报

`apps/api/src/modules/moderation/moderation.routes.ts`：

```ts
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../common/db.js';
import { asyncHandler } from '../../common/middleware.js';
import { errors } from '../../common/errors.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { requirePermission } from '../auth/rbac.js';

export const moderationRouter = Router();
moderationRouter.use(requireAuth);

const reportSchema = z.object({
  targetType: z.enum(['post', 'comment', 'user']),
  targetId: z.string(),
  reason: z.string().min(1).max(255),
});

moderationRouter.post('/reports', asyncHandler(async (req: any, res) => {
  const input = reportSchema.parse(req.body);
  const report = await prisma.report.create({
    data: {
      reporterId: req.user.id,
      targetType: input.targetType,
      targetId: BigInt(input.targetId),
      reason: input.reason,
    },
  });
  res.status(201).json({ code: 'OK', data: { id: report.id.toString() } });
}));

moderationRouter.get(
  '/admin/posts',
  requirePermission('post:review'),
  asyncHandler(async (req: any, res) => {
    const posts = await prisma.post.findMany({
      where: { status: 'pending' },
      orderBy: { createdAt: 'asc' },
      take: 50,
    });
    res.json({
      code: 'OK',
      data: posts.map(p => ({ id: p.id.toString(), title: p.title, content: p.content })),
    });
  }),
);

moderationRouter.post(
  '/admin/posts/:id/approve',
  requirePermission('post:review'),
  asyncHandler(async (req: any, res) => {
    const id = BigInt(req.params.id);
    await prisma.$transaction([
      prisma.post.update({ where: { id }, data: { status: 'published' } }),
      prisma.moderationRecord.create({
        data: {
          targetType: 'post',
          targetId: id,
          action: 'approve',
          operatorId: req.user.id,
        },
      }),
    ]);
    res.json({ code: 'OK', data: {} });
  }),
);

moderationRouter.post(
  '/admin/posts/:id/reject',
  requirePermission('post:review'),
  asyncHandler(async (req: any, res) => {
    const id = BigInt(req.params.id);
    await prisma.$transaction([
      prisma.post.update({ where: { id }, data: { status: 'rejected' } }),
      prisma.moderationRecord.create({
        data: {
          targetType: 'post',
          targetId: id,
          action: 'reject',
          operatorId: req.user.id,
          reason: req.body?.reason,
        },
      }),
    ]);
    res.json({ code: 'OK', data: {} });
  }),
);

moderationRouter.get(
  '/admin/reports',
  requirePermission('report:handle'),
  asyncHandler(async (_req: any, res) => {
    const reports = await prisma.report.findMany({
      where: { status: 'pending' },
      orderBy: { createdAt: 'asc' },
      take: 50,
    });
    res.json({
      code: 'OK',
      data: reports.map(r => ({
        id: r.id.toString(),
        targetType: r.targetType,
        targetId: r.targetId.toString(),
        reason: r.reason,
        createdAt: r.createdAt,
      })),
    });
  }),
);

moderationRouter.post(
  '/admin/reports/:id/resolve',
  requirePermission('report:handle'),
  asyncHandler(async (req: any, res) => {
    const id = BigInt(req.params.id);
    await prisma.$transaction([
      prisma.report.update({
        where: { id },
        data: { status: 'resolved', handledBy: req.user.id },
      }),
      prisma.moderationRecord.create({
        data: {
          targetType: 'report',
          targetId: id,
          action: 'resolve',
          operatorId: req.user.id,
        },
      }),
    ]);
    res.json({ code: 'OK', data: {} });
  }),
);
```

**为什么状态机 + 审计**：内容可回溯，审核动作有记录；驳回同理，写 `reject`。

在 `apps/api/src/server.ts` 启动两个 worker：

```ts
import { startOutboxWorker } from './modules/notifications/outbox.worker.js';
import { startNotificationWorker } from './modules/notifications/notification.worker.js';

startOutboxWorker();
startNotificationWorker();
```

## 阶段五：商业化与交付

### 5.1 会员与订单

`apps/api/src/modules/memberships/orders.routes.ts`：

```ts
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../common/db.js';
import { asyncHandler } from '../../common/middleware.js';
import { errors } from '../../common/errors.js';
import { requireAuth } from '../auth/auth.middleware.js';

export const ordersRouter = Router();
ordersRouter.use(requireAuth);

const createSchema = z.object({ planId: z.string() });

ordersRouter.post('/', asyncHandler(async (req: any, res) => {
  const input = createSchema.parse(req.body);
  const key = req.header('Idempotency-Key');
  if (!key) throw errors.validation({ message: 'Idempotency-Key required' });

  const existing = await prisma.order.findUnique({ where: { idempotencyKey: key } });
  if (existing) {
    res.json({ code: 'OK', data: { id: existing.id.toString(), reused: true } });
    return;
  }

  const plan = await prisma.plan.findUnique({ where: { id: BigInt(input.planId) } });
  if (!plan || plan.status !== 'active') throw errors.notFound('PLAN_NOT_FOUND');

  const order = await prisma.order.create({
    data: {
      userId: req.user.id,
      planId: plan.id,
      amountCents: plan.priceCents,
      idempotencyKey: key,
    },
  });

  res.status(201).json({ code: 'OK', data: { id: order.id.toString() } });
}));

ordersRouter.post('/:id/mock-pay', asyncHandler(async (req: any, res) => {
  const id = BigInt(req.params.id);
  const order = await prisma.order.findUnique({ where: { id } });
  if (!order || order.userId !== req.user.id) throw errors.notFound('ORDER_NOT_FOUND');
  if (order.status === 'paid') {
    res.json({ code: 'OK', data: { alreadyPaid: true } });
    return;
  }

  const plan = await prisma.plan.findUnique({ where: { id: order.planId } });

  await prisma.$transaction(async tx => {
    await tx.order.update({
      where: { id },
      data: { status: 'paid', paidAt: new Date() },
    });

    await tx.entitlement.create({
      data: {
        userId: req.user.id,
        type: `membership:${plan?.code ?? 'unknown'}`,
        expiresAt: new Date(Date.now() + (plan?.durationDays ?? 30) * 86400000),
      },
    });
  });

  res.json({ code: 'OK', data: {} });
}));
```

`apps/api/src/modules/memberships/plans.routes.ts`：

```ts
import { Router } from 'express';
import { prisma } from '../../common/db.js';
import { asyncHandler } from '../../common/middleware.js';

export const plansRouter = Router();

plansRouter.get('/', asyncHandler(async (_req, res) => {
  const plans = await prisma.plan.findMany({
    where: { status: 'active' },
    orderBy: { priceCents: 'asc' },
  });

  res.json({
    code: 'OK',
    data: plans.map(p => ({
      id: p.id.toString(),
      code: p.code,
      name: p.name,
      priceCents: p.priceCents,
      durationDays: p.durationDays,
    })),
  });
}));
```

`apps/api/prisma/seed.ts` 里补套餐：

```ts
await prisma.plan.upsert({
  where: { code: 'monthly' },
  create: { code: 'monthly', name: '月卡', priceCents: 1900, durationDays: 30 },
  update: {},
});
```

**为什么幂等键**：用户连点/网络重试不会重复下单；支付回调用订单状态保证只发一次权益。

### 5.2 文件上传

```bash
pnpm --filter api add @aws-sdk/client-s3 @aws-sdk/s3-request-presigner
```

`apps/api/src/modules/uploads/uploads.routes.ts`：

```ts
import { Router } from 'express';
import { z } from 'zod';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { asyncHandler } from '../../common/middleware.js';
import { requireAuth } from '../auth/auth.middleware.js';

export const uploadsRouter = Router();
uploadsRouter.use(requireAuth);

const s3 = new S3Client({
  region: 'us-east-1',
  endpoint: 'http://127.0.0.1:9000',
  forcePathStyle: true,
  credentials: { accessKeyId: 'minio', secretAccessKey: 'minio123' },
});

const schema = z.object({
  filename: z.string().min(1).max(200),
  contentType: z.string().regex(/^image\/(png|jpe?g|webp)$/),
});

uploadsRouter.post('/presign', asyncHandler(async (req: any, res) => {
  const input = schema.parse(req.body);
  // 文件名只留安全字符，避免 / 和 .. 污染对象 key
  const safeName = input.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  const key = `uploads/${req.user.id}/${Date.now()}-${safeName}`;

  const url = await getSignedUrl(
    s3,
    new PutObjectCommand({
      Bucket: 'community',
      Key: key,
      ContentType: input.contentType,
    }),
    { expiresIn: 300 },
  );

  res.json({ code: 'OK', data: { url, key } });
}));
```

**为什么直传**：图片不经过 API 服务器，省带宽和内存；服务端只发签名和存元数据。

> 生产把 endpoint/credentials 换成环境变量或 STS 临时凭证；预签名只签类型不够，大小要在 bucket policy 或服务端回调里校验。

### 5.3 搜索

`apps/api/src/modules/search/search.routes.ts`：

```ts
import { Router } from 'express';
import { prisma } from '../../common/db.js';
import { asyncHandler } from '../../common/middleware.js';

export const searchRouter = Router();

searchRouter.get('/', asyncHandler(async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  if (q.length < 2) {
    res.json({ code: 'OK', data: { posts: [], users: [] } });
    return;
  }

  const [posts, users] = await Promise.all([
    prisma.post.findMany({
      where: {
        status: 'published',
        OR: [{ title: { contains: q } }, { content: { contains: q } }],
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { id: true, title: true, content: true, createdAt: true },
    }),
    prisma.user.findMany({
      where: { nickname: { contains: q } },
      take: 10,
      select: { id: true, nickname: true, avatarUrl: true },
    }),
  ]);

  res.json({
    code: 'OK',
    data: {
      posts: posts.map(p => ({
        id: p.id.toString(),
        title: p.title,
        excerpt: p.content.slice(0, 120),
        createdAt: p.createdAt,
      })),
      users: users.map(u => ({
        id: u.id.toString(),
        nickname: u.nickname,
        avatarUrl: u.avatarUrl,
      })),
    },
  });
}));
```

**为什么先 LIKE**：数据量不大时够用；上规模后换 Meilisearch/ES，通过 Outbox 同步索引。
**注意**：MySQL 的 `LIKE %q%` 用不到普通索引；数据量大时要上全文索引或独立搜索引擎。

### 5.4 后台管理

- 审核、举报、封禁、删除；
- 所有写操作 `moderation_records`；
- 权限码：`post:review`、`report:handle`、`user:ban`、`admin:access`；
- 分页用页码；
- 后台前端独立。

`apps/api/src/modules/admin/admin.routes.ts`：

```ts
import { Router } from 'express';
import { prisma } from '../../common/db.js';
import { asyncHandler } from '../../common/middleware.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { requirePermission } from '../auth/rbac.js';

export const adminRouter = Router();
adminRouter.use(requireAuth);

adminRouter.get(
  '/users',
  requirePermission('admin:access'),
  asyncHandler(async (req: any, res) => {
    const page = Math.max(Number(req.query.page ?? 1), 1);
    const pageSize = Math.min(Number(req.query.pageSize ?? 20), 100);

    const [total, items] = await Promise.all([
      prisma.user.count(),
      prisma.user.findMany({
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          nickname: true,
          email: true,
          status: true,
          createdAt: true,
        },
      }),
    ]);

    res.json({
      code: 'OK',
      data: {
        total,
        page,
        pageSize,
        items: items.map(u => ({
          id: u.id.toString(),
          nickname: u.nickname,
          email: u.email,
          status: u.status,
          createdAt: u.createdAt,
        })),
      },
    });
  }),
);

adminRouter.post(
  '/users/:id/ban',
  requirePermission('user:ban'),
  asyncHandler(async (req: any, res) => {
    const id = BigInt(req.params.id);

    await prisma.$transaction([
      prisma.user.update({ where: { id }, data: { status: 'banned' } }),
      prisma.moderationRecord.create({
        data: {
          targetType: 'user',
          targetId: id,
          action: 'ban',
          operatorId: req.user.id,
          reason: req.body?.reason,
        },
      }),
    ]);

    res.json({ code: 'OK', data: {} });
  }),
);
```

**为什么后台单独一个 router**：后台接口天然带 `admin:*` 前缀，权限码集中，方便审计和网关限制。

### 5.5 app.ts 完整接线

每加一个模块，就在 `app.ts` 挂一行；最终如下：

`apps/api/src/app.ts`：

```ts
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';

import { config } from './common/config/index.js';
import { errorHandler, trace } from './common/middleware.js';
import { healthRouter } from './common/health.js';

import { authRouter } from './modules/auth/auth.controller.js';
import { usersRouter } from './modules/users/users.routes.js';
import { postsRouter } from './modules/posts/posts.routes.js';
import { commentsRouter } from './modules/comments/comments.routes.js';
import { likesRouter } from './modules/likes/likes.routes.js';
import { feedRouter } from './modules/feed/feed.routes.js';
import { streamRouter } from './modules/notifications/stream.routes.js';
import { notificationsRouter } from './modules/notifications/notifications.routes.js';
import { moderationRouter } from './modules/moderation/moderation.routes.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { ordersRouter } from './modules/memberships/orders.routes.js';
import { plansRouter } from './modules/memberships/plans.routes.js';
import { uploadsRouter } from './modules/uploads/uploads.routes.js';
import { searchRouter } from './modules/search/search.routes.js';

(BigInt.prototype as any).toJSON = function () {
  return this.toString();
};

export function createApp() {
  const app = express();

  app.use(trace);
  app.use(cors({ origin: config.WEB_ORIGIN, credentials: true }));

  // 7.4 的支付回调必须挂在 express.json() 之前（原始 body 验签）
  // app.use('/api/v1/payments', paymentRouter);

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.use('/health', healthRouter);

  // 公开或自带前缀的路由先挂
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/users', usersRouter);
  app.use('/api/v1/posts', postsRouter);
  app.use('/api/v1/feed', feedRouter);
  app.use('/api/v1/notifications', notificationsRouter);
  app.use('/api/v1/plans', plansRouter);
  app.use('/api/v1/search', searchRouter);
  app.use('/api/v1/uploads', uploadsRouter);
  app.use('/api/v1/orders', ordersRouter);

  // 这三个 router 挂在 /api/v1 且在内部 use(requireAuth)：
  // 会把所有进入它们的请求都拦一次，所以必须放在公开路由之后
  app.use('/api/v1', streamRouter);
  app.use('/api/v1', commentsRouter);
  app.use('/api/v1', likesRouter);
  app.use('/api/v1', moderationRouter);
  app.use('/api/v1/admin', adminRouter);

  app.use((req: any, res) => {
    res.status(404).json({
      code: 'NOT_FOUND',
      message: 'Not found',
      traceId: req.traceId,
    });
  });

  app.use(errorHandler);

  return app;
}
```

**为什么 BigInt 转字符串**：Prisma 的 BigInt 不能直接 `res.json`；全局 `toJSON` 让所有响应安全。
**为什么 CORS + credentials**：前端 5173 跨域带 Cookie；`origin` 不能是 `*`。
**为什么 `/api/v1` 挂多个 router**：comments/likes/moderation 的路径里已经带完整子路径，避免重复前缀。
**为什么公开路由要先挂**：挂在 `/api/v1` 的 router 内部的 `use(requireAuth)` 对**所有进入该 router 的请求**生效，不管路径是否匹配到具体路由。`/plans`、`/search` 如果挂在这些 router 之后，会被误拦成 401。

> 代价是未命中的受保护请求可能经过两三层 `requireAuth`。要彻底消除，就把 `requireAuth` 从 router 级下沉到每条路由，或把 comments/likes 挂到 `/api/v1/posts` 并改写路径。

## 阶段六：前端与测试

**这一阶段的目标**：把前五章的接口接成一个可演示的闭环——注册登录 → 关注 → 发帖 → 审核 → 信息流 → 点赞评论 → 通知 → 搜索 → 会员 → 后台。

**先划清边界**：前端隐藏按钮只是体验，**不是安全边界**。所有权限判断仍由 API 的 `requirePermission` 决定；前端只负责“别把点不了的按钮画出来”。

### 6.1 前端骨架与请求层

```bash
pnpm create vite apps/web --template react-ts
pnpm --filter web add react-router-dom @tanstack/react-query
```

`apps/web/vite.config.ts`：

```ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
    },
  },
});
```

`apps/web/src/lib/api.ts`：

```ts
const BASE = import.meta.env.VITE_API_BASE ?? '/api/v1';

let accessToken = '';
let refreshing: Promise<string> | null = null;
let onUnauthorized: (() => void) | null = null;

export function setAccessToken(token: string) {
  accessToken = token;
}

export function getAccessToken() {
  return accessToken;
}

export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

/** 多个请求同时 401 时只发一次 refresh */
function refreshAccessToken(): Promise<string> {
  if (!refreshing) {
    refreshing = fetch(`${BASE}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    })
      .then(async res => {
        if (!res.ok) throw new Error('refresh failed');
        const body = await res.json();
        setAccessToken(body.data.accessToken);
        return body.data.accessToken as string;
      })
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

export async function api<T>(
  path: string,
  options: RequestInit = {},
  retried = false,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);

  const res = await fetch(`${BASE}${path}`, {
    ...options,
    credentials: 'include',
    headers,
  });

  // /auth/* 自己处理 401，避免 refresh 失败时递归
  if (res.status === 401 && !retried && !path.startsWith('/auth/')) {
    try {
      await refreshAccessToken();
    } catch {
      onUnauthorized?.();
      throw new ApiError('UNAUTHORIZED', '登录已过期');
    }
    return api<T>(path, options, true);
  }

  if (res.status === 204) return undefined as T;

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      body.code ?? 'HTTP_ERROR',
      body.message ?? `HTTP ${res.status}`,
      body.details,
    );
  }
  return body.data as T;
}
```

**为什么这么写**：

- access token 只放内存，刷新页面后用 httpOnly 的 refresh Cookie 换回来；
- refresh 用**单飞 Promise**（同一时刻只有一个刷新请求），避免并发 401 刷出多个 token；
- 只重试一次（`retried`），否则 refresh 一直失败会变成死循环；
- `FormData` 不能手动设 `Content-Type`，否则 boundary 丢了，上传会失败。

**验收**：登录后把 access token 手动清空，再请求受保护接口，能自动 refresh 并返回数据；refresh Cookie 失效时跳到登录页。

**常见错误**：

- 401 里判断 `path.startsWith('/auth/')` 漏了，刷新失败后无限递归；
- Cookie 是 `path=/api/v1/auth`，在别的路径下 `credentials: 'include'` 也带不上；
- 生产跨域时 `SameSite=Lax` + 不同站点，Cookie 不会发送，需要同域反代或 `SameSite=None; Secure`。

### 6.2 登录态、注册与路由守卫

先给 `/users/me` 补上角色，前端才知道要不要显示后台入口：

`apps/api/src/modules/users/users.routes.ts`：

```ts
usersRouter.get('/me', asyncHandler(async (req: any, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!user) throw errors.notFound('USER_NOT_FOUND');

  const roles = await prisma.userRole.findMany({
    where: { userId: user.id },
    include: { role: true },
  });

  res.json({
    code: 'OK',
    data: {
      id: user.id.toString(),
      nickname: user.nickname,
      avatarUrl: user.avatarUrl,
      bio: user.bio,
      roles: roles.map(r => r.role.code),
    },
  });
}));
```

> 这里只返回角色码，不返回权限码。精确到按钮的权限应由服务端在关键接口校验，前端不复制一份权限表。

`apps/web/src/lib/auth.tsx`：

```tsx
import {
  createContext, useContext, useEffect, useMemo, useState,
} from 'react';
import { api, setAccessToken, setUnauthorizedHandler } from './api';

export type Me = {
  id: string;
  nickname: string;
  avatarUrl: string | null;
  bio: string | null;
  roles: string[];
};

type AuthState = {
  me: Me | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  reload: () => Promise<void>;
};

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = async () => {
    try {
      const { accessToken } = await api<{ accessToken: string }>('/auth/refresh', {
        method: 'POST',
      });
      setAccessToken(accessToken);
      setMe(await api<Me>('/users/me'));
    } catch {
      setAccessToken('');
      setMe(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void reload();
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => setMe(null));
  }, []);

  const login = async (email: string, password: string) => {
    const data = await api<{ accessToken: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setAccessToken(data.accessToken);
    setMe(await api<Me>('/users/me'));
  };

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setAccessToken('');
    setMe(null);
  };

  const value = useMemo(
    () => ({ me, loading, login, logout, reload }),
    [me, loading],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const value = useContext(Ctx);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
```

`apps/web/src/components/ProtectedRoute.tsx`：

```tsx
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth';

export function ProtectedRoute({
  children,
  adminOnly = false,
}: {
  children: React.ReactNode;
  adminOnly?: boolean;
}) {
  const { me, loading } = useAuth();
  const location = useLocation();

  if (loading) return <p>加载登录态…</p>;

  if (!me) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }

  if (adminOnly && !me.roles.includes('admin')) {
    return <Navigate to="/feed" replace />;
  }

  return <>{children}</>;
}
```

登录页要防开放重定向：`next` 只接受站内路径。

`apps/web/src/pages/Login.tsx`：

```tsx
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';

function safeNext(raw: string | null) {
  if (!raw) return '/feed';
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/feed';
  return raw;
}

export function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await login(email, password);
      navigate(safeNext(params.get('next')), { replace: true });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <form onSubmit={submit}>
      <h1>登录</h1>
      <input value={email} onChange={e => setEmail(e.target.value)} placeholder="email" />
      <input
        type="password"
        value={password}
        onChange={e => setPassword(e.target.value)}
        placeholder="password"
      />
      <button type="submit">登录</button>
      {error && <p role="alert">{error}</p>}
      <Link to="/register">没有账号？注册</Link>
    </form>
  );
}
```

注册页调用 `POST /auth/register` 后直接登录：

`apps/web/src/pages/Register.tsx`：

```tsx
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

export function Register() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ email, password, nickname }),
      });
      await login(email, password);
      navigate('/feed', { replace: true });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <form onSubmit={submit}>
      <h1>注册</h1>
      <input value={nickname} onChange={e => setNickname(e.target.value)} placeholder="昵称" />
      <input value={email} onChange={e => setEmail(e.target.value)} placeholder="email" />
      <input
        type="password"
        value={password}
        onChange={e => setPassword(e.target.value)}
        placeholder="至少 8 位"
      />
      <button type="submit">注册并登录</button>
      {error && <p role="alert">{error}</p>}
      <Link to="/login">已有账号？登录</Link>
    </form>
  );
}
```

**为什么**：注册接口只返回 id，不自动发 token；显式再登录一次，流程简单、错误提示清楚。

**验收**：

- 刷新页面仍保持登录；
- 未登录访问 `/compose` 跳到 `/login?next=/compose`，登录后回到 `/compose`；
- 普通用户直接敲 `/admin/review` 被送回 `/feed`；
- `?next=//evil.com` 被忽略。

**常见错误**：

- 把 `/login` 也包进 `ProtectedRoute` → 未登录跳登录，死循环；
- `next` 不校验，变成开放重定向；
- `AuthProvider` 放在 `BrowserRouter` 外面却用路由 Hook。

### 6.3 信息流：游标分页与无限滚动

`GET /feed` 返回 `{ items, nextCursor }`，客户端把游标当**不透明字符串**原样回传，不解析时间。

`apps/web/src/pages/Feed.tsx`：

```tsx
import { useEffect, useRef } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';

type Post = {
  id: string;
  title: string | null;
  content: string;
  likeCount: number;
  commentCount: number;
  createdAt: string;
};

type FeedPage = { items: Post[]; nextCursor: string | null };

export function Feed() {
  const sentinel = useRef<HTMLDivElement>(null);

  const query = useInfiniteQuery({
    queryKey: ['feed'],
    initialPageParam: '',
    queryFn: ({ pageParam }) => {
      const cursor = pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : '';
      return api<FeedPage>(`/feed?limit=20${cursor}`);
    },
    getNextPageParam: last => last.nextCursor ?? undefined,
  });

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;

    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && query.hasNextPage && !query.isFetchingNextPage) {
        void query.fetchNextPage();
      }
    }, { rootMargin: '200px' });

    io.observe(el);
    return () => io.disconnect();
  }, [query.hasNextPage, query.isFetchingNextPage, query.fetchNextPage]);

  if (query.isLoading) return <p>加载中…</p>;
  if (query.isError) return <p>加载失败：{(query.error as Error).message}</p>;

  const posts = query.data?.pages.flatMap(p => p.items) ?? [];

  return (
    <section>
      <h1>关注流</h1>
      {posts.length === 0 && <p>还没有内容，去关注几个人或自己发一篇。</p>}

      {posts.map(post => (
        <article key={post.id}>
          <h2>
            <Link to={`/posts/${post.id}`}>{post.title ?? '无标题'}</Link>
          </h2>
          <p>{post.content}</p>
          <small>{post.likeCount} 赞 · {post.commentCount} 评论</small>
        </article>
      ))}

      <div ref={sentinel} />
      {query.isFetchingNextPage && <p>加载更多…</p>}
      {!query.hasNextPage && posts.length > 0 && <p>没有更多了</p>}
    </section>
  );
}
```

**为什么**：

- `initialPageParam: ''` 是 TanStack Query v5 的必填项，缺了类型和运行都会报错；
- 游标分页不能用 `offset`，翻页期间有新帖子插入也不会重复；
- `rootMargin: '200px'` 提前加载，避免用户滚到底才转圈。

**验收**：造 25 条已发布帖子，首屏 20 条，滚到底再加载 5 条，id 不重复，最后显示“没有更多了”。

**常见错误**：

- 把 `nextCursor` 当对象解析，后端格式一变就崩；客户端只透传；
- `query.data.pages` 忘了 `flatMap`，只显示第一页；
- `IntersectionObserver` 的回调闭包拿到旧值，依赖数组要带 `hasNextPage`。

### 6.4 帖子详情：乐观点赞与评论

先让详情接口带上作者，前端才能判断“删除”按钮：

```ts
res.json({
  code: 'OK',
  data: {
    id: post.id.toString(),
    authorId: post.authorId.toString(), // 新增
    title: post.title,
    content: post.content,
    status: post.status,
    likeCount: post.likeCount,
    commentCount: post.commentCount,
    createdAt: post.createdAt,
  },
});
```

`apps/web/src/pages/PostDetail.tsx`：

```tsx
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

type Post = {
  id: string;
  authorId: string;
  title: string | null;
  content: string;
  status: string;
  likeCount: number;
  commentCount: number;
};

type Comment = {
  id: string;
  parentId: string | null;
  content: string;
  authorId: string;
  createdAt: string;
};

export function PostDetail() {
  const { id } = useParams();
  const { me } = useAuth();
  const qc = useQueryClient();
  const [content, setContent] = useState('');

  const post = useQuery({
    queryKey: ['post', id],
    queryFn: () => api<Post>(`/posts/${id}`),
  });

  const comments = useQuery({
    queryKey: ['comments', id],
    queryFn: () => api<Comment[]>(`/posts/${id}/comments?limit=50`),
  });

  const like = useMutation({
    mutationFn: () => api(`/posts/${id}/like`, { method: 'POST' }),
    onMutate: async () => {
      await qc.cancelQueries({ queryKey: ['post', id] });
      const previous = qc.getQueryData<Post>(['post', id]);
      if (previous) {
        qc.setQueryData<Post>(['post', id], {
          ...previous,
          likeCount: previous.likeCount + 1,
        });
      }
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(['post', id], ctx.previous);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['post', id] }),
  });

  const comment = useMutation({
    mutationFn: () => api(`/posts/${id}/comments`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),
    onSuccess: () => {
      setContent('');
      qc.invalidateQueries({ queryKey: ['comments', id] });
      qc.invalidateQueries({ queryKey: ['post', id] });
    },
  });

  if (post.isLoading) return <p>加载中…</p>;
  if (post.isError || !post.data) return <p>帖子不存在或不可见</p>;

  return (
    <article>
      <h1>{post.data.title ?? '无标题'}</h1>
      {post.data.status !== 'published' && <p>状态：{post.data.status}</p>}
      <p>{post.data.content}</p>

      <button disabled={like.isPending} onClick={() => like.mutate()}>
        {post.data.likeCount} 赞
      </button>
      {me?.id === post.data.authorId && (
        <button
          onClick={async () => {
            await api(`/posts/${id}`, { method: 'DELETE' });
            location.href = '/feed';
          }}
        >
          删除
        </button>
      )}

      <h2>评论</h2>
      <ul>
        {comments.data?.map(c => (
          <li key={c.id}>
            {c.parentId && <span>回复：</span>}
            {c.content}
          </li>
        ))}
      </ul>

      <textarea value={content} onChange={e => setContent(e.target.value)} />
      <button
        disabled={!content.trim() || comment.isPending}
        onClick={() => comment.mutate()}
      >
        发表评论
      </button>
      {comment.isError && <p role="alert">{(comment.error as Error).message}</p>}
    </article>
  );
}
```

**为什么乐观更新**：点赞是高频轻操作，等服务端返回再变数字会显得卡。代价是失败时要回滚，所以 `onMutate` 保存快照、`onError` 还原、`onSettled` 再以服务端为准。

**注意**：服务端用唯一约束保证重复点赞不重复计数，前端乐观 +1 可能与服务端差 1；`onSettled` 的失效重取会把数字拉回真实值。

**验收**：连点两次赞，按钮不重复累加，刷新后计数与数据库一致；评论后列表和总数都更新。

### 6.5 发帖、个人资料与头像直传

发帖页只做两件事：提交和提示“待审核”。

`apps/web/src/pages/Compose.tsx`：

```tsx
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';

export function Compose() {
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [done, setDone] = useState(false);

  const create = useMutation({
    mutationFn: () => api<{ id: string; status: string }>('/posts', {
      method: 'POST',
      body: JSON.stringify({ title: title.trim() || undefined, content }),
    }),
    onSuccess: () => {
      setDone(true);
      setTitle('');
      setContent('');
      qc.invalidateQueries({ queryKey: ['feed'] });
    },
  });

  return (
    <section>
      <h1>发帖</h1>
      <input value={title} onChange={e => setTitle(e.target.value)} placeholder="标题（可选）" />
      <textarea value={content} onChange={e => setContent(e.target.value)} placeholder="正文" />
      <button
        disabled={!content.trim() || create.isPending}
        onClick={() => {
          setDone(false);
          create.mutate();
        }}
      >
        提交
      </button>
      {create.isError && <p role="alert">{(create.error as Error).message}</p>}
      {done && <p>已提交，等待审核通过后出现在信息流。</p>}
    </section>
  );
}
```

头像走预签名直传：浏览器先拿签名 URL，再把文件 `PUT` 到对象存储，最后把公开地址写回资料。

`apps/web/src/pages/Profile.tsx`：

```tsx
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

const MAX_BYTES = 2 * 1024 * 1024;

export function Profile() {
  const { me, reload } = useAuth();
  const [nickname, setNickname] = useState(me?.nickname ?? '');
  const [bio, setBio] = useState(me?.bio ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const uploadAvatar = async (file: File) => {
    setError('');
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) {
      setError('只支持 PNG / JPEG / WebP');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('图片不能超过 2MB');
      return;
    }

    setBusy(true);
    try {
      const { url, key } = await api<{ url: string; key: string }>('/uploads/presign', {
        method: 'POST',
        body: JSON.stringify({ filename: file.name, contentType: file.type }),
      });

      const put = await fetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!put.ok) throw new Error('上传失败');

      const base = import.meta.env.VITE_S3_PUBLIC_BASE
        ?? 'http://127.0.0.1:9000/community';
      await api('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl: `${base}/${key}` }),
      });
      await reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    await api('/users/me', {
      method: 'PATCH',
      body: JSON.stringify({ nickname, bio }),
    });
    await reload();
  };

  return (
    <section>
      <h1>个人资料</h1>
      <img src={me?.avatarUrl ?? ''} alt="" width={96} height={96} />
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        disabled={busy}
        onChange={e => {
          const file = e.target.files?.[0];
          if (file) void uploadAvatar(file);
        }}
      />
      <input value={nickname} onChange={e => setNickname(e.target.value)} />
      <textarea value={bio} onChange={e => setBio(e.target.value)} />
      <button onClick={() => void save()}>保存</button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
```

**为什么直传**：文件不经过 API 进程，省带宽和内存；服务端只签 5 分钟的 URL。

**安全边界**：预签名只限制了 `Content-Type`，**大小和真实文件类型必须在 bucket policy 或上传后的服务端校验**；前端那句 `file.size > MAX_BYTES` 只是体验，绕过它没有任何难度。

MinIO 的公开读地址要和 CORS/反代一起配；前端用环境变量取：

```env
VITE_S3_PUBLIC_BASE="http://127.0.0.1:9000/community"
```

**验收**：上传 1MB PNG 成功，资料头像更新；传 3MB 或 `.exe` 被拒绝；把签名 URL 换一个 Content-Type 上传应被对象存储拒绝。

### 6.6 通知中心：SSE 鉴权与断线重连

`GET /notifications/stream` 用的是 `requireAuth`（Bearer），不是 Cookie；前端必须显式带 `Authorization`。

`apps/web/src/hooks/useNotificationStream.ts`：

```ts
import { useEffect, useRef } from 'react';
import { getAccessToken } from '../lib/api';

export type NotificationItem = {
  id: string;
  type: string;
  postId?: string;
  createdAt: string;
};

export function useNotificationStream(onNotify: (item: NotificationItem) => void) {
  const callback = useRef(onNotify);
  useEffect(() => {
    callback.current = onNotify;
  });

  useEffect(() => {
    const ac = new AbortController();
    let retry = 0;
    let timer: number | undefined;

    const connect = async () => {
      try {
        const base = import.meta.env.VITE_API_BASE ?? '/api/v1';
        const res = await fetch(`${base}/notifications/stream`, {
          headers: { Authorization: `Bearer ${getAccessToken()}` },
          signal: ac.signal,
        });
        if (!res.ok || !res.body) throw new Error(`SSE ${res.status}`);

        retry = 0;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            const data = frame
              .split('\n')
              .filter(line => line.startsWith('data:'))
              .map(line => line.slice(5).trim())
              .join('');
            if (data) callback.current(JSON.parse(data));
          }
        }
        throw new Error('stream closed');
      } catch (err) {
        if (ac.signal.aborted) return;
        const delay = Math.min(30_000, 1000 * 2 ** retry++);
        timer = window.setTimeout(connect, delay);
      }
    };

    void connect();
    return () => {
      ac.abort();
      if (timer) clearTimeout(timer);
    };
  }, []);
}
```

`apps/web/src/pages/Notifications.tsx`：

```tsx
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';

type Notification = {
  id: string;
  type: string;
  readAt: string | null;
  payload: Record<string, string> | null;
  createdAt: string;
};

export function Notifications() {
  const qc = useQueryClient();

  const list = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<Notification[]>('/notifications'),
  });

  const markRead = async () => {
    await api('/notifications/read', { method: 'POST' });
    await qc.invalidateQueries({ queryKey: ['notifications'] });
  };

  return (
    <section>
      <h1>通知</h1>
      <button onClick={() => void markRead()}>全部标为已读</button>
      <ul>
        {list.data?.map(n => (
          <li key={n.id}>
            {n.readAt ? '已读' : '未读'} · {n.type} ·{' '}
            {new Date(n.createdAt).toLocaleString()}
          </li>
        ))}
      </ul>
    </section>
  );
}
```

**为什么 SSE 挂在 Shell 而不是通知页**：一个页面只应有一条 SSE 连接。Shell 常驻，才能在任何页面实时更新未读角标；通知页只读缓存，不重复建连。

**为什么重连后要重新拉列表**：Redis pub/sub **不保存历史**，断线期间的事件不会补发。SSE 只负责“在线时尽快知道”，最终一致性靠 REST 列表；如果要严格补发，需要改成按 id 持久化 + `Last-Event-ID`。

**验收**：

- 两个浏览器分别登录 A、B，B 关注 A，A 发帖并由管理员审核通过，B 点赞 A 的帖子，A 页面通知角标实时 +1；
- 断网 10 秒再恢复，SSE 自动重连，列表拉取到断线期间的通知；
- 手动让 access token 失效，SSE 连续 401 时按指数退避，不刷爆控制台。

**常见错误**：

- 用 `EventSource`：它不能加 `Authorization` 头，这个接口会一直 401；
- 把 `onNotify` 直接放进 `useEffect` 依赖，父组件每次渲染都重连；
- 断线重连不做退避，服务端一挂就是重连风暴。

### 6.7 搜索页：URL 是状态

`apps/web/src/pages/Search.tsx`：

```tsx
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';

type SearchResult = {
  posts: { id: string; title: string | null; excerpt: string }[];
  users: { id: string; nickname: string; avatarUrl: string | null }[];
};

export function Search() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [input, setInput] = useState(q);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (input !== q) setParams(input ? { q: input } : {}, { replace: true });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [input, q, setParams]);

  const result = useQuery({
    queryKey: ['search', q],
    queryFn: () => api<SearchResult>(`/search?q=${encodeURIComponent(q)}`),
    enabled: q.trim().length >= 2,
  });

  return (
    <section>
      <h1>搜索</h1>
      <input
        value={input}
        onChange={e => setInput(e.target.value)}
        placeholder="至少 2 个字"
      />
      {q.trim().length < 2 && <p>输入至少 2 个字开始搜索。</p>}

      {result.data?.posts.map(p => (
        <article key={p.id}>
          <Link to={`/posts/${p.id}`}>{p.title ?? '无标题'}</Link>
          <p>{p.excerpt}</p>
        </article>
      ))}

      {result.data?.users.map(u => (
        <p key={u.id}>{u.nickname}</p>
      ))}

      {result.isFetching && <p>搜索中…</p>}
    </section>
  );
}
```

**为什么查询参数放 URL**：可分享、可后退、刷新不丢；组件里只保留输入框的瞬时值。

**为什么先 LIKE**：数据量小时够用；`%q%` 用不到普通索引，数据上来后换 Meilisearch/ES，用 Outbox 同步索引，接口形状不变。

**验收**：输入“社区”回车，URL 变成 `?q=社区`；刷新仍显示结果；输入 1 个字不发请求。

### 6.8 会员购买：幂等键与支付状态

下单接口要求 `Idempotency-Key`，同一个 key 重试只会产生一单。前端每次进入结算页生成一个 key，**重试沿用、成功后作废**。

`apps/web/src/pages/Membership.tsx`：

```tsx
import { useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';

type Plan = {
  id: string;
  code: string;
  name: string;
  priceCents: number;
  durationDays: number;
};

export function Membership() {
  const plans = useQuery({
    queryKey: ['plans'],
    queryFn: () => api<Plan[]>('/plans'),
  });

  // 同一个套餐的一次结算尝试共用一个 key；换套餐要换 key
  const checkout = useRef<{ key: string; planId: string } | null>(null);
  const [orderId, setOrderId] = useState('');
  const [paid, setPaid] = useState(false);

  const createOrder = useMutation({
    mutationFn: (planId: string) => {
      if (!checkout.current || checkout.current.planId !== planId) {
        checkout.current = { key: crypto.randomUUID(), planId };
      }
      const { key } = checkout.current;
      return api<{ id: string; reused?: boolean }>('/orders', {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({ planId }),
      });
    },
    onSuccess: order => {
      setOrderId(order.id);
      setPaid(false);
    },
  });

  const pay = useMutation({
    mutationFn: () => api(`/orders/${orderId}/mock-pay`, { method: 'POST' }),
    onSuccess: () => {
      setPaid(true);
      checkout.current = null; // 下一次购买是新订单
    },
  });

  return (
    <section>
      <h1>会员</h1>
      {plans.data?.map(plan => (
        <div key={plan.id}>
          <strong>{plan.name}</strong>
          <span>¥{(plan.priceCents / 100).toFixed(2)} / {plan.durationDays} 天</span>
          <button
            disabled={createOrder.isPending}
            onClick={() => createOrder.mutate(plan.id)}
          >
            购买
          </button>
        </div>
      ))}

      {orderId && !paid && (
        <button disabled={pay.isPending} onClick={() => pay.mutate()}>
          模拟支付
        </button>
      )}
      {paid && <p>已支付，权益已开通。</p>}
      {createOrder.isError && <p role="alert">{(createOrder.error as Error).message}</p>}
    </section>
  );
}
```

> 演示用 `mock-pay`。真实支付是**服务端回调**确认，前端只负责发起支付和轮询订单状态，不能把“前端点了支付成功”当成已支付。

接真实支付时，把 `mock-pay` 换成支付跳转，并在组件里加轮询（`import { useEffect } from 'react'`）：

```tsx
const status = useQuery({
  queryKey: ['order', orderId],
  queryFn: () => api<{ status: string }>(`/orders/${orderId}`),
  enabled: Boolean(orderId) && !paid,
  // pending 才轮询，终态自动停
  refetchInterval: query => (query.state.data?.status === 'pending' ? 3000 : false),
});

useEffect(() => {
  if (status.data?.status === 'paid') {
    setPaid(true);
    checkout.current = null;
  }
}, [status.data]);
```

为了让前端能轮询，补一个订单查询：

```ts
ordersRouter.get('/:id', asyncHandler(async (req: any, res) => {
  const order = await prisma.order.findUnique({
    where: { id: BigInt(req.params.id) },
  });
  if (!order || order.userId !== req.user.id) throw errors.notFound('ORDER_NOT_FOUND');

  res.json({
    code: 'OK',
    data: {
      id: order.id.toString(),
      status: order.status,
      amountCents: order.amountCents,
      paidAt: order.paidAt,
    },
  });
}));
```

**验收**：同一结算页连点“购买”两次，`orders` 只有一行；换一个结算页（新 key）才会产生新订单；支付后权益表多一条。

**常见错误**：

- 每次点击都 `randomUUID()` → 幂等键形同虚设；
- 成功后不重新生成 key，下一次购买被当成重复请求，返回旧订单；
- 用前端时间戳/用户 id 拼 key，多标签页会冲突。

### 6.9 审核后台：把“能看见”和“能操作”分开

`apps/web/src/pages/AdminReview.tsx`：

```tsx
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';

type PendingPost = { id: string; title: string | null; content: string };
type Report = {
  id: string;
  targetType: string;
  targetId: string;
  reason: string;
  createdAt: string;
};

export function AdminReview() {
  const qc = useQueryClient();

  const posts = useQuery({
    queryKey: ['admin', 'posts'],
    queryFn: () => api<PendingPost[]>('/admin/posts'),
  });

  const reports = useQuery({
    queryKey: ['admin', 'reports'],
    queryFn: () => api<Report[]>('/admin/reports'),
  });

  const review = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'approve' | 'reject' }) =>
      api(`/admin/posts/${id}/${action}`, {
        method: 'POST',
        body: action === 'reject' ? JSON.stringify({ reason: '不符合社区规范' }) : undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'posts'] });
      qc.invalidateQueries({ queryKey: ['feed'] });
    },
  });

  const resolve = useMutation({
    mutationFn: (id: string) => api(`/admin/reports/${id}/resolve`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'reports'] }),
  });

  return (
    <section>
      <h1>内容审核</h1>

      <h2>待审核帖子</h2>
      {posts.data?.map(post => (
        <article key={post.id}>
          <h3>{post.title ?? '无标题'}</h3>
          <p>{post.content}</p>
          <button onClick={() => review.mutate({ id: post.id, action: 'approve' })}>通过</button>
          <button onClick={() => review.mutate({ id: post.id, action: 'reject' })}>驳回</button>
        </article>
      ))}

      <h2>待处理举报</h2>
      {reports.data?.map(report => (
        <article key={report.id}>
          <p>{report.targetType} #{report.targetId}：{report.reason}</p>
          <button onClick={() => resolve.mutate(report.id)}>已处理</button>
        </article>
      ))}

      {review.isError && <p role="alert">{(review.error as Error).message}</p>}
    </section>
  );
}
```

路由只给有 `admin` 角色的人渲染：

```tsx
<Route
  path="/admin/review"
  element={(
    <ProtectedRoute adminOnly>
      <AdminReview />
    </ProtectedRoute>
  )}
/>
```

**为什么前端还要判角色**：不是安全，是减少无效请求和误操作；真正的边界在 `requirePermission('post:review')`。把角色判断删掉，后台接口照样 403。

**验收**：

- 管理员能看到待审核列表并通过/驳回；
- 普通用户访问 `/admin/review` 被跳走；
- 用普通用户的 token 直接 `curl POST /admin/posts/1/approve` 返回 403。

### 6.10 路由总装与前端测试

`apps/web/src/App.tsx`：

```tsx
import { BrowserRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './lib/auth';
import { api } from './lib/api';
import { useNotificationStream } from './hooks/useNotificationStream';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Login } from './pages/Login';
import { Register } from './pages/Register';
import { Feed } from './pages/Feed';
import { PostDetail } from './pages/PostDetail';
import { Compose } from './pages/Compose';
import { Profile } from './pages/Profile';
import { Notifications } from './pages/Notifications';
import { Search } from './pages/Search';
import { Membership } from './pages/Membership';
import { AdminReview } from './pages/AdminReview';

const qc = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1 },
  },
});

function Shell({ children }: { children: React.ReactNode }) {
  const { me, logout } = useAuth();
  const qc = useQueryClient();

  // 角标用独立计数接口；与通知列表共用 ['notifications'] 前缀，事件来了统一失效
  const unread = useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: () => api<{ count: number }>('/notifications/unread-count'),
    select: data => data.count,
  });

  // 全站只在这里建一条 SSE 连接
  useNotificationStream(() => {
    void qc.invalidateQueries({ queryKey: ['notifications'] });
  });

  return (
    <div>
      <nav>
        <NavLink to="/feed">关注</NavLink>
        <NavLink to="/compose">发帖</NavLink>
        <NavLink to="/search">搜索</NavLink>
        <NavLink to="/notifications">通知{unread.data ? ` (${unread.data})` : ''}</NavLink>
        <NavLink to="/membership">会员</NavLink>
        <NavLink to="/profile">我的</NavLink>
        {me?.roles.includes('admin') && <NavLink to="/admin/review">审核</NavLink>}
        <button onClick={() => void logout()}>退出</button>
      </nav>
      <main>{children}</main>
    </div>
  );
}

export function App() {
  return (
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />

            <Route path="/feed" element={<ProtectedRoute><Shell><Feed /></Shell></ProtectedRoute>} />
            <Route path="/posts/:id" element={<ProtectedRoute><Shell><PostDetail /></Shell></ProtectedRoute>} />
            <Route path="/compose" element={<ProtectedRoute><Shell><Compose /></Shell></ProtectedRoute>} />
            <Route path="/profile" element={<ProtectedRoute><Shell><Profile /></Shell></ProtectedRoute>} />
            <Route path="/notifications" element={<ProtectedRoute><Shell><Notifications /></Shell></ProtectedRoute>} />
            <Route path="/search" element={<ProtectedRoute><Shell><Search /></Shell></ProtectedRoute>} />
            <Route path="/membership" element={<ProtectedRoute><Shell><Membership /></Shell></ProtectedRoute>} />
            <Route path="/admin/review" element={<ProtectedRoute adminOnly><Shell><AdminReview /></Shell></ProtectedRoute>} />

            <Route path="*" element={<Navigate to="/feed" replace />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
```

`apps/web/vitest.config.ts`：

```ts
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
  },
});
```

```bash
pnpm --filter web add -D vitest jsdom @testing-library/react @testing-library/jest-dom
```

`apps/web/src/test/setup.ts`：

```ts
import '@testing-library/jest-dom/vitest';
```

`apps/web/src/components/ProtectedRoute.test.tsx`：

```tsx
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from './ProtectedRoute';

vi.mock('../lib/auth', () => ({
  useAuth: () => ({ me: null, loading: false }),
}));

describe('ProtectedRoute', () => {
  it('未登录时渲染登录页', () => {
    render(
      <MemoryRouter initialEntries={['/compose']}>
        <Routes>
          <Route
            path="/compose"
            element={<ProtectedRoute><p>compose</p></ProtectedRoute>}
          />
          <Route path="/login" element={<p>login page</p>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText('login page')).toBeInTheDocument();
  });
});
```

```bash
pnpm --filter web test
```

**前端验收清单（对应上面的实现）**：

- [ ] 注册 → 登录 → 刷新页面仍是登录态；
- [ ] 关注某人后，对方发帖被审核通过，能在关注流看到；
- [ ] 滚到底自动加载下一页，id 不重复；
- [ ] 点赞按钮乐观更新，失败会回滚；
- [ ] 发帖后提示“待审核”，后台通过后进入信息流；
- [ ] 头像上传成功，超 2MB / 非图片被拒绝；
- [ ] 通知实时到达，断网恢复后能补拉；
- [ ] 搜索参数在 URL 里，刷新不丢；
- [ ] 同一结算页重复点击只产生一单；
- [ ] 普通用户看不到审核入口，直接调接口 403。

**常见错误**：

- 只在前端存 `isAdmin`，刷新就丢；登录态以 `/users/me` 为准；
- 路由全包在 `Shell` 里，登录页也渲染导航；
- QueryClient 每次渲染都 new，缓存永远命中不了；
- 测试里忘了包 `QueryClientProvider` / `MemoryRouter`，报 Hook 错误。

## 阶段七：部署与演进

**这一阶段的目标**：同一份代码，在单机 Docker Compose 能跑，在多副本 K8s 也能跑；支付回调可以安全重放；发布失败能回滚。

### 7.1 进程拆分与 Docker Compose

先拆进程：**API 和 worker 的扩缩容节奏不同**。SSE 连接多了要扩 API，后台任务积压要扩 worker，绑在一个进程里就只能一起扩。

`apps/api/src/process.ts`：

```ts
export const role = process.env.PROCESS_ROLE ?? 'all';

export const runsApi = role === 'all' || role === 'api';
export const runsWorker = role === 'all' || role === 'worker';
```

让 4.x 的两个 worker 返回清理函数（原来只 `setInterval`，无法优雅停止）：

```ts
// outbox.worker.ts
export function startOutboxWorker() {
  const timer = setInterval(async () => {
    /* 原逻辑不变 */
  }, 1000);

  return () => clearInterval(timer);
}

// notification.worker.ts
export function startNotificationWorker() {
  const worker = new Worker('notifications', async job => {
    /* 原逻辑不变 */
  }, { connection: redisConnection });

  return () => worker.close();
}
```

`apps/api/src/common/shutdown.ts`：

```ts
import type { Server } from 'node:http';
import { prisma } from './db.js';
import { notificationQueue, redisConnection } from './queue.js';
import { logger } from './logger.js';

type Cleanup = () => unknown;

async function release(cleanups: Cleanup[]) {
  for (const cleanup of cleanups) await cleanup();
  await notificationQueue.close();
  await redisConnection.quit();
  await prisma.$disconnect();
}

export function installShutdown(server: Server, cleanups: Cleanup[] = []) {
  let closing = false;

  const close = async (signal: string) => {
    if (closing) return;
    closing = true;
    logger.info({ signal }, 'shutting down');

    // 先停止接收新连接，再断依赖
    server.close(async () => {
      try {
        await release(cleanups);
        process.exit(0);
      } catch (err) {
        logger.error({ err }, 'shutdown failed');
        process.exit(1);
      }
    });

    // 长连接迟迟不释放时强制退出，避免 K8s 等到 SIGKILL
    setTimeout(() => process.exit(1), 25_000).unref();
  };

  process.on('SIGTERM', () => void close('SIGTERM'));
  process.on('SIGINT', () => void close('SIGINT'));
}

export function installWorkerShutdown(cleanups: Cleanup[]) {
  let closing = false;

  const close = async (signal: string) => {
    if (closing) return;
    closing = true;
    logger.info({ signal }, 'worker shutting down');
    try {
      await release(cleanups);
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'worker shutdown failed');
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => void close('SIGTERM'));
  process.on('SIGINT', () => void close('SIGINT'));
}
```

`apps/api/src/server.ts`：

```ts
import 'dotenv/config';
import { createApp } from './app.js';
import { logger } from './common/logger.js';
import { installShutdown, installWorkerShutdown } from './common/shutdown.js';
import { runsApi, runsWorker } from './process.js';
import { startOutboxWorker } from './modules/notifications/outbox.worker.js';
import { startNotificationWorker } from './modules/notifications/notification.worker.js';

const cleanups: Array<() => unknown> = [];

if (runsWorker) {
  cleanups.push(startOutboxWorker(), startNotificationWorker());
}

if (runsApi) {
  const port = Number(process.env.PORT ?? 3000);
  const server = createApp().listen(port, () => logger.info({ port, role: 'api' }, 'listening'));
  installShutdown(server, cleanups);
} else {
  logger.info({ role: 'worker' }, 'worker started');
  installWorkerShutdown(cleanups);
}
```

`apps/api/Dockerfile`（pnpm workspace 的构建上下文是**仓库根**，不是 `apps/api`）：

```dockerfile
FROM node:20-alpine AS build
WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter api exec prisma generate \
 && pnpm --filter api build

FROM node:20-alpine
WORKDIR /app
RUN corepack enable
ENV NODE_ENV=production
COPY --from=build /app ./
WORKDIR /app/apps/api
EXPOSE 3000
CMD ["node", "dist/server.js"]
```

> 这是“能跑优先”的单镜像方案：把整个 workspace 复制进运行镜像，pnpm 的软链不会断。仓库根加 `.dockerignore`（`node_modules`、`dist`、`.git`、`.env`），否则构建上下文会非常大。稳定后再用 `pnpm deploy --prod` 或 `turbo prune` 瘦身。

`apps/web/Dockerfile`：

```dockerfile
FROM node:20-alpine AS build
WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
ARG VITE_API_BASE=/api/v1
ENV VITE_API_BASE=$VITE_API_BASE
RUN pnpm --filter web build

FROM nginx:1.27-alpine
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
COPY infra/nginx/web.conf /etc/nginx/conf.d/default.conf
```

`infra/nginx/web.conf`（SPA 回退，404 不能落到 nginx 默认页）：

```nginx
server {
  listen 80;
  root /usr/share/nginx/html;
  index index.html;

  location /assets/ {
    expires 1y;
    add_header Cache-Control "public, immutable";
  }

  location / {
    try_files $uri /index.html;
  }
}
```

`infra/nginx/community.conf`（边缘入口，负责 API、SSE、静态三件事）：

```nginx
upstream community_api { server api:3000; }
upstream community_web { server web:80; }

server {
  listen 80;
  server_name community.example.com;
  client_max_body_size 8m;

  location /api/ {
    proxy_pass http://community_api;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  }

  # SSE 必须单独关缓冲；放通读超时，否则 60s 后被 nginx 掐断
  location = /api/v1/notifications/stream {
    proxy_pass http://community_api;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Authorization $http_authorization;
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 3600s;
    add_header X-Accel-Buffering no;
  }

  location / {
    proxy_pass http://community_web;
    proxy_set_header Host $host;
  }
}
```

`infra/docker-compose.prod.yml`：

```yaml
services:
  mysql:
    image: mysql:8.0
    environment:
      MYSQL_ROOT_PASSWORD: ${MYSQL_ROOT_PASSWORD}
      MYSQL_DATABASE: community
    volumes: ["mysql-data:/var/lib/mysql"]
    healthcheck:
      test: ["CMD", "mysqladmin", "ping", "-h", "127.0.0.1", "-p${MYSQL_ROOT_PASSWORD}"]
      interval: 5s
      retries: 20

  redis:
    image: redis:7
    command: ["redis-server", "--appendonly", "yes"]
    volumes: ["redis-data:/data"]
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      retries: 20

  minio:
    image: minio/minio
    command: server /data --console-address ":9001"
    env_file: .env
    volumes: ["minio-data:/data"]

  migrate:
    build: { context: ., dockerfile: apps/api/Dockerfile }
    command: ["pnpm", "exec", "prisma", "migrate", "deploy"]
    env_file: .env
    depends_on:
      mysql: { condition: service_healthy }

  api:
    build: { context: ., dockerfile: apps/api/Dockerfile }
    environment:
      PROCESS_ROLE: api
    env_file: .env
    depends_on:
      migrate: { condition: service_completed_successfully }
      redis: { condition: service_healthy }

  worker:
    build: { context: ., dockerfile: apps/api/Dockerfile }
    environment:
      PROCESS_ROLE: worker
    env_file: .env
    depends_on:
      migrate: { condition: service_completed_successfully }
      redis: { condition: service_healthy }

  web:
    build:
      context: .
      dockerfile: apps/web/Dockerfile
      args: { VITE_API_BASE: /api/v1 }
    depends_on: [api]

  nginx:
    image: nginx:1.27-alpine
    volumes:
      - ./infra/nginx/community.conf:/etc/nginx/conf.d/default.conf:ro
    ports: ["80:80"]
    depends_on: [api, web]

volumes:
  mysql-data:
  redis-data:
  minio-data:
```

```bash
cp .env.example .env   # 填数据库密码、JWT/PAYMENT 密钥；compose 里 DATABASE_URL 的主机名写 mysql
docker compose -f infra/docker-compose.prod.yml up -d --build
docker compose -f infra/docker-compose.prod.yml ps
curl -s http://127.0.0.1/health
```

**为什么迁移单独一个 service**：`migrate` 必须**先于** API 完成且只跑一次；让每个 API 副本启动时都跑迁移，多副本会并发改表。

**验收**：`api`、`worker`、`web`、`nginx` 全部 Up；`docker compose logs worker` 能看到 worker started；重启 `api` 不影响 worker。

**常见错误**：

- Dockerfile 构建上下文写成 `apps/api`，找不到根 `pnpm-lock.yaml`；
- 迁移和 API 同时启动，API 先于建表接流量；
- nginx 只关了 `/api/` 的缓冲，SSE 命中的是更精确的 location，别写反；
- compose 里把密钥写进 YAML 提交仓库。

### 7.2 CI/CD

`.github/workflows/ci.yml`：

```yaml
name: ci
on:
  pull_request:
  push:
    branches: [main]

jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with: { version: 9 }
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm lint
      - run: pnpm --filter api exec tsc --noEmit
      - run: pnpm --filter web exec tsc --noEmit
      - run: pnpm --filter api exec prisma validate
      - run: pnpm --filter api test
      - run: pnpm --filter web test
      - run: pnpm --filter api build
      - run: pnpm --filter web build
```

**门禁只做四件事**：lint、类型、测试、构建。不要在 CI 里跑 `prisma migrate dev`；部署阶段的迁移必须是 `prisma migrate deploy`（只应用已提交的迁移，不生成新迁移）。

```yaml
  # main 分支的部署流水线（示意：镜像推到 registry，再由 K8s 滚动）
  deploy:
    if: github.ref == 'refs/heads/main'
    needs: verify
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: echo "${{ secrets.REGISTRY_PASSWORD }}" | docker login registry.example.com -u "${{ secrets.REGISTRY_USER }}" --password-stdin
      - run: docker build -f apps/api/Dockerfile -t registry.example.com/community-api:${{ github.sha }} .
      - run: docker build -f apps/web/Dockerfile -t registry.example.com/community-web:${{ github.sha }} .
      - run: docker push registry.example.com/community-api:${{ github.sha }}
      - run: docker push registry.example.com/community-web:${{ github.sha }}
      - run: kubectl -n community set image deploy/community-api api=registry.example.com/community-api:${{ github.sha }}
      - run: kubectl -n community rollout status deploy/community-api --timeout=180s
```

**迁移的兼容纪律**（expand → migrate → contract）：

1. 先加新列/新表（可空、带默认值），旧代码不受影响；
2. 部署同时读写新旧字段的版本；
3. 数据回填完成后再删旧列。

一次发布里同时“删列 + 改代码”，回滚时旧代码会找不到列。

### 7.3 可观测性

```bash
pnpm --filter api add prom-client
```

`apps/api/src/common/metrics.ts`：

```ts
import client from 'prom-client';

client.collectDefaultMetrics();

export const httpDuration = new client.Histogram({
  name: 'http_request_duration_ms',
  help: 'HTTP request duration',
  labelNames: ['method', 'route', 'status'],
  buckets: [50, 100, 200, 500, 1000, 3000],
});

export const outboxLag = new client.Gauge({
  name: 'outbox_oldest_pending_seconds',
  help: 'Age of the oldest pending outbox event',
});

export const paymentMismatch = new client.Counter({
  name: 'payment_reconcile_mismatch_total',
  help: 'Orders whose provider state disagrees with local state',
});

export function httpMetrics(req: any, res: any, next: any) {
  const end = httpDuration.startTimer({ method: req.method });
  res.on('finish', () => {
    // 用路由模板而不是原始 URL，否则 /posts/1、/posts/2 会打爆标签基数
    end({ route: `${req.baseUrl}${req.route?.path ?? ''}` || 'unknown', status: String(res.statusCode) });
  });
  next();
}
```

挂载与暴露：

```ts
app.use(httpMetrics);
// /metrics 只给集群内抓取，不要暴露到公网
app.get('/metrics', async (_req, res) => {
  res.set('Content-Type', client.register.contentType);
  res.end(await client.register.metrics());
});
```

健康检查分两种：

```ts
import { prisma } from './db.js';
import { redisConnection } from './queue.js';

healthRouter.get('/', (_req, res) => {
  res.json({ status: 'ok', ts: Date.now() }); // liveness：进程活着就 200
});

healthRouter.get('/ready', async (_req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  await redisConnection.ping();
  res.json({ status: 'ready' }); // readiness：依赖可用才接流量
});
```

worker 侧每个循环结束时更新 outbox lag：

```ts
const [{ lag }] = await prisma.$queryRaw<{ lag: number }[]>`
  SELECT COALESCE(TIMESTAMPDIFF(SECOND, MIN(createdAt), NOW()), 0) AS lag
  FROM outbox_events
  WHERE status = 'pending'
`;
outboxLag.set(Number(lag));
```

**告警阈值（先能用，再谈调优）**：

| 指标 | 阈值 | 含义 |
|---|---|---|
| 5xx 比例 | > 2% 持续 5 分钟 | 接口在坏 |
| P95 延迟 | > 500ms 持续 10 分钟 | 容量或慢查询 |
| outbox 最老 pending | > 60s | 通知链路堵了 |
| 支付对账不一致 | > 0 | 钱和状态对不上，人工介入 |
| SSE 重连率 | 突增 | 网关超时或 Pod 频繁重启 |

**验收**：`/health`、`/health/ready`、`/metrics` 可访问；日志有 traceId；杀掉 Redis 后 readiness 变 503，而 liveness 仍 200。

### 7.4 支付回调、对账与退款

`mock-pay` 只适合演示。真实支付的铁律：**只有服务端验签通过的回调能改订单状态**，前端说“付好了”不算。

先给订单补支付字段：

```prisma
model Order {
  id             BigInt      @id @default(autoincrement())
  userId         BigInt
  planId         BigInt
  amountCents    Int
  status         OrderStatus @default(pending)
  idempotencyKey String      @unique
  provider       String?
  providerTxnId  String?     @unique
  createdAt      DateTime    @default(now())
  paidAt         DateTime?
  refundedAt     DateTime?

  @@index([userId, createdAt])
  @@index([status, createdAt])
  @@map("orders")
}
```

```bash
pnpm --filter api exec prisma migrate dev --name order_payment_fields
```

配置里补支付密钥：

```ts
PAYMENT_SECRET: z.string().min(16),
```

`.env.example` 同步补（值不要提交）：

```env
PAYMENT_SECRET="replace-with-32-char-random-string"
```

`apps/api/src/modules/memberships/payment.service.ts`（回调与对账**共用同一段幂等逻辑**）：

```ts
import { prisma } from '../../common/db.js';

export type ApplyPaidInput = {
  orderId: bigint;
  provider: string;
  txnId: string;
  amountCents: number;
};

export async function applyPaid(input: ApplyPaidInput) {
  return prisma.$transaction(async tx => {
    const order = await tx.order.findUnique({ where: { id: input.orderId } });
    if (!order) return { applied: false, reason: 'ORDER_NOT_FOUND' as const };

    // 金额必须对得上；回调里的金额是支付方给的，不是我们算的
    if (order.amountCents !== input.amountCents) {
      return { applied: false, reason: 'AMOUNT_MISMATCH' as const };
    }

    // 状态机守卫：只有 pending → paid 这一条边能发权益
    const updated = await tx.order.updateMany({
      where: { id: order.id, status: 'pending' },
      data: {
        status: 'paid',
        paidAt: new Date(),
        provider: input.provider,
        providerTxnId: input.txnId,
      },
    });

    if (updated.count === 0) {
      const current = await tx.order.findUniqueOrThrow({ where: { id: order.id } });
      return {
        applied: false,
        reason: current.status === 'paid' ? 'ALREADY_PAID' as const : 'INVALID_STATE' as const,
      };
    }

    const plan = await tx.plan.findUniqueOrThrow({ where: { id: order.planId } });
    await tx.entitlement.create({
      data: {
        userId: order.userId,
        type: `membership:${plan.code}`,
        expiresAt: new Date(Date.now() + plan.durationDays * 86400000),
      },
    });

    return { applied: true as const };
  });
}
```

> `providerTxnId` 有唯一约束：如果同一个支付流水号被用到第二笔订单，事务会抛 `P2002`。这不是普通重复回调，可能是伪造或串单，必须捕获、告警并人工核对，不能吞掉当成功。

`apps/api/src/modules/memberships/payment.routes.ts`：

```ts
import crypto from 'node:crypto';
import express, { Router } from 'express';
import { config } from '../../common/config/index.js';
import { asyncHandler } from '../../common/middleware.js';
import { errors } from '../../common/errors.js';
import { logger } from '../../common/logger.js';
import { applyPaid } from './payment.service.js';

export const paymentRouter = Router();

paymentRouter.post(
  '/callback',
  express.raw({ type: 'application/json' }),
  asyncHandler(async (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    const signature = String(req.header('x-pay-signature') ?? '');
    const timestamp = Number(req.header('x-pay-timestamp') ?? 0);

    // 5 分钟外的时间戳直接拒绝，降低重放窗口
    if (!signature || !Number.isFinite(timestamp) || Math.abs(Date.now() - timestamp) > 5 * 60_000) {
      throw errors.validation({ message: 'stale or unsigned callback' });
    }

    const expected = crypto
      .createHmac('sha256', config.PAYMENT_SECRET)
      .update(`${timestamp}.${raw.toString('utf8')}`)
      .digest('hex');

    const ok = signature.length === expected.length
      && crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
    if (!ok) throw errors.forbidden();

    let event: {
      orderId: string;
      txnId: string;
      provider: string;
      amountCents: number;
      status: string;
    };
    try {
      event = JSON.parse(raw.toString('utf8'));
    } catch {
      throw errors.validation({ message: 'invalid callback body' });
    }

    if (event.status !== 'paid') {
      res.json({ code: 'OK', data: { ignored: true } });
      return;
    }

    const result = await applyPaid({
      orderId: BigInt(event.orderId),
      provider: event.provider,
      txnId: event.txnId,
      amountCents: event.amountCents,
    });

    if (result.reason === 'AMOUNT_MISMATCH') {
      logger.error({ event }, 'payment amount mismatch');
      throw errors.validation({ message: 'amount mismatch' });
    }

    res.json({ code: 'OK', data: result });
  }),
);
```

**关键：回调路由必须挂在 `express.json()` 之前**，否则 body 已被 JSON 中间件消费，`express.raw` 拿到空 Buffer，验签永远失败。

`apps/api/src/app.ts`（顶部补 `import { paymentRouter } from './modules/memberships/payment.routes.js';`）：

```ts
app.use(trace);
app.use(cors({ origin: config.WEB_ORIGIN, credentials: true }));

// 先挂原始 body 的支付回调
app.use('/api/v1/payments', paymentRouter);

// 再挂 JSON 解析
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
```

对账任务（worker 启动时注册）：

```ts
// apps/api/src/modules/memberships/reconcile.job.ts
import { prisma } from '../../common/db.js';
import { logger } from '../../common/logger.js';
import { applyPaid } from './payment.service.js';
import { provider } from './payment.provider.js';

export function startReconcileJob() {
  const timer = setInterval(async () => {
    const stale = await prisma.order.findMany({
      where: {
        status: 'pending',
        createdAt: { lt: new Date(Date.now() - 15 * 60_000) },
      },
      take: 100,
    });

    for (const order of stale) {
      try {
        const remote = await provider.query(order.id.toString());

        if (remote.status === 'paid') {
          const result = await applyPaid({
            orderId: order.id,
            provider: remote.provider,
            txnId: remote.txnId,
            amountCents: remote.amountCents,
          });
          logger.info({ orderId: order.id, result }, 'reconciled order');
        } else if (remote.status === 'closed') {
          await prisma.order.update({
            where: { id: order.id },
            data: { status: 'cancelled' },
          });
        }
      } catch (err) {
        // 单笔失败不能拖垮整轮对账
        logger.error({ err, orderId: order.id }, 'reconcile failed');
      }
    }
  }, 10 * 60_000);

  return () => clearInterval(timer);
}
```

在 worker 启动处注册它（`server.ts` 的 `runsWorker` 分支）：

```ts
if (runsWorker) {
  cleanups.push(startOutboxWorker(), startNotificationWorker(), startReconcileJob());
}
```

对账还要有**日终汇总**：按天对比本地 `paid` 金额与支付方账单，差一分都要挂告警（`payment_reconcile_mismatch_total`），不能只看单笔。

`payment.provider.ts` 只留一个接口和 mock 实现，真实网关按同样形状替换：

```ts
export type RemotePayment = {
  status: 'pending' | 'paid' | 'closed';
  provider: string;
  txnId: string;
  amountCents: number;
};

export interface PaymentProvider {
  query(orderId: string): Promise<RemotePayment>;
}

export const provider: PaymentProvider = {
  async query() {
    // 演示：真实实现调用支付方“查单”接口，并校验返回签名
    return {
      status: 'pending',
      provider: 'mock',
      txnId: '',
      amountCents: 0,
    };
  },
};
```

退款要与权益撤销在同一事务（`orders.routes.ts` 顶部补 `requirePermission` 与 `errors` 的 import）：

```ts
ordersRouter.post('/:id/refund', requirePermission('refund:handle'), asyncHandler(async (req: any, res) => {
  const id = BigInt(req.params.id);

  await prisma.$transaction(async tx => {
    const updated = await tx.order.updateMany({
      where: { id, status: 'paid' },
      data: { status: 'refunded', refundedAt: new Date() },
    });
    if (updated.count === 0) throw errors.conflict('INVALID_STATE', 'Order is not paid');

    const order = await tx.order.findUniqueOrThrow({ where: { id } });
    const plan = await tx.plan.findUniqueOrThrow({ where: { id: order.planId } });

    await tx.entitlement.updateMany({
      where: { userId: order.userId, type: `membership:${plan.code}` },
      data: { expiresAt: new Date() },
    });

    await tx.moderationRecord.create({
      data: {
        targetType: 'order',
        targetId: id,
        action: 'refund',
        operatorId: req.user.id,
        reason: req.body?.reason,
      },
    });
  });

  res.json({ code: 'OK', data: {} });
}));
```

**验签回调验收**（同一事件重放两次，只发一次权益）：

```bash
BODY='{"orderId":"1","txnId":"txn_001","provider":"mock","amountCents":1900,"status":"paid"}'
TS=$(date +%s)
SIG=$(printf '%s.%s' "$TS" "$BODY" | openssl dgst -sha256 -hmac "$PAYMENT_SECRET" -r | cut -d' ' -f1)

curl -s -X POST http://127.0.0.1:3000/api/v1/payments/callback \
  -H 'Content-Type: application/json' \
  -H "x-pay-timestamp: $TS" \
  -H "x-pay-signature: $SIG" \
  --data "$BODY"

# 再发一次：应返回 applied:false, reason:ALREADY_PAID
# 数据库核对：orders 只有一单 paid，entitlements 只有一条
```

**常见错误**：

- 用 `express.json()` 解析后再验签，raw body 没了；
- 回调先查 `if (order.status === 'paid') return`，并发下两个请求都通过检查 → 必须用 `updateMany where status='pending'` 做原子状态迁移；
- 金额不校验，支付 1 分钱也能开月卡；
- 用字符串比较签名，存在时序侧信道；要 `timingSafeEqual`；
- 对账只查“支付方说已付”，不落审计和指标，出问题无法追。

### 7.5 K8s 部署与优雅退出

**镜像**：沿用 7.1 的 API / Web 镜像，打同一个 tag 部署。

**密钥**：不要写进 YAML。用命令创建（实际生产用 Sealed Secrets / External Secrets）：

```bash
kubectl create namespace community

kubectl -n community create secret generic community-secrets \
  --from-literal=DATABASE_URL='mysql://root:密码@mysql:3306/community' \
  --from-literal=REDIS_URL='redis://redis:6379' \
  --from-literal=JWT_SECRET="$(openssl rand -hex 32)" \
  --from-literal=JWT_REFRESH_SECRET="$(openssl rand -hex 32)" \
  --from-literal=PAYMENT_SECRET="$(openssl rand -hex 32)"
```

`k8s/configmap.yaml`：

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: community-config
  namespace: community
data:
  NODE_ENV: production
  PORT: "3000"
  ACCESS_TTL: 15m
  REFRESH_TTL_DAYS: "7"
  WEB_ORIGIN: https://community.example.com
```

`k8s/migrate-job.yaml`：

```yaml
apiVersion: batch/v1
kind: Job
metadata:
  name: community-migrate
  namespace: community
spec:
  backoffLimit: 2
  template:
    spec:
      restartPolicy: Never
      containers:
        - name: migrate
          image: registry.example.com/community-api:v1
          command: ["pnpm", "exec", "prisma", "migrate", "deploy"]
          envFrom:
            - configMapRef: { name: community-config }
            - secretRef: { name: community-secrets }
```

发布顺序：**Job 成功 → 再滚动 API**。Argo CD 用 `sync-wave: "-1"`，Helm 用 pre-upgrade hook。

> Job 名固定时，`kubectl apply` 不会让已完成的 Job 重跑；真实发布要么每次生成带版本号的名字，要么用 Argo/Helm 的 hook 机制删除重建。示例里假设 MySQL/Redis 由托管服务或独立 StatefulSet 提供，`DATABASE_URL`/`REDIS_URL` 指向它们。

`k8s/api.yaml`：

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: community-api
  namespace: community
spec:
  replicas: 2
  revisionHistoryLimit: 5
  strategy:
    type: RollingUpdate
    rollingUpdate: { maxUnavailable: 0, maxSurge: 1 }
  selector:
    matchLabels: { app: community-api }
  template:
    metadata:
      labels: { app: community-api }
    spec:
      terminationGracePeriodSeconds: 30
      containers:
        - name: api
          image: registry.example.com/community-api:v1
          ports: [{ containerPort: 3000 }]
          envFrom:
            - configMapRef: { name: community-config }
            - secretRef: { name: community-secrets }
          env:
            - name: PROCESS_ROLE
              value: api
          readinessProbe:
            httpGet: { path: /health/ready, port: 3000 }
            initialDelaySeconds: 5
            periodSeconds: 5
          livenessProbe:
            httpGet: { path: /health, port: 3000 }
            initialDelaySeconds: 15
            periodSeconds: 10
          resources:
            requests: { cpu: 250m, memory: 256Mi }
            limits: { cpu: "1", memory: 512Mi }
          lifecycle:
            preStop:
              exec:
                # 给 Service 摘流量一点时间，再让 SIGTERM 停进程
                command: ["sleep", "5"]
---
apiVersion: v1
kind: Service
metadata:
  name: community-api
  namespace: community
spec:
  selector: { app: community-api }
  ports:
    - port: 80
      targetPort: 3000
```

`k8s/worker.yaml`：

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: community-worker
  namespace: community
spec:
  replicas: 1
  selector:
    matchLabels: { app: community-worker }
  template:
    metadata:
      labels: { app: community-worker }
    spec:
      terminationGracePeriodSeconds: 30
      containers:
        - name: worker
          image: registry.example.com/community-api:v1
          envFrom:
            - configMapRef: { name: community-config }
            - secretRef: { name: community-secrets }
          env:
            - name: PROCESS_ROLE
              value: worker
          resources:
            requests: { cpu: 100m, memory: 192Mi }
            limits: { cpu: 500m, memory: 384Mi }
```

`k8s/web.yaml`：

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: community-web
  namespace: community
spec:
  replicas: 2
  selector:
    matchLabels: { app: community-web }
  template:
    metadata:
      labels: { app: community-web }
    spec:
      containers:
        - name: web
          image: registry.example.com/community-web:v1
          ports: [{ containerPort: 80 }]
          readinessProbe:
            httpGet: { path: /, port: 80 }
            periodSeconds: 5
          resources:
            requests: { cpu: 50m, memory: 64Mi }
            limits: { cpu: 200m, memory: 128Mi }
---
apiVersion: v1
kind: Service
metadata:
  name: community-web
  namespace: community
spec:
  selector: { app: community-web }
  ports:
    - port: 80
      targetPort: 80
```

`k8s/ingress.yaml`：

```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: community
  namespace: community
  annotations:
    nginx.ingress.kubernetes.io/proxy-body-size: "8m"
    nginx.ingress.kubernetes.io/proxy-read-timeout: "3600"
    nginx.ingress.kubernetes.io/proxy-send-timeout: "3600"
    # SSE 需要不缓冲；全局关会牺牲大响应吞吐，流量大了按路径拆 Ingress
    nginx.ingress.kubernetes.io/proxy-buffering: "off"
    cert-manager.io/cluster-issuer: letsencrypt-prod
spec:
  ingressClassName: nginx
  tls:
    - hosts: [community.example.com]
      secretName: community-tls
  rules:
    - host: community.example.com
      http:
        paths:
          - path: /api
            pathType: Prefix
            backend:
              service: { name: community-api, port: { number: 80 } }
          - path: /
            pathType: Prefix
            backend:
              service: { name: community-web, port: { number: 80 } }
```

`k8s/hpa.yaml` 与 `k8s/pdb.yaml`：

```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: community-api
  namespace: community
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: community-api
  minReplicas: 2
  maxReplicas: 10
  metrics:
    - type: Resource
      resource:
        name: cpu
        target: { type: Utilization, averageUtilization: 70 }
---
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: community-api
  namespace: community
spec:
  minAvailable: 1
  selector:
    matchLabels: { app: community-api }
```

发布与验收：

```bash
kubectl -n community apply -f k8s/
kubectl -n community rollout status deploy/community-api --timeout=180s
kubectl -n community get pods -o wide
curl -s https://community.example.com/health
curl -s https://community.example.com/health/ready

# 验证优雅退出：滚动重启，SSE 客户端应在退避后自动重连
kubectl -n community rollout restart deploy/community-api
kubectl -n community rollout status deploy/community-api --timeout=180s
kubectl -n community logs -l app=community-api --tail=50
```

**K8s 上必须想清楚的六件事**：

1. **迁移只跑一次**：用 Job，不要让每个副本启动时跑；
2. **readiness 查依赖，liveness 不查**：DB 挂了应该摘流量，而不是把 Pod 全杀掉；
3. **SSE 是长连接**：滚动发布时 Pod 会被摘流量，客户端要能重连；`terminationGracePeriodSeconds` 和 `preStop` 要配合；
4. **HPA 看 CPU 不够**：SSE 连接多但 CPU 低时不会扩，需要按连接数/自定义指标扩；
5. **会话无状态**：token 自包含 + Redis 共享，任一 Pod 都能处理请求；
6. **worker 可以多副本**：outbox 用 `SKIP LOCKED`，BullMQ 用 `jobId` 去重，但要注意重复消费的幂等。

**常见错误**：

- 在 Deployment 的 `command` 里跑 `prisma migrate deploy` → 每个副本都跑；
- ingress 默认 60s 读超时，SSE 每分钟断一次；
- `preStop` 没加，Service 还没摘流量进程就退了，滚动发布出现 502；
- 把 `/metrics` 暴露到公网；
- 用 `latest` tag，回滚时不知道回哪个版本。

### 7.6 高并发演进

| 阶段 | 问题 | 方案 |
|---|---|---|
| 单机 | DB 压力 | 索引、缓存、连接池 |
| 读多 | 列表慢 | Redis、本地缓存、读写分离 |
| 写多 | 计数/通知慢 | MQ、异步、批量 |
| 热点 | 单 key 打满 | 本地缓存、分片、限流 |
| 数据大 | 单表慢 | 分区、归档、分库分表 |
| 多实例 | 会话/SSE | Redis 共享、pub/sub |
| 故障 | 雪崩 | 限流、熔断、降级 |

`apps/api/src/common/cache.ts`：

```ts
import { redisConnection as redis } from './queue.js';

export async function cached<T>(
  key: string,
  ttlSec: number,
  load: () => Promise<T>,
): Promise<T> {
  const hit = await redis.get(key);
  if (hit) return JSON.parse(hit) as T;

  const value = await load();
  const ttl = ttlSec + Math.floor(Math.random() * 30);
  await redis.set(key, JSON.stringify(value), 'EX', ttl);
  return value;
}
```

`apps/api/src/common/rate-limit.ts`：

```ts
import { redisConnection as redis } from './queue.js';

export function rateLimit(limit: number, windowSec: number) {
  return async (req: any, res: any, next: any) => {
    const who = req.user?.id?.toString() ?? req.ip;
    const bucket = Math.floor(Date.now() / (windowSec * 1000));
    const key = `rl:${who}:${bucket}`;

    const current = await redis.incr(key);
    if (current === 1) await redis.expire(key, windowSec);

    if (current > limit) {
      res.status(429).json({ code: 'RATE_LIMITED', message: 'Too many requests' });
      return;
    }
    next();
  };
}
```

**为什么**：固定窗口实现简单，但窗口边界会有突刺；生产可换令牌桶/滑动窗口。缓存加随机 TTL，避免同时过期。

**做优化前的顺序**：先看指标（P95、慢查询、连接数）→ 找到瓶颈 → 再改。没有度量就加缓存，通常只是把问题推迟。

每次演进写 ADR：问题、方案、代价、回滚。

## 架构决策记录（ADR）

每个关键取舍写一页 ADR：**背景 → 决策 → 代价 → 回滚**。面试时能讲清这四段，比背架构图有用。

模板：

```markdown
# ADR-00X：标题

- 状态：已接受 / 已废弃
- 日期：YYYY-MM-DD

## 背景
要解决什么问题？约束是什么？

## 决策
选了什么？边界在哪？

## 代价
放弃了什么？引入了什么复杂度？

## 回滚
什么条件下回滚？怎么回？
```

### ADR-001：先做模块化单体，不拆微服务

- **背景**：社区业务边界还在变，团队小，事务一致性要求高（发帖 + Outbox、点赞 + 计数、订单 + 权益）。
- **决策**：一个 API 进程内按模块分目录，模块之间只通过 service 调用；worker 单独进程。
- **代价**：不能按模块独立扩缩容；一次发布影响所有模块。
- **回滚**：没有“拆回去”的必要；真正要拆时，先按模块把表和调用边界划清，再抽服务。

### ADR-002：通知走 Outbox + 队列，不在请求里同步发

- **背景**：点赞/评论请求里直接写通知、发 SSE，会让主链路变慢；进程重启会丢事件。
- **决策**：业务写入与 outbox 记录同事务；worker 扫表投递队列；消费者落通知并 publish 到 Redis。
- **代价**：通知是最终一致，读到自己刚点赞的通知有秒级延迟；多了一套表和 worker。
- **回滚**：紧急情况下可临时在请求里同步写通知，但会牺牲延迟和可靠性，不推荐长期保留两套路径。

### ADR-003：信息流用游标分页，不用 OFFSET

- **背景**：`LIMIT offset, n` 越翻越慢，翻页期间插入新内容会重复/漏项。
- **决策**：用 `(createdAt, id)` 复合游标；客户端把它当不透明字符串。
- **代价**：不能跳页；实现比 OFFSET 多一个游标解析和复合条件。
- **回滚**：后台管理页数据量小，仍可用页码；前台不改回 OFFSET。

### ADR-004：access token 短、refresh 轮换并放 httpOnly Cookie

- **背景**：JWT 无法主动失效；refresh 长期有效会被重放。
- **决策**：access 15 分钟只放内存；refresh 7 天、每次刷新作废旧的；refresh 放 httpOnly Cookie，路径限定 `/api/v1/auth`。
- **代价**：多一次刷新请求；前端要处理 401 重试和并发刷新。
- **回滚**：保留服务端 refresh token 表即可撤销；不要退回“永不过期 token”。

### ADR-005：支付回调靠状态机 + 唯一流水号保证幂等

- **背景**：支付方会重试回调，网络也会重复投递；重复发权益就是资损。
- **决策**：`pending → paid` 用 `updateMany where status='pending'` 原子迁移；`providerTxnId` 唯一；金额与签名都校验。
- **代价**：需要处理“回调先到、订单未创建”“金额不一致”“流水号复用”等异常分支。
- **回滚**：订单状态不可逆；退款走独立流程并撤销权益，不能把 `paid` 改回 `pending`。

## 验收脚本

前面每章都有局部验收；这一节给一条**从注册到支付**的全链路脚本。

### 快速冒烟（bash）

```bash
#!/usr/bin/env bash
set -euo pipefail
BASE="${BASE:-http://127.0.0.1:3000/api/v1}"

expect() {
  local want=$1 desc=$2; shift 2
  local got; got=$(curl -s -o /tmp/nl.body -w '%{http_code}' "$@")
  if [ "$got" = "$want" ]; then printf 'PASS %s (%s)\n' "$desc" "$got"
  else printf 'FAIL %s want=%s got=%s\n' "$desc" "$want" "$got"; cat /tmp/nl.body; exit 1; fi
}

EMAIL="t$(date +%s)@test.com"

echo "== 1. 注册 / 登录"
expect 201 "注册" -X POST "$BASE/auth/register" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"Passw0rd!\",\"nickname\":\"t\"}"
expect 200 "登录" -X POST "$BASE/auth/login" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"Passw0rd!\"}"

echo "== 2. 未登录访问 → 401"
expect 401 "未登录发帖" -X POST "$BASE/posts" -H 'Content-Type: application/json' \
  -d '{"content":"x"}'
```

### 全链路（Node 20，`scripts/e2e.mjs`）

前置：`prisma db seed` 已执行（管理员 `admin@test.com / Admin123!` 存在），API 跑在 `127.0.0.1:3000`。

```js
import crypto from 'node:crypto';

const BASE = process.env.BASE ?? 'http://127.0.0.1:3000/api/v1';
let token = '';

async function call(path, { method = 'GET', body, headers = {}, auth = true } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(auth && token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, body: json };
}

function assert(ok, name, extra) {
  if (!ok) {
    console.error('FAIL', name, JSON.stringify(extra ?? {}).slice(0, 500));
    process.exit(1);
  }
  console.log('PASS', name);
}

async function login(email, password) {
  const res = await call('/auth/login', {
    method: 'POST',
    body: { email, password },
    auth: false,
  });
  assert(res.status === 200, `login ${email}`, res);
  return res.body.data.accessToken;
}

const stamp = Date.now();
const a = { email: `a${stamp}@test.com`, password: 'Passw0rd!', nickname: 'A' };
const b = { email: `b${stamp}@test.com`, password: 'Passw0rd!', nickname: 'B' };

for (const user of [a, b]) {
  const res = await call('/auth/register', { method: 'POST', body: user, auth: false });
  assert(res.status === 201, `register ${user.email}`, res);
}

// A、B 各自登录拿 id
token = await login(a.email, a.password);
const meA = (await call('/users/me')).body.data;
token = await login(b.email, b.password);
const meB = (await call('/users/me')).body.data;
assert(meB.id !== meA.id, 'distinct users');

// B 关注 A，重复关注幂等
assert((await call(`/users/${meA.id}/follow`, { method: 'POST' })).status === 200, 'follow');
assert((await call(`/users/${meA.id}/follow`, { method: 'POST' })).status === 200, 'follow idempotent');

// A 发帖 → 待审核
token = await login(a.email, a.password);
const created = await call('/posts', {
  method: 'POST',
  body: { title: 'e2e', content: 'hello community' },
});
assert(created.status === 201 && created.body.data.status === 'pending', 'post pending', created);
const postId = created.body.data.id;

// 管理员审核通过
token = await login('admin@test.com', 'Admin123!');
assert((await call(`/admin/posts/${postId}/approve`, { method: 'POST' })).status === 200, 'approve');

// B 的关注流能看到
token = await login(b.email, b.password);
const feed = await call('/feed?limit=20');
assert(feed.body.data.items.some(p => p.id === postId), 'feed contains post', feed);

// 重复点赞只算一次
await call(`/posts/${postId}/like`, { method: 'POST' });
await call(`/posts/${postId}/like`, { method: 'POST' });
const detail = await call(`/posts/${postId}`);
assert(detail.body.data.likeCount === 1, 'like idempotent', detail);

// 评论 + 搜索
assert((await call(`/posts/${postId}/comments`, {
  method: 'POST',
  body: { content: 'e2e comment' },
})).status === 201, 'comment');

const search = await call('/search?q=hello');
assert(search.body.data.posts.some(p => p.id === postId), 'search', search);

// 普通用户访问后台 → 403
assert((await call('/admin/posts')).status === 403, 'admin forbidden');

// 订单幂等：同一个 key 两次只生产一单
const plans = await call('/plans');
const planId = plans.body.data[0].id;
const key = crypto.randomUUID();
const order1 = await call('/orders', {
  method: 'POST',
  body: { planId },
  headers: { 'Idempotency-Key': key },
});
const order2 = await call('/orders', {
  method: 'POST',
  body: { planId },
  headers: { 'Idempotency-Key': key },
});
assert(
  order1.status === 201 && order2.body.data.id === order1.body.data.id,
  'order idempotent',
  { order1, order2 },
);

// 模拟支付重复调用：接口应幂等，权益只发一次（权益数用 SQL 核对）
const orderId = order1.body.data.id;
assert((await call(`/orders/${orderId}/mock-pay`, { method: 'POST' })).status === 200, 'pay once');
assert((await call(`/orders/${orderId}/mock-pay`, { method: 'POST' })).status === 200, 'pay twice');

console.log('\nALL PASS');
```

```bash
node scripts/e2e.mjs
```

权益只发一次用 SQL 复核：

```sql
SELECT COUNT(*) FROM entitlements WHERE userId = <B 的 id> AND type = 'membership:monthly';
-- 期望 1
```

### 演示走查（10 分钟）

| 动作 | 想证明的点 |
|---|---|
| 注册两个账号，互相关注 | 认证、关注幂等 |
| A 发帖，后台审核通过，B 刷新关注流 | 待审核状态机、审核权限 |
| B 点赞两次、评论 | 唯一约束幂等、计数与通知解耦 |
| A 页面通知实时出现，断网 10 秒再恢复 | SSE 鉴权、重连、最终一致 |
| 搜索“hello”，刷新页面 | URL 状态、搜索契约 |
| 同一结算页连点两次购买 | 幂等键 |
| 普通用户直接敲 `/admin/review` 与 `curl` 审核接口 | 前端守卫不是安全边界 |
| 压测信息流 | 游标分页与 P95 |

```bash
npx autocannon -c 100 -d 30 -H "Authorization: Bearer <token>" \
  "http://127.0.0.1:3000/api/v1/feed?limit=20"
```

**验收看三件事**：P95、错误率、数据库/Redis 指标。没有 before/after 的优化不算优化。

## 常见坑

### 后端

- PrismaClient 每个请求 new → 连接池耗尽；
- `res.json` 遇到 BigInt → 统一 `BigInt.prototype.toJSON`；
- 点赞先查再插 → 并发重复，必须唯一约束；
- 深分页 OFFSET → 越翻越慢，用游标；
- 评论/点赞计数与写入不同事务 → 数据不一致；
- Outbox worker 多实例重复消费 → `SKIP LOCKED` / `jobId` 去重；
- Outbox 事件卡在 `processing` → 加超时回收和重试；
- 并发同 `Idempotency-Key` → 唯一键冲突，捕获 `P2002` 返回已有订单；
- 预签名上传只限类型不限大小 → 配 bucket policy 或服务端校验；
- 固定窗口限流在边界有突刺 → 生产用令牌桶/滑动窗口；
- SSE 客户端断开没清理订阅/心跳 → Redis 订阅泄漏、内存上涨；
- SSE 没关 `proxy_buffering` → 流被憋住；
- refresh 不轮换 → 旧 token 可重放；
- 日志打印 password/token → 泄露；
- 迁移和代码同时删列 → 回滚失败；
- 支付回调被 `express.json()` 提前消费 → 验签永远失败；
- 回调先查状态再更新 → 并发重复发权益，必须原子 `updateMany`；
- 回调不校验金额 → 1 分钱开会员；
- 用普通字符串比较签名 → 时序侧信道；
- 对账只信支付方、不写审计和指标 → 出问题无法追。

### 前端

- SSE 用 `EventSource` → 带不了 `Authorization`，一直 401；
- 401 刷新没有单飞和重试上限 → 并发刷新、死循环；
- `useInfiniteQuery` 漏 `initialPageParam` → v5 直接报错；
- 乐观更新没有回滚快照 → 请求失败后数字永久错了；
- 预签名 `PUT` 的 `Content-Type` 与签名时不一致 → 对象存储 403；
- 每次点击都生成新的幂等键 → 幂等失效；
- `VITE_API_BASE` 是构建期变量 → 镜像打完后改环境变量不生效；
- 路由全包在带导航的 Shell 里 → 登录页也显示导航；
- 只靠前端 `isAdmin` 隐藏入口 → 绕过 UI 直接调接口。

### 部署

- Docker 构建上下文写成 `apps/api` → 找不到根 lockfile；
- 每个 API 副本启动时跑迁移 → 并发改表；
- K8s readiness 查外部依赖、liveness 也查 → 依赖抖动时全体重启；
- Ingress 默认 60s 读超时 → SSE 每分钟断一次；
- `preStop` 缺失 → 滚动发布 502；
- HPA 只看 CPU → SSE 连接多时不扩容；
- 把 `/metrics` 暴露公网；
- 用 `latest` tag → 回滚不知道回哪版；
- 迁移不可回滚却直接删列。

## 延伸方向

- 推荐流：关注流 + 热度/时间衰减的混合排序；
- Meilisearch/ES：通过 Outbox 同步索引，接口形状不变；
- 多租户与内容安全：租户隔离、机审 + 人审；
- SLO 与错误预算：把 P95、错误率、支付一致率变成发布门禁；
- OpenTelemetry：trace 跨 API、worker、支付回调；
- 蓝绿/金丝雀发布与自动回滚；
- 读写分离、分库分表与归档；
- 混沌演练：Redis 挂、支付方超时、Pod 被杀。

## 版本记录

| 版本 | 日期 | 修改 |
|---|---|---|
| v0.1 | 2026-11-07 | 初版：架构、数据模型、部分模块 |
| v0.2 | 2026-11-07 | 重写为按开发顺序的完整流程，补全各阶段命令、关键代码、验收与常见错误 |
| v1.0 | 2026-11-07 | 补齐前端完整闭环（登录守卫/信息流/互动/上传/通知/搜索/会员/审核）、SSE 鉴权与重连、支付回调与对账、K8s 部署与优雅退出、ADR 与全链路验收 |

**这份文档到这里是 v1.0**：能跑、能演示、能部署、能讲清每个取舍。接下来缺的不是功能，是真实流量和真实故障。
