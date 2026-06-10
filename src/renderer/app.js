const api = window.redisLens || createTauriApi();

function createTauriApi() {
  const invoke = (command, args = {}) => {
    const core = window.__TAURI__?.core;
    if (!core?.invoke) {
      return Promise.reject(new Error("Redis Lens must be opened from the Tauri app."));
    }
    return core.invoke(command, args);
  };

  return {
    listConnections: () => invoke("list_connections"),
    saveConnection: (connection) => invoke("save_connection", { connection }),
    deleteConnection: (id) => invoke("delete_connection", { id }),
    testConnection: (connection) => invoke("test_connection", { connection }),
    connect: (id) => invoke("connect", { connectionId: id }),
    disconnect: (id) => invoke("disconnect", { connectionId: id }),
    databases: (id) => invoke("databases", { connectionId: id }),
    selectDb: (payload) => invoke("select_db", payload),
    scan: (payload) => invoke("scan", {
      connectionId: payload.connectionId,
      db: payload.db,
      cursor: payload.cursor,
      pattern: payload.pattern,
      keyType: payload.type,
      count: payload.count
    }),
    getValue: (payload) => invoke("get_value", payload),
    createString: (payload) => invoke("create_string", payload),
    saveString: (payload) => invoke("save_string", payload),
    saveHashField: (payload) => invoke("save_hash_field", payload),
    deleteKey: (payload) => invoke("delete_key", payload),
    deleteStreamConsumer: (payload) => invoke("delete_stream_consumer", payload),
    renameKey: (payload) => invoke("rename_key", payload),
    setTtl: (payload) => invoke("set_ttl", payload),
    runCommand: (payload) => invoke("run_command", payload),
    copyText: (text) => copyText(String(text || "")),
    onRedisEvent: () => () => {}
  };
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  textarea.remove();
}

const state = {
  connections: [],
  activeConnectionId: null,
  activeConnection: null,
  connected: false,
  dbs: [],
  activeDb: 0,
  keys: [],
  cursor: "0",
  selectedKey: null,
  selectedValue: null,
  loading: false,
  formatter: "pretty",
  pendingDeleteKey: null,
  pendingStreamConsumer: null,
  sidebarCollapsed: window.localStorage.getItem("redisLens.sidebarCollapsed") === "true",
  workbenchOpen: window.localStorage.getItem("redisLens.workbenchOpen") === "true"
};

const elements = {
  appShell: document.querySelector("#appShell"),
  sidebarToggleBtn: document.querySelector("#sidebarToggleBtn"),
  toggleWorkbenchBtn: document.querySelector("#toggleWorkbenchBtn"),
  workbenchSummary: document.querySelector("#workbenchSummary"),
  workbenchToggleLabel: document.querySelector("#workbenchToggleLabel"),
  addConnectionBtn: document.querySelector("#addConnectionBtn"),
  refreshDbsBtn: document.querySelector("#refreshDbsBtn"),
  connectionList: document.querySelector("#connectionList"),
  dbList: document.querySelector("#dbList"),
  keyspaceSubtitle: document.querySelector("#keyspaceSubtitle"),
  createKeyBtn: document.querySelector("#createKeyBtn"),
  refreshKeysBtn: document.querySelector("#refreshKeysBtn"),
  patternInput: document.querySelector("#patternInput"),
  typeFilter: document.querySelector("#typeFilter"),
  scanBtn: document.querySelector("#scanBtn"),
  keyList: document.querySelector("#keyList"),
  scanStatus: document.querySelector("#scanStatus"),
  loadMoreBtn: document.querySelector("#loadMoreBtn"),
  inspector: document.querySelector("#inspector"),
  commandInput: document.querySelector("#commandInput"),
  runCommandBtn: document.querySelector("#runCommandBtn"),
  commandOutput: document.querySelector("#commandOutput"),
  clearWorkbenchBtn: document.querySelector("#clearWorkbenchBtn"),
  connectionDialog: document.querySelector("#connectionDialog"),
  connectionDialogTitle: document.querySelector("#connectionDialogTitle"),
  connectionId: document.querySelector("#connectionId"),
  connectionName: document.querySelector("#connectionName"),
  connectionHost: document.querySelector("#connectionHost"),
  connectionPort: document.querySelector("#connectionPort"),
  connectionDb: document.querySelector("#connectionDb"),
  connectionUsername: document.querySelector("#connectionUsername"),
  connectionPassword: document.querySelector("#connectionPassword"),
  connectionTls: document.querySelector("#connectionTls"),
  connectionReadOnly: document.querySelector("#connectionReadOnly"),
  testConnectionBtn: document.querySelector("#testConnectionBtn"),
  saveConnectionBtn: document.querySelector("#saveConnectionBtn"),
  createKeyDialog: document.querySelector("#createKeyDialog"),
  closeCreateKeyBtn: document.querySelector("#closeCreateKeyBtn"),
  cancelCreateKeyBtn: document.querySelector("#cancelCreateKeyBtn"),
  newKeyName: document.querySelector("#newKeyName"),
  newKeyValue: document.querySelector("#newKeyValue"),
  newKeyTtl: document.querySelector("#newKeyTtl"),
  saveNewKeyBtn: document.querySelector("#saveNewKeyBtn"),
  deleteKeyDialog: document.querySelector("#deleteKeyDialog"),
  deleteKeyName: document.querySelector("#deleteKeyName"),
  cancelDeleteKeyXBtn: document.querySelector("#cancelDeleteKeyXBtn"),
  cancelDeleteKeyBtn: document.querySelector("#cancelDeleteKeyBtn"),
  confirmDeleteKeyBtn: document.querySelector("#confirmDeleteKeyBtn"),
  streamConsumerDialog: document.querySelector("#streamConsumerDialog"),
  streamConsumerKey: document.querySelector("#streamConsumerKey"),
  streamConsumerGroup: document.querySelector("#streamConsumerGroup"),
  streamConsumerName: document.querySelector("#streamConsumerName"),
  streamConsumerPending: document.querySelector("#streamConsumerPending"),
  streamConsumerIdle: document.querySelector("#streamConsumerIdle"),
  cancelStreamConsumerXBtn: document.querySelector("#cancelStreamConsumerXBtn"),
  cancelStreamConsumerBtn: document.querySelector("#cancelStreamConsumerBtn"),
  confirmStreamConsumerBtn: document.querySelector("#confirmStreamConsumerBtn"),
  toast: document.querySelector("#toast"),
  keyTooltip: document.querySelector("#keyTooltip")
};

