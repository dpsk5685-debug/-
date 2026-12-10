const SUPABASE_URL = 'https://awssnraeyldezhtqzzcb.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable__nFQ5SKYa962OYmVUQZvxQ_f3UvWWfY';

// 외부 SDK 없이도 file://로 연 앱에서 동작하도록 Supabase REST API를 사용합니다.
class SupabaseRestQuery {
  constructor(table) {
    this.table = table;
    this.method = 'GET';
    this.body = undefined;
    this.params = new URLSearchParams();
    this.filters = [];
    this.prefer = [];
  }

  select(columns = '*') {
    this.method = 'GET';
    this.params.set('select', columns);
    return this;
  }

  order(column, options = {}) {
    this.params.set('order', `${column}.${options.ascending === false ? 'desc' : 'asc'}`);
    return this;
  }

  insert(data) {
    this.method = 'POST';
    this.body = Array.isArray(data) ? data : [data];
    this.prefer.push('return=minimal');
    return this.execute();
  }

  upsert(data) {
    this.method = 'POST';
    this.body = Array.isArray(data) ? data : [data];
    this.prefer.push('resolution=merge-duplicates', 'return=minimal');
    return this.execute();
  }

  update(data) {
    this.method = 'PATCH';
    this.body = data;
    this.prefer.push('return=minimal');
    return this;
  }

  delete() {
    this.method = 'DELETE';
    this.prefer.push('return=minimal');
    return this;
  }

  eq(column, value) {
    this.filters.push([column, value]);
    return this.execute();
  }

  then(resolve, reject) {
    return this.execute().then(resolve, reject);
  }

  async execute() {
    if (this._executed) return this._result;
    this._executed = true;
    this.filters.forEach(([column, value]) => this.params.set(column, `eq.${value}`));
    const query = this.params.toString();
    const response = await fetch(`${SUPABASE_URL}/rest/v1/${this.table}${query ? `?${query}` : ''}`, {
      method: this.method,
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
        'Content-Type': 'application/json',
        ...(this.prefer.length ? { Prefer: this.prefer.join(',') } : {})
      },
      body: this.body === undefined ? undefined : JSON.stringify(this.body)
    });
    const raw = await response.text();
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
    if (!response.ok) {
      const error = new Error(data?.message || data?.error || `Supabase 요청 실패 (${response.status})`);
      error.details = data?.details || data?.hint || '';
      this._result = { data: null, error };
      return this._result;
    }
    this._result = { data, error: null };
    return this._result;
  }
}

const supabase = {
  from(table) {
    return new SupabaseRestQuery(table);
  }
};

let projects = [];
let editingProjectId = null;
let selectedProjectId = null;
let editingTaskId = null;
let calendarMonthDate = new Date();
let selectedCalendarDate = null;

const form = document.querySelector('#projectForm');
const nameInput = document.querySelector('#projectName');
const descriptionInput = document.querySelector('#projectDescription');
const projectList = document.querySelector('#projectList');
const projectCount = document.querySelector('#projectCount');
const formTitle = document.querySelector('#formTitle');
const submitButton = document.querySelector('#submitButton');
const cancelEditButton = document.querySelector('#cancelEditButton');
const projectTemplate = document.querySelector('#projectTemplate');
const taskTemplate = document.querySelector('#taskTemplate');
const taskSection = document.querySelector('#taskSection');
const taskForm = document.querySelector('#taskForm');
const taskNameInput = document.querySelector('#taskName');
const taskAssigneeInput = document.querySelector('#taskAssignee');
const taskDueDateInput = document.querySelector('#taskDueDate');
const taskStatusInput = document.querySelector('#taskStatus');
const taskList = document.querySelector('#taskList');
const selectedProjectName = document.querySelector('#selectedProjectName');
const taskSubmitButton = document.querySelector('#taskSubmitButton');
const cancelTaskEditButton = document.querySelector('#cancelTaskEditButton');
const calendarMonth = document.querySelector('#calendarMonth');
const calendar = document.querySelector('#calendar');
const calendarSelectedDate = document.querySelector('#calendarSelectedDate');
const calendarTaskList = document.querySelector('#calendarTaskList');
const previousMonthButton = document.querySelector('#previousMonthButton');
const nextMonthButton = document.querySelector('#nextMonthButton');

function showError(error) {
  console.error(error);
  const detail = error.details ? `\n${error.details}` : '';
  window.alert(`저장하는 중 문제가 발생했습니다.\n${error.message || '잠시 후 다시 시도해 주세요.'}${detail}`);
}

