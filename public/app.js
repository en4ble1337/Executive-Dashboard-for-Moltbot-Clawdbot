/**
 * Dwight Executive Dashboard - Frontend App
 */

// API Base URL
const API = window.location.origin;

// State
let eventSource = null;

// === INITIALIZATION ===

document.addEventListener('DOMContentLoaded', () => {
  updateClock();
  setInterval(updateClock, 1000);
  
  loadAllData();
  connectEventStream();
  
  // Refresh data every 30 seconds as backup
  setInterval(loadAllData, 30000);
});

// === DATA LOADING ===

async function loadAllData() {
  await Promise.all([
    loadStatus(),
    loadTokens(),
    loadAgents(),
    loadTodo(),
    loadProgress(),
    loadDone(),
    loadDeliverables(),
    loadAlerts(),
    loadLog(),
    loadArchive(),
    loadServerStats()
  ]);
}

async function refreshAll() {
  const btn = document.querySelector('.btn-refresh');
  btn.classList.add('spinning');
  await loadAllData();
  setTimeout(() => btn.classList.remove('spinning'), 500);
}

async function loadStatus() {
  try {
    const res = await fetch(`${API}/api/status`);
    const data = await res.json();
    updateStatusUI(data);
  } catch (e) {
    console.error('Failed to load status:', e);
  }
}

async function loadTokens() {
  try {
    const res = await fetch(`${API}/api/tokens`);
    const data = await res.json();
    updateTokensUI(data);
  } catch (e) {
    console.error('Failed to load tokens:', e);
  }
}

async function loadAgents() {
  try {
    const res = await fetch(`${API}/api/agents`);
    const data = await res.json();
    updateAgentsUI(data);
  } catch (e) {
    console.error('Failed to load agents:', e);
  }
}

async function loadTodo() {
  try {
    const res = await fetch(`${API}/api/todo`);
    const data = await res.json();
    updateTodoUI(data);
  } catch (e) {
    console.error('Failed to load todo:', e);
  }
}

async function loadProgress() {
  try {
    const res = await fetch(`${API}/api/progress`);
    const data = await res.json();
    updateProgressUI(data);
  } catch (e) {
    console.error('Failed to load progress:', e);
  }
}

async function loadDone() {
  try {
    const res = await fetch(`${API}/api/done`);
    const data = await res.json();
    updateDoneUI(data);
  } catch (e) {
    console.error('Failed to load done:', e);
  }
}

async function loadDeliverables() {
  try {
    const res = await fetch(`${API}/api/deliverables`);
    const data = await res.json();
    updateDeliverablesUI(data);
  } catch (e) {
    console.error('Failed to load deliverables:', e);
  }
}

async function loadAlerts() {
  try {
    const res = await fetch(`${API}/api/alerts`);
    const data = await res.json();
    updateAlertsUI(data);
  } catch (e) {
    console.error('Failed to load alerts:', e);
  }
}

async function loadLog() {
  try {
    const res = await fetch(`${API}/api/log`);
    const data = await res.json();
    updateLogUI(data);
  } catch (e) {
    console.error('Failed to load log:', e);
  }
}

async function loadArchive() {
  try {
    const res = await fetch(`${API}/api/archive`);
    const data = await res.json();
    updateArchiveUI(data);
  } catch (e) {
    console.error('Failed to load archive:', e);
  }
}

async function loadServerStats() {
  try {
    const res = await fetch(`${API}/api/server-stats`);
    const data = await res.json();
    updateServerStatsUI(data);
  } catch (e) {
    console.error('Failed to load server stats:', e);
  }
}

// === UI UPDATES ===

function updateStatusUI(data) {
  document.getElementById('status-emoji').textContent = data.statusEmoji || '😴';
  
  const label = document.getElementById('status-label');
  label.textContent = data.status || 'Unknown';
  label.className = 'status-label ' + (data.status || 'idle');
  
  document.getElementById('current-task').textContent = data.currentTask || 'No active task';
  document.getElementById('model-name').textContent = data.model || 'unknown';
  document.getElementById('uptime').textContent = data.uptimeFormatted || '0m';
  document.getElementById('last-activity').textContent = formatRelativeTime(data.lastActivity);
}

function updateTokensUI(data) {
  const used = data.used || 0;
  const limit = data.limit || 200000;
  const percentage = (used / limit * 100).toFixed(1);
  
  document.getElementById('token-text').textContent = `${formatNumber(used)} / ${formatNumber(limit)}`;
  document.getElementById('token-fill').style.width = `${Math.min(percentage, 100)}%`;
}