init();

async function init() {
  bindEvents();
  api.onRedisEvent((message) => {
    if (message.type === "error") showToast(message.message || "Redis error");
  });

  await loadConnections();
  render();
}

function bindEvents() {
  elements.sidebarToggleBtn.addEventListener("click", () => {
    setSidebarCollapsed(!state.sidebarCollapsed);
  });
  elements.toggleWorkbenchBtn.addEventListener("click", () => {
    setWorkbenchOpen(!state.workbenchOpen, { focus: true });
  });
  elements.addConnectionBtn.addEventListener("click", () => openConnectionDialog());
  elements.refreshDbsBtn.addEventListener("click", () => refreshDatabases());
  elements.scanBtn.addEventListener("click", () => scanKeys({ reset: true }));
  elements.refreshKeysBtn.addEventListener("click", () => scanKeys({ reset: true }));
  elements.loadMoreBtn.addEventListener("click", () => scanKeys({ reset: false }));
  elements.createKeyBtn.addEventListener("click", () => openCreateKeyDialog());
  elements.testConnectionBtn.addEventListener("click", testConnectionFromForm);
  elements.saveConnectionBtn.addEventListener("click", saveConnectionFromForm);
  elements.closeCreateKeyBtn.addEventListener("click", closeCreateKeyDialog);
  elements.cancelCreateKeyBtn.addEventListener("click", closeCreateKeyDialog);
  elements.saveNewKeyBtn.addEventListener("click", createStringKey);
  elements.cancelDeleteKeyXBtn.addEventListener("click", closeDeleteKeyDialog);
  elements.cancelDeleteKeyBtn.addEventListener("click", closeDeleteKeyDialog);
  elements.confirmDeleteKeyBtn.addEventListener("click", deletePendingKey);
  elements.cancelStreamConsumerXBtn.addEventListener("click", closeStreamConsumerDialog);
  elements.cancelStreamConsumerBtn.addEventListener("click", closeStreamConsumerDialog);
  elements.confirmStreamConsumerBtn.addEventListener("click", cleanPendingStreamConsumer);
  elements.runCommandBtn.addEventListener("click", runCommand);
  elements.commandInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") runCommand();
  });
  elements.clearWorkbenchBtn.addEventListener("click", () => {
    elements.commandOutput.textContent = "Workbench output appears here.";
  });
  elements.patternInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") scanKeys({ reset: true });
  });
  elements.keyList.addEventListener("scroll", hideKeyTooltip);

  window.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      elements.patternInput.focus();
      elements.patternInput.select();
    }
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      if (!state.workbenchOpen) {
        setWorkbenchOpen(true, { focus: true });
        return;
      }
      runCommand();
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "b") {
      event.preventDefault();
      setSidebarCollapsed(!state.sidebarCollapsed);
    }
  });
  window.addEventListener("resize", hideKeyTooltip);
  window.addEventListener("blur", hideKeyTooltip);
}

async function loadConnections() {
  state.connections = await api.listConnections();
}

function render() {
  renderShell();
  renderConnections();
  renderDatabases();
  renderKeyspaceControls();
  renderKeys();
  renderInspector();
}

