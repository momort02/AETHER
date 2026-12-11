const state = {
  page: "dashboard",
  roots: [],
  rootId: "",
  currentPath: "",
  searchTerm: "",
  searchResults: null,
  statuses: {},
  aiModels: null,
  aiError: "",
  aiModel: "",
  aiMessages: [],
  aiLoading: false,
  largeFilesMinBytes: 100 * 1024 * 1024,
  toastTimer: null,
  pollTimer: null,
};

const pageNames = {
  dashboard: "Vue d’ensemble",
  explorer: "Explorateur",
  storage: "Stockage",
  assistant: "Assistant IA",
  duplicates: "Doublons",
  devices: "Appareils",
  history: "Historique",
  settings: "Paramètres",
};

const content = document.querySelector("#page-content");
const searchInput = document.querySelector("#global-search");
const toast = document.querySelector("#toast");

async function api(path, options = {}) {
  const response = await fetch(path, options);
  if (!response.ok) {
    const message = (await response.text()).trim();
    throw new Error(message || `Erreur HTTP ${response.status}`);
  }
  return response.json();
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
}

function formatBytes(bytes) {
  if (!Number.isFinite(Number(bytes)) || Number(bytes) <= 0) return "0 o";
  const units = ["o", "Ko", "Mo", "Go", "To"];
  let value = Number(bytes);
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(value)} ${units[unit]}`;
}

function formatDate(timestamp) {
  if (!timestamp) return "—";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(timestamp * 1000));
}

function showToast(message, isError = false) {
  toast.textContent = message;
  toast.classList.toggle("error", isError);
  toast.classList.add("visible");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toast.classList.remove("visible"), 3500);
}

function currentRoot() {
  return state.roots.find((root) => root.id === state.rootId);
}

function rootSelect() {
  return `<select id="root-select" class="select-control" aria-label="Choisir un stockage">${state.roots
    .map((root) => `<option value="${escapeHtml(root.id)}" ${root.id === state.rootId ? "selected" : ""}>${escapeHtml(root.label)}</option>`)
    .join("")}</select>`;
}

function fileSymbol(file) {
  if (file.is_directory) return '<span class="file-symbol folder-symbol">DIR</span>';
  const extension = file.extension || "FILE";
  return `<span class="file-symbol">${escapeHtml(extension.slice(0, 4))}</span>`;
}

function fileTable(files, options = {}) {
  if (!files.length) {
    return `<div class="empty-state"><strong>${options.emptyTitle || "Aucun fichier à afficher"}</strong>${options.emptyText || "Indexez ce stockage ou modifiez votre recherche."}</div>`;
  }

  const rows = files.map((file) => {
    const canOpen = options.explorer && file.is_directory;
    const nameCell = `<div class="file-name-cell">${fileSymbol(file)}<span>${escapeHtml(file.name)}${options.showPath ? `<small class="file-subpath">${escapeHtml(file.path)}</small>` : ""}</span></div>`;
    return `<tr class="${canOpen ? "openable" : ""}" ${canOpen ? `data-open-path="${encodeURIComponent(file.path)}"` : ""}>
      <td>${nameCell}</td>
      <td>${file.is_directory ? "Dossier" : escapeHtml((file.extension || "Fichier").toUpperCase())}</td>
      <td>${file.is_directory ? "—" : formatBytes(file.size)}</td>
      <td>${formatDate(file.modified)}</td>
      ${options.actions ? `<td class="file-actions">${file.is_directory ? "—" : `<button class="text-button" data-file-action="rename" data-file-path="${encodeURIComponent(file.path)}" data-file-name="${escapeHtml(file.name)}">Renommer</button><button class="text-button" data-file-action="copy" data-file-path="${encodeURIComponent(file.path)}" data-file-name="${escapeHtml(file.name)}">Copier</button><button class="text-button" data-file-action="move" data-file-path="${encodeURIComponent(file.path)}" data-file-name="${escapeHtml(file.name)}">Déplacer</button>`}</td>` : ""}
    </tr>`;
  }).join("");

  return `<div class="table-wrap"><table class="file-table">
    <thead><tr><th>Nom</th><th>Type</th><th>Taille</th><th>Modifié</th>${options.actions ? "<th>Actions</th>" : ""}</tr></thead>
    <tbody>${rows}</tbody>
  </table></div>`;
}

async function getStatus(rootId) {
  try {
    const status = await api(`/api/index/status?root=${encodeURIComponent(rootId)}`);
    state.statuses[rootId] = status;
    return status;
  } catch (error) {
    showToast(`Impossible de lire l’état de l’indexation : ${error.message}`, true);
    throw error;
  }
}

async function getStats(rootId) {
  return api(`/api/stats?root=${encodeURIComponent(rootId)}`);
}

function indexButton(status) {
  return `<button class="button" data-action="index" ${status?.running ? "disabled" : ""}>
    ${status?.running ? '<span class="spinner"></span>Indexation…' : "↻ Indexer maintenant"}
  </button>`;
}

async function renderDashboard() {
  const selectedRoot = currentRoot();
  const [stats, status] = await Promise.all([getStats(state.rootId), getStatus(state.rootId)]);
  const allStats = await Promise.all(state.roots.map(async (root) => {
    try {
      const [rootStats, rootStatus] = await Promise.all([getStats(root.id), getStatus(root.id)]);
      return { root, stats: rootStats, status: rootStatus };
    } catch {
      return { root, stats: null, status: null };
    }
  }));
  const activeRoots = allStats.filter((item) => item.stats?.indexed_files > 0);
  const totalFiles = allStats.reduce((sum, item) => sum + (item.stats?.indexed_files || 0), 0);
  const totalBytes = allStats.reduce((sum, item) => sum + (item.stats?.indexed_bytes || 0), 0);
  const storageRows = allStats.map(({ root, stats: rootStats }) => {
    const bytes = rootStats?.indexed_bytes || 0;
    const share = totalBytes ? Math.max(2, Math.round(bytes / totalBytes * 100)) : 0;
    return `<div class="storage-row"><span class="drive-icon">▣</span><div class="storage-row-main">
      <div class="storage-row-title"><strong>${escapeHtml(root.label)}</strong><span>${formatBytes(bytes)}</span></div>
      <div class="progress-track"><div class="progress-fill" style="width:${share}%"></div></div>
      <div class="storage-caption"><span>${escapeHtml(root.path)}</span><span>${rootStats?.indexed_files || 0} fichiers indexés</span></div>
    </div></div>`;
  }).join("");

  const latestFiles = await api(`/api/files?root=${encodeURIComponent(state.rootId)}`)
    .then((files) => files.filter((file) => !file.is_directory).sort((a, b) => (b.modified || 0) - (a.modified || 0)).slice(0, 5))
    .catch(() => []);
  const recentRows = latestFiles.map((file) => `<tr><td class="file-name-cell">${fileSymbol(file)}<span>${escapeHtml(file.name)}<small class="file-subpath">${escapeHtml(file.path)}</small></span></td><td>${escapeHtml((file.extension || "Fichier").toUpperCase())}</td><td>${formatBytes(file.size)}</td><td>${formatDate(file.modified)}</td></tr>`).join("");
  const indexedMessage = status.running ? "Indexation en cours" : `${stats.indexed_files} fichiers indexés`;
  const statusNote = status.error ? `Erreur : ${status.error}` : status.running ? `${status.indexed} éléments parcourus` : "Données conservées localement";

  content.innerHTML = `
    <div class="page-heading">
      <div><div class="eyebrow">Votre espace</div><h1>Vue d’ensemble</h1><p class="page-description">Vos fichiers et stockages, réunis dans un espace local et privé.</p></div>
      <div class="toolbar">${rootSelect()}${indexButton(status)}</div>
    </div>
    <div class="metric-grid">
      <article class="metric-card"><div class="metric-top">Stockages connectés<span class="metric-icon">▣</span></div><div class="metric-value">${state.roots.length}</div><div class="metric-note">Disponibles sur cet appareil</div></article>
      <article class="metric-card"><div class="metric-top">Fichiers indexés<span class="metric-icon">▤</span></div><div class="metric-value">${totalFiles.toLocaleString("fr-FR")}</div><div class="metric-note">${escapeHtml(indexedMessage)} — ${escapeHtml(selectedRoot.label)}</div></article>
      <article class="metric-card"><div class="metric-top">Espace indexé<span class="metric-icon">◫</span></div><div class="metric-value">${formatBytes(totalBytes)}</div><div class="metric-note">Taille cumulée des fichiers connus</div></article>
      <article class="metric-card"><div class="metric-top">État du moteur<span class="metric-icon">✳</span></div><div class="metric-value" style="font-size:19px">${status.error ? "À vérifier" : status.running ? "Analyse…" : "Opérationnel"}</div><div class="metric-note">${escapeHtml(statusNote)}</div></article>
    </div>
    <div class="dashboard-grid">
      <section class="panel"><div class="panel-heading"><div><h2>Stockages</h2><p>Index local par espace</p></div><button class="text-button" data-page="storage">Voir le détail →</button></div><div class="storage-list">${storageRows}</div></section>
      <section class="panel"><div class="panel-heading"><div><h2>Activité du moteur</h2><p>État actuel d’AETHER</p></div></div>
        <div class="activity-list">
          <div class="activity-item"><span class="activity-icon">${status.running ? "↻" : "✓"}</span><div><strong>${status.running ? "Indexation en cours" : "Moteur de fichiers prêt"}</strong><small>${escapeHtml(statusNote)}</small></div><span class="activity-time">Maintenant</span></div>
          <div class="activity-item"><span class="activity-icon purple">◈</span><div><strong>Traitement local</strong><small>Aucune donnée envoyée vers le cloud</small></div><span class="activity-time">Privé</span></div>
          <div class="activity-item"><span class="activity-icon purple">⌕</span><div><strong>Recherche par nom</strong><small>${activeRoots.length} stockage(s) avec un index</small></div><span class="activity-time">Prêt</span></div>
        </div>
      </section>
    </div>
    <section class="panel recent-panel"><div class="panel-heading"><div><h2>Fichiers récemment modifiés</h2><p>Éléments visibles à la racine de ${escapeHtml(selectedRoot.label)}</p></div><button class="text-button" data-page="explorer">Ouvrir l’explorateur →</button></div>
      ${recentRows ? `<div class="table-wrap"><table class="file-table"><thead><tr><th>Nom</th><th>Type</th><th>Taille</th><th>Modifié</th></tr></thead><tbody>${recentRows}</tbody></table></div>` : '<div class="empty-state"><strong>Aucun fichier récent visible</strong>Indexez le stockage ou ouvrez l’explorateur.</div>'}
    </section>`;
}

function breadcrumbPath() {
  const parts = state.currentPath.split(/[\\/]/).filter(Boolean);
  let path = "";
  const crumbs = [`<button data-path="">Racine</button>`];
  parts.forEach((part) => {
    path = path ? `${path}/${part}` : part;
    crumbs.push(`<span>/</span><button data-path="${encodeURIComponent(path)}">${escapeHtml(part)}</button>`);
  });
  return crumbs.join("");
}

async function renderExplorer() {
  const params = new URLSearchParams({ root: state.rootId, path: state.currentPath });
  let files;
  let summary = "";
  if (state.searchResults !== null) {
    files = state.searchResults;
    summary = `<div class="search-summary">${files.length} résultat(s) pour « ${escapeHtml(state.searchTerm)} » — recherche dans l’index</div>`;
  } else {
    files = await api(`/api/files?${params}`);
  }
  const status = await getStatus(state.rootId);
  content.innerHTML = `
    <div class="page-heading">
      <div><div class="eyebrow">Fichiers</div><h1>Explorateur</h1><p class="page-description">Parcourez vos dossiers et recherchez dans les fichiers indexés.</p></div>
      <div class="toolbar">${rootSelect()}${indexButton(status)}<button class="button button-secondary" data-action="create-directory">+ Nouveau dossier</button></div>
    </div>
    <section class="panel">
      <div class="explorer-toolbar">
        <div class="breadcrumbs-path">${breadcrumbPath()}</div>
        <input id="explorer-filter" class="explorer-filter" type="search" placeholder="Rechercher dans l’index…" value="${state.searchResults !== null ? escapeHtml(state.searchTerm) : ""}">
      </div>
      ${summary}${fileTable(files, { explorer: state.searchResults === null, actions: state.searchResults === null, showPath: state.searchResults !== null, emptyTitle: state.searchResults !== null ? "Aucun résultat" : "Ce dossier est vide", emptyText: state.searchResults !== null ? "Essayez un autre nom ou indexez d’abord ce stockage." : "Aucun fichier ou dossier dans cet emplacement."})}
    </section>
    <p class="page-description" style="margin-top:12px">Les recherches portent sur les noms des fichiers déjà présents dans l’index.</p>`;
}

async function renderStorage() {
  const summaries = await Promise.all(state.roots.map(async (root) => {
    const [stats, status] = await Promise.all([getStats(root.id), getStatus(root.id)]);
    return { root, stats, status };
  }));
  const selected = summaries.find((item) => item.root.id === state.rootId);
  const largestFiles = selected.stats.largest_files.map((file) => `<div class="largest-item">${fileSymbol(file)}<span><strong style="font-size:9px">${escapeHtml(file.name)}</strong><small class="file-subpath">${escapeHtml(file.path)}</small></span><span class="largest-size">${formatBytes(file.size)}</span></div>`).join("");
  const largeFiles = await api(`/api/files/large?${new URLSearchParams({ root: state.rootId, min_bytes: String(state.largeFilesMinBytes) })}`);

  content.innerHTML = `
    <div class="page-heading"><div><div class="eyebrow">Analyse locale</div><h1>Stockage</h1><p class="page-description">Consultez les données indexées pour chaque espace accessible.</p></div><div class="toolbar">${rootSelect()}${indexButton(selected.status)}</div></div>
    <div class="storage-overview">
      <section class="storage-card"><h2>${escapeHtml(selected.root.label)}</h2><p>${escapeHtml(selected.root.path)}</p><div class="storage-big-number">${formatBytes(selected.stats.indexed_bytes)}</div><p>Taille cumulée des fichiers indexés — ce n’est pas la capacité totale du disque.</p>
        <div class="storage-breakdown"><div class="breakdown-row"><span>Fichiers indexés</span><strong>${selected.stats.indexed_files.toLocaleString("fr-FR")}</strong></div><div class="breakdown-row"><span>État de l’indexation</span><strong>${selected.status.running ? "En cours" : selected.status.error ? "Erreur" : selected.stats.indexed_files ? "À jour" : "À indexer"}</strong></div></div>
      </section>
      <section class="panel"><div class="panel-heading"><div><h2>Fichiers les plus volumineux</h2><p>Parmi les fichiers indexés</p></div></div><div class="largest-list">${largestFiles || '<div class="empty-state"><strong>Pas encore de données</strong>Lancez une indexation pour analyser les fichiers.</div>'}</div></section>
    </div>
    <section class="panel recent-panel"><div class="panel-heading"><div><h2>Fichiers volumineux</h2><p>Filtrez les fichiers indexés par taille minimale</p></div><select id="large-files-threshold" class="select-control" aria-label="Taille minimale">
      <option value="10485760" ${state.largeFilesMinBytes === 10 * 1024 * 1024 ? "selected" : ""}>10 Mo et plus</option>
      <option value="104857600" ${state.largeFilesMinBytes === 100 * 1024 * 1024 ? "selected" : ""}>100 Mo et plus</option>
      <option value="1073741824" ${state.largeFilesMinBytes === 1024 * 1024 * 1024 ? "selected" : ""}>1 Go et plus</option>
    </select></div>${fileTable(largeFiles, { showPath: true, emptyTitle: "Aucun fichier au-dessus de ce seuil", emptyText: "Indexez à nouveau le stockage si ces résultats ne sont pas à jour."})}</section>
    <div class="storage-cards-grid">${summaries.map(({ root, stats, status }) => `<article class="mini-storage"><div class="mini-storage-title"><span class="drive-icon">▣</span><span><strong>${escapeHtml(root.label)}</strong><small>${escapeHtml(root.path)}</small></span></div><div class="progress-track"><div class="progress-fill" style="width:${stats.indexed_files ? "100" : "0"}%"></div></div><div class="storage-caption"><span>${stats.indexed_files.toLocaleString("fr-FR")} fichiers</span><span>${status.running ? "Indexation…" : formatBytes(stats.indexed_bytes)}</span></div></article>`).join("")}</div>`;
}

async function renderAssistant() {
  if (state.aiModels === null && !state.aiError) {
    try {
      const result = await api("/api/assistant/models");
      state.aiModels = result.models;
      if (!state.aiModel || !state.aiModels.includes(state.aiModel)) {
        state.aiModel = state.aiModels[0] || "";
      }
    } catch (error) {
      state.aiError = error.message;
    }
  }

  const modelOptions = (state.aiModels || []).map((model) =>
    `<option value="${escapeHtml(model)}" ${model === state.aiModel ? "selected" : ""}>${escapeHtml(model)}</option>`,
  ).join("");
  const chatMessages = state.aiMessages.map((message) => `<article class="chat-message ${message.role === "user" ? "user" : "assistant"}">
    <span class="chat-avatar">${message.role === "user" ? "A" : "✳"}</span>
    <div class="chat-message-body"><small>${message.role === "user" ? "Vous" : "AETHER"}</small><div class="chat-bubble">${escapeHtml(message.content)}</div>
      ${message.results?.length ? `<div class="assistant-results">${message.results.map((file) => `<button class="assistant-result" data-open-file="${encodeURIComponent(file.path)}" data-is-directory="${file.is_directory}">
        ${fileSymbol(file)}<span><strong>${escapeHtml(file.name)}</strong><small>${escapeHtml(file.path)} · ${formatBytes(file.size)}</small></span><span class="result-open">Ouvrir →</span>
      </button>`).join("")}</div>` : ""}
    </div>
  </article>`).join("");
  const connectionState = state.aiError
    ? `<div class="callout assistant-setup-error"><span class="callout-symbol">!</span><div><strong>Connexion à Ollama impossible</strong>${escapeHtml(state.aiError)}<br><br>Démarrez Ollama dans le Codespace, puis installez un petit modèle, par exemple : <code>ollama pull llama3.2:1b</code><br><button class="text-button" data-action="refresh-ai">Réessayer</button></div></div>`
    : state.aiModels?.length
      ? `<div class="assistant-connection"><span class="status-dot"></span>Ollama · ${state.aiModels.length} modèle(s) disponible(s)</div>`
      : `<div class="callout assistant-setup-error"><span class="callout-symbol">!</span><div><strong>Aucun modèle Ollama installé</strong>Installez un modèle dans le Codespace, par exemple avec <code>ollama pull llama3.2:1b</code>.<br><button class="text-button" data-action="refresh-ai">Actualiser les modèles</button></div></div>`;

  content.innerHTML = `
    <div class="page-heading"><div><div class="eyebrow">Intelligence locale</div><h1>Assistant IA</h1><p class="page-description">Posez vos questions à un modèle local exécuté par Ollama.</p></div><div class="toolbar">${rootSelect()}</div></div>
    <section class="assistant-layout">
      <div class="panel assistant-chat-panel">
        <div class="panel-heading"><div><h2>Conversation</h2><p>Contexte : ${escapeHtml(currentRoot().label)} · connecté à l’instance Ollama configurée</p></div><button class="text-button" data-action="clear-chat" ${state.aiMessages.length ? "" : "disabled"}>Effacer</button></div>
        <div class="chat-messages" id="chat-messages">
          ${chatMessages || `<div class="assistant-welcome"><span class="assistant-welcome-mark">✳</span><h2>Bonjour, je suis AETHER.</h2><p>Je peux répondre à vos questions sur le projet et les statistiques générales de l’index sélectionné. Je ne peux pas lire le contenu des documents ni effectuer des opérations sur les fichiers.</p>
            <div class="suggestion-list"><button class="suggestion" data-prompt="Combien de fichiers sont indexés ?">Combien de fichiers sont indexés ?</button><button class="suggestion" data-prompt="Trouve les fichiers PDF de cours">Trouve les fichiers PDF</button></div></div>`}
          ${state.aiLoading ? '<article class="chat-message assistant"><span class="chat-avatar">✳</span><div class="chat-message-body"><small>AETHER</small><div class="chat-bubble typing"><span></span><span></span><span></span></div></div></article>' : ""}
        </div>
        <form id="assistant-form" class="chat-composer">
          <textarea id="assistant-prompt" rows="2" maxlength="4000" placeholder="Pose une question ou demande « trouve les fichiers PDF »" ${state.aiLoading ? "disabled" : ""}></textarea>
          <div class="composer-footer"><span>Entrée pour envoyer · Maj+Entrée pour une nouvelle ligne</span><button class="button" type="submit" ${state.aiLoading ? "disabled" : ""}>Envoyer <span>↑</span></button></div>
        </form>
      </div>
      <aside class="assistant-side">
        <section class="panel"><div class="panel-heading"><div><h2>Configuration</h2><p>Modèle de langage local</p></div></div><div class="assistant-config">
          ${connectionState}
          <label class="field-label" for="assistant-model">Modèle</label>
          <select id="assistant-model" class="select-control" ${state.aiModels?.length ? "" : "disabled"}>${modelOptions || '<option value="">Aucun modèle disponible</option>'}</select>
          <div class="assistant-privacy"><span>◈</span><p>Les messages sont transmis uniquement au serveur Ollama configuré. Le contexte contient des statistiques, jamais le contenu des fichiers.</p></div>
        </div></section>
        <section class="panel assistant-capabilities"><div class="panel-heading"><div><h2>Capacités</h2><p>Fonctions disponibles</p></div></div><div class="assistant-cap-list"><div><span class="cap-check">✓</span>Conversation avec un modèle local</div><div><span class="cap-check">✓</span>Statistiques de l’index sélectionné</div><div><span class="cap-check">✓</span>Recherche par nom et mots-clés</div><div><span class="cap-off">–</span>Lecture ou modification par l’IA</div></div></section>
      </aside>
    </section>`;
  const messageList = document.querySelector("#chat-messages");
  messageList.scrollTop = messageList.scrollHeight;
}

function renderDevices() {
  content.innerHTML = `
    <div class="page-heading"><div><div class="eyebrow">Connexions</div><h1>Appareils</h1><p class="page-description">Stockages locaux détectés par cette instance d’AETHER.</p></div></div>
    <div class="storage-cards-grid">${state.roots.map((root) => `<article class="device-card"><div class="device-header"><span class="device-avatar">▣</span><span><strong>${escapeHtml(root.label)}</strong><small><span class="status-dot" style="display:inline-block;margin-right:5px"></span>Accessible localement</small></span></div><div class="callout" style="padding:10px"><span class="callout-symbol">⌂</span><span>${escapeHtml(root.path)}</span></div><div class="device-meta"><span>Stockage local</span><span>En ligne</span></div></article>`).join("")}</div>
    <div class="callout" style="margin-top:15px"><span class="callout-symbol">ⓘ</span><div><strong>Connectivité multi-appareils à venir</strong>Les agents Android, Windows distants et NAS ne sont pas encore implémentés. Seuls les stockages annoncés par le moteur local apparaissent ici.</div></div>`;
}

async function renderDuplicates() {
  const [groups, status] = await Promise.all([
    api(`/api/files/duplicates?root=${encodeURIComponent(state.rootId)}`),
    getStatus(state.rootId),
  ]);
  const savedBytes = groups.reduce((sum, group) => sum + group.wasted_bytes, 0);
  const groupCards = groups.map((group, index) => `<article class="duplicate-card">
    <div class="duplicate-card-heading"><div><strong>Groupe ${index + 1}</strong><small>${group.files.length} fichiers identiques · ${formatBytes(group.size)} chacun</small></div><span class="duplicate-waste">Potentiel : ${formatBytes(group.wasted_bytes)}</span></div>
    <div class="duplicate-file-list">${group.files.map((file) => `<div class="duplicate-file">${fileSymbol(file)}<span><strong>${escapeHtml(file.name)}</strong><small class="file-subpath">${escapeHtml(file.path)}</small></span><button class="text-button" data-open-file="${encodeURIComponent(file.path)}">Explorer</button></div>`).join("")}</div>
  </article>`).join("");
  content.innerHTML = `
    <div class="page-heading"><div><div class="eyebrow">Analyse BLAKE3</div><h1>Doublons</h1><p class="page-description">Fichiers au contenu identique dans l’index. AETHER ne supprime rien automatiquement.</p></div><div class="toolbar">${rootSelect()}${indexButton(status)}</div></div>
    <div class="metric-grid"><article class="metric-card"><div class="metric-top">Groupes détectés<span class="metric-icon">≋</span></div><div class="metric-value">${groups.length}</div><div class="metric-note">Empreintes identiques</div></article><article class="metric-card"><div class="metric-top">Copies redondantes<span class="metric-icon">◈</span></div><div class="metric-value">${groups.reduce((sum, group) => sum + group.files.length - 1, 0)}</div><div class="metric-note">Fichiers en trop estimés</div></article><article class="metric-card"><div class="metric-top">Espace potentiellement récupérable<span class="metric-icon">◫</span></div><div class="metric-value">${formatBytes(savedBytes)}</div><div class="metric-note">Estimation; aucune suppression effectuée</div></article></div>
    <div class="callout" style="margin-top:14px"><span class="callout-symbol">ⓘ</span><div><strong>Empreintes calculées localement</strong>${status.running ? "L’indexation est en cours." : "Relance l’indexation pour calculer les empreintes des fichiers existants."} AETHER lit les fichiers localement pour les comparer; leur contenu n’est ni conservé ni transmis à Ollama. Les fichiers illisibles ne sont pas inclus.</div></div>
    <div class="duplicate-list">${groupCards || '<section class="panel"><div class="empty-state"><strong>Aucun doublon indexé</strong>Une nouvelle indexation est nécessaire pour comparer le contenu des fichiers.</div></section>'}</div>`;
}

async function renderHistory() {
  const items = await api(`/api/history?root=${encodeURIComponent(state.rootId)}`);
  const labels = { create_directory: "Création de dossier", rename: "Renommage", copy: "Copie", move: "Déplacement" };
  const rows = items.map((item) => `<tr>
    <td>${escapeHtml(labels[item.action] || item.action)}</td>
    <td>${escapeHtml(item.source_path || "—")}</td>
    <td>${escapeHtml(item.destination_path)}</td>
    <td>${formatDate(item.created_at)}</td>
    <td>${item.undone ? '<span class="operation-undone">Annulée</span>' : `<button class="text-button" data-undo-operation="${item.id}" data-operation-destination="${encodeURIComponent(item.destination_path)}">Annuler</button>`}</td>
  </tr>`).join("");
  content.innerHTML = `
    <div class="page-heading"><div><div class="eyebrow">Traçabilité</div><h1>Historique</h1><p class="page-description">Opérations récentes sur les fichiers de ce stockage.</p></div><div class="toolbar">${rootSelect()}</div></div>
    <section class="panel">${items.length ? `<div class="table-wrap"><table class="file-table history-table"><thead><tr><th>Action</th><th>Source</th><th>Destination</th><th>Date</th><th>État</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="empty-state"><strong>Aucune opération enregistrée</strong>Les actions effectuées dans l’Explorateur apparaîtront ici.</div>'}</section>
    <p class="page-description" style="margin-top:12px">L’annulation est refusée si le chemin d’origine est occupé, si la copie a été modifiée ou si le dossier créé n’est pas vide.</p>`;
}

