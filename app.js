const STORAGE_KEY = "todolist.tasks.v1";

const MAX_TASKS = 500;

const addForm = document.getElementById("add-form");
const taskInput = document.getElementById("task-input");
const taskList = document.getElementById("task-list");
const emptyState = document.getElementById("empty-state");
const subtitleEl = document.getElementById("subtitle");
const statsEl = document.getElementById("stats");
const clearCompletedBtn = document.getElementById("clear-completed");

/** @typedef {{ id: string, text: string, done: boolean, createdAt: number }} Task */

/** @type {Task[]} */
let tasks = loadTasks();

function loadTasks() {
  let parsed;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    parsed = raw ? JSON.parse(raw) : [];
  } catch {
    parsed = [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter(
      (t) =>
        t &&
        typeof t.id === "string" &&
        typeof t.text === "string" &&
        typeof t.done === "boolean",
    )
    .slice(0, MAX_TASKS)
    .map((t) => ({
      id: t.id,
      text: t.text,
      done: t.done,
      createdAt: typeof t.createdAt === "number" ? t.createdAt : Date.now(),
    }));
}

function saveTasks() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  } catch {
    // Quá trình lưu có thể thất bại (private mode/quá mức) — app vẫn chạy bộ nhớ.
  }
}

function createTask(text) {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (tasks.length >= MAX_TASKS) return null;
  const task = {
    id: createId(),
    text: trimmed,
    done: false,
    createdAt: Date.now(),
  };
  tasks.unshift(task);
  saveTasks();
  return task;
}

function createId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function render() {
  taskList.textContent = "";

  for (const task of tasks) {
    const li = document.createElement("li");
    li.className = "list__item";
    if (task.done) li.classList.add("is-done");

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "list__checkbox";
    checkbox.checked = task.done;
    checkbox.setAttribute("aria-label", `Đánh dấu: ${task.text}`);
    checkbox.addEventListener("change", () => {
      toggleTask(task.id);
    });

    const span = document.createElement("span");
    span.className = "list__text";
    span.textContent = task.text; // textContent: tránh XSS từ nội dung người dùng

    const del = document.createElement("button");
    del.type = "button";
    del.className = "list__delete";
    del.textContent = "Xóa";
    del.setAttribute("aria-label", `Xóa công việc: ${task.text}`);
    del.addEventListener("click", () => {
      removeTask(task.id);
    });

    li.append(checkbox, span, del);
    taskList.appendChild(li);
  }

  emptyState.hidden = tasks.length > 0;

  const remaining = tasks.filter((t) => !t.done).length;
  const completed = tasks.length - remaining;
  subtitleEl.textContent =
    tasks.length === 0
      ? "Chưa có công việc nào."
      : `${remaining} còn lại · ${completed} đã hoàn thành`;
  statsEl.textContent = tasks.length
    ? `Tổng: ${tasks.length} · Còn: ${remaining} · Xong: ${completed}`
    : "";

  clearCompletedBtn.hidden = completed === 0;
}

function toggleTask(id) {
  const task = tasks.find((t) => t.id === id);
  if (!task) return;
  task.done = !task.done;
  saveTasks();
  render();
}

function removeTask(id) {
  const index = tasks.findIndex((t) => t.id === id);
  if (index === -1) return;
  tasks.splice(index, 1);
  saveTasks();
  render();
}

function clearCompleted() {
  tasks = tasks.filter((t) => !t.done);
  saveTasks();
  render();
}

addForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!createTask(taskInput.value)) {
    if (tasks.length >= MAX_TASKS) {
      window.alert(`Bạn đã đạt giới hạn ${MAX_TASKS} công việc.`);
    }
    return;
  }
  taskInput.value = "";
  taskInput.focus();
  render();
});

clearCompletedBtn.addEventListener("click", clearCompleted);

render();
