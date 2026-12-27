
# Arcana Vue

[![Architecture Rating](.github/badges/architecture-rating-8-8-10-green.svg)](#architecture-evaluation)
![Vue](.github/badges/vue-3-5-48-42b883-3d2aeebb.svg)
![TypeScript](.github/badges/typescript-6-0-3-blue.svg)
![Vite](.github/badges/vite-8-4-5-646cff-ef3c9147.svg)

<!-- agent-managed badges START -->
<p align="center">
  <a href="https://arcana.boo/sonarqube/dashboard?id=vue-app"><img src=".github/badges/quality-gate-ok-brightgreen-7365c32e.svg" alt="Quality Gate"></a>
  <a href="https://arcana.boo/jenkins/job/vue-app-pipeline-mb/job/main/"><img src=".github/badges/build-passing-brightgreen-f2a434e1.svg" alt="Build"></a>
</p>
<!-- agent-managed badges END -->
<!-- arch-rank START -->
<p align="center">
  <img src=".github/badges/arch-qube-100-100-blue-2f391344.svg" alt="arch-qube">
  <img src=".github/badges/grade-a-brightgreen-1f1e6c73.svg" alt="Grade">
  <img src=".github/badges/arch-gate-pass-brightgreen-887cab17.svg" alt="Architecture Gate">
</p>
<!-- arch-rank END -->

Enterprise-grade Vue 3 application implementing Clean Architecture with MVVM + Input/Output/Effect (I/O/E) pattern.

## Start here

| Task | Command / rule |
|---|---|
| AI coding agents (Claude Code, Codex, Cursor, Copilot, Gemini) | Read [`AGENTS.md`](AGENTS.md) first — it is the single source of the layering rules. A task is not done until `tools/arch-check.sh` exits 0. |
| New product | `tools/new-app.sh <app-name> <dest-dir>` — copies the full layered skeleton + `AGENTS.md` + checks and installs the git hooks. Do **not** copy individual folders into a new project: the rules and checks would not come along. |
| New feature | `tools/new-feature.sh <FeatureName>` |
| Fresh clone of this repo | Run `tools/install-hooks.sh` once (git does not install hooks on clone). |
| Architecture check | `tools/arch-check.sh` — needs Docker only; pulls the pinned arch-qube image (version in `tools/arch-qube.version`, kept current by Renovate) from public ghcr.io, no login. No Docker: use the `pipx` command in `AGENTS.md`. |
| No CI server needed | Run `tools/arch-check.sh` before every commit/PR (AI agents must run it before reporting done). If you do have CI, wire the same script in. |

## Architecture Evaluation

| Category | Rating | Notes |
|----------|--------|-------|
| **Layer Separation** | 10/10 | Clean 3-layer architecture (Presentation → Domain → Data) |
| **MVVM Pattern** | 10/10 | Sophisticated I/O/E pattern with models, outputs, inputs, effects |
| **Caching Strategy** | 10/10 | 4-layer progressive cache (Memory → LRU → IndexedDB → API) |
| **Security** | 8/10 | XSS prevention + input sanitization on the user form; avatar URLs from the API are scheme-validated before rendering |
| **Type Safety** | 10/10 | Strict TypeScript with decorators and path aliases; `vue-tsc` checks `src/` (templates included) in every CI build |
| **Navigation** | 10/10 | Type-safe NavGraph pattern with compile-time checks |
| **DI Container** | 7/10 | InversifyJS container supplies every service the screens and view-models use, so a rebound service reaches the screen (tested); i18n stays a plain composable (`useI18n()`), outside the container |
| **Error Handling** | 10/10 | Global boundaries + structured error types |
| **Testing** | 10/10 | Vitest suite + CI-enforced coverage thresholds (see Test Coverage) |
| **i18n** | 10/10 | 6 languages with interpolation support |
| **Offline-First** | 8/10 | Offline reads from IndexedDB; offline writes are queued and replayed in order when the connection returns (retry with backoff, 4xx to a failed area) |

| **Overall** | **8.8/10** | Self-assessed; limits are stated per row above |

## Tech Stack

| Category | Technology |
|----------|------------|
| Framework | Vue 3.5+ (Composition API, `<script setup>`) |
| Language | TypeScript 6.0 (strict mode; `vue-tsc` cannot load TypeScript 7 yet) |
| Build | Vite 8.0+ |
| State | Pinia 4.0 + ViewModel pattern |
| Routing | Vue Router 5.0 |
| HTTP | Axios 1.7 |
| DI | InversifyJS 8.0 |
| Caching | Dexie 4.2 (IndexedDB) |
| UI | Bootstrap 5.3 + Bootstrap Icons |
| Testing | Vitest 5.0 + Vue Test Utils |

## Project Structure

```
src/
├── core/                          # Core infrastructure
│   ├── di/                        # Dependency Injection
│   │   ├── container.ts           # InversifyJS container
│   │   ├── tokens.ts              # Injection tokens
│   │   ├── types.ts               # Service interfaces
│   │   ├── decorators.ts          # Vue composables (useInject)
│   │   └── index.ts               # Public exports
│   └── plugins/
│       └── error-boundary.plugin.ts
│
├── domain/                        # Business Logic Layer
│   ├── entities/                  # Domain models
│   │   ├── user.entity.ts
│   │   └── app-error.entity.ts
│   ├── services/                  # Business services
│   │   ├── user.service.ts
│   │   ├── error-handler.service.ts
│   │   ├── sanitization.service.ts
│   │   ├── network-status.service.ts
│   │   └── i18n.service.ts
│   └── validators/
│       └── user.validator.ts
│
├── data/                          # Data Access Layer
│   ├── api/
│   │   ├── api.service.ts         # Axios wrapper
│   │   └── interceptors/
│   │       ├── auth.interceptor.ts
│   │       └── error.interceptor.ts
│   ├── repositories/
│   │   ├── interfaces/            # Repository contracts
│   │   │   ├── base.repository.ts
│   │   │   └── user.repository.ts
│   │   └── user.repository.ts     # 4-layer caching
│   ├── mappers/
│   │   └── user.mapper.ts         # DTO ↔ Entity
│   ├── dtos/
│   │   └── user.dto.ts
│   └── cache/
│       ├── memory-cache.service.ts
│       ├── lru-cache.service.ts
│       └── indexed-db.service.ts
│
├── presentation/                  # UI Layer
│   ├── layouts/
│   │   └── MainLayout.vue
│   ├── features/
│   │   ├── home/
│   │   ├── users/
│   │   └── error/
│   ├── components/
│   │   ├── layout/
│   │   ├── form/
│   │   ├── shared/
│   │   └── error/
│   │       ├── ErrorBoundary.vue
│   │       └── ErrorFallback.vue
│   └── view-models/
│       ├── base.view-model.ts     # I/O/E helpers
│       ├── home.view-model.ts
│       ├── user-list.view-model.ts
│       ├── user-detail.view-model.ts
│       └── user-form.view-model.ts
│
├── router/
│   └── index.ts                   # NavGraph pattern
│
├── styles/
│   └── main.scss
│
├── App.vue
└── main.ts
```

## Architecture Patterns

### Clean Architecture (3-Layer)

```
┌─────────────────────────────────────────────────────────┐
│                    PRESENTATION                         │
│  Vue Components → ViewModels → Effects                  │
└─────────────────────────┬───────────────────────────────┘
                          │
┌─────────────────────────▼───────────────────────────────┐
│                      DOMAIN                             │
│  Services → Validators → Entities                       │
└─────────────────────────┬───────────────────────────────┘
                          │
┌─────────────────────────▼───────────────────────────────┐
│                       DATA                              │
│  Repositories → Mappers → DTOs → API/Cache              │
└─────────────────────────────────────────────────────────┘
```

### MVVM + Input/Output/Effect (I/O/E)

```typescript
interface ViewModel<TModels, TOutputs, TInputs, TEffects> {
  models: TModels      // Two-way bindable refs (v-model)
  outputs: TOutputs    // Read-only computed state
  inputs: TInputs      // Action methods
  effects: TEffects    // Side effect emitter
}
```

**Example Usage:**
```vue
<script setup lang="ts">
const { models, outputs, inputs, effects } = useUserListViewModel()

// Subscribe to effects
effects.on('toast', (payload) => showToast(payload))
effects.on('navigate', (route) => router.push(route))
</script>

<template>
  <input v-model="models.searchQuery.value" />
  <div v-if="outputs.isLoading.value">Loading...</div>
  <button @click="inputs.loadUsers()">Refresh</button>
</template>
```

### 4-Layer Caching Architecture

```
Request
    │
    ▼
┌─────────────────┐
│  Memory Cache   │ < 1ms, 50 items, FIFO
└────────┬────────┘
         │ miss
         ▼
┌─────────────────┐
│   LRU Cache     │ 2-5ms, 100 items, 5min TTL
└────────┬────────┘
         │ miss
         ▼
┌─────────────────┐
│   IndexedDB     │ 10-50ms, persistent, offline
└────────┬────────┘
         │ miss
         ▼
┌─────────────────┐
│      API        │ 100-500ms+, source of truth
└─────────────────┘
```

### Type-Safe Navigation (NavGraph)

```typescript
// Type-safe, centralized navigation
navGraph.home.navigate()           // → /home
navGraph.users.toList()            // → /users
navGraph.users.toDetail(123)       // → /users/123
navGraph.users.toEdit(123)         // → /users/123/edit
navGraph.users.toCreate()          // → /users/new
navGraph.error.to404()             // → /error/404
```

### Dependency Injection (InversifyJS)

`src/core/di/container.ts` is the only file that imports the service instances. Everything else — view-models, services, the mapper and validator, `main.ts` — resolves them from the container, and `tests/core/di/no-direct-service-import.spec.ts` fails if a file imports one directly.

- **One instance:** stateful services (caches, IndexedDB, network status, user service, sync drainer) are singletons. The user DAO and repository hold no state and are built on each resolve, so rebinding the API service or a cache takes effect at once.
- **When a replacement applies:** view-models resolve their services when they are created — replace a service before mounting the screen. The sync drainer keeps the dependencies it was created with.
- **Not in the container:** translations (`useI18n()`) and the auth token helper inside the API interceptors.

```typescript
// Inject services in ViewModels/composables
import { useInject, TOKENS, type IUserService } from '@/core/di'

const userService = useInject<IUserService>(TOKENS.UserService)

// Or use typed composables
import { useUserService } from '@/core/di'

const userService = useUserService()
```

**Testing with mocks:**
```typescript
import { createMockInjector, removeMockInjector, TOKENS } from '@/core/di'

const mockUserService = { getUsers: vi.fn() }
createMockInjector(TOKENS.UserService, mockUserService)
mount(HomePage)                          // calls mockUserService.getUsers
removeMockInjector(TOKENS.UserService)   // puts the original back
```

## Getting Started

### Prerequisites

- Node.js 26 (as in CI), or 22.22.2+ / 24.15+

### Installation

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# Run tests
npm test

# Build for production
npm run build
```

### Available Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start dev server |
| `npm run build` | Type check, then build for production |
| `npm run type-check` | Type check only (`vue-tsc -b`) |
| `npm run preview` | Preview production build |
| `npm test` | Run tests in watch mode |
| `npm run test:run` | Run tests once |
| `npm run test:coverage` | Run tests with coverage report |
| `npm run test:ui` | Open Vitest UI |

There is no linter or formatter yet: `npm run lint` and `npm run format` are defined, but ESLint and
Prettier are not installed.

## Configuration

### TypeScript

Strict mode enabled with decorator support:
```json
{
  "compilerOptions": {
    "strict": true,
    "experimentalDecorators": true,
    "emitDecoratorMetadata": true
  }
}
```

### Path Aliases

```typescript
import { useUserService } from '@/core/di/decorators'
import UserListPage from '@/presentation/features/users/UserListPage.vue'
import type { User } from '@/domain/entities/user.entity'
```

### Test Coverage

**Measured 2026-12-24 (853 tests, vitest 5 / v8 provider, `npx vitest run --coverage`):**

| Metric | Actual | Threshold (CI-enforced) |
|--------|--------|-----------|
| Statements | 90.92% | 88% |
| Branches | 83.09% | 80% |
| Functions | 89.10% | 84% |
| Lines | 91.35% | 88% |

```javascript
// vitest.config.ts
coverage: {
  thresholds: {
    statements: 88,
    branches: 80,
    functions: 84,
    lines: 88
  }
}
```

**Test Structure:**
```
tests/
├── core/                      # DI container, screens-use-container and import guard, error plugin
├── data/
│   ├── api/                    # API service tests
│   ├── cache/                  # Cache layer tests
│   ├── mappers/                # DTO mapper tests
│   └── repositories/           # Repository tests
├── domain/
│   ├── services/               # Business logic tests
│   └── validators/             # Validation tests
├── presentation/
│   ├── components/             # Component tests
│   │   ├── error/              # Error boundary tests
│   │   ├── form/               # Form component tests
│   │   ├── layout/             # Layout component tests
│   │   └── shared/             # Shared component tests
│   ├── features/               # Feature page tests
│   └── view-models/            # ViewModel tests
├── router/                     # Router tests
└── setup.ts                    # Test setup
```

## Security Features

| Feature | Implementation |
|---------|---------------|
| XSS Prevention | HTML entity encoding, dangerous pattern removal |
| URL Validation | `sanitizeUrl()` (http, https, mailto, tel, relative) applied to every avatar URL the API returns before it reaches `<img :src>` (`userMapper.toEntity`) |
| Input Sanitization | Control character removal, whitespace normalization |

SQL-injection and path-traversal protection are not listed: a browser front end builds no SQL and touches no file paths — those checks belong on the server. (`sanitizationService` still ships `containsSqlInjection()` / `sanitizeFilename()` helpers, but nothing in the app uses them.)

## Internationalization

Supported languages:
- English (en)
- Chinese Simplified (zh)
- Chinese Traditional (zh-TW)
- Spanish (es)
- French (fr)
- German (de)

```typescript
import { useI18n } from '@/domain/services/i18n.service'

const { t, setLanguage } = useI18n()

t('user.list.title')                    // "User Management"
t('user.list.showing', { start: 1, end: 10, total: 100 })
setLanguage('zh')                       // Switch to Chinese
```

## Error Handling

### Error Boundary

```vue
<ErrorBoundary @error="handleError">
  <YourComponent />
  <template #fallback="{ error, reset }">
    <CustomErrorUI :error="error" @retry="reset" />
  </template>
</ErrorBoundary>
```

### Structured Errors

```typescript
interface AppError {
  code: string              // E10001, E20001, etc.
  message: string           // Technical message
  category: ErrorCategory   // NETWORK, VALIDATION, etc.
  userMessage: string       // i18n key for display
  timestamp: Date
}
```

## Offline-First

Reads fall back to IndexedDB when offline. Create/update/delete made while offline go into an IndexedDB sync queue (`UserRepositoryImpl`), and `SyncQueueDrainerImpl` (`src/repository/impl/sync-queue-drainer.impl.ts`, started from `src/main.ts`) replays it:

- **When:** at app start, on the browser `online` event, and every `VITE_SYNC_DRAIN_INTERVAL_MS` (default 30 s; `0` = no timer).
- **Order:** oldest first. On a temporary failure the drain stops there, so a later write never overtakes an earlier one.
- **Success** → item removed from the queue.
- **Temporary failure** (network error, 5xx, 408, 429) → item kept, retried after exponential backoff (`VITE_SYNC_BACKOFF_BASE_MS` default 2 s, doubling, capped at `VITE_SYNC_BACKOFF_MAX_MS` default 5 min).
- **Permanent failure** (other 4xx) → moved to the `syncFailed` table (`indexedDbService.getFailedSyncItems()`), logged with `console.error`, and a `sync:failed` window event is dispatched; it is never retried. (No screen listens for `sync:failed` yet — hook a toast to it if you need one.)
- **No double sends:** concurrent drains (e.g. `online` firing while the timer runs) share one run.
- **Off switch:** `VITE_SYNC_DRAIN_ENABLED=false` (build-time Vite env).

## License

MIT

## Deployment Guide

This section explains how to deploy the Arcana Vue application to a production environment, covering three common deployment methods.

### Building the Application

All deployment methods require running a production build first:

```bash
npm run build
```

The build output is located in the `dist/` directory.

---

### Standalone (Nginx)

**Steps:**

```bash
# 1. Build the application
npm run build

# 2. Copy files to the web root
sudo cp -r dist/* /var/www/arcana-vue/
```

**Nginx configuration (`/etc/nginx/sites-available/arcana-vue`):**

```nginx
server {
    listen 80;
    server_name your-domain.com;
    root /var/www/arcana-vue;
    index index.html;

    # Support Vue Router history mode (SPA routing)
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Static asset caching
    location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    # Security headers
    add_header X-Frame-Options "DENY";
    add_header X-Content-Type-Options "nosniff";
    add_header X-XSS-Protection "1; mode=block";
}
```

```bash
# Enable the site configuration
sudo ln -s /etc/nginx/sites-available/arcana-vue /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

---

### Docker

**Dockerfile (multi-stage build):**

```dockerfile
# ── Stage 1: Build ──────────────────────────────────────────
FROM node:22-alpine AS builder

WORKDIR /app
COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

# ── Stage 2: Serve ──────────────────────────────────────────
FROM nginx:alpine

# Copy build output
COPY --from=builder /app/dist /usr/share/nginx/html

# Custom Nginx configuration (SPA routing support)
RUN echo 'server { \
    listen 80; \
    root /usr/share/nginx/html; \
    index index.html; \
    location / { \
        try_files $uri $uri/ /index.html; \
    } \
}' > /etc/nginx/conf.d/default.conf

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
```

**Build and run:**

```bash
# Build the image
docker build -t arcana-vue:latest .

# Run the container
docker run -d -p 8080:80 --name arcana-vue arcana-vue:latest

# Open in browser: http://localhost:8080
```

**Docker Compose (`docker-compose.yml`):**

```yaml
version: '3.8'

services:
  arcana-vue:
    build: .
    image: arcana-vue:latest
    container_name: arcana-vue
    ports:
      - "8080:80"
    restart: unless-stopped
```

```bash
# Start services
docker compose up -d

# View logs
docker compose logs -f

# Stop services
docker compose down
```

---

### Kubernetes

Create the following YAML file (`k8s-arcana-vue.yaml`):

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: arcana-vue
  labels:
    app: arcana-vue
spec:
  replicas: 3
  selector:
    matchLabels:
      app: arcana-vue
  template:
    metadata:
      labels:
        app: arcana-vue
    spec:
      containers:
        - name: arcana-vue
          image: arcana-vue:latest
          ports:
            - containerPort: 80
          resources:
            requests:
              memory: "64Mi"
              cpu: "50m"
            limits:
              memory: "128Mi"
              cpu: "200m"
          readinessProbe:
            httpGet:
              path: /
              port: 80
            initialDelaySeconds: 5
            periodSeconds: 10

---
apiVersion: v1
kind: Service
metadata:
  name: arcana-vue-service
spec:
  selector:
    app: arcana-vue
  ports:
    - protocol: TCP
      port: 80
      targetPort: 80
  type: LoadBalancer
```

**Deploy commands:**

```bash
# Apply configuration
kubectl apply -f k8s-arcana-vue.yaml

# Check deployment status
kubectl get deployments
kubectl get pods
kubectl get services

# View Pod logs
kubectl logs -l app=arcana-vue

# Update image version
kubectl set image deployment/arcana-vue \
  arcana-vue=arcana-vue:v2.0.0

# Delete deployment
kubectl delete -f k8s-arcana-vue.yaml
```

---