function renderSettings() {
  content.innerHTML = `
    <div class="page-heading"><div><div class="eyebrow">Préférences</div><h1>Paramètres</h1><p class="page-description">État des fonctions de sécurité et de confidentialité actuellement prises en charge.</p></div></div>
    <section class="panel"><div class="panel-heading"><div><h2>Sécurité & autonomie</h2><p>Les réglages ci-dessous décrivent les capacités actuelles.</p></div></div><div class="settings-list" style="padding:0 17px">
      <div class="setting-row"><span><strong>Niveau d’autonomie</strong><small>Aucune action sur vos fichiers n’est exécutée automatiquement.</small></span><span class="setting-value">Lecture seule</span></div>
      <div class="setting-row"><span><strong>Suppression de fichiers</strong><small>Cette fonction n’est pas exposée par l’API actuelle.</small></span><span class="setting-value">Désactivée</span></div>
      <div class="setting-row"><span><strong>Traitement des données</strong><small>Index et recherches gérés par le moteur sur cette machine.</small></span><span class="setting-value">Local</span></div>
      <div class="setting-row"><span><strong>Assistant IA / Ollama</strong><small>Conversation locale facultative; recherche par mots-clés directement dans l’index.</small></span><span class="setting-value">Disponible</span></div>
      <div class="setting-row"><span><strong>Authentification réseau</strong><small>L’API de développement écoute uniquement sur 127.0.0.1.</small></span><span class="setting-value">Local uniquement</span></div>
    </div></section>
    <div class="callout" style="margin-top:14px"><span class="callout-symbol">ⓘ</span><div><strong>Prototype en développement</strong>Les contrôles d’autonomie configurables et l’historique des transactions ne sont pas encore implémentés. Cette interface n’active aucune permission.</div></div>`;
}