function renderShell() {
  elements.appShell.classList.toggle("sidebar-collapsed", state.sidebarCollapsed);
  elements.appShell.classList.toggle("workbench-open", state.workbenchOpen);
  elements.sidebarToggleBtn.setAttribute("aria-expanded", String(!state.sidebarCollapsed));
  elements.sidebarToggleBtn.title = state.sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar";
  elements.sidebarToggleBtn.setAttribute("aria-label", state.sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar");
  elements.toggleWorkbenchBtn.setAttribute("aria-expanded", String(state.workbenchOpen));
  elements.toggleWorkbenchBtn.title = state.workbenchOpen ? "Hide workbench" : "Show workbench";
  elements.toggleWorkbenchBtn.setAttribute("aria-label", state.workbenchOpen ? "Hide workbench" : "Show workbench");
  elements.workbenchToggleLabel.textContent = state.workbenchOpen ? "Close" : "Open";
}

function setSidebarCollapsed(collapsed) {
  state.sidebarCollapsed = collapsed;
  window.localStorage.setItem("redisLens.sidebarCollapsed", String(collapsed));
  renderShell();
}

function setWorkbenchOpen(open, options = {}) {
  state.workbenchOpen = open;
  window.localStorage.setItem("redisLens.workbenchOpen", String(open));
  renderShell();

  if (open && options.focus) {
    window.requestAnimationFrame(() => {
      elements.commandInput.focus({ preventScroll: true });
    });
  }
}

function renderConnections() {
  if (!state.connections.length) {
    elements.connectionList.innerHTML = `<div class="empty-panel">No connections yet.</div>`;
    return;
  }

  elements.connectionList.innerHTML = state.connections.map((connection) => {
    const active = connection.id === state.activeConnectionId ? "active" : "";
    const readonly = connection.readOnly ? `<span class="state-pill">Read-only</span>` : "";
    return `
      <div class="connection-card ${active}" data-action="connect" data-id="${escapeAttr(connection.id)}" role="button" tabindex="0">
        <div>
          <div class="connection-name">${escapeHtml(connection.name)}</div>
          <div class="connection-meta">${escapeHtml(connection.host)}:${connection.port} / db${connection.database || 0}</div>
          ${readonly}
        </div>
        <div class="connection-actions">
          <button class="icon-button" type="button" title="Edit connection" aria-label="Edit connection" data-action="edit" data-id="${escapeAttr(connection.id)}">${iconSvg("edit")}</button>
        </div>
      </div>
    `;
  }).join("");

  elements.connectionList.querySelectorAll("[data-action]").forEach((element) => {
    element.addEventListener("click", async (event) => {
      event.stopPropagation();
      const action = element.dataset.action;
      const id = element.dataset.id;
      if (action === "connect") await connect(id);
      if (action === "edit") openConnectionDialog(state.connections.find((connection) => connection.id === id));
    });
    element.addEventListener("keydown", async (event) => {
      if (element.dataset.action !== "connect") return;
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      await connect(element.dataset.id);
    });
  });
}

function renderDatabases() {
  if (!state.connected) {
    elements.dbList.className = "db-list empty-panel";
    elements.dbList.textContent = "Connect to Redis to see DBs.";
    return;
  }

  elements.dbList.className = "db-list";
  if (!state.dbs.length) {
    elements.dbList.innerHTML = `<div class="empty-panel">No DB metadata available.</div>`;
    return;
  }

  elements.dbList.innerHTML = state.dbs.map((db) => {
    const active = db.db === state.activeDb ? "active" : "";
    return `
      <button class="db-item ${active}" type="button" data-db="${db.db}">
        <div>
          <div class="db-name">db${db.db}</div>
          <div class="db-meta">${formatNumber(db.keys)} keys</div>
        </div>
        <span class="selected-dot" aria-hidden="true"></span>
      </button>
    `;
  }).join("");

  elements.dbList.querySelectorAll("[data-db]").forEach((button) => {
    button.addEventListener("click", () => selectDatabase(Number(button.dataset.db)));
  });
}

function renderKeyspaceControls() {
  const enabled = state.connected && !state.loading;
  const canWrite = state.connected && !state.activeConnection?.readOnly;
  elements.scanBtn.disabled = !enabled;
  elements.refreshKeysBtn.disabled = !enabled;
  elements.createKeyBtn.disabled = !canWrite;
  elements.patternInput.disabled = !state.connected;
  elements.typeFilter.disabled = !state.connected;
  elements.commandInput.disabled = !state.connected;
  elements.runCommandBtn.disabled = !state.connected;
  elements.refreshDbsBtn.disabled = !state.connected;
  elements.loadMoreBtn.disabled = !enabled || state.cursor === "0";

  if (state.connected && state.activeConnection) {
    const ro = state.activeConnection.readOnly ? " / read-only" : "";
    elements.keyspaceSubtitle.textContent = `${state.activeConnection.name} / db${state.activeDb}${ro}`;
    elements.workbenchSummary.textContent = `${state.activeConnection.name} / db${state.activeDb}${ro}`;
  } else {
    elements.keyspaceSubtitle.textContent = "No active connection";
    elements.workbenchSummary.textContent = "No active connection";
  }

  elements.scanStatus.textContent = `${formatNumber(state.keys.length)} keys loaded${state.cursor !== "0" ? " / more available" : ""}`;
}

function renderKeys() {
  hideKeyTooltip();

  if (!state.connected) {
    elements.keyList.className = "key-list empty-panel";
    elements.keyList.textContent = "Add a connection, choose a DB, then scan keys.";
    return;
  }

  if (!state.keys.length) {
    elements.keyList.className = "key-list empty-panel";
    elements.keyList.textContent = state.loading
      ? "Scanning keys..."
      : state.cursor !== "0"
        ? "No matches in this scan window. Load more to continue."
        : "No keys matched this pattern.";
    return;
  }

  elements.keyList.className = "key-list";
  elements.keyList.innerHTML = state.keys.map((item) => {
    const active = item.key === state.selectedKey ? "active" : "";
    return `
      <div class="key-row ${active}" data-key="${escapeAttr(item.key)}" role="button" tabindex="0">
        <span class="key-name" data-full-key="${escapeAttr(item.key)}">${escapeHtml(item.key)}</span>
        <span><span class="type-pill ${escapeAttr(item.type)}">${escapeHtml(item.type)}</span></span>
        <span class="key-meta">${formatTtl(item.ttl)}</span>
        <span class="key-meta">${formatBytes(item.memory)}</span>
        <button class="row-detail-button" type="button" title="View details" aria-label="View details for ${escapeAttr(item.key)}" data-action="view-details" data-key="${escapeAttr(item.key)}">${iconSvg("eye")}</button>
      </div>
    `;
  }).join("");

  elements.keyList.querySelectorAll(".key-row").forEach((row) => {
    row.addEventListener("click", () => inspectKey(row.dataset.key));
    row.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      inspectKey(row.dataset.key);
    });
  });

  elements.keyList.querySelectorAll(".key-name[data-full-key]").forEach((name) => {
    name.addEventListener("mouseenter", () => showKeyTooltip(name.dataset.fullKey, name));
    name.addEventListener("mouseleave", hideKeyTooltip);
  });

  elements.keyList.querySelectorAll("[data-action='view-details']").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      inspectKey(button.dataset.key);
    });
  });
}

