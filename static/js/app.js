// ==========================================================================
// Application State
// ==========================================================================
let state = {
    entries: [],      // Grouped by date (from backend)
    items: [],        // Flat list of individual release notes
    stats: {},        // Statistics from backend
    filters: {
        search: '',
        type: 'all',
        dateRange: 'all', // 'all', '7', '30', '90' days
        sort: 'desc'      // 'desc', 'asc'
    },
    theme: 'dark',
    lastSync: null
};

// Chart.js instances
let typeChartInstance = null;
let monthlyChartInstance = null;

// ==========================================================================
// DOM Elements
// ==========================================================================
document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    initEventListeners();
    fetchReleaseNotes();
});

function initEventListeners() {
    // Theme toggle
    document.getElementById('themeToggle').addEventListener('click', toggleTheme);

    // Refresh/Sync button
    document.getElementById('refreshBtn').addEventListener('click', () => {
        fetchReleaseNotes(true);
    });

    // Search input (with debouncing)
    const searchInput = document.getElementById('searchInput');
    const clearSearch = document.getElementById('clearSearch');
    
    searchInput.addEventListener('input', debounce((e) => {
        state.filters.search = e.target.value.trim().toLowerCase();
        if (state.filters.search.length > 0) {
            clearSearch.style.display = 'block';
        } else {
            clearSearch.style.display = 'none';
        }
        applyFiltersAndRender();
    }, 250));

    clearSearch.addEventListener('click', () => {
        searchInput.value = '';
        state.filters.search = '';
        clearSearch.style.display = 'none';
        applyFiltersAndRender();
    });

    // Type filter chips
    const typeChips = document.querySelectorAll('#typeFilters .filter-chip');
    typeChips.forEach(chip => {
        chip.addEventListener('click', () => {
            typeChips.forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            state.filters.type = chip.dataset.type;
            applyFiltersAndRender();
        });
    });

    // Date range filter
    document.getElementById('dateRangeFilter').addEventListener('change', (e) => {
        state.filters.dateRange = e.target.value;
        applyFiltersAndRender();
    });

    // Sort order
    document.getElementById('sortOrder').addEventListener('change', (e) => {
        state.filters.sort = e.target.value;
        applyFiltersAndRender();
    });

    // Collapsible Analytics
    const toggleAnalyticsBtn = document.getElementById('toggleAnalytics');
    const analyticsGrid = document.getElementById('analyticsGrid');
    toggleAnalyticsBtn.addEventListener('click', () => {
        const isCollapsed = analyticsGrid.classList.toggle('collapsed');
        if (isCollapsed) {
            toggleAnalyticsBtn.querySelector('.btn-text').textContent = 'Show Analytics';
            toggleAnalyticsBtn.querySelector('i').className = 'fa-solid fa-chevron-down';
            localStorage.setItem('analyticsCollapsed', 'true');
        } else {
            toggleAnalyticsBtn.querySelector('.btn-text').textContent = 'Hide Analytics';
            toggleAnalyticsBtn.querySelector('i').className = 'fa-solid fa-chevron-up';
            localStorage.setItem('analyticsCollapsed', 'false');
            // Re-render charts to ensure proper size calculations
            if (state.stats) renderCharts(state.stats);
        }
    });

    // Restore analytics collapsed state
    if (localStorage.getItem('analyticsCollapsed') === 'true') {
        analyticsGrid.classList.add('collapsed');
        toggleAnalyticsBtn.querySelector('.btn-text').textContent = 'Show Analytics';
        toggleAnalyticsBtn.querySelector('i').className = 'fa-solid fa-chevron-down';
    }

    // Modal Close
    document.getElementById('closeModal').addEventListener('click', closeModal);
    document.getElementById('closeModalFooterBtn').addEventListener('click', closeModal);
    document.getElementById('detailsModal').addEventListener('click', (e) => {
        if (e.target.id === 'detailsModal') closeModal();
    });

    // Copy Link button in modal
    document.getElementById('copyLinkBtn').addEventListener('click', copyModalLink);

    // Reset buttons (empty states / summary)
    document.getElementById('resetFilters').addEventListener('click', resetFilters);
    document.getElementById('resetEmptyBtn').addEventListener('click', resetFilters);
}

