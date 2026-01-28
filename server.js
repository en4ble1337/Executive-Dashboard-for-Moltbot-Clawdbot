/**
 * Dwight Executive Dashboard - Server
 * Real-time monitoring dashboard for AI agent status
 */

const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const { execSync, exec } = require('child_process');
const os = require('os');

const app = express();
const PORT = 3100;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// === DATA SOURCES ===

const WORKSPACE = '/root/clawd';
const MEMORY_DIR = path.join(WORKSPACE, 'memory');
const PROJECTS_DIR = path.join(WORKSPACE, 'projects');
const CLAWDBOT_SESSIONS = '/root/.clawdbot/agents/main/sessions';

// State tracking
let agentState = {
  status: 'idle', // idle, working, thinking
  statusEmoji: '😴',
  lastActivity: new Date().toISOString(),
  currentTask: null,
  model: 'claude-sonnet-4-5',
  uptime: Date.now()
};

let todoItems = [];
let inProgressItems = [];
let doneItems = [];
let archivedItems = [];
let alerts = [];
let actionLog = [];
let deliverables = [];

// Cached clawdbot status data
let cachedClawdbotStatus = null;
let lastStatusFetch = 0;
const STATUS_CACHE_TTL = 10000; // 10 seconds

// Auto-detect agent status based on session activity
function updateAgentStatusFromSessions() {
  try {
    // Use cached clawdbot status directly (not getActiveAgents which filters out main)
    const status = cachedClawdbotStatus || {};
    const recentSessions = status.sessions?.recent || [];
    const now = Date.now();
    
    // Find the main session
    const mainSession = recentSessions.find(s => s.key === 'agent:main:main');
    
    // Check for any active sub-agents (not main)
    const activeSubagent = recentSessions.find(s => {
      if (s.key === 'agent:main:main') return false;
      const ageMs = s.age || 0;
      return ageMs < 120000; // 2 minutes
    });
    
    if (activeSubagent) {
      // Working on a sub-agent task
      agentState.status = 'working';
      agentState.statusEmoji = '⚡';
      agentState.currentTask = 'Running sub-agent';
      agentState.lastActivity = new Date().toISOString();
    } else if (mainSession) {
      const ageMinutes = (mainSession.age || 0) / 60000;
      
      if (ageMinutes < 2) {
        // Actively working in main session
        agentState.status = 'working';
        agentState.statusEmoji = '🔧';
        agentState.currentTask = 'Processing...';
        agentState.lastActivity = new Date().toISOString();
      } else if (ageMinutes < 5) {
        // Recently active
        agentState.status = 'idle';
        agentState.statusEmoji = '👀';
        agentState.currentTask = 'Standing by';
      } else {
        // Idle
        agentState.status = 'idle';
        agentState.statusEmoji = '😴';
        agentState.currentTask = null;
      }
    } else {
      // No sessions detected
      agentState.status = 'idle';
      agentState.statusEmoji = '😴';
      agentState.currentTask = null;
    }
  } catch (e) {
    // Keep existing state on error
  }
}

// Fetch clawdbot status asynchronously and cache it
function refreshClawdbotStatus() {
  const now = Date.now();
  if (cachedClawdbotStatus && (now - lastStatusFetch) < STATUS_CACHE_TTL) {
    return; // Use cached version
  }
  
  exec('timeout 5 clawdbot status --json 2>/dev/null', { encoding: 'utf-8', timeout: 8000 }, (err, stdout) => {
    if (!err && stdout) {
      try {
        cachedClawdbotStatus = JSON.parse(stdout);
        lastStatusFetch = Date.now();
        
        // Sync model name from status
        if (cachedClawdbotStatus.model) {
          agentState.model = cachedClawdbotStatus.model;
        }
      } catch (e) {
        // Keep old cache on parse error
      }
    }
  });
}

// Start background refresh
setInterval(refreshClawdbotStatus, 15000);
refreshClawdbotStatus(); // Initial fetch

// === API ENDPOINTS ===