function updateServerStatsUI(data) {
  // Hostname
  document.getElementById('hostname').textContent = data.hostname || '--';
  
  // Mini stats (in combined status card)
  const cpuMini = document.getElementById('cpu-fill-mini');
  const memMini = document.getElementById('mem-fill-mini');
  const diskMini = document.getElementById('disk-fill-mini');
  
  if (cpuMini) {
    cpuMini.style.width = `${data.cpu?.percent || 0}%`;
    document.getElementById('cpu-value-mini').textContent = `${Math.round(data.cpu?.percent || 0)}%`;
  }
  
  if (memMini) {
    memMini.style.width = `${data.memory?.percent || 0}%`;
    document.getElementById('mem-value-mini').textContent = `${Math.round(data.memory?.percent || 0)}%`;
  }
  
  if (diskMini) {
    diskMini.style.width = `${data.disk?.percent || 0}%`;
    document.getElementById('disk-value-mini').textContent = `${Math.round(data.disk?.percent || 0)}%`;
  }
  
  // Color coding for mini stats
  if (cpuMini) {
    cpuMini.classList.toggle('high', data.cpu?.percent > 80);
    cpuMini.classList.toggle('warning', data.cpu?.percent > 60 && data.cpu?.percent <= 80);
  }
  if (memMini) {
    memMini.classList.toggle('high', data.memory?.percent > 80);
    memMini.classList.toggle('warning', data.memory?.percent > 60 && data.memory?.percent <= 80);
  }
  if (diskMini) {
    diskMini.classList.toggle('high', data.disk?.percent > 80);
    diskMini.classList.toggle('warning', data.disk?.percent > 60 && data.disk?.percent <= 80);
  }
}

function updateAgentsUI(data) {
  const container = document.getElementById('agents-list');
  const count = document.getElementById('agents-count');
  
  count.textContent = data.length;
  
  if (data.length === 0) {
    container.innerHTML = '<div class="empty-state">No active sub-agents</div>';
    return;
  }
  
  container.innerHTML = data.map(agent => `
    <div class="agent-item">
      <span class="agent-name">${agent.id}</span>
      <span class="agent-status ${agent.status}">${agent.status}</span>
    </div>
  `).join('');
}

function updateTodoUI(data) {
  const container = document.getElementById('todo-list');
  
  if (!data || data.length === 0) {
    container.innerHTML = '<div class="empty-state">No pending tasks</div>';
    return;
  }
  
  container.innerHTML = data.map(item => `
    <div class="item ${item.priority || 'normal'}">
      <div class="item-text">${escapeHtml(item.text)}</div>
      <div class="item-meta">${formatRelativeTime(item.createdAt)}</div>
      <button class="item-delete" onclick="deleteTodo('${item.id}')" title="Remove">×</button>
    </div>
  `).join('');
}

function updateProgressUI(data) {
  const container = document.getElementById('progress-list');
  
  // Use active agents as "in progress"
  if (!data || data.length === 0) {
    container.innerHTML = '<div class="empty-state">Nothing in progress</div>';
    return;
  }
  
  container.innerHTML = data.filter(a => a.status === 'active').map(agent => {
    // Prefer label or task description over ID
    const name = agent.label || agent.task || `Agent: ${agent.id}`;
    return `
    <div class="item normal">
      <div class="item-text">${name}</div>
      <div class="item-meta">Active • ${formatRelativeTime(agent.lastActive)}</div>
    </div>
  `}).join('') || '<div class="empty-state">Nothing in progress</div>';
}

function updateDoneUI(data) {
  const container = document.getElementById('done-list');
  const count = document.getElementById('done-count');
  
  count.textContent = data.length;
  
  if (!data || data.length === 0) {
    container.innerHTML = '<div class="empty-state">No completed items today</div>';
    return;
  }
  
  container.innerHTML = data.slice(0, 10).map(item => `
    <div class="item normal">
      <div class="item-text">${escapeHtml(item.text)}</div>
      <div class="item-meta">${item.completedAt || 'Today'}</div>
    </div>
  `).join('');
}