// ==========================================================================
// Theme Management (Dark/Light)
// ==========================================================================
function initTheme() {
    const savedTheme = localStorage.getItem('theme');
    if (savedTheme) {
        state.theme = savedTheme;
    } else {
        // Fallback to system preferences
        const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        state.theme = prefersDark ? 'dark' : 'light';
    }
    document.documentElement.setAttribute('data-theme', state.theme);
    updateThemeIcon();
}

function toggleTheme() {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', state.theme);
    localStorage.setItem('theme', state.theme);
    updateThemeIcon();
    
    // Refresh charts to match new theme colors
    if (state.stats && Object.keys(state.stats).length > 0) {
        renderCharts(state.stats);
    }
    showToast(`Switched to ${state.theme} mode`);
}

function updateThemeIcon() {
    const icon = document.querySelector('#themeToggle i');
    if (state.theme === 'dark') {
        icon.className = 'fa-solid fa-sun';
    } else {
        icon.className = 'fa-solid fa-moon';
    }
}

// ==========================================================================
// Data Fetching & Syncing
// ==========================================================================
async function fetchReleaseNotes(forceRefresh = false) {
    const loadingEl = document.getElementById('timelineLoading');
    const containerEl = document.getElementById('timelineContainer');
    const emptyEl = document.getElementById('timelineEmpty');
    const refreshBtn = document.getElementById('refreshBtn');
    const syncStatusEl = document.getElementById('syncStatus');
    
    // Toggle loading states
    if (forceRefresh) {
        refreshBtn.classList.add('disabled');
        refreshBtn.querySelector('i').classList.add('fa-spin');
        syncStatusEl.querySelector('.status-dot').className = 'status-dot syncing';
        syncStatusEl.querySelector('.status-text').textContent = 'Syncing feed content...';
        showToast('Syncing release notes from Google Cloud...');
    } else {
        loadingEl.style.display = 'block';
        containerEl.style.opacity = '0.3';
        emptyEl.style.display = 'none';
    }
    
    const endpoint = forceRefresh ? '/api/release-notes/refresh' : '/api/release-notes';
    
    try {
        const response = await fetch(endpoint);
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        const data = await response.json();
        
        // Save to state
        state.entries = data.entries;
        state.items = data.items;
        state.stats = data.stats;
        state.lastSync = new Date(data.last_sync);
        
        // Render statistics & dashboard
        updateStatsDashboard();
        renderCharts(data.stats);
        
        // Apply filters and render list
        applyFiltersAndRender();
        
        // Update sync status text
        updateSyncStatusText();
        
        if (forceRefresh) {
            showToast('Feed synced successfully!', 'success');
        }
    } catch (error) {
        console.error("Error fetching release notes:", error);
        showToast('Failed to sync release notes. Using offline cache.', 'error');
        syncStatusEl.querySelector('.status-text').textContent = 'Sync failed. Offline mode.';
        syncStatusEl.querySelector('.status-dot').style.backgroundColor = '#ef4444';
        
        // If we have no cached data in state, show empty state
        if (state.items.length === 0) {
            loadingEl.style.display = 'none';
            emptyEl.style.display = 'flex';
            emptyEl.querySelector('p').textContent = 'Could not retrieve release notes. Please check your internet connection.';
        }
    } finally {
        loadingEl.style.display = 'none';
        containerEl.style.opacity = '1';
        refreshBtn.classList.remove('disabled');
        refreshBtn.querySelector('i').classList.remove('fa-spin');
    }
}

function updateSyncStatusText() {
    const syncStatusEl = document.getElementById('syncStatus');
    if (!state.lastSync) return;
    
    const dot = syncStatusEl.querySelector('.status-dot');
    dot.className = 'status-dot';
    dot.style.backgroundColor = '#10b981';
    
    // Set text to relative time
    const updateText = () => {
        const now = new Date();
        const diffMs = now - state.lastSync;
        const diffMin = Math.floor(diffMs / 60000);
        
        let text = "";
        if (diffMin < 1) {
            text = "Synced just now";
        } else if (diffMin === 1) {
            text = "Synced 1 minute ago";
        } else {
            text = `Synced ${diffMin} minutes ago`;
        }
        syncStatusEl.querySelector('.status-text').textContent = text;
    };
    
    updateText();
    // Clear old intervals if set, then poll relative time every minute
    if (window.syncInterval) clearInterval(window.syncInterval);
    window.syncInterval = setInterval(updateText, 60000);
}

