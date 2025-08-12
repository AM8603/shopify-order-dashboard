document.addEventListener('DOMContentLoaded', function() {
  const API_BASE_URL = window.location.origin;
  const ordersBody = document.getElementById('orders-body');
  const searchInput = document.querySelector('.search-bar input');
  const statusFilter = document.getElementById('status-filter');
  const inventoryFilter = document.getElementById('inventory-filter');
  const dateFilter = document.getElementById('date-filter');
  const courierFilter = document.getElementById('courier-filter');
  const refreshBtn = document.getElementById('refresh-btn');
  const exportBtn = document.getElementById('export-btn');
  const resetBtn = document.getElementById('reset-btn');
  const autoRefreshToggle = document.getElementById('auto-refresh-toggle');
  const refreshIntervalSelect = document.getElementById('refresh-interval');
  const loadingIndicator = document.getElementById('loading-indicator');
  
  let allOrders = [];
  let filteredOrders = [];
  let autoRefreshInterval;
  const REFRESH_INTERVALS = {
    '5min': 300000,
    '15min': 900000,
    '30min': 1800000,
    '1hour': 3600000
  };

  // Status configuration
  const statusConfig = {
    fulfillment: {
      fulfilled: { text: 'Fulfilled', class: 'fulfilled' },
      unfulfilled: { text: 'Unfulfilled', class: 'pending' },
      partial: { text: 'Partial', class: 'partial' },
      cancelled: { text: 'Cancelled', class: 'cancelled' },
      returned: { text: 'Returned', class: 'returned' }
    },
    courier: {
      delivered: { text: 'Delivered', class: 'delivered' },
      'out for delivery': { text: 'Out for Delivery', class: 'out-for-delivery' },
      'in transit': { text: 'In Transit', class: 'in-transit' },
      'at hub': { text: 'At Hub', class: 'info' },
      'at facility': { text: 'At Facility', class: 'info' },
      'no response': { text: 'No Response', class: 'warning' },
      'returned to hub': { text: 'Returned', class: 'returned' },
      'created': { text: 'Created', class: 'info' },
      'service unavailable': { text: 'Service Down', class: 'failed' },
      'ecofreight: auth failed': { text: 'Auth Failed', class: 'failed' },
      'ecofreight: tracking not found': { text: 'Not Found', class: 'failed' },
      'ecofreight: api error': { text: 'API Error', class: 'failed' },
      'ecofreight: connection error': { text: 'Connection Error', class: 'failed' },
      'deliverypanda: tracking not found': { text: 'Not Found', class: 'failed' },
      'deliverypanda: request timeout': { text: 'Timeout', class: 'warning' },
      'deliverypanda: api error': { text: 'API Error', class: 'failed' },
      'tracking unavailable': { text: 'No Tracking', class: 'info' },
      'unknown courier': { text: 'Unknown Courier', class: 'info' }
    },
    inventory: {
      pending: { text: 'Pending', class: 'pending' },
      pick: { text: 'Pick', class: 'info' },
      pack: { text: 'Pack', class: 'partial' },
      returned_received: { text: 'Returned', class: 'returned' }
    }
  };

  // Logging mechanism for scanning and courier status events
  const scanLog = [];

  // Check authentication status
  async function checkAuth() {
    const token = localStorage.getItem('token');
    if (!token) {
      window.location.href = '/login.html';
      return false;
    }

    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/check`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!response.ok) throw new Error('Invalid token');
      return true;
    } catch (error) {
      console.error('Auth check failed:', error);
      localStorage.removeItem('token');
      window.location.href = '/login.html';
      return false;
    }
  }

  // Initialize analytics dashboard
  function initAnalytics() {
    // No initialization needed for current structure
  }

  // Update analytics dashboard with current data
  function updateAnalytics() {
    try {
      const statCards = document.querySelectorAll('.stat-card');
      if (!filteredOrders.length) {
        statCards.forEach(card => {
          const valueEl = card.querySelector('.stat-value');
          const trendEl = card.querySelector('.stat-trend');
          if (valueEl) valueEl.textContent = '0';
          if (trendEl) trendEl.textContent = '0%';
        });
        return;
      }

      const totalOrders = filteredOrders.length;
      const fulfilled = filteredOrders.filter(o => o.status === 'fulfilled').length;
      const pending = totalOrders - fulfilled;
      const totalValue = filteredOrders.reduce((sum, order) => {
        return sum + (parseFloat(order.total_price) || 0);
      }, 0);
      const currency = filteredOrders[0]?.currency || 'USD';

      statCards.forEach(card => {
        const statType = card.dataset.statType;
        const valueEl = card.querySelector('.stat-value');
        const trendEl = card.querySelector('.stat-trend');
        
        if (!valueEl || !trendEl) return;

        switch(statType) {
          case 'total-orders':
            valueEl.textContent = totalOrders;
            trendEl.textContent = '0%';
            break;
          case 'fulfilled':
            valueEl.textContent = fulfilled;
            trendEl.textContent = '0%';
            break;
          case 'pending':
            valueEl.textContent = pending;
            trendEl.textContent = '0%';
            break;
          case 'revenue':
            valueEl.textContent = formatPrice(totalValue, currency);
            trendEl.textContent = '0%';
            break;
        }
      });
    } catch (error) {
      console.error('Error updating analytics:', error);
    }
  }

  // Format date with time
  function formatDateTime(dateString) {
    try {
      const options = { 
        year: 'numeric', 
        month: 'short', 
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      };
      return new Date(dateString).toLocaleDateString(undefined, options);
    } catch (e) {
      console.error('Error formatting date:', e);
      return 'N/A';
    }
  }

  // Format date without time (for CSV export)
  function formatDate(dateString) {
    try {
      const options = { year: 'numeric', month: 'short', day: 'numeric' };
      return new Date(dateString).toLocaleDateString(undefined, options);
    } catch (e) {
      console.error('Error formatting date:', e);
      return 'N/A';
    }
  }

  // Format price with better currency handling
  function formatPrice(price, currency) {
    try {
      const currencySymbols = {
        'AED': 'د.إ',
        'USD': '$',
        'EUR': '€',
        'GBP': '£'
      };
      
      if (currencySymbols[currency]) {
        return `${currencySymbols[currency]}${parseFloat(price || 0).toFixed(2)}`;
      }
      
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: currency || 'USD',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      }).format(parseFloat(price || 0));
    } catch (e) {
      console.error('Error formatting price:', e);
      return `${currency || 'USD'} ${parseFloat(price || 0).toFixed(2)}`;
    }
  }

  // Create status badge
  function createStatusBadge(status, type = 'fulfillment') {
    if (!status) status = 'pending';
    
    const cleanStatus = String(status).toLowerCase();
    const config = statusConfig[type] || statusConfig.fulfillment;
    const statusInfo = config[cleanStatus] || 
      Object.entries(config).find(([key]) => cleanStatus.includes(key))?.[1] || 
      { text: status, class: 'pending' };

    return `<span class="status-badge ${statusInfo.class}" title="${status}">${statusInfo.text}</span>`;
  }

  // Generate tracking links with validation
  function generateTrackingLinks(order) {
    let links = [];
    
    if (order.courier?.toLowerCase().includes('eco') && order.tracking_id !== 'N/A') {
      links.push(`🚴 <a href="https://app.ecofreight.ae/tracking/${order.tracking_id}" target="_blank" title="Track on EcoFreight">${order.tracking_id}</a>`);
    }
    
    if (order.courier?.toLowerCase().includes('panda') && order.tracking_id !== 'N/A') {
      const statusValid = order.courier_status && !order.courier_status.includes('error') && !order.courier_status.includes('not found');
      links.push(`🐼 <a href="https://deliverypanda.me/tracking?trackno=${order.tracking_id}" target="_blank" title="Track on DeliveryPanda${statusValid ? '' : ' (Check Status)'}">${order.tracking_id}</a>`);
      if (!statusValid) {
        logScanEvent({
          orderId: order.id,
          courier: 'panda',
          status: 'warning',
          message: `Potential stale status: ${order.courier_status || 'N/A'}`,
          timestamp: new Date().toISOString()
        });
      }
    }
    
    return links.length > 0 ? links.join('<br>') : 'N/A';
  }

  // Apply filters
  function applyFilters() {
    let filtered = [...allOrders];
    const searchTerm = searchInput.value.toLowerCase();
    const statusValue = statusFilter.value;
    const inventoryStatusValue = inventoryFilter.value;
    const dateValue = dateFilter.value;
    const courierValue = courierFilter.value;

    if (searchTerm) {
      filtered = filtered.filter(order =>
        String(order.id || '').includes(searchTerm) ||
        (order.name && order.name.toLowerCase().includes(searchTerm)) ||
        (order.email && order.email.toLowerCase().includes(searchTerm)) ||
        (order.customer_name && order.customer_name.toLowerCase().includes(searchTerm)) ||
        (order.tracking_id && order.tracking_id.toLowerCase().includes(searchTerm)) ||
        (order.note && order.note.toLowerCase().includes(searchTerm))
      );
    }

    if (statusValue && statusValue !== 'all') {
      filtered = filtered.filter(order =>
        order.status && order.status.toLowerCase() === statusValue.toLowerCase()
      );
    }

    if (inventoryStatusValue && inventoryStatusValue !== 'all') {
      filtered = filtered.filter(order =>
        order.inventory_status && order.inventory_status.toLowerCase() === inventoryStatusValue.toLowerCase()
      );
    }

    if (courierValue && courierValue !== 'all') {
      filtered = filtered.filter(order =>
        order.courier && order.courier.toLowerCase().includes(courierValue.toLowerCase())
      );
    }

    if (dateValue && dateValue !== 'all') {
      const now = new Date();
      let cutoffDate = new Date();

      switch (dateValue) {
        case 'today':
          cutoffDate.setHours(0, 0, 0, 0);
          break;
        case 'week':
          cutoffDate.setDate(now.getDate() - 7);
          break;
        case 'month':
          cutoffDate.setMonth(now.getMonth() - 1);
          break;
      }

      filtered = filtered.filter(order => {
        try {
          const orderDate = new Date(order.created_at);
          return orderDate >= cutoffDate;
        } catch (e) {
          return false;
        }
      });
    }

    filteredOrders = filtered;
    renderOrders(filteredOrders);
    updateAnalytics();
  }

  // Reset filters
  function resetFilters() {
    searchInput.value = '';
    statusFilter.value = 'all';
    inventoryFilter.value = 'all';
    dateFilter.value = 'all';
    courierFilter.value = 'all';
    applyFilters();
  }

  // Auto-refresh functions
  function startAutoRefresh() {
    stopAutoRefresh();
    const interval = refreshIntervalSelect?.value ? 
      parseInt(refreshIntervalSelect.value) || REFRESH_INTERVALS['5min'] : 
      REFRESH_INTERVALS['5min'];
    
    autoRefreshInterval = setInterval(() => {
      if (!document.hidden) fetchOrders();
    }, interval);
  }

  function stopAutoRefresh() {
    if (autoRefreshInterval) {
      clearInterval(autoRefreshInterval);
      autoRefreshInterval = null;
    }
  }

  function toggleAutoRefresh() {
    if (autoRefreshToggle?.checked) startAutoRefresh();
    else stopAutoRefresh();
  }

  // Fetch orders with status validation
  async function fetchOrders() {
    try {
      showLoading();
      const token = localStorage.getItem('token');
      
      const response = await fetch(`${API_BASE_URL}/api/orders?t=${Date.now()}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

      allOrders = await response.json();
      
      // Log inventory status updates for debugging
      const updatedOrders = allOrders.filter(order => 
        order.inventory_updated_at && order.inventory_status !== 'pending'
      );
      if (updatedOrders.length > 0) {
        console.log('📦 Orders with inventory updates:', updatedOrders.map(o => ({
          tracking_id: o.tracking_id,
          inventory_status: o.inventory_status,
          updated_at: o.inventory_updated_at
        })));
      }
      
      // Validate courier statuses
      allOrders.forEach(order => {
        if (order.courier?.toLowerCase().includes('panda') && order.courier_status) {
          if (order.courier_status.includes('error') || order.courier_status.includes('not found')) {
            logScanEvent({
              orderId: order.id,
              courier: 'panda',
              status: 'error',
              message: `Invalid courier status: ${order.courier_status}`,
              timestamp: new Date().toISOString()
            });
          } else if (order.courier_status.toLowerCase() === 'in transit' && order.courier_last_update) {
            const statusAge = (new Date() - new Date(order.courier_last_update)) / (1000 * 60 * 60);
            if (statusAge > 24) {
              logScanEvent({
                orderId: order.id,
                courier: 'panda',
                status: 'warning',
                message: 'In Transit status may be stale (over 24 hours old)',
                timestamp: new Date().toISOString()
              });
            }
          }
        }
      });

      applyFilters();
      updateLastUpdated();
    } catch (error) {
      showError(error);
      if (error.message.includes('401') || error.message.includes('403')) {
        localStorage.removeItem('token');
        window.location.href = '/login.html';
      }
    } finally {
      hideLoading();
    }
  }

  // Process scanned barcode
  async function processScannedBarcode(barcode, status) {
    try {
      const orderId = extractOrderIdFromBarcode(barcode);
      if (!orderId) {
        logScanEvent({ barcode, status: 'error', message: 'Invalid barcode format' });
        showError('Invalid barcode format. Expected format: DD12345 or 12345');
        return;
      }

      const token = localStorage.getItem('token');
      
      showLoading();
      
      // Use the correct endpoint for tracking ID updates
      const response = await fetch(`${API_BASE_URL}/api/orders/by-tracking/${orderId}/status`, {
        method: 'PATCH',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ inventory_status: status })
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || `HTTP error! status: ${response.status}`);
      }

      const data = await response.json();
      
      logScanEvent({ 
        barcode, 
        orderId, 
        status, 
        timestamp: new Date().toISOString(),
        message: `Status updated to ${status}`
      });
      
      showScanSuccess(orderId, status);
      
      // Refresh orders to get the updated data
      await fetchOrders();
      
    } catch (error) {
      logScanEvent({ barcode, status: 'error', message: error.message });
      showError(`Failed to process barcode: ${error.message}`);
    } finally {
      hideLoading();
    }
  }

  // Extract order ID from barcode
  function extractOrderIdFromBarcode(barcode) {
    // For tracking ID updates, we should return the barcode as-is since it's the tracking ID
    return barcode;
  }

  // Determine inventory status based on barcode
  function determineInventoryStatus(barcode) {
    const order = allOrders.find(o => o.id == barcode || o.tracking_id == barcode);
    if (!order) return 'pending';
    
    switch (order.inventory_status?.toLowerCase()) {
      case 'pending':
        return 'pick';
      case 'pick':
        return 'pack';
      case 'pack':
        return order.courier_status === 'delivered' ? 'returned_received' : 'pack';
      default:
        return 'pending';
    }
  }

  // Log scanning and courier status events
  function logScanEvent(event) {
    scanLog.push({
      ...event,
      timestamp: event.timestamp || new Date().toISOString()
    });
    if (scanLog.length > 100) scanLog.shift();
    
    const token = localStorage.getItem('token');
    fetch(`${API_BASE_URL}/api/scan-logs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify(event)
    }).catch(error => console.error('Error logging scan event:', error));
  }

  // Show scan success notification
  function showScanSuccess(orderId, status) {
    const notification = document.createElement('div');
    notification.className = 'scan-notification success';
    notification.innerHTML = `
      <i class="fas fa-check-circle"></i>
      <span>Order #${orderId} updated to ${status}</span>
    `;
    document.body.appendChild(notification);
    setTimeout(() => notification.remove(), 3000);
  }

  function showLoading() {
    if (loadingIndicator) loadingIndicator.style.display = 'block';
    if (ordersBody) {
      ordersBody.innerHTML = `
        <tr class="loading-row">
          <td colspan="9">
            <div class="loading-spinner">
              <i class="fas fa-spinner fa-spin"></i> Loading orders...
            </div>
          </td>
        </tr>
      `;
    }
  }

  function hideLoading() {
    if (loadingIndicator) loadingIndicator.style.display = 'none';
  }

  function showError(error) {
    if (ordersBody) {
      ordersBody.innerHTML = `
        <tr class="error-row">
          <td colspan="9">
            <i class="fas fa-exclamation-triangle"></i>
            ${error.message || 'Failed to load orders'}
            <button class="btn retry-btn" onclick="fetchOrders()">
              <i class="fas fa-sync-alt"></i> Retry
            </button>
          </td>
        </tr>
      `;
    }
  }

  function updateLastUpdated() {
    const lastUpdatedEl = document.getElementById('last-updated');
    if (lastUpdatedEl) {
      lastUpdatedEl.textContent = new Date().toLocaleTimeString();
    }
  }

  // Render orders
  function renderOrders(orders) {
    if (!ordersBody) return;

    if (!orders?.length) {
      ordersBody.innerHTML = `
        <tr>
          <td colspan="9" class="no-orders">
            <i class="fas fa-box-open"></i> No orders found
          </td>
        </tr>
      `;
      return;
    }

    ordersBody.innerHTML = orders.map(order => {
      const trackingLinks = generateTrackingLinks(order);
      const statusTooltip = order.courier_last_update ? 
        `Last updated: ${formatDateTime(order.courier_last_update)}` : 
        'Status update not available';
      
      const statusHistory = order.courier_activities?.slice(0, 3).map(activity => {
        const datetime = activity.datetime ? formatDateTime(activity.datetime) : '';
        return `<li>${datetime} - ${activity.status || ''} ${activity.details || ''}</li>`;
      }).join('');

      return `
        <tr data-order-id="${order.id}">
          <td>#${order.name || order.id || 'N/A'}</td>
          <td>${formatDateTime(order.created_at)}</td>
          <td>${formatPrice(order.total_price, order.currency)}</td>
          <td>${createStatusBadge(order.status, 'fulfillment')}</td>
          <td>${createStatusBadge(order.inventory_status || 'pending', 'inventory')}</td>
          <td>${order.courier || 'N/A'}</td>
          <td>${trackingLinks}</td>
          <td class="courier-status" title="${statusTooltip}">
            ${createStatusBadge(order.courier_status, 'courier')}
            ${statusHistory ? `
              <div class="status-tooltip">
                <i class="fas fa-info-circle"></i>
                <div class="tooltip-content">
                  <strong>Status History:</strong>
                  <ul>${statusHistory}</ul>
                </div>
              </div>` : ''}
          </td>
          <td>
            <button class="btn view-details" data-order-id="${order.id}" title="View Details">
              <i class="fas fa-eye"></i>
            </button>
          </td>
        </tr>
      `;
    }).join('');
  }

  // Export to CSV
  function exportToCSV() {
    const headers = ['Order ID', 'Date', 'Customer', 'Total', 'Status', 'Inventory Status', 'Courier', 'Tracking ID', 'Courier Status', 'Last Scan'];
    const rows = allOrders.map(order => [
      order.name || order.id || 'N/A',
      formatDate(order.created_at),
      order.customer_name || 'Guest',
      formatPrice(order.total_price, order.currency),
      order.status || 'pending',
      order.inventory_status || 'pending',
      order.courier || 'N/A',
      order.tracking_id || 'N/A',
      order.courier_status || 'N/A',
      order.last_scan ? formatDateTime(order.last_scan) : 'N/A'
    ].map(value => `"${String(value).replace(/"/g, '""')}"`));

    const csvContent = [headers.join(','), ...rows.map(row => row.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `orders_export_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  // Logout functionality
  function setupLogout() {
    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', () => {
        localStorage.removeItem('token');
        window.location.href = '/login.html';
      });
    }
  }

  // Setup scanner integration
  function setupScannerIntegration() {
    document.addEventListener('barcodeScanned', async (e) => {
      const barcode = e.detail?.code;
      const status = e.detail?.status;
      if (!barcode || !status) return;
      
      const now = Date.now();
      const lastScan = sessionStorage.getItem('lastScanTime') || 0;
      if (now - lastScan < 1000) return;
      sessionStorage.setItem('lastScanTime', now);
      
      await processScannedBarcode(barcode, status);
    });
  }

  // Setup event listeners
  function setupEventListeners() {
    if (searchInput) searchInput.addEventListener('input', applyFilters);
    if (statusFilter) statusFilter.addEventListener('change', applyFilters);
    if (inventoryFilter) inventoryFilter.addEventListener('change', applyFilters);
    if (dateFilter) dateFilter.addEventListener('change', applyFilters);
    if (courierFilter) courierFilter.addEventListener('change', applyFilters);
    if (refreshBtn) refreshBtn.addEventListener('click', fetchOrders);
    if (exportBtn) exportBtn.addEventListener('click', exportToCSV);
    if (resetBtn) resetBtn.addEventListener('click', resetFilters);
    if (autoRefreshToggle) autoRefreshToggle.addEventListener('change', toggleAutoRefresh);
    if (refreshIntervalSelect) {
      refreshIntervalSelect.addEventListener('change', () => {
        if (autoRefreshToggle?.checked) startAutoRefresh();
      });
    }
    
    setupScannerIntegration();
    setupLogout();
    
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && autoRefreshToggle?.checked) {
        fetchOrders();
      }
    });
  }

  // Initialize application
  async function init() {
    const isAuthenticated = await checkAuth();
    if (!isAuthenticated) return;

    initAnalytics();
    setupEventListeners();
    fetchOrders();
    
    if (autoRefreshToggle) {
      autoRefreshToggle.checked = true;
      startAutoRefresh();
    }
  }

  // Start the application
  init();
});