function updateDeliverablesUI(data) {
  const container = document.getElementById('deliverables-list');
  const count = document.getElementById('deliverables-count');
  
  if (count) {
    count.textContent = data?.length || 0;
  }
  
  if (!data || data.length === 0) {
    container.innerHTML = '<div class="empty-state">No deliverables yet</div>';
    return;
  }
  
  container.innerHTML = data.slice(0, 15).map(item => {
    const icon = item.type === 'project' ? '📁' : item.type === 'research' ? '📄' : '📦';
    return `
      <div class="deliverable-item" onclick="copyPath('${escapeHtml(item.path)}')">
        <div class="deliverable-info">
          <span class="deliverable-icon">${icon}</span>
          <div>
            <div class="deliverable-name">${escapeHtml(item.name)}</div>
            <div class="deliverable-path">${escapeHtml(item.path)}</div>
          </div>
        </div>
        <div class="deliverable-meta">
          ${item.size ? `<div class="deliverable-size">${item.size}</div>` : ''}
          <div class="deliverable-date">${formatDate(item.modified)}</div>
        </div>
      </div>
    `;
  }).join('');
}

function updateAlertsUI(data) {
  const container = document.getElementById('alerts-list');
  const count = document.getElementById('alerts-count');
  
  if (count) {
    count.textContent = data?.length || 0;
    count.classList.toggle('error', data?.some(a => a.type === 'error'));
    count.classList.toggle('warning', data?.some(a => a.type === 'warning') && !data?.some(a => a.type === 'error'));
  }
  
  if (!data || data.length === 0) {
    container.innerHTML = '<div class="empty-state">✅ All systems normal</div>';
    return;
  }
  
  container.innerHTML = data.map(alert => `
    <div class="alert-item alert-${alert.type}">
      <span class="alert-icon">${alert.icon}</span>
      <div class="alert-content">
        <div class="alert-title">${escapeHtml(alert.title)}</div>
        <div class="alert-message">${escapeHtml(alert.message)}</div>
      </div>
    </div>
  `).join('');
}

function updateLogUI(data) {
  const container = document.getElementById('log-list');
  
  if (!data || data.length === 0) {
    container.innerHTML = '<div class="empty-state">No recent actions</div>';
    return;
  }
  
  container.innerHTML = data.slice(0, 20).map(item => {
    const isError = item.type.includes('error');
    return `
      <div class="log-item">
        <span class="log-time">${formatTime(item.timestamp)}</span>
        <span class="log-type ${isError ? 'error' : ''}">${item.type}</span>
        <span class="log-message">${escapeHtml(item.message)}</span>
      </div>
    `;
  }).join('');
}

function updateArchiveUI(data) {
  const container = document.getElementById('archive-list');
  
  if (!data || data.length === 0) {
    container.innerHTML = '<div class="empty-state">No archived items</div>';
    return;
  }
  
  container.innerHTML = data.map(item => `
    <div class="item normal">
      <div class="item-text">${item.date}</div>
      <div class="item-meta">${item.file}</div>
    </div>
  `).join('');
}

// === ACTIONS ===

async function sendMessage() {
  const input = document.getElementById('chat-input');
  const status = document.getElementById('chat-status');
  const message = input.value.trim();
  
  if (!message) return;
  
  try {
    const res = await fetch(`${API}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message })
    });
    
    const data = await res.json();
    
    if (data.success) {
      status.textContent = '✓ Message sent to Dwight';
      input.value = '';
      setTimeout(() => { status.textContent = ''; }, 3000);
    } else {
      status.textContent = '✗ Failed to send';
      status.style.color = '#f4212e';
    }
  } catch (e) {
    status.textContent = '✗ Connection error';
    status.style.color = '#f4212e';
  }
}

async function sendMessageFromStatus() {
  const input = document.getElementById('chat-input-main');
  const status = document.getElementById('chat-status-main');
  const message = input.value.trim();
  
  if (!message) return;
  
  try {
    const res = await fetch(`${API}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message })
    });
    
    const data = await res.json();
    
    if (data.success) {
      status.textContent = '✓ Sent';
      status.style.color = 'var(--accent-green)';
      input.value = '';
      setTimeout(() => { status.textContent = ''; }, 3000);
    } else {
      status.textContent = '✗ Failed';
      status.style.color = 'var(--accent-red)';
    }
  } catch (e) {
    status.textContent = '✗ Error';
    status.style.color = 'var(--accent-red)';
  }
}

function openAddTodo() {
  document.getElementById('add-todo-modal').classList.add('open');
  document.getElementById('new-todo-text').focus();
}

function closeModal() {
  document.getElementById('add-todo-modal').classList.remove('open');
}