async function loadData() {
  const [{ data: projectRows, error: projectError }, { data: taskRows, error: taskError }] = await Promise.all([
    supabase.from('projects').select('*').order('created_at', { ascending: false }),
    supabase.from('tasks').select('*').order('due_date', { ascending: true })
  ]);
  if (projectError) throw projectError;
  if (taskError) throw taskError;

  // Supabase로 연결하기 전 브라우저에 저장했던 데이터를 한 번만 이전합니다.
  if ((projectRows || []).length === 0 && await migrateLocalStorageData()) {
    return loadData();
  }

  const tasksByProject = (taskRows || []).reduce((result, task) => {
    (result[task.project_id] ||= []).push(task);
    return result;
  }, {});
  projects = (projectRows || []).map((project) => ({
    ...project,
    tasks: tasksByProject[project.id] || []
  }));

  renderProjects();
  if (selectedProjectId && projects.some((project) => project.id === selectedProjectId)) {
    renderTasks();
  } else if (selectedProjectId) {
    selectedProjectId = null;
    taskSection.classList.add('hidden');
  }
}

async function migrateLocalStorageData() {
  try {
    const saved = JSON.parse(localStorage.getItem('simple-project-manager-projects'));
    if (!Array.isArray(saved) || saved.length === 0) return false;

    const projectPayload = saved.map((project) => ({
      id: project.id,
      name: project.name,
      description: project.description || null,
      created_at: project.created_at || project.createdAt || new Date().toISOString()
    }));
    const { error: projectError } = await supabase.from('projects').upsert(projectPayload, { onConflict: 'id' });
    if (projectError) throw projectError;

    const taskPayload = saved.flatMap((project) => (project.tasks || []).map((task) => ({
      id: task.id,
      project_id: task.project_id || task.projectId || project.id,
      name: task.name,
      assignee: task.assignee,
      due_date: task.due_date || task.dueDate,
      status: task.status || 'todo'
    })));
    if (taskPayload.length > 0) {
      const { error: taskError } = await supabase.from('tasks').upsert(taskPayload, { onConflict: 'id' });
      if (taskError) throw taskError;
    }
    return true;
  } catch (error) {
    console.warn('기존 브라우저 데이터 이전을 건너뛰었습니다.', error);
    return false;
  }
}

function renderProjects() {
  projectList.replaceChildren();
  projectCount.textContent = projects.length;

  if (projects.length === 0) {
    const emptyState = document.createElement('div');
    emptyState.className = 'empty-state';
    emptyState.innerHTML = '아직 등록된 프로젝트가 없습니다.<span>왼쪽에서 첫 프로젝트를 등록해 보세요.</span>';
    projectList.append(emptyState);
    return;
  }

  projects.forEach((project) => {
    const projectElement = projectTemplate.content.cloneNode(true);
    projectElement.querySelector('.project-name').textContent = project.name;
    projectElement.querySelector('.project-description').textContent = project.description || '설명이 없습니다.';
    projectElement.querySelector('.project-date').textContent = `${formatDate(project.created_at)} 등록`;
    projectElement.querySelector('.task-button').addEventListener('click', () => selectProject(project.id));
    projectElement.querySelector('.edit-button').addEventListener('click', () => startEditing(project.id));
    projectElement.querySelector('.delete-button').addEventListener('click', () => deleteProject(project.id));
    projectList.append(projectElement);
  });
}