function renderInspector() {
  if (!state.selectedValue) {
    elements.inspector.className = "inspector empty-panel";
    elements.inspector.textContent = state.connected ? "Select a key to inspect its value." : "Connect to Redis to inspect keys.";
    return;
  }

  elements.inspector.className = "inspector";
  const { meta, data } = state.selectedValue;
  const readonly = state.activeConnection?.readOnly;

  elements.inspector.innerHTML = `
    <div class="inspector-header">
      <div class="inspector-heading">
        <span class="eyebrow">Selected key</span>
        <h2 class="inspector-title">${escapeHtml(meta.key)}</h2>
        <div class="meta-grid">
          ${metaItem("Type", meta.type)}
          ${metaItem("TTL", formatTtl(meta.ttl))}
          ${metaItem("Memory", formatBytes(meta.memory))}
          ${metaItem("Encoding", meta.encoding || "n/a")}
        </div>
      </div>
      <div class="inspector-actions">
        <button class="secondary-button" type="button" data-action="copy-key">Copy key</button>
        <button class="secondary-button" type="button" data-action="rename" ${readonly ? "disabled" : ""}>Rename</button>
        <button class="secondary-button" type="button" data-action="ttl" ${readonly ? "disabled" : ""}>TTL</button>
        <button class="danger-button" type="button" data-action="delete" ${readonly ? "disabled" : ""}>Delete</button>
      </div>
    </div>
    <div class="value-section">
      ${renderValue(meta, data, readonly)}
    </div>
  `;

  elements.inspector.querySelectorAll("[data-action]").forEach((button) => {
    button.addEventListener("click", () => handleInspectorAction(button.dataset.action));
  });

  const saveStringBtn = elements.inspector.querySelector("[data-save-string]");
  if (saveStringBtn) saveStringBtn.addEventListener("click", saveStringValue);

  elements.inspector.querySelectorAll("[data-hash-save]").forEach((button) => {
    button.addEventListener("click", () => saveHashField(button.dataset.hashSave));
  });

  elements.inspector.querySelectorAll("[data-format]").forEach((button) => {
    button.addEventListener("click", () => {
      state.formatter = button.dataset.format;
      renderInspector();
    });
  });

  elements.inspector.querySelectorAll("[data-clean-consumer]").forEach((button) => {
    button.addEventListener("click", () => {
      openStreamConsumerDialog({
        key: state.selectedValue?.meta?.key,
        group: button.dataset.group,
        consumer: button.dataset.consumer,
        pending: Number(button.dataset.pending || 0),
        idle: Number(button.dataset.idle || 0)
      });
    });
  });
}

function renderValue(meta, data, readonly) {
  if (data.kind === "string") {
    return renderStringValue(data.value || "", readonly);
  }

  if (data.kind === "hash") {
    return renderHashValue(data, readonly);
  }

  if (data.kind === "list") {
    return `
      <div class="value-toolbar">
        <strong>${formatNumber(data.length)} list items</strong>
        <span class="muted">Showing first ${formatNumber(data.values.length)}</span>
      </div>
      ${data.truncated ? `<p class="truncated-note">Large list truncated for responsive browsing.</p>` : ""}
      <div class="data-table">
        ${data.values.map((value, index) => `
          <div class="data-row">
            <span class="data-cell">${index}</span>
            <span class="data-cell">${escapeHtml(value)}</span>
            <span></span>
          </div>
        `).join("")}
      </div>
    `;
  }

  if (data.kind === "set") {
    return `
      <div class="value-toolbar">
        <strong>${formatNumber(data.size)} set members</strong>
        <span class="muted">Showing first ${formatNumber(data.values.length)}</span>
      </div>
      ${data.truncated ? `<p class="truncated-note">Large set truncated for responsive browsing.</p>` : ""}
      <div class="data-table">
        ${data.values.map((value) => `
          <div class="data-row">
            <span class="data-cell">${escapeHtml(value)}</span>
            <span></span>
            <span></span>
          </div>
        `).join("")}
      </div>
    `;
  }

  if (data.kind === "zset") {
    return `
      <div class="value-toolbar">
        <strong>${formatNumber(data.size)} sorted set members</strong>
        <span class="muted">Showing first ${formatNumber(data.values.length)}</span>
      </div>
      ${data.truncated ? `<p class="truncated-note">Large sorted set truncated for responsive browsing.</p>` : ""}
      <div class="data-table">
        ${data.values.map((item) => `
          <div class="data-row">
            <span class="data-cell">${escapeHtml(item.value)}</span>
            <span class="data-cell">${escapeHtml(item.score)}</span>
            <span></span>
          </div>
        `).join("")}
      </div>
    `;
  }

  if (data.kind === "stream") {
    return renderStreamValue(data, readonly);
  }

  if (data.kind === "json") {
    return renderJsonBlock(data.value || "");
  }

  return `
    <div class="value-toolbar">
      <strong>${escapeHtml(meta.type)} value</strong>
    </div>
    <pre class="raw-view">${escapeHtml(JSON.stringify(data.value, null, 2))}</pre>
  `;
}