async function renderPage() {
  document.querySelector("#page-crumb").textContent = pageNames[state.page];
  document.querySelectorAll(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.page === state.page));
  content.innerHTML = '<div class="loading-state"><span class="spinner"></span>Chargement…</div>';
  try {
    if (state.page === "dashboard") await renderDashboard();
    else if (state.page === "explorer") await renderExplorer();
    else if (state.page === "storage") await renderStorage();
    else if (state.page === "assistant") await renderAssistant();
    else if (state.page === "duplicates") await renderDuplicates();
    else if (state.page === "devices") renderDevices();
    else if (state.page === "history") await renderHistory();
    else if (state.page === "settings") renderSettings();
  } catch (error) {
    content.innerHTML = `<section class="panel"><div class="empty-state"><strong>Impossible de charger cette vue</strong>${escapeHtml(error.message)}</div></section>`;
    showToast(error.message, true);
  }
}

async function searchFiles(term) {
  const query = term.trim();
  if (!query) return;
  state.page = "explorer";
  state.searchTerm = query;
  state.currentPath = "";
  state.searchResults = await api(`/api/search?${new URLSearchParams({ root: state.rootId, q: query })}`);
  searchInput.value = query;
  await renderPage();
}

async function startIndexing() {
  try {
    const status = await api(`/api/index/start?root=${encodeURIComponent(state.rootId)}`, { method: "POST" });
    state.statuses[state.rootId] = status;
    showToast("Indexation démarrée.");
    await renderPage();
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.pollTimer = setInterval(async () => {
      try {
        const latest = await getStatus(state.rootId);
        if (!latest.running) {
          clearInterval(state.pollTimer);
          state.pollTimer = null;
          if (latest.error) showToast(`Échec de l’indexation : ${latest.error}`, true);
          else showToast(`Indexation terminée : ${latest.indexed.toLocaleString("fr-FR")} éléments.`);
        }
        await renderPage();
      } catch {
        clearInterval(state.pollTimer);
        state.pollTimer = null;
      }
    }, 1500);
  } catch (error) {
    showToast(`Impossible de démarrer l’indexation : ${error.message}`, true);
  }
}