function updateStatsDashboard() {
    document.getElementById('statTotal').textContent = state.stats.total_items || 0;
    
    // Count features
    const features = state.stats.types_distribution['Feature'] || 0;
    document.getElementById('statFeatures').textContent = features;
    
    // Count changes & issues
    const changes = state.stats.types_distribution['Change'] || 0;
    const issues = state.stats.types_distribution['Issue'] || 0;
    const deprecations = state.stats.types_distribution['Deprecation'] || 0;
    document.getElementById('statChanges').textContent = changes + issues + deprecations;
    
    // Last updated date
    if (state.items.length > 0) {
        // Sort items to find the most recent
        const dates = state.items.map(i => new Date(i.date_iso));
        const maxDate = new Date(Math.max.apply(null, dates));
        
        // Format date: "Jun 15, 2026"
        const formatted = maxDate.toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric'
        });
        document.getElementById('statUpdated').textContent = formatted;
    } else {
        document.getElementById('statUpdated').textContent = 'N/A';
    }
}

// ==========================================================================
// Charting (Chart.js Configuration)
// ==========================================================================
function renderCharts(stats) {
    const isDark = state.theme === 'dark';
    const textColor = isDark ? '#94a3b8' : '#475569';
    const gridColor = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)';
    
    // Chart 1: Type Distribution
    const typeCanvas = document.getElementById('typeChart');
    if (!typeCanvas) return;
    
    if (typeChartInstance) {
        typeChartInstance.destroy();
    }
    
    const typesData = stats.types_distribution || {};
    const labels = Object.keys(typesData);
    const dataValues = Object.values(typesData);
    
    // Map release types to specific palette colors
    const typeColors = {
        'Feature': '#10b981',
        'Change': '#3b82f6',
        'Issue': '#ef4444',
        'Deprecation': '#f59e0b',
        'General': '#8b5cf6'
    };
    
    const bgColors = labels.map(label => typeColors[label] || '#64748b');
    
    typeChartInstance = new Chart(typeCanvas, {
        type: 'doughnut',
        data: {
            labels: labels,
            datasets: [{
                data: dataValues,
                backgroundColor: bgColors,
                borderWidth: isDark ? 2 : 1,
                borderColor: isDark ? '#0f131a' : '#ffffff',
                hoverOffset: 6
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'right',
                    labels: {
                        color: textColor,
                        font: {
                            family: 'Plus Jakarta Sans',
                            size: 11,
                            weight: '600'
                        },
                        padding: 15
                    }
                },
                tooltip: {
                    callbacks: {
                        label: function(context) {
                            const total = context.dataset.data.reduce((a, b) => a + b, 0);
                            const val = context.raw;
                            const pct = ((val / total) * 100).toFixed(1);
                            return ` ${context.label}: ${val} (${pct}%)`;
                        }
                    }
                }
            },
            cutout: '65%'
        }
    });

    // Chart 2: Monthly Distribution
    const monthlyCanvas = document.getElementById('monthlyChart');
    if (!monthlyCanvas) return;
    
    if (monthlyChartInstance) {
        monthlyChartInstance.destroy();
    }
    
    const monthlyData = stats.monthly_distribution || {};
    // Format keys from "2026-06" to "Jun 26"
    const monthLabels = Object.keys(monthlyData).map(key => {
        const [year, month] = key.split('-');
        const dateObj = new Date(parseInt(year), parseInt(month) - 1, 1);
        return dateObj.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
    });
    
    const monthValues = Object.values(monthlyData);
    
    monthlyChartInstance = new Chart(monthlyCanvas, {
        type: 'bar',
        data: {
            labels: monthLabels,
            datasets: [{
                label: 'Updates',
                data: monthValues,
                backgroundColor: 'rgba(59, 130, 246, 0.85)',
                borderColor: '#3b82f6',
                borderWidth: 1,
                borderRadius: 6,
                hoverBackgroundColor: '#3b82f6'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                x: {
                    grid: { display: false },
                    ticks: {
                        color: textColor,
                        font: { family: 'Plus Jakarta Sans', size: 10, weight: '500' }
                    }
                },
                y: {
                    grid: { color: gridColor },
                    ticks: {
                        color: textColor,
                        font: { family: 'Plus Jakarta Sans', size: 10 },
                        precision: 0
                    }
                }
            },
            plugins: {
                legend: { display: false }
            }
        }
    });
}