function selectProject(projectId) {
  selectedProjectId = projectId;
  calendarMonthDate = new Date();
  selectedCalendarDate = null;
  resetTaskForm();
  taskSection.classList.remove('hidden');
  renderTasks();
  taskSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderTasks() {
  const project = projects.find((item) => item.id === selectedProjectId);
  if (!project) {
    taskSection.classList.add('hidden');
    return;
  }

  selectedProjectName.textContent = project.name;
  taskList.replaceChildren();
  const statuses = [
    { id: 'todo', label: '할 일' },
    { id: 'in-progress', label: '진행 중' },
    { id: 'done', label: '완료' }
  ];

  statuses.forEach((status) => {
    const column = document.createElement('section');
    column.className = 'task-column';
    column.dataset.status = status.id;
    column.innerHTML = `<div class="task-column-header"><h3 class="task-column-title">${status.label}</h3><span class="task-column-count">0</span></div><div class="task-column-list"></div>`;
    const columnList = column.querySelector('.task-column-list');
    column.addEventListener('dragover', (event) => {
      event.preventDefault();
      column.classList.add('drag-over');
    });
    column.addEventListener('dragleave', () => column.classList.remove('drag-over'));
    column.addEventListener('drop', (event) => {
      event.preventDefault();
      column.classList.remove('drag-over');
      updateTaskStatus(event.dataTransfer.getData('text/plain'), status.id);
    });

    const columnTasks = project.tasks.filter((task) => (task.status || 'todo') === status.id);
    column.querySelector('.task-column-count').textContent = columnTasks.length;
    columnTasks.forEach((task) => {
      const taskElement = taskTemplate.content.cloneNode(true);
      const taskItem = taskElement.querySelector('.task-item');
      taskItem.draggable = true;
      taskItem.querySelector('.task-name').textContent = task.name;
      taskItem.querySelector('.task-assignee').textContent = task.assignee;
      taskItem.querySelector('.task-due-date').textContent = formatTaskDate(task.due_date);
      const statusElement = taskItem.querySelector('.task-status');
      statusElement.className = `task-status ${task.status || 'todo'}`;
      statusElement.textContent = getStatusLabel(task.status || 'todo');
      taskItem.querySelector('.advance-task-button').textContent = status.id === 'done' ? '처음으로' : '다음 단계';
      taskItem.querySelector('.advance-task-button').addEventListener('click', () => advanceTask(task.id));
      taskItem.querySelector('.task-edit-button').addEventListener('click', () => startTaskEditing(task.id));
      taskItem.querySelector('.task-delete-button').addEventListener('click', () => deleteTask(task.id));
      taskItem.addEventListener('dragstart', (event) => {
        event.dataTransfer.setData('text/plain', task.id);
        event.dataTransfer.effectAllowed = 'move';
      });
      columnList.append(taskElement);
    });
    taskList.append(column);
  });
  renderCalendar();
}

function formatDate(dateString) {
  return new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(dateString));
}

function formatTaskDate(dateString) {
  if (!dateString) return '날짜 없음';
  return new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(`${dateString}T00:00:00`));
}

function getStatusLabel(status) {
  return { todo: '할 일', 'in-progress': '진행 중', done: '완료' }[status] || '할 일';
}

function dateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function renderCalendar() {
  const project = projects.find((item) => item.id === selectedProjectId);
  if (!project) return;
  calendar.replaceChildren();
  calendarMonth.textContent = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long' }).format(calendarMonthDate);
  ['일', '월', '화', '수', '목', '금', '토'].forEach((day) => {
    const weekday = document.createElement('div');
    weekday.className = 'calendar-weekday';
    weekday.textContent = day;
    calendar.append(weekday);
  });

  const year = calendarMonthDate.getFullYear();
  const month = calendarMonthDate.getMonth();
  const firstDay = new Date(year, month, 1);
  const firstCellDate = new Date(year, month, 1 - firstDay.getDay());
  const tasksByDate = project.tasks.reduce((result, task) => {
    if (task.due_date) (result[task.due_date] ||= []).push(task);
    return result;
  }, {});

  for (let index = 0; index < 42; index += 1) {
    const cellDate = new Date(firstCellDate);
    cellDate.setDate(firstCellDate.getDate() + index);
    const key = dateKey(cellDate);
    const dayButton = document.createElement('button');
    dayButton.type = 'button';
    dayButton.className = 'calendar-day';
    if (cellDate.getMonth() !== month) dayButton.classList.add('other-month');
    if (key === dateKey(new Date())) dayButton.classList.add('today');
    if (key === selectedCalendarDate) dayButton.classList.add('selected');
    dayButton.innerHTML = `<span class="calendar-date-number">${cellDate.getDate()}</span>`;
    if (tasksByDate[key]?.length) {
      const count = document.createElement('span');
      count.className = 'calendar-task-count';
      count.textContent = `${tasksByDate[key].length}개`;
      dayButton.append(count);
    }
    dayButton.addEventListener('click', () => {
      selectedCalendarDate = key;
      renderCalendar();
    });
    calendar.append(dayButton);
  }

  calendarTaskList.replaceChildren();
  if (!selectedCalendarDate) {
    calendarSelectedDate.textContent = '날짜를 선택해 주세요';
    return;
  }
  const selectedDateTasks = tasksByDate[selectedCalendarDate] || [];
  calendarSelectedDate.textContent = `${formatTaskDate(selectedCalendarDate)}의 할 일`;
  if (selectedDateTasks.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'calendar-no-task';
    empty.textContent = '이 날짜에 마감인 할 일이 없습니다.';
    calendarTaskList.append(empty);
    return;
  }
  selectedDateTasks.forEach((task) => {
    const item = document.createElement('article');
    item.className = 'calendar-task';
    item.innerHTML = `<div><h4 class="calendar-task-name"></h4><span class="calendar-task-assignee"></span></div><span class="calendar-task-status"></span>`;
    item.querySelector('.calendar-task-name').textContent = task.name;
    item.querySelector('.calendar-task-assignee').textContent = `담당자: ${task.assignee}`;
    const status = item.querySelector('.calendar-task-status');
    status.className = `calendar-task-status ${task.status || 'todo'}`;
    status.textContent = getStatusLabel(task.status || 'todo');
    calendarTaskList.append(item);
  });
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = nameInput.value.trim();
  const description = descriptionInput.value.trim();
  if (!name) return;

  const query = editingProjectId
    ? supabase.from('projects').update({ name, description }).eq('id', editingProjectId)
    : supabase.from('projects').insert({ name, description });
  const { error } = await query;
  if (error) return showError(error);
  resetForm();
  await loadData();
});