function assistantSearchTerms(message) {
  const normalize = (value) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const normalized = normalize(message);
  if (!/\b(cherche|chercher|recherche|rechercher|trouve|trouver|retrouve|retrouver|affiche|afficher|montre|montrer|liste|lister)\b/.test(normalized)) {
    return null;
  }
  const ignored = new Set([
    "cherche", "chercher", "recherche", "rechercher", "trouve", "trouver", "retrouve", "retrouver",
    "affiche", "afficher", "montre", "montrer", "liste", "lister", "peux", "peut", "tu", "moi",
    "les", "des", "du", "de", "la", "le", "un", "une", "mes", "mon", "ma", "dans", "pour",
    "fichier", "fichiers", "document", "documents", "dossier", "dossiers", "photo", "photos",
    "video", "videos", "image", "images", "par", "nom", "please", "find", "show", "the", "a",
    "an", "my", "in", "of", "for", "where",
  ]);
  const terms = (message.match(/[\p{L}\p{N}._-]+/gu) || [])
    .filter((term) => !ignored.has(normalize(term)) && normalize(term).length > 1)
    .slice(0, 8);
  return terms.length ? terms : null;
}

async function sendAssistantMessage(message) {
  const content = message.trim();
  if (!content || state.aiLoading) return;

  state.aiMessages.push({ role: "user", content });
  state.aiLoading = true;
  await renderPage();

  try {
    const terms = assistantSearchTerms(content);
    if (terms) {
      const results = await api(`/api/search?${new URLSearchParams({ root: state.rootId, q: terms.join(" ") })}`);
      state.aiMessages.push({
        role: "assistant",
        content: results.length
          ? `${results.length} résultat(s) trouvé(s) dans les noms et chemins indexés.`
          : "Je n’ai trouvé aucun fichier correspondant dans l’index. Vérifie que le stockage a été indexé ou essaie d’autres mots-clés.",
        results,
      });
    } else {
      if (!state.aiModels?.length) {
        throw new Error("Ollama n’est pas connecté. La recherche fonctionne toutefois avec une demande comme « trouve les fichiers PDF ».");
      }
      const result = await api("/api/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          root: state.rootId,
          model: state.aiModel,
          messages: state.aiMessages.slice(-20),
        }),
      });
      state.aiMessages.push({ role: "assistant", content: result.message });
    }
  } catch (error) {
    state.aiMessages.push({ role: "assistant", content: `Je n’ai pas pu répondre : ${error.message}` });
  } finally {
    state.aiLoading = false;
    await renderPage();
  }
}