// ==========================================================================
// Filtering and Search Processing
// ==========================================================================
function applyFiltersAndRender() {
    const filters = state.filters;
    const now = new Date();
    
    // Filter items
    let filteredItems = state.items.filter(item => {
        // 1. Filter by Type
        if (filters.type !== 'all' && item.type !== filters.type) {
            return false;
        }
        
        // 2. Filter by Date Range
        if (filters.dateRange !== 'all') {
            const itemDate = new Date(item.date_iso);
            const daysLimit = parseInt(filters.dateRange);
            const diffTime = Math.abs(now - itemDate);
            const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
            if (diffDays > daysLimit) {
                return false;
            }
        }
        
        // 3. Filter by Search Query
        if (filters.search) {
            const query = filters.search;
            const inType = item.type.toLowerCase().includes(query);
            const inText = item.plain_text.toLowerCase().includes(query);
            const inDate = item.date_str.toLowerCase().includes(query);
            if (!inType && !inText && !inDate) {
                return false;
            }
        }
        
        return true;
    });
    
    // Group filtered items by Date (to show daily groupings)
    let grouped = {};
    filteredItems.forEach(item => {
        const dateKey = item.date_iso;
        if (!grouped[dateKey]) {
            grouped[dateKey] = {
                date_str: item.date_str,
                date_iso: item.date_iso,
                link: item.link,
                items: []
            };
        }
        grouped[dateKey].items.push(item);
    });
    
    // Convert object to sorted list
    let sortedGroups = Object.values(grouped);
    
    sortedGroups.sort((a, b) => {
        const dateA = new Date(a.date_iso);
        const dateB = new Date(b.date_iso);
        return filters.sort === 'asc' ? dateA - dateB : dateB - dateA;
    });
    
    // Update active filter warning/summary
    const summaryEl = document.getElementById('activeFiltersSummary');
    const filteredCountEl = document.getElementById('filteredCount');
    const totalCountEl = document.getElementById('totalCount');
    
    const isFiltered = filters.search || filters.type !== 'all' || filters.dateRange !== 'all';
    
    if (isFiltered) {
        summaryEl.style.display = 'flex';
        filteredCountEl.textContent = filteredItems.length;
        totalCountEl.textContent = state.items.length;
    } else {
        summaryEl.style.display = 'none';
    }
    
    // Render timeline
    renderTimeline(sortedGroups);
}

function resetFilters() {
    state.filters = {
        search: '',
        type: 'all',
        dateRange: 'all',
        sort: 'desc'
    };
    
    // Sync inputs/selects in UI
    document.getElementById('searchInput').value = '';
    document.getElementById('clearSearch').style.display = 'none';
    document.getElementById('dateRangeFilter').value = 'all';
    document.getElementById('sortOrder').value = 'desc';
    
    const typeChips = document.querySelectorAll('#typeFilters .filter-chip');
    typeChips.forEach(chip => {
        chip.classList.remove('active');
        if (chip.dataset.type === 'all') chip.classList.add('active');
    });
    
    applyFiltersAndRender();
    showToast('Filters reset successfully');
}

