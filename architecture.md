# TaskFlow — Architecture Document

## 1. Overview

TaskFlow is a full-stack Todo application built on a **decoupled architecture**:

- **Frontend** — Vanilla HTML/CSS/JS single-page application with no build step required.
- **Backend** — FastAPI (Python 3.9+) REST API with SQLite via SQLAlchemy.

The frontend operates standalone with `localStorage` for persistence and performs an optional **API health check** on startup. When the FastAPI backend is reachable at `http://localhost:8000`, all mutations are synced bidirectionally; otherwise the app degrades gracefully to local storage.

---

## 2. Component Breakdown

### 2.1 Frontend (`builds/SCRUM-2/`)

| File | Role |
|---|---|
| `index.html` | Shell HTML, semantic markup, ARIA attributes |
| `style.css` | Design token system (CSS variables), responsive layout, dark-mode support |
| `app.js` | Pure utility functions + state machine + DOM renderer + API integration |

**State management** is a plain JS object (`state`) updated via reducer-style functions:

```
createTask / deleteTask / toggleTask / updateTask / filterTasks / sortTasks / getStats
```

All mutations follow an **Optimistic UI** pattern — the UI updates immediately and the API call happens asynchronously in the background. Failures trigger a rollback and a toast notification.

### 2.2 Backend (FastAPI — not included in this directory)

The SRS specifies:

| Layer | Technology |
|---|---|
| Web framework | FastAPI (Python 3.9+) |
| ORM | SQLAlchemy 2.x |
| Database | SQLite (dev) / PostgreSQL (prod) |
| Validation | Pydantic v2 models |
| CORS | `CORSMiddleware` allowing the frontend origin |

#### Suggested backend file layout

```
backend/
  main.py          # FastAPI app, CORS config, router registration
  database.py      # SQLAlchemy engine + session factory
  models.py        # ORM Table definitions
  schemas.py       # Pydantic request / response models
  crud.py          # DB operation functions
  routers/
    tasks.py       # /tasks endpoint handlers
  todos.db         # SQLite file (auto-created)
```

---

## 3. API Contract

| Method | Endpoint | Body | Success | Description |
|---|---|---|---|---|
| GET | `/tasks` | — | 200 `Task[]` | Retrieve all tasks |
| POST | `/tasks` | `{ title, description, completed }` | 201 `Task` | Create a new task |
| PUT | `/tasks/{id}` | `{ title?, description?, completed? }` | 200 `Task` | Update an existing task |
| DELETE | `/tasks/{id}` | — | 204 | Delete a task |

**Task schema:**
```json
{
  "id":          1,
  "title":       "Buy groceries",
  "description": "Milk, eggs, bread",
  "completed":   false,
  "created_at":  "2026-05-11T09:15:00Z"
}
```

Auto-generated Swagger UI is available at `http://localhost:8000/docs`.

---

## 4. Data Flow

### Create Task (Optimistic UI)

```
User types title → clicks "Add Task"
  ↓
validateTitle() — abort if invalid
  ↓
createTask() → prepend to state.tasks (local id = Date.now())
  ↓
Storage.save()  ←── localStorage persisted immediately
  ↓
render()  ←── DOM updates (user sees the task instantly)
  ↓
  ↓ (async, non-blocking)
API.create()  ──→  POST /tasks  ──→  FastAPI  ──→  SQLite
  ↓ success: replace local record with server record (stable DB id)
  ↓ failure: show toast warning, local record kept
```

### Toggle / Update / Delete follow the same optimistic pattern.

---

## 5. Storage Strategy

```
Priority 1: FastAPI + SQLite (persistent, multi-device, server-side)
Priority 2: localStorage   (offline, single-browser, automatic fallback)
```

The frontend calls `API._check()` once on startup with a 2-second timeout. If the check succeeds the server's task list replaces the local cache. Subsequent mutations hit both stores in parallel.

---

## 6. Architecture Diagram

```mermaid
flowchart TD
    User(["👤 User"])

    subgraph Browser["Browser (Frontend)"]
        HTML["index.html\n(Shell / Markup)"]
        CSS["style.css\n(Styles / Tokens)"]
        JS["app.js\n(State + Render + API)"]
        LS[("localStorage\n(Fallback Cache)")]
    end

    subgraph Backend["FastAPI Server (localhost:8000)"]
        Router["API Router\n/tasks endpoints"]
        CRUD["CRUD Layer\ncrud.py"]
        ORM["SQLAlchemy Models\nmodels.py"]
        DB[("SQLite\ntodos.db")]
    end

    User -->|"interactions"| HTML
    HTML --> CSS
    HTML --> JS

    JS -->|"optimistic update"| LS
    JS -->|"read on load"| LS

    JS -- "GET /tasks\nPOST /tasks\nPUT /tasks/{id}\nDELETE /tasks/{id}" --> Router

    Router --> CRUD
    CRUD   --> ORM
    ORM    --> DB

    DB  -.->|"row data"| ORM
    ORM -.->|"Task objects"| CRUD
    CRUD-.->|"JSON response"| Router
    Router-.->|"Task[] / Task / 204"| JS
```

---

## 7. Non-Functional Characteristics

| Concern | Implementation |
|---|---|
| **Performance** | Optimistic UI means 0 ms perceived latency for all mutations. |
| **Offline support** | localStorage fallback ensures the app is fully usable without the server. |
| **Scalability** | FastAPI backend is stateless (all state in SQLite/Postgres); can be scaled horizontally behind a load balancer. |
| **CORS** | `CORSMiddleware` in FastAPI must allow the frontend origin (e.g., `http://localhost:3000` or `file://`). |
| **Security** | Input sanitised via `escapeHtml()` before insertion into the DOM. FastAPI uses Pydantic for input validation. |
| **Accessibility** | ARIA roles, `aria-label`, `aria-live`, `role="dialog"`, keyboard-navigable modals (Escape to close). |
| **Dark mode** | `@media (prefers-color-scheme: dark)` in CSS, no JS needed. |
| **Testing** | Pure functions exported via `module.exports` for Jest unit tests; Jest configured in `package.json`. |

---

## 8. Running the Application

### Frontend only (no server required)
```bash
# Simply open in a browser — no build step needed
open builds/SCRUM-2/index.html
```

### With FastAPI backend
```bash
# Backend setup
cd backend
pip install fastapi uvicorn sqlalchemy
uvicorn main:app --reload --port 8000

# Then open builds/SCRUM-2/index.html in a browser
# The app will auto-detect the API and sync tasks
```

### Run frontend tests
```bash
cd builds/SCRUM-2
npm install
npm test
```

---

*Last updated: May 2026*