function renderStreamValue(data, readonly) {
  const groups = Array.isArray(data.groups) ? data.groups : [];
  const entries = Array.isArray(data.entries) ? data.entries : [];
  const consumerCount = groups.reduce((count, group) => count + streamConsumers(group).length, 0);
  const pendingCount = groups.reduce((count, group) => count + numberValue(group.pending), 0);
  const staleCount = groups.reduce((count, group) => (
    count + streamConsumers(group).filter(isStreamConsumerStale).length
  ), 0);
  const streamWindowLabel = data.order === "latest" ? "latest" : "first";
  const streamNote = data.order === "latest"
    ? "Large stream truncated for responsive browsing. Showing newest entries first."
    : "Large stream truncated for responsive browsing.";

  return `
    <div class="stream-overview">
      ${streamStat("Entries", formatNumber(data.length))}
      ${streamStat("Groups", formatNumber(groups.length))}
      ${streamStat("Consumers", formatNumber(consumerCount))}
      ${streamStat("Pending", formatNumber(pendingCount))}
    </div>

    <section class="stream-panel">
      <div class="value-toolbar stream-panel-heading">
        <div>
          <strong>Consumer groups</strong>
          <span class="muted">${staleCount ? `${formatNumber(staleCount)} idle consumers need review` : "No idle consumers detected"}</span>
        </div>
      </div>
      ${groups.length ? groups.map((group) => renderStreamGroup(group, readonly)).join("") : `
        <div class="empty-compact">No consumer groups on this stream.</div>
      `}
    </section>

    <section class="stream-panel">
      <div class="value-toolbar stream-panel-heading">
        <strong>Stream entries</strong>
        <span class="muted">Showing ${streamWindowLabel} ${formatNumber(entries.length)}</span>
      </div>
      ${data.truncated ? `<p class="truncated-note">${streamNote}</p>` : ""}
      <div class="stream-list">
        ${entries.map((entry) => `
          <div class="stream-entry">
            <div class="stream-entry-id">${escapeHtml(entry[0])}</div>
            <pre class="raw-view">${escapeHtml(JSON.stringify(entry[1], null, 2))}</pre>
          </div>
        `).join("")}
      </div>
    </section>
  `;
}

function streamStat(label, value) {
  return `
    <span class="stream-stat">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(value)}</strong>
    </span>
  `;
}

function renderStreamGroup(group, readonly) {
  const groupName = stringValue(group.name, "unnamed group");
  const consumers = streamConsumers(group);
  return `
    <div class="stream-group">
      <div class="stream-group-header">
        <div>
          <strong>${escapeHtml(groupName)}</strong>
          <span class="muted">Last delivered ${escapeHtml(stringValue(group["last-delivered-id"], "n/a"))}</span>
        </div>
        <div class="stream-group-metrics">
          <span>${formatNumber(group.consumerCount || consumers.length)} consumers</span>
          <span>${formatNumber(group.pending)} pending</span>
          <span>lag ${group.lag === null || group.lag === undefined ? "n/a" : formatNumber(group.lag)}</span>
        </div>
      </div>
      <div class="consumer-list">
        ${consumers.length ? consumers.map((consumer) => renderStreamConsumer(groupName, consumer, readonly)).join("") : `
          <div class="empty-compact">No active consumers.</div>
        `}
      </div>
    </div>
  `;
}

function renderStreamConsumer(groupName, consumer, readonly) {
  const consumerName = stringValue(consumer.name, "unnamed consumer");
  const pending = numberValue(consumer.pending);
  const idleMs = consumerIdleMs(consumer);
  const stale = isStreamConsumerStale(consumer);
  return `
    <div class="consumer-row ${stale ? "stale" : ""}">
      <div class="consumer-main">
        <strong>${escapeHtml(consumerName)}</strong>
        <span class="muted">${stale ? "Idle consumer" : "Recently active"}</span>
      </div>
      <div class="consumer-metrics">
        <span>${formatNumber(pending)} pending</span>
        <span>${formatDurationMs(idleMs)} idle</span>
      </div>
      <button
        class="secondary-button compact-button"
        type="button"
        data-clean-consumer
        data-group="${escapeAttr(groupName)}"
        data-consumer="${escapeAttr(consumerName)}"
        data-pending="${escapeAttr(pending)}"
        data-idle="${escapeAttr(idleMs)}"
        ${readonly ? "disabled" : ""}
      >Clean</button>
    </div>
  `;
}

function renderStringValue(value, readonly) {
  const pretty = tryPrettyJson(value);
  const output = state.formatter === "pretty" && pretty ? pretty : value;

  return `
    <div class="value-toolbar">
      <div class="segmented" role="tablist">
        <button class="${state.formatter === "pretty" ? "active" : ""}" type="button" data-format="pretty">Pretty</button>
        <button class="${state.formatter === "raw" ? "active" : ""}" type="button" data-format="raw">Raw</button>
      </div>
      <button class="primary-button" type="button" data-save-string ${readonly ? "disabled" : ""}>Save string</button>
    </div>
    <textarea id="stringValueEditor" class="value-editor" ${readonly ? "disabled" : ""}>${escapeHtml(output)}</textarea>
  `;
}

function renderHashValue(data, readonly) {
  return `
    <div class="value-toolbar">
      <strong>${formatNumber(data.fields.length)} hash fields</strong>
      <span class="muted">${data.truncated ? "Truncated" : "Complete scan"}</span>
    </div>
    ${data.truncated ? `<p class="truncated-note">Large hash truncated for responsive browsing.</p>` : ""}
    <div class="data-table">
      ${data.fields.map((item, index) => `
        <div class="data-row">
          <span class="data-cell">${escapeHtml(item.field)}</span>
          <input id="hash_field_${index}" value="${escapeAttr(item.value)}" ${readonly ? "disabled" : ""} />
          <button class="secondary-button" type="button" data-hash-save="${index}" ${readonly ? "disabled" : ""}>Save</button>
        </div>
      `).join("")}
    </div>
  `;
}

