/* ─────────────────────────────────────────────
   TaskFlow — app.js
   Vanilla JS Todo app with localStorage persistence.
   Attempts to sync with a FastAPI backend when available.
───────────────────────────────────────────── */

'use strict';

/* ══════════════════════════════════════════
   PURE UTILITY FUNCTIONS  (exported for Jest)
══════════════════════════════════════════ */

/* Monotonic counter ensures unique ids even within the same millisecond. */
var _idCounter = 0;
function _nextId() { return Date.now() * 1000 + (++_idCounter % 1000); }

/**
 * Build a new task object with sensible defaults.
 * @param {string} title
 * @param {string} [description='']
 * @returns {Object}
 */
function createTask(title, description) {
  if (typeof title !== 'string' || title.trim() === '') {
    throw new Error('Task title must be a non-empty string.');
  }
  return {
    id:          _nextId(),
    title:       title.trim(),
    description: (description || '').trim(),
    completed:   false,
    created_at:  new Date().toISOString(),
  };
}

/**
 * Remove a task by id from an array (immutable).
 * @param {Array}  tasks
 * @param {number} id
 * @returns {Array}
 */
function deleteTask(tasks, id) {
  return tasks.filter(function (t) { return t.id !== id; });
}

/**
 * Flip the completed flag of the task with the given id (immutable).
 * @param {Array}  tasks
 * @param {number} id
 * @returns {Array}
 */
function toggleTask(tasks, id) {
  return tasks.map(function (t) {
    return t.id === id ? Object.assign({}, t, { completed: !t.completed }) : t;
  });
}

/**
 * Merge updates into the task with the given id (immutable).
 * @param {Array}  tasks
 * @param {number} id
 * @param {Object} updates  — { title?, description?, completed? }
 * @returns {Array}
 */
function updateTask(tasks, id, updates) {
  return tasks.map(function (t) {
    return t.id === id ? Object.assign({}, t, updates) : t;
  });
}

/**
 * Filter tasks by completion state.
 * @param {Array}  tasks
 * @param {'all'|'active'|'completed'} filter
 * @returns {Array}
 */
function filterTasks(tasks, filter) {
  if (filter === 'active')    return tasks.filter(function (t) { return !t.completed; });
  if (filter === 'completed') return tasks.filter(function (t) { return t.completed;  });
  return tasks.slice();
}

/**
 * Compute summary statistics from a task array.
 * @param {Array} tasks
 * @returns {{ total: number, active: number, completed: number }}
 */
function getStats(tasks) {
  var completed = tasks.filter(function (t) { return t.completed; }).length;
  return {
    total:     tasks.length,
    active:    tasks.length - completed,
    completed: completed,
  };
}

/**
 * Sort tasks: incomplete first, then by creation date (newest first within each group).
 * @param {Array} tasks
 * @returns {Array}
 */
function sortTasks(tasks) {
  return tasks.slice().sort(function (a, b) {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    return new Date(b.created_at) - new Date(a.created_at);
  });
}

/* ══════════════════════════════════════════
   STORAGE  (localStorage)
══════════════════════════════════════════ */

var STORAGE_KEY = 'taskflow_tasks';

var Storage = {
  load: function () {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  },
  save: function (tasks) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
    } catch (e) { /* quota exceeded — silently ignore */ }
  },
};

/* ══════════════════════════════════════════
   API LAYER  (FastAPI backend, optional)
   Falls back to localStorage if unreachable.
══════════════════════════════════════════ */

var API_BASE = (typeof window !== 'undefined' && window.API_BASE) || 'http://localhost:8000';
var apiAvailable = false;

var API = {
  headers: { 'Content-Type': 'application/json' },

  _check: function () {
    return fetch(API_BASE + '/tasks', { method: 'GET', signal: AbortSignal.timeout(2000) })
      .then(function (r) { apiAvailable = r.ok; return r.ok; })
      .catch(function ()  { apiAvailable = false; return false; });
  },

  getAll: function () {
    return fetch(API_BASE + '/tasks')
      .then(function (r) {
        if (!r.ok) throw new Error('API error ' + r.status);
        return r.json();
      });
  },

  create: function (title, description) {
    return fetch(API_BASE + '/tasks', {
      method:  'POST',
      headers: API.headers,
      body:    JSON.stringify({ title: title, description: description, completed: false }),
    }).then(function (r) {
      if (!r.ok) throw new Error('API error ' + r.status);
      return r.json();
    });
  },

  update: function (id, updates) {
    return fetch(API_BASE + '/tasks/' + id, {
      method:  'PUT',
      headers: API.headers,
      body:    JSON.stringify(updates),
    }).then(function (r) {
      if (!r.ok) throw new Error('API error ' + r.status);
      return r.json();
    });
  },

  remove: function (id) {
    return fetch(API_BASE + '/tasks/' + id, { method: 'DELETE' })
      .then(function (r) {
        if (!r.ok) throw new Error('API error ' + r.status);
      });
  },
};