// ==========================================================================
// Timeline & Card Rendering
// ==========================================================================
function renderTimeline(dateGroups) {
    const container = document.getElementById('timelineContainer');
    const emptyEl = document.getElementById('timelineEmpty');
    
    // Clear container (keep vertical line)
    container.innerHTML = '<div class="timeline-line"></div>';
    
    if (dateGroups.length === 0) {
        container.style.display = 'none';
        emptyEl.style.display = 'flex';
        return;
    }
    
    container.style.display = 'flex';
    emptyEl.style.display = 'none';
    
    dateGroups.forEach((group, index) => {
        const dayGroup = document.createElement('div');
        dayGroup.className = 'timeline-day-group';
        
        // Header
        const dateHeader = document.createElement('div');
        dateHeader.className = 'timeline-date-header';
        
        // Dot indicator
        const dot = document.createElement('div');
        dot.className = 'timeline-dot';
        dot.innerHTML = `<i class="fa-solid ${index === 0 && state.filters.sort === 'desc' ? 'fa-bolt-lightning' : 'fa-calendar'}"></i>`;
        
        // Date title
        const title = document.createElement('h3');
        title.innerHTML = highlightText(group.date_str, state.filters.search);
        
        // Count badge
        const countBadge = document.createElement('span');
        countBadge.className = 'item-count-badge';
        countBadge.textContent = `${group.items.length} ${group.items.length === 1 ? 'update' : 'updates'}`;
        
        dateHeader.appendChild(dot);
        dateHeader.appendChild(title);
        dateHeader.appendChild(countBadge);
        dayGroup.appendChild(dateHeader);
        
        // Card container
        const cardsList = document.createElement('div');
        cardsList.className = 'timeline-cards-list';
        
        group.items.forEach(item => {
            const card = document.createElement('div');
            card.className = 'release-card';
            card.dataset.type = item.type;
            
            // Build card top row
            const topRow = document.createElement('div');
            topRow.className = 'card-top';
            
            const badge = document.createElement('div');
            badge.className = 'card-badge';
            
            // Icon according to type
            let iconClass = 'fa-solid fa-circle-info';
            if (item.type === 'Feature') iconClass = 'fa-solid fa-wand-magic-sparkles';
            if (item.type === 'Change') iconClass = 'fa-solid fa-sliders';
            if (item.type === 'Issue') iconClass = 'fa-solid fa-triangle-exclamation';
            if (item.type === 'Deprecation') iconClass = 'fa-solid fa-box-archive';
            
            badge.innerHTML = `<i class="${iconClass}"></i><span>${item.type}</span>`;
            topRow.appendChild(badge);
            
            // Actions
            const actions = document.createElement('div');
            actions.className = 'card-actions';
            
            // Share action
            const shareBtn = document.createElement('button');
            shareBtn.className = 'card-action-btn';
            shareBtn.title = 'Copy Link';
            shareBtn.innerHTML = '<i class="fa-solid fa-link"></i>';
            shareBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                copyToClipboard(item.link);
            });
            
            // External doc link action
            const externalLink = document.createElement('a');
            externalLink.className = 'card-action-btn';
            externalLink.href = item.link;
            externalLink.target = '_blank';
            externalLink.rel = 'noopener noreferrer';
            externalLink.title = 'Open Official Feed Page';
            externalLink.innerHTML = '<i class="fa-solid fa-arrow-up-right-from-square"></i>';
            externalLink.addEventListener('click', (e) => {
                e.stopPropagation(); // Avoid triggering card click
            });
            
            actions.appendChild(shareBtn);
            actions.appendChild(externalLink);
            topRow.appendChild(actions);
            card.appendChild(topRow);
            
            // Card Content HTML
            const bodyHtml = document.createElement('div');
            bodyHtml.className = 'card-body-html';
            
            // Highlight terms in HTML content (excluding tags to prevent corruption)
            bodyHtml.innerHTML = highlightHtml(item.content, state.filters.search);
            card.appendChild(bodyHtml);
            
            // Open modal on card click
            card.addEventListener('click', () => {
                openModal(item);
            });
            
            cardsList.appendChild(card);
        });
        
        dayGroup.appendChild(cardsList);
        container.appendChild(dayGroup);
    });
}