async function submitFileOperation(action, payload, confirmation) {
  if (!window.confirm(confirmation)) return;
  try {
    await api("/api/files/operations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ root: state.rootId, action, ...payload }),
    });
    showToast("Opération effectuée et ajoutée à l’historique.");
    await renderPage();
  } catch (error) {
    showToast(`Opération impossible : ${error.message}`, true);
  }
}

async function createDirectory() {
  const name = window.prompt("Nom du nouveau dossier :");
  if (name === null || !name.trim()) return;
  await submitFileOperation(
    "create_directory",
    { path: state.currentPath, name: name.trim() },
    `Créer le dossier « ${name.trim()} » dans « ${state.currentPath || "Racine"} » ?`,
  );
}

async function handleFileOperationButton(button) {
  const action = button.dataset.fileAction;
  const path = decodeURIComponent(button.dataset.filePath);
  const originalName = button.dataset.fileName;
  if (action === "rename") {
    const name = window.prompt("Nouveau nom :", originalName);
    if (name === null || !name.trim() || name.trim() === originalName) return;
    await submitFileOperation("rename", { path, name: name.trim() }, `Renommer « ${originalName} » en « ${name.trim()} » ?`);
    return;
  }

  const destination = window.prompt(
    action === "copy" ? "Dossier de destination (chemin relatif, vide pour la racine) :" : "Déplacer vers le dossier (chemin relatif, vide pour la racine) :",
    state.currentPath,
  );
  if (destination === null) return;

  let name;
  if (action === "copy") {
    const extensionIndex = originalName.lastIndexOf(".");
    const defaultName = extensionIndex > 0
      ? `${originalName.slice(0, extensionIndex)} - copie${originalName.slice(extensionIndex)}`
      : `${originalName} - copie`;
    name = window.prompt("Nom de la copie :", defaultName);
    if (name === null || !name.trim()) return;
  }
  const operationName = action === "copy" ? "Copier" : "Déplacer";
  await submitFileOperation(
    action,
    { path, destination: destination.trim(), ...(name ? { name: name.trim() } : {}) },
    `${operationName} « ${originalName} » vers « ${destination.trim() || "Racine"} » ?`,
  );
}