/* ══════════════════════════════════════════
   APPLICATION STATE
══════════════════════════════════════════ */

var state = {
  tasks:      [],
  filter:     'all',
  editingId:  null,
};

/* ══════════════════════════════════════════
   RENDER
══════════════════════════════════════════ */

function formatDate(iso) {
  try {
    var d = new Date(iso);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  } catch (e) { return ''; }
}

function renderTask(task) {
  var li = document.createElement('li');
  li.className  = 'task-item' + (task.completed ? ' completed' : '');
  li.dataset.id = task.id;

  var descHtml = task.description
    ? '<p class="task-description">' + escapeHtml(task.description) + '</p>'
    : '';

  var badgeClass = task.completed ? 'badge-completed' : 'badge-active';
  var badgeText  = task.completed ? 'Done' : 'Active';

  li.innerHTML =
    '<div class="task-checkbox-wrap">' +
      '<input type="checkbox" class="task-checkbox" id="chk-' + task.id + '"' +
        (task.completed ? ' checked' : '') +
        ' aria-label="Mark &quot;' + escapeHtml(task.title) + '&quot; as ' +
        (task.completed ? 'pending' : 'completed') + '">' +
    '</div>' +
    '<div class="task-body">' +
      '<label class="task-title-text" for="chk-' + task.id + '">' + escapeHtml(task.title) + '</label>' +
      descHtml +
      '<div class="task-meta">' +
        '<span class="task-date">' + formatDate(task.created_at) + '</span>' +
        '<span class="task-badge ' + badgeClass + '">' + badgeText + '</span>' +
      '</div>' +
    '</div>' +
    '<div class="task-actions">' +
      '<button class="action-btn edit-btn"   data-action="edit"   aria-label="Edit task"   title="Edit">✎</button>' +
      '<button class="action-btn delete-btn" data-action="delete" aria-label="Delete task" title="Delete">✕</button>' +
    '</div>';

  /* checkbox toggle */
  li.querySelector('.task-checkbox').addEventListener('change', function () {
    handleToggle(task.id);
  });

  /* action buttons */
  li.querySelectorAll('[data-action]').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (btn.dataset.action === 'edit')   handleOpenEdit(task.id);
      if (btn.dataset.action === 'delete') handleDelete(task.id);
    });
  });

  return li;
}

function renderList() {
  var list       = document.getElementById('task-list');
  var emptyState = document.getElementById('empty-state');
  var emptyTitle = document.getElementById('empty-title');
  var emptyBody  = document.getElementById('empty-body');

  var visible = sortTasks(filterTasks(state.tasks, state.filter));

  list.innerHTML = '';

  if (visible.length === 0) {
    emptyState.hidden = false;
    if (state.filter === 'active') {
      emptyTitle.textContent = 'No active tasks!';
      emptyBody.textContent  = 'Everything is done — nice work.';
    } else if (state.filter === 'completed') {
      emptyTitle.textContent = 'Nothing completed yet.';
      emptyBody.textContent  = 'Finish a task and it will appear here.';
    } else {
      emptyTitle.textContent = 'All clear!';
      emptyBody.textContent  = 'No tasks here. Add one above to get started.';
    }
  } else {
    emptyState.hidden = true;
    var frag = document.createDocumentFragment();
    visible.forEach(function (task) { frag.appendChild(renderTask(task)); });
    list.appendChild(frag);
  }
}

function renderStats() {
  var s = getStats(state.tasks);
  document.getElementById('stat-total').textContent     = s.total;
  document.getElementById('stat-active').textContent    = s.active;
  document.getElementById('stat-completed').textContent = s.completed;
}

function render() {
  renderList();
  renderStats();
}

/* ══════════════════════════════════════════
   HANDLERS  (Optimistic UI)
══════════════════════════════════════════ */