function renderJsonBlock(value) {
  return `
    <div class="value-toolbar">
      <strong>JSON value</strong>
    </div>
    <pre class="json-view">${escapeHtml(tryPrettyJson(value) || value)}</pre>
  `;
}

function metaItem(label, value) {
  return `
    <span class="meta-item">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(value)}</strong>
    </span>
  `;
}

function iconSvg(name) {
  const icons = {
    edit: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5Z" /></svg>`,
    eye: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>`
  };
  return icons[name] || "";
}

async function connect(id) {
  setLoading(true);
  try {
    const result = await api.connect(id);
    state.activeConnectionId = id;
    state.activeConnection = result.connection;
    state.connected = true;
    state.dbs = result.dbs;
    const selectedDb = result.dbs.find((db) => db.selected);
    state.activeDb = selectedDb ? selectedDb.db : result.connection.database || 0;
    state.keys = [];
    state.cursor = "0";
    state.selectedKey = null;
    state.selectedValue = null;
    showToast(`Connected to ${result.connection.name}`);
  } catch (error) {
    showToast(error.message || "Connection failed");
  } finally {
    setLoading(false);
    render();
  }
}

async function selectDatabase(db) {
  if (!state.connected || db === state.activeDb) return;

  setLoading(true);
  try {
    state.dbs = await api.selectDb({ connectionId: state.activeConnectionId, db });
    state.activeDb = db;
    state.keys = [];
    state.cursor = "0";
    state.selectedKey = null;
    state.selectedValue = null;
  } catch (error) {
    showToast(error.message || "Could not select DB");
  } finally {
    setLoading(false);
    render();
  }
}

async function refreshDatabases() {
  if (!state.connected) return;
  setLoading(true);
  try {
    state.dbs = await api.databases(state.activeConnectionId);
  } catch (error) {
    showToast(error.message || "Could not refresh DBs");
  } finally {
    setLoading(false);
    render();
  }
}

async function scanKeys({ reset }) {
  if (!state.connected) return;
  setLoading(true);

  try {
    const result = await api.scan({
      connectionId: state.activeConnectionId,
      db: state.activeDb,
      cursor: reset ? "0" : state.cursor,
      pattern: elements.patternInput.value,
      type: elements.typeFilter.value,
      count: 160
    });

    state.cursor = result.cursor;
    state.keys = reset ? result.keys : state.keys.concat(result.keys);
    state.selectedKey = null;
    state.selectedValue = null;
  } catch (error) {
    showToast(error.message || "Scan failed");
  } finally {
    setLoading(false);
    render();
  }
}

async function inspectKey(key) {
  setLoading(true);
  try {
    state.selectedKey = key;
    state.selectedValue = await api.getValue({
      connectionId: state.activeConnectionId,
      db: state.activeDb,
      key
    });
    state.formatter = "pretty";
  } catch (error) {
    showToast(error.message || "Could not inspect key");
  } finally {
    setLoading(false);
    render();
  }
}

function openConnectionDialog(connection) {
  elements.connectionDialogTitle.textContent = connection ? "Edit connection" : "Add connection";
  elements.connectionId.value = connection?.id || "";
  elements.connectionName.value = connection?.name || "Local Redis";
  elements.connectionHost.value = connection?.host || "127.0.0.1";
  elements.connectionPort.value = connection?.port || 6379;
  elements.connectionDb.value = connection?.database || 0;
  elements.connectionUsername.value = connection?.username || "";
  elements.connectionPassword.value = connection?.password || "";
  elements.connectionTls.checked = Boolean(connection?.tls);
  elements.connectionReadOnly.checked = Boolean(connection?.readOnly);
  elements.connectionDialog.showModal();
  elements.connectionName.focus();
}

function readConnectionForm() {
  return {
    id: elements.connectionId.value || undefined,
    name: elements.connectionName.value,
    host: elements.connectionHost.value,
    port: Number(elements.connectionPort.value),
    database: Number(elements.connectionDb.value),
    username: elements.connectionUsername.value,
    password: elements.connectionPassword.value,
    tls: elements.connectionTls.checked,
    readOnly: elements.connectionReadOnly.checked
  };
}

async function testConnectionFromForm() {
  const originalText = elements.testConnectionBtn.textContent;
  elements.testConnectionBtn.textContent = "Testing";
  elements.testConnectionBtn.disabled = true;

  try {
    const result = await api.testConnection(readConnectionForm());
    showToast(result.ok ? "Connection test passed" : result.error.message);
  } finally {
    elements.testConnectionBtn.textContent = originalText;
    elements.testConnectionBtn.disabled = false;
  }
}

async function saveConnectionFromForm() {
  const connection = readConnectionForm();
  if (!connection.name || !connection.host || !connection.port) {
    showToast("Name, host, and port are required.");
    return;
  }

  try {
    state.connections = await api.saveConnection(connection);
    elements.connectionDialog.close();
    showToast("Connection saved");
    render();
  } catch (error) {
    showToast(error.message || "Could not save connection");
  }
}

function openCreateKeyDialog() {
  elements.newKeyName.value = "";
  elements.newKeyValue.value = "";
  elements.newKeyTtl.value = "0";
  elements.createKeyDialog.showModal();
  elements.newKeyName.focus();
}

function closeCreateKeyDialog() {
  elements.createKeyDialog.close();
}

async function createStringKey() {
  if (!state.connected) return;
  try {
    await api.createString({
      connectionId: state.activeConnectionId,
      db: state.activeDb,
      key: elements.newKeyName.value,
      value: elements.newKeyValue.value,
      ttl: Number(elements.newKeyTtl.value || 0)
    });
    elements.createKeyDialog.close();
    showToast("Key created");
    await scanKeys({ reset: true });
  } catch (error) {
    showToast(error.message || "Could not create key");
  }
}

async function saveStringValue() {
  const editor = document.querySelector("#stringValueEditor");
  if (!editor || !state.selectedValue) return;

  try {
    state.selectedValue = await api.saveString({
      connectionId: state.activeConnectionId,
      db: state.activeDb,
      key: state.selectedValue.meta.key,
      value: editor.value,
      keepTtl: true
    });
    showToast("String saved");
    renderInspector();
  } catch (error) {
    showToast(error.message || "Could not save string");
  }
}

async function saveHashField(index) {
  if (!state.selectedValue) return;
  const row = state.selectedValue.data.fields[Number(index)];
  const input = document.querySelector(`#hash_field_${index}`);
  if (!row || !input) return;

  try {
    state.selectedValue = await api.saveHashField({
      connectionId: state.activeConnectionId,
      db: state.activeDb,
      key: state.selectedValue.meta.key,
      field: row.field,
      value: input.value
    });
    showToast("Hash field saved");
    renderInspector();
  } catch (error) {
    showToast(error.message || "Could not save hash field");
  }
}

async function handleInspectorAction(action) {
  if (!state.selectedValue) return;
  const key = state.selectedValue.meta.key;

  if (action === "copy-key") {
    api.copyText(key);
    showToast("Key copied");
    return;
  }

  if (action === "rename") {
    const next = window.prompt("New key name", key);
    if (!next || next === key) return;
    try {
      state.selectedValue = await api.renameKey({
        connectionId: state.activeConnectionId,
        db: state.activeDb,
        key,
        newKey: next
      });
      state.selectedKey = next;
      await scanKeys({ reset: true });
      await inspectKey(next);
      showToast("Key renamed");
    } catch (error) {
      showToast(error.message || "Could not rename key");
    }
    return;
  }

  if (action === "ttl") {
    const current = state.selectedValue.meta.ttl > 0 ? state.selectedValue.meta.ttl : "";
    const value = window.prompt("TTL in seconds. Leave blank to persist.", current);
    if (value === null) return;
    try {
      const ttl = value.trim() === "" ? -1 : Number(value);
      const result = await api.setTtl({
        connectionId: state.activeConnectionId,
        db: state.activeDb,
        key,
        ttl
      });
      if (result.deleted) {
        state.selectedKey = null;
        state.selectedValue = null;
        await scanKeys({ reset: true });
      } else {
        state.selectedValue = result;
      }
      showToast("TTL updated");
      render();
    } catch (error) {
      showToast(error.message || "Could not update TTL");
    }
    return;
  }

  if (action === "delete") {
    openDeleteKeyDialog(key);
  }
}

function openDeleteKeyDialog(key) {
  state.pendingDeleteKey = key;
  elements.deleteKeyName.textContent = key;
  elements.confirmDeleteKeyBtn.disabled = false;
  elements.confirmDeleteKeyBtn.textContent = "Delete";
  elements.deleteKeyDialog.showModal();
}

function closeDeleteKeyDialog() {
  if (elements.confirmDeleteKeyBtn.disabled) return;
  state.pendingDeleteKey = null;
  elements.deleteKeyDialog.close();
}

async function deletePendingKey() {
  const key = state.pendingDeleteKey;
  if (!state.connected || !key) return;

  const originalText = elements.confirmDeleteKeyBtn.textContent;
  elements.confirmDeleteKeyBtn.disabled = true;
  elements.confirmDeleteKeyBtn.textContent = "Deleting...";

  try {
    const result = await api.deleteKey({
      connectionId: state.activeConnectionId,
      db: state.activeDb,
      key
    });
    if (Number(result?.deleted || 0) < 1) {
      throw new Error("Key was not deleted because it no longer exists.");
    }
    state.pendingDeleteKey = null;
    if (state.selectedKey === key) {
      state.selectedKey = null;
      state.selectedValue = null;
    }
    state.keys = state.keys.filter((item) => item.key !== key);
    elements.deleteKeyDialog.close();
    render();
    await refreshDatabases();
    await scanKeys({ reset: true });
    showToast("Key deleted");
  } catch (error) {
    showToast(error.message || "Could not delete key");
  } finally {
    elements.confirmDeleteKeyBtn.disabled = false;
    elements.confirmDeleteKeyBtn.textContent = originalText;
  }
}

function openStreamConsumerDialog(target) {
  if (!target?.key || !target.group || !target.consumer) return;
  state.pendingStreamConsumer = target;
  elements.streamConsumerKey.textContent = target.key;
  elements.streamConsumerGroup.textContent = target.group;
  elements.streamConsumerName.textContent = target.consumer;
  elements.streamConsumerPending.textContent = formatNumber(target.pending);
  elements.streamConsumerIdle.textContent = formatDurationMs(target.idle);
  elements.confirmStreamConsumerBtn.disabled = false;
  elements.confirmStreamConsumerBtn.textContent = "Clean";
  elements.streamConsumerDialog.showModal();
}

function closeStreamConsumerDialog() {
  if (elements.confirmStreamConsumerBtn.disabled) return;
  state.pendingStreamConsumer = null;
  elements.streamConsumerDialog.close();
}

async function cleanPendingStreamConsumer() {
  const target = state.pendingStreamConsumer;
  if (!state.connected || !target?.key || !target.group || !target.consumer) return;

  const originalText = elements.confirmStreamConsumerBtn.textContent;
  elements.confirmStreamConsumerBtn.disabled = true;
  elements.confirmStreamConsumerBtn.textContent = "Cleaning...";

  try {
    const result = await api.deleteStreamConsumer({
      connectionId: state.activeConnectionId,
      db: state.activeDb,
      key: target.key,
      group: target.group,
      consumer: target.consumer
    });
    state.pendingStreamConsumer = null;
    elements.streamConsumerDialog.close();
    await inspectKey(target.key);
    showToast(`Consumer cleaned. ${formatNumber(result?.removedPending || 0)} pending removed.`);
  } catch (error) {
    showToast(error.message || "Could not clean consumer");
  } finally {
    elements.confirmStreamConsumerBtn.disabled = false;
    elements.confirmStreamConsumerBtn.textContent = originalText;
  }
}

async function runCommand() {
  if (!state.connected) return;
  if (!state.workbenchOpen) setWorkbenchOpen(true);
  const raw = elements.commandInput.value.trim();
  if (!raw) {
    elements.commandInput.focus({ preventScroll: true });
    return;
  }

  elements.runCommandBtn.disabled = true;
  elements.commandOutput.textContent = "Running...";

  try {
    let result = await api.runCommand({
      connectionId: state.activeConnectionId,
      db: state.activeDb,
      raw
    });

    if (result.needsConfirmation) {
      const confirmed = window.confirm(`${result.command} is a dangerous command. Run it anyway?`);
      if (!confirmed) {
        elements.commandOutput.textContent = "Canceled.";
        return;
      }
      result = await api.runCommand({
        connectionId: state.activeConnectionId,
        db: state.activeDb,
        raw,
        allowDangerous: true
      });
    }

    elements.commandOutput.textContent = `${result.result}\n\n${result.durationMs} ms`;
    if (/^(del|set|hset|expire|persist|rename|flushdb|flushall)\b/i.test(raw)) {
      await refreshDatabases();
      await scanKeys({ reset: true });
    }
  } catch (error) {
    elements.commandOutput.textContent = error.message || "Command failed";
  } finally {
    elements.runCommandBtn.disabled = false;
    renderKeyspaceControls();
  }
}

function setLoading(loading) {
  state.loading = loading;
  renderKeyspaceControls();
}

function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add("visible");
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => {
    elements.toast.classList.remove("visible");
  }, 3200);
}