// ==========================================================================
// Text Highlighting Utilities
// ==========================================================================
function highlightText(text, search) {
    if (!search) return text;
    
    // Escape regex characters
    const escapedSearch = search.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    const regex = new RegExp(`(${escapedSearch})`, 'gi');
    return text.replace(regex, '<span class="search-highlight">$1</span>');
}

function highlightHtml(html, search) {
    if (!search) return html;
    
    // We parse the HTML into DOM, highlight text nodes only, and serialize back.
    // This is 100% safe and doesn't break HTML tags/attributes!
    const parser = new DOMParser();
    const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
    const root = doc.body.firstChild;
    
    highlightNode(root, search);
    return root.innerHTML;
}

function highlightNode(node, search) {
    if (node.nodeType === Node.TEXT_NODE) {
        const text = node.nodeValue;
        const escapedSearch = search.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        const regex = new RegExp(`(${escapedSearch})`, 'gi');
        
        if (regex.test(text)) {
            const temp = document.createElement('div');
            temp.innerHTML = text.replace(regex, '<span class="search-highlight">$1</span>');
            
            // Replace text node with highlighted children elements
            while (temp.firstChild) {
                node.parentNode.insertBefore(temp.firstChild, node);
            }
            node.parentNode.removeChild(node);
        }
    } else if (node.nodeType === Node.ELEMENT_NODE && node.tagName !== 'A' && node.tagName !== 'CODE') {
        // Recurse, skipping tags where highlights might break clicks or look bad (e.g. anchors and inline code)
        // Convert to array because highlightNode can change children list during insertion
        const children = Array.from(node.childNodes);
        children.forEach(child => highlightNode(child, search));
    }
}

// ==========================================================================
// Details Modal Management
// ==========================================================================
function openModal(item) {
    const modal = document.getElementById('detailsModal');
    const modalCard = modal.querySelector('.modal-card');
    
    // Set type
    modalCard.dataset.type = item.type;
    document.getElementById('modalTypeBadge').textContent = item.type;
    
    // Set Date & Link
    document.getElementById('modalDate').textContent = item.date_str;
    
    const linkEl = document.getElementById('modalLink');
    linkEl.href = item.link;
    
    // Set Content HTML
    document.getElementById('modalContentHtml').innerHTML = item.content;
    
    // Open modal
    modal.classList.add('active');
    document.body.style.overflow = 'hidden'; // Stop page scroll
}

function closeModal() {
    const modal = document.getElementById('detailsModal');
    modal.classList.remove('active');
    document.body.style.overflow = ''; // Resume scroll
}

function copyModalLink() {
    const link = document.getElementById('modalLink').href;
    copyToClipboard(link);
}

// ==========================================================================
// Clipboard & Toast Notification Utilities
// ==========================================================================
function copyToClipboard(text) {
    if (navigator.clipboard) {
        navigator.clipboard.writeText(text).then(() => {
            showToast('Link copied to clipboard!', 'success');
        }).catch(err => {
            console.error('Could not copy link: ', err);
            fallbackCopy(text);
        });
    } else {
        fallbackCopy(text);
    }
}

function fallbackCopy(text) {
    const textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.style.position = 'fixed';  // Avoid scrolling
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    try {
        const successful = document.execCommand('copy');
        if (successful) {
            showToast('Link copied to clipboard!', 'success');
        } else {
            showToast('Failed to copy link', 'error');
        }
    } catch (err) {
        console.error('Fallback copy failed', err);
        showToast('Failed to copy link', 'error');
    }
    document.body.removeChild(textArea);
}

function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    let iconClass = 'fa-solid fa-circle-info';
    if (type === 'success') {
        iconClass = 'fa-solid fa-circle-check';
        toast.style.borderLeft = '4px solid #10b981';
    } else if (type === 'error') {
        iconClass = 'fa-solid fa-triangle-exclamation';
        toast.style.borderLeft = '4px solid #ef4444';
    }
    
    toast.innerHTML = `<i class="${iconClass}"></i> <span>${message}</span>`;
    container.appendChild(toast);
    
    // Remove toast after animation finishes (3 seconds)
    setTimeout(() => {
        toast.remove();
    }, 3000);
}

// ==========================================================================
// Helper Utilities
// ==========================================================================
function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}