function handleAdd(title, description) {
  /* Optimistic: add to local state immediately */
  var task = createTask(title, description);
  state.tasks = state.tasks.concat(task);
  Storage.save(state.tasks);
  render();
  showToast('Task added', 'success');

  if (apiAvailable) {
    API.create(title, description)
      .then(function (serverTask) {
        /* Replace optimistic record with server record */
        state.tasks = state.tasks.map(function (t) {
          return t.id === task.id ? serverTask : t;
        });
        Storage.save(state.tasks);
        render();
      })
      .catch(function () {
        showToast('Saved locally (server unavailable)', 'warning');
      });
  }
}

function handleToggle(id) {
  /* Optimistic toggle */
  state.tasks = toggleTask(state.tasks, id);
  Storage.save(state.tasks);
  render();

  if (apiAvailable) {
    var updated = state.tasks.find(function (t) { return t.id === id; });
    API.update(id, { completed: updated.completed }).catch(function () {
      /* Revert if server rejects */
      state.tasks = toggleTask(state.tasks, id);
      Storage.save(state.tasks);
      render();
      showToast('Could not sync with server', 'error');
    });
  }
}

function handleDelete(id) {
  var li = document.querySelector('.task-item[data-id="' + id + '"]');
  if (li) {
    li.classList.add('removing');
    li.addEventListener('transitionend', function () {
      state.tasks = deleteTask(state.tasks, id);
      Storage.save(state.tasks);
      render();
    }, { once: true });
  } else {
    state.tasks = deleteTask(state.tasks, id);
    Storage.save(state.tasks);
    render();
  }
  showToast('Task deleted', 'info');

  if (apiAvailable) {
    API.remove(id).catch(function () {
      showToast('Could not delete on server', 'error');
    });
  }
}

function handleUpdate(id, title, description) {
  var updates = { title: title.trim(), description: description.trim() };
  state.tasks = updateTask(state.tasks, id, updates);
  Storage.save(state.tasks);
  render();
  showToast('Task updated', 'success');

  if (apiAvailable) {
    API.update(id, updates).catch(function () {
      showToast('Could not sync update with server', 'error');
    });
  }
}

function handleClearCompleted() {
  var count = state.tasks.filter(function (t) { return t.completed; }).length;
  if (count === 0) { showToast('No completed tasks to clear', 'info'); return; }

  var ids = state.tasks.filter(function (t) { return t.completed; }).map(function (t) { return t.id; });
  state.tasks = state.tasks.filter(function (t) { return !t.completed; });
  Storage.save(state.tasks);
  render();
  showToast(count + ' task' + (count === 1 ? '' : 's') + ' cleared', 'success');

  if (apiAvailable) {
    Promise.all(ids.map(function (id) { return API.remove(id); }))
      .catch(function () { showToast('Could not sync with server', 'error'); });
  }
}

/* ══════════════════════════════════════════
   MODAL
══════════════════════════════════════════ */

function handleOpenEdit(id) {
  var task = state.tasks.find(function (t) { return t.id === id; });
  if (!task) return;

  document.getElementById('edit-task-id').value    = task.id;
  document.getElementById('edit-title').value       = task.title;
  document.getElementById('edit-description').value = task.description;

  clearFieldError('edit-title', 'edit-title-error');
  openModal();
}

function openModal() {
  var overlay = document.getElementById('edit-modal');
  overlay.hidden = false;
  document.getElementById('edit-title').focus();
  document.addEventListener('keydown', handleModalKeyDown);
}

function closeModal() {
  var overlay = document.getElementById('edit-modal');
  overlay.hidden = true;
  document.removeEventListener('keydown', handleModalKeyDown);
}

function handleModalKeyDown(e) {
  if (e.key === 'Escape') closeModal();
}

/* ══════════════════════════════════════════
   TOAST
══════════════════════════════════════════ */

function showToast(message, type) {
  type = type || 'info';
  var icons = { success: '✓', error: '✕', info: 'ℹ', warning: '⚠' };
  var container = document.getElementById('toast-container');

  var toast = document.createElement('div');
  toast.className = 'toast toast-' + type;
  toast.innerHTML =
    '<span class="toast-icon">' + (icons[type] || 'ℹ') + '</span>' +
    '<span>' + escapeHtml(message) + '</span>';

  container.appendChild(toast);

  setTimeout(function () {
    toast.classList.add('hide');
    toast.addEventListener('animationend', function () { toast.remove(); }, { once: true });
  }, 2800);
}