// Main status endpoint
app.get('/api/status', (req, res) => {
  const uptimeMs = Date.now() - agentState.uptime;
  const uptimeStr = formatUptime(uptimeMs);
  
  // Auto-detect status based on recent session activity
  updateAgentStatusFromSessions();
  
  res.json({
    ...agentState,
    uptimeFormatted: uptimeStr,
    timestamp: new Date().toISOString()
  });
});

// Token usage (read from session if available)
app.get('/api/tokens', (req, res) => {
  try {
    // Read latest session stats
    const stats = getSessionStats();
    res.json(stats);
  } catch (e) {
    res.json({
      used: 0,
      limit: 200000,
      percentage: 0
    });
  }
});

// Server statistics (CPU, Memory, Disk, Network)
app.get('/api/server-stats', (req, res) => {
  try {
    const stats = getServerStats();
    res.json(stats);
  } catch (e) {
    res.status(500).json({ error: 'Failed to get server stats' });
  }
});

// To-Do items
app.get('/api/todo', (req, res) => {
  loadTodos(); // Always reload from file
  res.json(todoItems);
});

app.post('/api/todo', (req, res) => {
  const { text, priority } = req.body;
  const item = {
    id: Date.now().toString(),
    text,
    priority: priority || 'normal',
    createdAt: new Date().toISOString(),
    status: 'todo'
  };
  todoItems.push(item);
  saveTodoToMemory();
  logAction('todo_added', `Added: ${text}`);
  res.json(item);
});

app.delete('/api/todo/:id', (req, res) => {
  const { id } = req.params;
  todoItems = todoItems.filter(item => item.id !== id);
  saveTodoToMemory();
  logAction('todo_removed', `Removed todo: ${id}`);
  res.json({ success: true });
});

app.patch('/api/todo/:id', (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  const item = todoItems.find(i => i.id === id);
  if (item) {
    item.status = status;
    if (status === 'done') {
      item.completedAt = new Date().toISOString();
      doneItems.push(item);
      todoItems = todoItems.filter(i => i.id !== id);
    }
    saveTodoToMemory();
    logAction('todo_updated', `Updated: ${item.text} -> ${status}`);
  }
  res.json({ success: true });
});

// In Progress items
app.get('/api/progress', (req, res) => {
  const items = getActiveAgents();
  res.json(items);
});

// Done items
app.get('/api/done', (req, res) => {
  const items = readDoneFromMemory();
  res.json(items);
});

// Archive (items older than 30 days)
app.get('/api/archive', (req, res) => {
  // Return archived items from in-memory array
  res.json(archivedItems);
});

// Deliverables
app.get('/api/deliverables', (req, res) => {
  const items = scanDeliverables();
  res.json(items);
});

// Alerts & Notifications
app.get('/api/alerts', (req, res) => {
  // Check for system alerts
  checkSystemAlerts();
  res.json(alerts);
});

// Action Log
app.get('/api/log', (req, res) => {
  res.json(actionLog.slice(-50).reverse());
});

// Chat/Messages endpoint
app.post('/api/chat', (req, res) => {
  const { message } = req.body;
  if (!message) {
    return res.status(400).json({ error: 'Message required' });
  }
  
  // Log the message
  logAction('chat_received', message);
  
  // Write to a notes file for the agent to read
  const notesFile = path.join(MEMORY_DIR, 'dashboard-notes.md');
  const timestamp = new Date().toISOString();
  const entry = `\n## ${timestamp}\n${message}\n`;
  
  try {
    fs.appendFileSync(notesFile, entry);
    
    // Also add as a todo item
    const todoItem = {
      id: Date.now().toString(),
      text: message,
      priority: 'normal',
      createdAt: timestamp,
      status: 'todo'
    };
    todoItems.push(todoItem);
    saveTodoToMemory();
    
    res.json({ 
      success: true, 
      message: 'Task added to To-Do list. Dwight will process it on next heartbeat.' 
    });
  } catch (e) {
    res.status(500).json({ error: 'Failed to save note' });
  }
});

// Active sub-agents
app.get('/api/agents', (req, res) => {
  const agents = getActiveAgents();
  res.json(agents);
});