function showKeyTooltip(text, anchor) {
  if (!text || !anchor) return;

  elements.keyTooltip.textContent = text;
  elements.keyTooltip.classList.add("visible");
  elements.keyTooltip.setAttribute("aria-hidden", "false");
  positionKeyTooltip(anchor);
}

function positionKeyTooltip(anchor) {
  if (!elements.keyTooltip.classList.contains("visible")) return;

  const margin = 12;
  const gap = 8;
  const anchorRect = anchor.getBoundingClientRect();
  const containerRect = anchor.closest(".key-table-shell")?.getBoundingClientRect();
  const rightLimit = Math.min(containerRect?.right || window.innerWidth, window.innerWidth - margin);
  const availableWidth = Math.max(260, Math.min(640, rightLimit - anchorRect.left - margin));
  elements.keyTooltip.style.maxWidth = `${availableWidth}px`;

  const rect = elements.keyTooltip.getBoundingClientRect();
  let left = anchorRect.left;
  let top = anchorRect.bottom + gap;

  if (left + rect.width > rightLimit) {
    left = Math.max(margin, rightLimit - rect.width);
  }
  if (left < margin) {
    left = margin;
  }
  if (top + rect.height + margin > window.innerHeight) {
    top = Math.max(margin, anchorRect.top - rect.height - gap);
  }

  elements.keyTooltip.style.left = `${left}px`;
  elements.keyTooltip.style.top = `${top}px`;
}

