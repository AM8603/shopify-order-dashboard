document.addEventListener('DOMContentLoaded', function () {
  API_BASE_URL = "window.location.origin";

  // ✅ All DOM elements moved inside this block
  const barcodeInput = document.getElementById('barcode-input');
  const manualSubmit = document.getElementById('manual-submit');
  const startScanBtn = document.getElementById('start-scan');
  const stopScanBtn = document.getElementById('stop-scan');
  const inventoryStatus = document.getElementById('inventory-status');
  const resultsList = document.getElementById('results-list');
  const connectionIndicator = document.getElementById('connection-indicator');
  const connectionText = document.getElementById('connection-text');

  let isScanning = false;
  let lastScanned = null;

  checkConnection();

  startScanBtn.addEventListener('click', startScanner);
  stopScanBtn.addEventListener('click', stopScanner);
  manualSubmit.addEventListener('click', processManualInput);
  barcodeInput.addEventListener('keypress', function (e) {
    if (e.key === 'Enter') processManualInput();
  });

  async function checkConnection() {
    try {
      const token = localStorage.getItem('token');
      const headers = token ? { 'Authorization': `Bearer ${token}` } : {};
      const response = await fetch(`${API_BASE_URL}/api/health`, { headers });
      if (response.ok) {
        connectionIndicator.classList.add('connected');
        connectionText.textContent = 'Connected';
        return true;
      }
      throw new Error('API not healthy');
    } catch (error) {
      connectionIndicator.classList.remove('connected');
      connectionText.textContent = 'Disconnected';
      showError('Cannot connect to server.');
      return false;
    }
  }

  async function processBarcode(barcode) {
    const status = inventoryStatus.value;
    const timestamp = new Date().toLocaleTimeString();
    addScanResult(barcode, status, timestamp, 'processing');

    try {
      const token = localStorage.getItem('token');
      if (!token) {
        showError('Authentication required. Please login.');
        window.location.href = '/login.html';
        return;
      }

      const response = await fetch(`${API_BASE_URL}/api/orders/by-tracking/${barcode}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ inventory_status: status })
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || `HTTP ${response.status}`);
      }

      const data = await response.json();
      updateScanResult(barcode, 'success', `Updated to ${status}`);
      
      // Log success for debugging
      console.log('✅ Scanner update successful:', {
        barcode,
        status,
        response: data
      });
      
      const event = new CustomEvent('barcodeScanned', { detail: { code: barcode, status } });
      document.dispatchEvent(event);
    } catch (error) {
      console.error('Failed to update order status:', error);
      updateScanResult(barcode, 'error', error.message);
    }
  }

  function processManualInput() {
    const code = barcodeInput.value.trim();
    if (!code) {
      showError('Please enter a barcode');
      return;
    }
    processBarcode(code);
    barcodeInput.value = '';
  }

  function startScanner() {
    if (isScanning) return;

    Quagga.init({
      inputStream: {
        name: "Live",
        type: "LiveStream",
        target: document.querySelector('#interactive'),
        constraints: {
          width: { min: 640 },
          height: { min: 480 },
          facingMode: "environment"
        }
      },
      locator: { patchSize: "medium", halfSample: true },
      numOfWorkers: 4,
      decoder: {
        readers: ["code_128_reader", "code_39_reader", "ean_reader"]
      },
      locate: true
    }, function (err) {
      if (err) {
        console.error('Scanner init failed:', err);
        showError('Scanner error');
        return;
      }
      Quagga.onDetected(onBarcodeDetected);
      Quagga.start();
      isScanning = true;
      startScanBtn.disabled = true;
      stopScanBtn.disabled = false;
    });
  }

  function stopScanner() {
    if (!isScanning) return;
    Quagga.stop();
    isScanning = false;
    startScanBtn.disabled = false;
    stopScanBtn.disabled = true;
  }

  function onBarcodeDetected(result) {
    const code = result.codeResult.code;
    if (lastScanned === code) return;
    lastScanned = code;
    setTimeout(() => { lastScanned = null }, 2000);
    processBarcode(code);
  }

  function addScanResult(orderId, status, timestamp, state = 'processing') {
    const scanItem = document.createElement('div');
    scanItem.className = 'scan-item';
    scanItem.id = `scan-${orderId}`;
    scanItem.innerHTML = `
      <div class="scan-info">
        <span class="scan-id">#${orderId}</span>
        <span class="scan-time">${timestamp}</span>
      </div>
      <span class="scan-status status-${status}">${status.replace('_', ' ')}</span>
    `;
    if (resultsList.querySelector('.empty-state')) resultsList.innerHTML = '';
    resultsList.insertBefore(scanItem, resultsList.firstChild);
    resultsList.scrollTop = 0;
  }

  function updateScanResult(orderId, resultType, message) {
    const scanItem = document.getElementById(`scan-${orderId}`);
    if (!scanItem) return;
    const messageDiv = document.createElement('div');
    messageDiv.className = `scan-${resultType}`;
    messageDiv.innerHTML = `
      <i class="fas ${resultType === 'success' ? 'fa-check-circle' : 'fa-exclamation-circle'}"></i>
      <span>${message}</span>
    `;
    scanItem.parentNode.insertBefore(messageDiv, scanItem.nextSibling);
  }

  function showError(message) {
    const errorDiv = document.createElement('div');
    errorDiv.className = 'scan-error';
    errorDiv.innerHTML = `
      <i class="fas fa-exclamation-circle"></i>
      <span>${message}</span>
    `;
    if (resultsList.querySelector('.empty-state')) resultsList.innerHTML = '';
    resultsList.insertBefore(errorDiv, resultsList.firstChild);
  }

  window.addEventListener('beforeunload', function () {
    if (isScanning) Quagga.stop();
  });
});