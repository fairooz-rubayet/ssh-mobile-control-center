// Web-mode adapter: provides window.daisy when running outside Electron (server.js mode).
(function () {
  if (window.daisy) return; // Electron preload already present

  async function j(method, path, body) {
    const res = await fetch(path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined
    });
    return await res.json();
  }

  const listeners = { metrics: new Set(), status: new Set(), log: new Set() };
  function emit(name, payload) { for (const fn of listeners[name] || []) try { fn(payload); } catch (e) { console.error(e); } }
  function on(name, fn) { (listeners[name] || (listeners[name]=new Set())).add(fn); return () => listeners[name].delete(fn); }

  // SSE
  try {
    const es = new EventSource('/api/events');
    es.addEventListener('metrics', e => emit('metrics', JSON.parse(e.data)));
    es.addEventListener('status', e => emit('status', JSON.parse(e.data)));
    es.addEventListener('log', e => emit('log', JSON.parse(e.data)));
    es.onerror = () => { /* browser auto-reconnects */ };
  } catch (e) {
    console.warn('SSE unavailable', e);
  }

  window.daisy = {
    getConfig: () => j('GET', '/api/config'),
    getStatus: () => j('GET', '/api/status'),
    getLogs: () => j('GET', '/api/logs'),
    clearLogs: () => j('POST', '/api/clear-logs'),
    connect: () => j('POST', '/api/connect'),
    disconnect: () => j('POST', '/api/disconnect'),
    refreshMetrics: () => j('POST', '/api/refresh'),
    serviceAction: async (action, service) => {
      if (action === 'restart') {
        const ok = confirm(`Restart ${service} on the phone? The remote desktop may disconnect briefly. SSH will not be stopped.`);
        if (!ok) return { ok:false, cancelled:true };
        // web mode server blocks restart for safety; instruct user
        return { ok:false, error:'Restart action is disabled in web fallback mode. Use the Electron app (npm start) or run: sudo systemctl restart ' + service + ' over SSH.' };
      }
      return j('POST', '/api/service-action', { action, service });
    },
    exportDiagnostics: () => j('POST', '/api/export-diagnostics'),
    copyText: async (text) => { try { await navigator.clipboard.writeText(String(text||'')); } catch { const ta=document.createElement('textarea'); ta.value=text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); } return true; },
    openSshTerminal: () => j('POST', '/api/open-ssh-terminal'),
    openExternal: (url) => { window.open(url, '_blank', 'noopener'); return Promise.resolve(true); },
    onMetrics: (fn) => on('metrics', fn),
    onStatus: (fn) => on('status', fn),
    onLog: (fn) => on('log', fn)
  };
})();