function startEditing(projectId) {
  const project = projects.find((item) => item.id === projectId);
  if (!project) return;
  editingProjectId = projectId;
  nameInput.value = project.name;
  descriptionInput.value = project.description || '';
  formTitle.textContent = '프로젝트 수정';
  submitButton.textContent = '수정 내용 저장';
  cancelEditButton.classList.remove('hidden');
  nameInput.focus();
}

async function deleteProject(projectId) {
  const project = projects.find((item) => item.id === projectId);
  if (!project || !window.confirm(`'${project.name}' 프로젝트를 삭제할까요?`)) return;
  const { error } = await supabase.from('projects').delete().eq('id', projectId);
  if (error) return showError(error);
  if (editingProjectId === projectId) resetForm();
  if (selectedProjectId === projectId) {
    selectedProjectId = null;
    taskSection.classList.add('hidden');
  }
  await loadData();
}

function resetForm() {
  editingProjectId = null;
  form.reset();
  formTitle.textContent = '새 프로젝트 등록';
  submitButton.textContent = '프로젝트 등록';
  cancelEditButton.classList.add('hidden');
}

taskForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!selectedProjectId) return;
  const task = {
    project_id: selectedProjectId,
    name: taskNameInput.value.trim(),
    assignee: taskAssigneeInput.value.trim(),
    due_date: taskDueDateInput.value,
    status: taskStatusInput.value
  };
  if (!task.name || !task.assignee || !task.due_date) return;

  const query = editingTaskId
    ? supabase.from('tasks').update({ name: task.name, assignee: task.assignee, due_date: task.due_date, status: task.status }).eq('id', editingTaskId)
    : supabase.from('tasks').insert(task);
  const { error } = await query;
  if (error) return showError(error);
  resetTaskForm();
  await loadData();
});

async function updateTaskStatus(taskId, status) {
  const { error } = await supabase.from('tasks').update({ status }).eq('id', taskId);
  if (error) return showError(error);
  await loadData();
}

function advanceTask(taskId) {
  const project = projects.find((item) => item.id === selectedProjectId);
  const task = project?.tasks.find((item) => item.id === taskId);
  if (!task) return;
  const nextStatus = { todo: 'in-progress', 'in-progress': 'done', done: 'todo' }[task.status || 'todo'];
  updateTaskStatus(taskId, nextStatus);
}

function startTaskEditing(taskId) {
  const project = projects.find((item) => item.id === selectedProjectId);
  const task = project?.tasks.find((item) => item.id === taskId);
  if (!task) return;
  editingTaskId = taskId;
  taskNameInput.value = task.name;
  taskAssigneeInput.value = task.assignee;
  taskDueDateInput.value = task.due_date;
  taskStatusInput.value = task.status || 'todo';
  taskSubmitButton.textContent = '수정 내용 저장';
  cancelTaskEditButton.classList.remove('hidden');
  taskNameInput.focus();
}

async function deleteTask(taskId) {
  const project = projects.find((item) => item.id === selectedProjectId);
  const task = project?.tasks.find((item) => item.id === taskId);
  if (!task || !window.confirm(`'${task.name}' 할 일을 삭제할까요?`)) return;
  const { error } = await supabase.from('tasks').delete().eq('id', taskId);
  if (error) return showError(error);
  if (editingTaskId === taskId) resetTaskForm();
  await loadData();
}

function resetTaskForm() {
  editingTaskId = null;
  taskForm.reset();
  taskStatusInput.value = 'todo';
  taskSubmitButton.textContent = '할 일 등록';
  cancelTaskEditButton.classList.add('hidden');
}

cancelEditButton.addEventListener('click', resetForm);
cancelTaskEditButton.addEventListener('click', resetTaskForm);
previousMonthButton.addEventListener('click', () => {
  calendarMonthDate.setMonth(calendarMonthDate.getMonth() - 1);
  renderCalendar();
});
nextMonthButton.addEventListener('click', () => {
  calendarMonthDate.setMonth(calendarMonthDate.getMonth() + 1);
  renderCalendar();
});

loadData().catch(showError);