function hideKeyTooltip() {
  elements.keyTooltip.classList.remove("visible");
  elements.keyTooltip.setAttribute("aria-hidden", "true");
}

function formatNumber(value) {
  return new Intl.NumberFormat().format(Number(value || 0));
}

function formatBytes(bytes) {
  if (bytes === null || bytes === undefined || Number.isNaN(Number(bytes))) return "n/a";
  const value = Number(bytes);
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function formatTtl(ttl) {
  if (ttl === -2) return "missing";
  if (ttl === -1) return "no expiry";
  if (ttl === null || ttl === undefined) return "n/a";
  const seconds = Number(ttl);
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}d`;
}

function formatDurationMs(value) {
  const ms = numberValue(value);
  if (ms < 1000) return `${ms}ms`;
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const restSeconds = seconds % 60;
  if (minutes < 60) return `${minutes}m ${restSeconds}s`;
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  if (hours < 24) return `${hours}h ${restMinutes}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

function numberValue(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function stringValue(value, fallback = "") {
  if (value === null || value === undefined || value === "") return fallback;
  return String(value);
}

function streamConsumers(group) {
  return Array.isArray(group?.consumers) ? group.consumers : [];
}

function consumerIdleMs(consumer) {
  const inactive = Number(consumer?.inactive);
  if (Number.isFinite(inactive)) return inactive;
  return numberValue(consumer?.idle);
}

function isStreamConsumerStale(consumer) {
  return consumerIdleMs(consumer) >= 5 * 60 * 1000;
}

function tryPrettyJson(value) {
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return null;
  }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttr(value) {
  return escapeHtml(value);
}