/* ══════════════════════════════════════════
   FORM VALIDATION
══════════════════════════════════════════ */

function validateTitle(value, inputId, errorId) {
  var input = document.getElementById(inputId);
  var error = document.getElementById(errorId);
  if (!value.trim()) {
    input.classList.add('error');
    error.textContent = 'Title is required.';
    input.focus();
    return false;
  }
  if (value.trim().length > 200) {
    input.classList.add('error');
    error.textContent = 'Title must be 200 characters or fewer.';
    return false;
  }
  clearFieldError(inputId, errorId);
  return true;
}

function clearFieldError(inputId, errorId) {
  var input = document.getElementById(inputId);
  var error = document.getElementById(errorId);
  if (input) input.classList.remove('error');
  if (error) error.textContent = '';
}

/* ══════════════════════════════════════════
   HELPERS
══════════════════════════════════════════ */

function escapeHtml(str) {
  var map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(str).replace(/[&<>"']/g, function (c) { return map[c]; });
}

function setFilter(filter) {
  state.filter = filter;
  document.querySelectorAll('.filter-btn').forEach(function (btn) {
    var isActive = btn.dataset.filter === filter;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-selected', String(isActive));
  });
  render();
}

/* ══════════════════════════════════════════
   API HEALTH CHECK + SYNC
══════════════════════════════════════════ */

function updateApiIndicator(online) {
  var dot   = document.getElementById('indicator-dot');
  var label = document.getElementById('indicator-label');
  if (!dot || !label) return;
  if (online) {
    dot.className      = 'indicator-dot online';
    label.textContent  = 'API';
  } else {
    dot.className      = 'indicator-dot offline';
    label.textContent  = 'Local';
  }
}

function tryApiSync() {
  API._check().then(function (ok) {
    updateApiIndicator(ok);
    if (ok) {
      return API.getAll().then(function (serverTasks) {
        if (serverTasks && serverTasks.length > 0) {
          state.tasks = serverTasks;
          Storage.save(state.tasks);
          render();
          showToast('Synced with API server', 'success');
        }
      });
    }
  }).catch(function () {
    updateApiIndicator(false);
  });
}

/* ══════════════════════════════════════════
   INITIALISATION  (browser only)
══════════════════════════════════════════ */

function init() {
  /* Load from localStorage */
  state.tasks  = Storage.load();
  state.filter = 'all';
  render();

  /* Add-task form */
  var addForm = document.getElementById('add-task-form');
  addForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var title = document.getElementById('task-title').value;
    var desc  = document.getElementById('task-description').value;
    if (!validateTitle(title, 'task-title', 'title-error')) return;
    handleAdd(title, desc);
    addForm.reset();
    document.getElementById('task-title').focus();
  });

  /* Live validation — clear error on input */
  document.getElementById('task-title').addEventListener('input', function () {
    clearFieldError('task-title', 'title-error');
  });

  /* Filter buttons */
  document.querySelectorAll('.filter-btn').forEach(function (btn) {
    btn.addEventListener('click', function () { setFilter(btn.dataset.filter); });
  });

  /* Clear completed */
  document.getElementById('clear-completed-btn').addEventListener('click', handleClearCompleted);

  /* Edit modal — form submit */
  document.getElementById('edit-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var id    = Number(document.getElementById('edit-task-id').value);
    var title = document.getElementById('edit-title').value;
    var desc  = document.getElementById('edit-description').value;
    if (!validateTitle(title, 'edit-title', 'edit-title-error')) return;
    handleUpdate(id, title, desc);
    closeModal();
  });

  /* Edit modal — live validation */
  document.getElementById('edit-title').addEventListener('input', function () {
    clearFieldError('edit-title', 'edit-title-error');
  });

  /* Modal close buttons */
  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.getElementById('cancel-edit').addEventListener('click', closeModal);

  /* Close modal on overlay click */
  document.getElementById('edit-modal').addEventListener('click', function (e) {
    if (e.target === this) closeModal();
  });

  /* Attempt API sync (non-blocking) */
  tryApiSync();
}

/* ── Boot ── */
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
}

/* ══════════════════════════════════════════
   TEST EXPORTS  (Jest / Node.js)
══════════════════════════════════════════ */

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    createTask,
    deleteTask,
    toggleTask,
    updateTask,
    filterTasks,
    getStats,
    sortTasks,
    escapeHtml,
  };
}