async function addTodo() {
  const text = document.getElementById('new-todo-text').value.trim();
  const priority = document.getElementById('new-todo-priority').value;
  
  if (!text) return;
  
  try {
    await fetch(`${API}/api/todo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, priority })
    });
    
    closeModal();
    document.getElementById('new-todo-text').value = '';
    loadTodo();
    loadLog();
  } catch (e) {
    console.error('Failed to add todo:', e);
  }
}

async function deleteTodo(id) {
  try {
    await fetch(`${API}/api/todo/${id}`, {
      method: 'DELETE'
    });
    loadTodo();
    loadLog();
  } catch (e) {
    console.error('Failed to delete todo:', e);
  }
}

async function quickAction(action) {
  const btn = event.target.closest('.action-btn');
  const originalText = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<span class="action-icon">⏳</span> Working...';
  
  try {
    const res = await fetch(`${API}/api/action/${action}`, {
      method: 'POST'
    });
    const data = await res.json();
    
    if (data.success) {
      btn.innerHTML = '<span class="action-icon">✓</span> Done';
      setTimeout(() => {
        btn.innerHTML = originalText;
        btn.disabled = false;
      }, 2000);
      
      // Reload status after action
      loadStatus();
      loadLog();
    } else {
      btn.innerHTML = '<span class="action-icon">✗</span> Failed';
      setTimeout(() => {
        btn.innerHTML = originalText;
        btn.disabled = false;
      }, 2000);
    }
  } catch (e) {
    console.error('Quick action failed:', e);
    btn.innerHTML = '<span class="action-icon">✗</span> Error';
    setTimeout(() => {
      btn.innerHTML = originalText;
      btn.disabled = false;
    }, 2000);
  }
}

function toggleArchive() {
  const list = document.getElementById('archive-list');
  const toggle = document.getElementById('archive-toggle');
  
  if (list.style.display === 'none') {
    list.style.display = 'block';
    toggle.textContent = 'Hide';
  } else {
    list.style.display = 'none';
    toggle.textContent = 'Show';
  }
}

function viewDeliverable(path) {
  // For now, just log it
  console.log('View deliverable:', path);
  // Could open in new tab or show modal with contents
}

// === EVENT STREAM ===

function connectEventStream() {
  if (eventSource) {
    eventSource.close();
  }
  
  eventSource = new EventSource(`${API}/api/events`);
  
  eventSource.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      
      if (data.status) updateStatusUI(data.status);
      if (data.tokens) updateTokensUI(data.tokens);
      if (data.progress) updateProgressUI(data.progress);
      if (data.serverStats) updateServerStatsUI(data.serverStats);
    } catch (e) {
      console.error('Event parse error:', e);
    }
  };
  
  eventSource.onerror = () => {
    document.getElementById('connection-status').innerHTML = `
      <span class="dot" style="background:#f4212e"></span>
      <span style="color:#f4212e">Disconnected</span>
    `;
    
    // Reconnect after 5 seconds
    setTimeout(connectEventStream, 5000);
  };
  
  eventSource.onopen = () => {
    document.getElementById('connection-status').innerHTML = `
      <span class="dot"></span>
      <span>Live</span>
    `;
  };
}

// === HELPERS ===

function updateClock() {
  const now = new Date();
  document.getElementById('current-time').textContent = now.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

function formatRelativeTime(timestamp) {
  if (!timestamp) return 'Unknown';
  
  const now = new Date();
  const then = new Date(timestamp);
  const diffMs = now - then;
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);
  
  if (diffSec < 60) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHour < 24) return `${diffHour}h ago`;
  return `${diffDay}d ago`;
}

function formatTime(timestamp) {
  if (!timestamp) return '';
  return new Date(timestamp).toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit'
  });
}

function formatDate(timestamp) {
  if (!timestamp) return '';
  return new Date(timestamp).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric'
  });
}

function formatNumber(num) {
  if (num >= 1000000) {
    const millions = num / 1000000;
    // Show whole millions without decimal (1M instead of 1.0M)
    return (millions % 1 === 0) ? millions + 'M' : millions.toFixed(1) + 'M';
  }
  if (num >= 1000) return (num / 1000).toFixed(0) + 'K';
  return num.toString();
}

function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Handle Enter key in chat
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.ctrlKey) {
    const active = document.activeElement;
    if (active && active.id === 'chat-input') {
      sendMessage();
    }
  }
  
  if (e.key === 'Escape') {
    closeModal();
  }
});