async function undoOperation(button) {
  const destination = decodeURIComponent(button.dataset.operationDestination);
  if (!window.confirm(`Annuler l’opération sur « ${destination} » ?`)) return;
  try {
    await api(`/api/history/undo?${new URLSearchParams({ root: state.rootId, id: button.dataset.undoOperation })}`, { method: "POST" });
    showToast("Opération annulée.");
    await renderPage();
  } catch (error) {
    showToast(`Annulation impossible : ${error.message}`, true);
  }
}

async function openFileLocation(encodedPath, isDirectory = false) {
  const path = decodeURIComponent(encodedPath);
  const parts = path.split("/").filter(Boolean);
  if (!isDirectory) parts.pop();
  state.currentPath = parts.join("/");
  state.searchResults = null;
  state.searchTerm = "";
  state.page = "explorer";
  await renderPage();
}

document.addEventListener("click", async (event) => {
  const pageButton = event.target.closest("[data-page]");
  if (pageButton) {
    event.preventDefault();
    state.page = pageButton.dataset.page;
    if (state.page !== "explorer") {
      state.searchResults = null;
      state.searchTerm = "";
    }
    await renderPage();
    return;
  }

  const indexButtonElement = event.target.closest('[data-action="index"]');
  if (indexButtonElement) {
    await startIndexing();
    return;
  }

  if (event.target.closest('[data-action="clear-chat"]')) {
    state.aiMessages = [];
    await renderPage();
    return;
  }

  if (event.target.closest('[data-action="refresh-ai"]')) {
    state.aiModels = null;
    state.aiError = "";
    await renderPage();
    return;
  }

  if (event.target.closest('[data-action="create-directory"]')) {
    await createDirectory();
    return;
  }

  const fileActionButton = event.target.closest("[data-file-action]");
  if (fileActionButton) {
    await handleFileOperationButton(fileActionButton);
    return;
  }

  const undoButton = event.target.closest("[data-undo-operation]");
  if (undoButton) {
    await undoOperation(undoButton);
    return;
  }

  const fileLocationButton = event.target.closest("[data-open-file]");
  if (fileLocationButton) {
    await openFileLocation(fileLocationButton.dataset.openFile, fileLocationButton.dataset.isDirectory === "true");
    return;
  }

  const suggestion = event.target.closest("[data-prompt]");
  if (suggestion) {
    await sendAssistantMessage(suggestion.dataset.prompt);
    return;
  }

  const rootSelectElement = event.target.closest("#root-select");
  if (rootSelectElement) return;

  const pathButton = event.target.closest("[data-path]");
  if (pathButton) {
    state.currentPath = decodeURIComponent(pathButton.dataset.path);
    state.searchResults = null;
    state.searchTerm = "";
    await renderPage();
    return;
  }

  const openRow = event.target.closest("[data-open-path]");
  if (openRow) {
    state.currentPath = decodeURIComponent(openRow.dataset.openPath);
    state.searchResults = null;
    state.searchTerm = "";
    await renderPage();
  }
});