// Server-Sent Events for real-time updates
app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  
  const sendUpdate = () => {
    const data = {
      status: agentState,
      tokens: getSessionStats(),
      progress: getActiveAgents(),
      log: actionLog.slice(-5),
      serverStats: getServerStats()
    };
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };
  
  // Send initial data
  sendUpdate();
  
  // Send updates every 5 seconds
  const interval = setInterval(sendUpdate, 5000);
  
  req.on('close', () => {
    clearInterval(interval);
  });
});

// Update agent status (called internally or via webhook)
app.post('/api/status', (req, res) => {
  const { status, statusEmoji, currentTask, model } = req.body;
  if (status) agentState.status = status;
  if (statusEmoji) agentState.statusEmoji = statusEmoji;
  if (currentTask !== undefined) agentState.currentTask = currentTask;
  if (model) agentState.model = model;
  agentState.lastActivity = new Date().toISOString();
  
  logAction('status_update', `Status: ${status || agentState.status}`);
  res.json(agentState);
});

// Set status to "working" with emoji and task description
app.post('/api/status/working', (req, res) => {
  const { emoji, task } = req.body;
  agentState.status = 'working';
  agentState.statusEmoji = emoji || '🔧';
  agentState.currentTask = task || 'Working...';
  agentState.lastActivity = new Date().toISOString();
  
  logAction('status_working', `Working: ${task || 'No task specified'}`);
  res.json(agentState);
});

// Set status back to "idle"
app.post('/api/status/idle', (req, res) => {
  agentState.status = 'idle';
  agentState.statusEmoji = '😴';
  agentState.currentTask = null;
  agentState.lastActivity = new Date().toISOString();
  
  logAction('status_idle', 'Status set to idle');
  res.json(agentState);
});

// Quick Actions
app.post('/api/action/:action', (req, res) => {
  const { action } = req.params;
  
  try {
    switch (action) {
      case 'pause':
        // Toggle heartbeat pause by touching a flag file
        const pauseFile = path.join(MEMORY_DIR, '.heartbeat-paused');
        if (fs.existsSync(pauseFile)) {
          fs.unlinkSync(pauseFile);
          logAction('action_resume', 'Heartbeats resumed');
          res.json({ success: true, message: 'Heartbeats resumed', paused: false });
        } else {
          fs.writeFileSync(pauseFile, new Date().toISOString());
          logAction('action_pause', 'Heartbeats paused');
          res.json({ success: true, message: 'Heartbeats paused', paused: true });
        }
        break;
        
      case 'clear':
        // Clear the current session context by running clawdbot command
        try {
          execSync('clawdbot session clear 2>/dev/null || true', { encoding: 'utf-8' });
          logAction('action_clear', 'Session context cleared');
          res.json({ success: true, message: 'Session cleared' });
        } catch (e) {
          logAction('action_clear_error', 'Failed to clear session');
          res.json({ success: false, message: 'Failed to clear session' });
        }
        break;
        
      case 'restart':
        // Restart the clawdbot gateway
        logAction('action_restart', 'Restarting Clawdbot gateway...');
        res.json({ success: true, message: 'Restart initiated' });
        // Delay the restart so response can be sent
        setTimeout(() => {
          try {
            exec('clawdbot gateway restart', (error) => {
              if (error) {
                console.error('Restart failed:', error);
              }
            });
          } catch (e) {
            console.error('Restart error:', e);
          }
        }, 500);
        break;
        
      default:
        res.status(400).json({ success: false, message: 'Unknown action' });
    }
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// === HELPER FUNCTIONS ===

function formatUptime(ms) {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  
  if (days > 0) return `${days}d ${hours % 24}h`;
  if (hours > 0) return `${hours}h ${minutes % 60}m`;
  if (minutes > 0) return `${minutes}m`;
  return `${seconds}s`;
}

function getSessionStats() {
  try {
    // Use cached status data
    const status = cachedClawdbotStatus || {};
    
    // Find the main session (agent:main:main)
    const mainSession = status.sessions?.recent?.find(s => s.key === 'agent:main:main');
    
    if (mainSession) {
      const model = mainSession.model || 'unknown';
      const used = mainSession.totalTokens || 0;
      
      // Fix incorrect context limits from clawdbot status
      let limit = mainSession.contextTokens || 200000;
      if (model.includes('claude') && limit > 200000) {
        limit = 200000; // Claude Sonnet/Opus = 200K
      } else if (model.includes('gemini')) {
        limit = 1000000; // Gemini = 1M
      }
      
      const percentage = (used / limit * 100).toFixed(1);
      
      return {
        used: used,
        limit: limit,
        percentage: parseFloat(percentage),
        model: model,
        remainingTokens: limit - used
      };
    }
    
    // Fallback to first recent session
    const first = status.sessions?.recent?.[0];
    if (first) {
      const model = first.model || 'unknown';
      const used = first.totalTokens || 0;
      
      let limit = first.contextTokens || 200000;
      if (model.includes('claude') && limit > 200000) {
        limit = 200000;
      } else if (model.includes('gemini')) {
        limit = 1000000;
      }
      
      const percentage = (used / limit * 100).toFixed(1);
      
      return {
        used: used,
        limit: limit,
        percentage: parseFloat(percentage),
        model: model,
        remainingTokens: limit - used
      };
    }
    
    return { used: 0, limit: 200000, percentage: 0 };
  } catch (e) {
    return { used: 0, limit: 200000, percentage: 0 };
  }
}

function getServerStats() {
  try {
    // CPU usage
    const cpuLoad = os.loadavg()[0]; // 1 minute load average
    const cpuCount = os.cpus().length;
    const cpuPercent = Math.min(100, (cpuLoad / cpuCount) * 100).toFixed(1);
    
    // Memory usage
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    const memPercent = ((usedMem / totalMem) * 100).toFixed(1);
    
    // Disk usage (root partition)
    let diskPercent = 0;
    let diskUsed = '0';
    let diskTotal = '0';
    try {
      const dfOutput = execSync("df -h / | tail -1 | awk '{print $3, $4, $5}'", { encoding: 'utf-8' }).trim();
      const [used, avail, percent] = dfOutput.split(/\s+/);
      diskUsed = used;
      diskTotal = avail;
      diskPercent = parseFloat(percent) || 0;
    } catch (e) {}
    
    // Network stats (bytes received/sent since boot)
    let netRx = 0;
    let netTx = 0;
    try {
      const netOutput = execSync("cat /proc/net/dev | grep -E 'eth0|ens|enp' | head -1", { encoding: 'utf-8' }).trim();
      if (netOutput) {
        const parts = netOutput.split(/\s+/);
        netRx = parseInt(parts[1]) || 0;
        netTx = parseInt(parts[9]) || 0;
      }
    } catch (e) {}
    
    return {
      cpu: {
        percent: parseFloat(cpuPercent),
        load: cpuLoad.toFixed(2),
        cores: cpuCount
      },
      memory: {
        percent: parseFloat(memPercent),
        used: formatBytes(usedMem),
        total: formatBytes(totalMem)
      },
      disk: {
        percent: diskPercent,
        used: diskUsed,
        total: diskTotal
      },
      network: {
        rx: formatBytes(netRx),
        tx: formatBytes(netTx)
      },
      hostname: os.hostname(),
      platform: `${os.type()} ${os.release()}`
    };
  } catch (e) {
    return {
      cpu: { percent: 0, load: '0', cores: 0 },
      memory: { percent: 0, used: '0', total: '0' },
      disk: { percent: 0, used: '0', total: '0' },
      network: { rx: '0', tx: '0' },
      hostname: 'unknown',
      platform: 'unknown'
    };
  }
}

function getActiveAgents() {
  try {
    // Use cached status data
    const status = cachedClawdbotStatus || {};
    
    const agents = [];
    const recentSessions = status.sessions?.recent || [];
    
    for (const session of recentSessions) {
      // Parse the key to get a meaningful label
      // Format: agent:main:main, agent:main:subagent:uuid, etc.
      const key = session.key || '';
      const parts = key.split(':');
      
      let label = session.sessionId?.slice(0, 8) || 'unknown';
      let isSubagent = false;
      let task = null;
      
      if (key === 'agent:main:main') {
        label = 'Active Chat (Direct Conversation)';
      } else if (parts.includes('subagent')) {
        isSubagent = true;
        // Try to read first user message from JSONL to get task
        const sessionFile = path.join(CLAWDBOT_SESSIONS, `${session.sessionId}.jsonl`);
        if (fs.existsSync(sessionFile)) {
          try {
            const content = fs.readFileSync(sessionFile, 'utf-8');
            const lines = content.split('\n').filter(l => l.trim());
            for (const line of lines.slice(0, 20)) { // Check first 20 lines
              const entry = JSON.parse(line);
              if (entry.type === 'message' && entry.message?.role === 'user') {
                const text = entry.message.content?.[0]?.text || '';
                // Extract first line or first 60 chars as task description
                const firstLine = text.split('\n')[0].trim();
                task = firstLine.length > 60 ? firstLine.slice(0, 57) + '...' : firstLine;
                break;
              }
            }
          } catch (e) {}
        }
        label = task ? `Subagent: ${task}` : `Subagent ${session.sessionId?.slice(0, 8)}`;
      }
      
      // Calculate age in minutes
      const ageMinutes = (session.age || 0) / 60000;
      
      // Skip main agent from progress list (it's just the active conversation)
      if (key === 'agent:main:main') {
        continue;
      }
      
      // Only show sessions active in last 60 mins
      if (ageMinutes < 60) {
        agents.push({
          id: session.sessionId?.slice(0, 8) || 'unknown',
          sessionId: session.sessionId,
          key: session.key,
          label: label,
          task: task,
          isSubagent: isSubagent,
          model: session.model || 'unknown',
          totalTokens: session.totalTokens || 0,
          percentUsed: session.percentUsed || 0,
          lastActive: new Date(session.updatedAt).toISOString(),
          status: ageMinutes < 5 ? 'active' : 'idle',
          ageMinutes: Math.round(ageMinutes)
        });
      }
    }
    
    return agents;
  } catch (e) {
    // Fallback to file-based scanning
    try {
      if (!fs.existsSync(CLAWDBOT_SESSIONS)) return [];
      
      const files = fs.readdirSync(CLAWDBOT_SESSIONS);
      const agents = [];
      
      for (const file of files.slice(-10)) {
        if (file.endsWith('.jsonl') && !file.endsWith('.lock')) {
          const filePath = path.join(CLAWDBOT_SESSIONS, file);
          const stat = fs.statSync(filePath);
          const ageMinutes = (Date.now() - stat.mtimeMs) / 60000;
          
          if (ageMinutes < 30) {
            agents.push({
              id: file.replace('.jsonl', '').slice(0, 8),
              sessionId: file.replace('.jsonl', ''),
              label: file.replace('.jsonl', '').slice(0, 8),
              lastActive: stat.mtime.toISOString(),
              status: ageMinutes < 5 ? 'active' : 'idle'
            });
          }
        }
      }
      
      return agents;
    } catch (e2) {
      return [];
    }
  }
}

function readTodoFromMemory() {
  try {
    const trackerFile = path.join(MEMORY_DIR, 'autosource-agent-tracker.md');
    if (fs.existsSync(trackerFile)) {
      // Parse tracker for todo items
      const content = fs.readFileSync(trackerFile, 'utf-8');
      // Simple extraction - could be enhanced
      return todoItems;
    }
  } catch (e) {}
  return todoItems;
}

function readDoneFromMemory() {
  try {
    // Merge doneItems array + read from dashboard-todo.json for completed items
    const todoFile = path.join(MEMORY_DIR, 'dashboard-todo.json');
    const completed = [...doneItems];
    
    if (fs.existsSync(todoFile)) {
      const todos = JSON.parse(fs.readFileSync(todoFile, 'utf-8'));
      for (const item of todos) {
        if (item.status === 'done' && item.completedAt) {
          completed.push({
            id: item.id,
            text: item.text,
            completedAt: item.completedAt
          });
        }
      }
    }
    
    // Also check today's memory file
    const today = new Date().toISOString().split('T')[0];
    const memoryFile = path.join(MEMORY_DIR, `${today}.md`);
    
    if (fs.existsSync(memoryFile)) {
      const content = fs.readFileSync(memoryFile, 'utf-8');
      const lines = content.split('\n');
      
      for (const line of lines) {
        if (line.includes('✅') || line.match(/\[x\]/i) || line.includes('DONE:') || line.includes('COMPLETE')) {
          const text = line.replace(/^[\s\-\*]+/, '').replace(/✅/g, '').replace(/\[x\]/gi, '').replace(/DONE:/gi, '').replace(/COMPLETE/gi, '').trim();
          if (text.length > 0) {
            completed.push({
              id: Date.now().toString() + Math.random(),
              text: text,
              completedAt: today
            });
          }
        }
      }
    }
    
    // Remove duplicates by text
    const seen = new Set();
    const unique = [];
    for (const item of completed) {
      if (!seen.has(item.text)) {
        seen.add(item.text);
        unique.push(item);
      }
    }
    
    return unique.slice(-20);
  } catch (e) {
    console.error('Error reading done items:', e);
  }
  return doneItems;
}

function readArchiveFromMemory() {
  try {
    const files = fs.readdirSync(MEMORY_DIR);
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    
    const archived = [];
    
    for (const file of files) {
      if (file.match(/^\d{4}-\d{2}-\d{2}\.md$/)) {
        const fileDate = new Date(file.replace('.md', ''));
        if (fileDate < thirtyDaysAgo) {
          archived.push({
            date: file.replace('.md', ''),
            file: file
          });
        }
      }
    }
    
    return archived;
  } catch (e) {}
  return [];
}

// Check for system alerts
function checkSystemAlerts() {
  const newAlerts = [];
  const now = Date.now();
  
  try {
    // Check token usage (high usage warning)
    const status = cachedClawdbotStatus || {};
    const mainSession = status.sessions?.recent?.find(s => s.key === 'agent:main:main');
    if (mainSession) {
      const model = mainSession.model || '';
      let limit = mainSession.contextTokens || 200000;
      if (model.includes('claude') && limit > 200000) limit = 200000;
      
      const percentUsed = (mainSession.totalTokens / limit) * 100;
      if (percentUsed > 80) {
        newAlerts.push({
          id: 'token-high',
          type: 'warning',
          icon: '⚠️',
          title: 'High Token Usage',
          message: `Context window at ${percentUsed.toFixed(0)}% - consider clearing`,
          timestamp: new Date().toISOString()
        });
      }
    }
    
    // Check for pending tasks
    const pendingTasks = todoItems.filter(t => t.status === 'todo');
    if (pendingTasks.length > 0) {
      newAlerts.push({
        id: 'pending-tasks',
        type: 'info',
        icon: '📋',
        title: 'Pending Tasks',
        message: `${pendingTasks.length} task(s) waiting to be processed`,
        timestamp: new Date().toISOString()
      });
    }
    
    // Check disk usage
    const serverStats = getServerStats();
    if (serverStats.disk?.percent > 85) {
      newAlerts.push({
        id: 'disk-high',
        type: 'error',
        icon: '🔴',
        title: 'Disk Space Low',
        message: `Disk usage at ${serverStats.disk.percent}%`,
        timestamp: new Date().toISOString()
      });
    }
    
    // Check memory usage
    if (serverStats.memory?.percent > 90) {
      newAlerts.push({
        id: 'memory-high',
        type: 'warning',
        icon: '⚠️',
        title: 'Memory Usage High',
        message: `Memory at ${serverStats.memory.percent}%`,
        timestamp: new Date().toISOString()
      });
    }
    
  } catch (e) {
    // Keep existing alerts on error
  }
  
  alerts = newAlerts;
}

function scanDeliverables() {
  const items = [];
  
  try {
    // Scan projects directory
    if (fs.existsSync(PROJECTS_DIR)) {
      const projects = fs.readdirSync(PROJECTS_DIR);
      
      for (const project of projects) {
        const projectPath = path.join(PROJECTS_DIR, project);
        const stat = fs.statSync(projectPath);
        
        if (stat.isDirectory()) {
          items.push({
            id: project,
            name: project,
            type: 'project',
            path: projectPath,
            modified: stat.mtime.toISOString()
          });
        }
      }
    }
    
    // Scan research folder
    const researchDir = path.join(PROJECTS_DIR, 'autosource-ai', 'research');
    if (fs.existsSync(researchDir)) {
      const files = fs.readdirSync(researchDir);
      for (const file of files) {
        const filePath = path.join(researchDir, file);
        const stat = fs.statSync(filePath);
        items.push({
          id: `research-${file}`,
          name: file,
          type: 'research',
          path: filePath,
          modified: stat.mtime.toISOString(),
          size: formatBytes(stat.size)
        });
      }
    }
  } catch (e) {}
  
  return items.sort((a, b) => new Date(b.modified) - new Date(a.modified));
}

function formatBytes(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  return (bytes / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
}

function logAction(type, message) {
  actionLog.push({
    id: Date.now().toString(),
    type,
    message,
    timestamp: new Date().toISOString()
  });
  
  // Keep log size manageable
  if (actionLog.length > 200) {
    actionLog = actionLog.slice(-100);
  }
}

function saveTodoToMemory() {
  try {
    const file = path.join(MEMORY_DIR, 'dashboard-todo.json');
    // Save all items together with their status
    const allItems = [...todoItems, ...doneItems, ...archivedItems];
    fs.writeFileSync(file, JSON.stringify(allItems, null, 2));
  } catch (e) {}
}

// Process item aging: done > 24h -> archive, archive > 48h -> delete
function processItemAging() {
  const now = Date.now();
  const TWENTY_FOUR_HOURS = 24 * 60 * 60 * 1000;
  const FORTY_EIGHT_HOURS = 48 * 60 * 60 * 1000;
  
  // Move done items older than 24h to archive
  const doneToArchive = doneItems.filter(item => {
    const completedAt = new Date(item.completedAt).getTime();
    return (now - completedAt) > TWENTY_FOUR_HOURS;
  });
  
  if (doneToArchive.length > 0) {
    doneToArchive.forEach(item => {
      item.status = 'archived';
      item.archivedAt = new Date().toISOString();
      archivedItems.push(item);
      logAction('item_archived', `Archived: ${item.text}`);
    });
    doneItems = doneItems.filter(item => {
      const completedAt = new Date(item.completedAt).getTime();
      return (now - completedAt) <= TWENTY_FOUR_HOURS;
    });
  }
  
  // Delete archive items older than 48h
  const archiveToDelete = archivedItems.filter(item => {
    const archivedAt = new Date(item.archivedAt || item.completedAt).getTime();
    return (now - archivedAt) > FORTY_EIGHT_HOURS;
  });
  
  if (archiveToDelete.length > 0) {
    archiveToDelete.forEach(item => {
      logAction('item_deleted', `Deleted from archive: ${item.text}`);
    });
    archivedItems = archivedItems.filter(item => {
      const archivedAt = new Date(item.archivedAt || item.completedAt).getTime();
      return (now - archivedAt) <= FORTY_EIGHT_HOURS;
    });
  }
  
  if (doneToArchive.length > 0 || archiveToDelete.length > 0) {
    saveTodoToMemory();
  }
}

// Load saved todos on startup
function loadTodos() {
  try {
    const file = path.join(MEMORY_DIR, 'dashboard-todo.json');
    if (fs.existsSync(file)) {
      const allItems = JSON.parse(fs.readFileSync(file, 'utf-8'));
      // Filter by status
      todoItems = allItems.filter(item => item.status === 'todo');
      doneItems = allItems.filter(item => item.status === 'done');
      archivedItems = allItems.filter(item => item.status === 'archived');
    }
  } catch (e) {}
}

// === STARTUP ===

loadTodos();
processItemAging(); // Process aging on startup
logAction('server_start', 'Dashboard server started');

// Run aging process every hour
setInterval(processItemAging, 60 * 60 * 1000);

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Dwight Dashboard running at http://0.0.0.0:${PORT}`);
  console.log(`Access from local network at http://<server-ip>:${PORT}`);
});