document.addEventListener("change", async (event) => {
  if (event.target.matches("#assistant-model")) {
    state.aiModel = event.target.value;
    return;
  }
  if (event.target.matches("#root-select")) {
    state.rootId = event.target.value;
    state.currentPath = "";
    state.searchResults = null;
    state.searchTerm = "";
    state.aiMessages = [];
    await renderPage();
    return;
  }
  if (event.target.matches("#large-files-threshold")) {
    state.largeFilesMinBytes = Number(event.target.value);
    await renderPage();
  }
});

document.addEventListener("keydown", async (event) => {
  if (event.target.matches("#assistant-prompt") && event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    const prompt = event.target.value;
    event.target.value = "";
    await sendAssistantMessage(prompt);
  }
  if (event.target === searchInput && event.key === "Enter") {
    event.preventDefault();
    try {
      await searchFiles(searchInput.value);
    } catch (error) {
      showToast(`Recherche impossible : ${error.message}`, true);
    }
  }
  if (event.target.matches("#explorer-filter") && event.key === "Enter") {
    event.preventDefault();
    try {
      await searchFiles(event.target.value);
    } catch (error) {
      showToast(`Recherche impossible : ${error.message}`, true);
    }
  }
});

document.addEventListener("submit", async (event) => {
  if (event.target.matches("#assistant-form")) {
    event.preventDefault();
    const prompt = event.target.querySelector("#assistant-prompt");
    const message = prompt.value;
    prompt.value = "";
    await sendAssistantMessage(message);
  }
});

async function initialize() {
  try {
    state.roots = await api("/api/roots");
    if (!state.roots.length) {
      content.innerHTML = '<div class="empty-state"><strong>Aucun stockage accessible</strong>Le moteur n’a détecté aucun espace à explorer.</div>';
      return;
    }
    state.rootId = state.roots.some((root) => root.id === "workspace") ? "workspace" : state.roots[0].id;
    await renderPage();
  } catch (error) {
    content.innerHTML = `<section class="panel"><div class="empty-state"><strong>Connexion au moteur impossible</strong>${escapeHtml(error.message)}<br><br>Vérifiez que le serveur AETHER est démarré, puis rechargez cette page.</div></section>`;
  }
}

initialize();
