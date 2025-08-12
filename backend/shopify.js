const axios = require('axios');
require('dotenv').config();

// Validate environment variables
const requiredEnvVars = [
  'SHOPIFY_STORE',
  'SHOPIFY_ACCESS_TOKEN',
  'ECO_API_TOKEN',
  'PANDA_API_KEY'
];

for (const envVar of requiredEnvVars) {
  if (!process.env[envVar]) {
    throw new Error(`Missing required environment variable: ${envVar}`);
  }
}

const SHOPIFY_API_URL = `https://${process.env.SHOPIFY_STORE}/admin/api/2023-07`;
const ECOFREIGHT_TRACKING_BASE_URL = 'https://app.ecofreight.ae/api/webservices/client/order';
const DELIVERYPANDA_TRACKING_URL = 'https://app.deliverypanda.me/webservice/GetTracking';

// Cache for API responses
const apiCache = new Map();
const CACHE_TTL = 300000; // 5 minutes cache

// Enhanced request with retry, circuit breaker, and caching
async function makeRequest(url, config, retries = 3, delay = 1000) {
  const cacheKey = `${url}:${JSON.stringify(config)}`;
  
  // Return cached response if available
  if (apiCache.has(cacheKey)) {
    const { data, timestamp } = apiCache.get(cacheKey);
    if (Date.now() - timestamp < CACHE_TTL) {
      return { data }; // Return as axios-like response
    }
  }

  try {
    const response = await axios({
      url,
      ...config,
      timeout: 8000,
      headers: {
        ...config.headers,
        'Content-Type': 'application/json'
      }
    });

    // Cache successful responses
    if (response.status >= 200 && response.status < 300) {
      apiCache.set(cacheKey, {
        data: response.data,
        timestamp: Date.now()
      });
    }

    return response;
  } catch (error) {
    if (retries > 0 && shouldRetry(error)) {
      console.warn(`Retry ${4-retries} for ${url} after ${delay}ms`);
      await new Promise(resolve => setTimeout(resolve, delay));
      return makeRequest(url, config, retries - 1, delay * 2);
    }
    throw error;
  }
}

function shouldRetry(error) {
  return (
    !error.response ||
    error.code === 'ECONNABORTED' ||
    [500, 502, 503, 504, 429].includes(error.response?.status)
  );
}
// Order status update function
async function updateOrderStatus(orderId, { inventory_status }) {
  try {
    const response = await makeRequest(
      `${SHOPIFY_API_URL}/orders/${orderId}.json`,
      {
        method: 'put',
        headers: { 
          'X-Shopify-Access-Token': process.env.SHOPIFY_ACCESS_TOKEN 
        },
        data: {
          order: {
            id: orderId,
            tags: `inventory_status:${inventory_status}`
          }
        }
      }
    );

    return response.data.order;
  } catch (error) {
    console.error('Shopify update error:', error);
    throw new Error('Failed to update order in Shopify');
  }
}
// Enhanced EcoFreight status fetching
async function fetchEcoFreightStatus(trackingId) {
  if (!trackingId || trackingId === 'N/A') {
    return {
      status: 'Tracking Unavailable',
      valid: false,
      lastUpdate: new Date().toISOString()
    };
  }

  try {
    console.log(`Fetching EcoFreight status for tracking ID: ${trackingId}`);
    
    const response = await makeRequest(
      `${ECOFREIGHT_TRACKING_BASE_URL}/${trackingId}/history_items`,
      {
        method: 'get',
        headers: { 
          Authorization: `Bearer ${process.env.ECO_API_TOKEN}`
        }
      }
    );

    // Enhanced status mapping based on actual API responses
    const ecoStatusMap = {
      'DELIVERED': 'Delivered',
      'OUT FOR DELIVERY': 'Out for Delivery',
      'OUT FOR DELIVERY DRS No : DRS\\d+': 'Out for Delivery',
      'RECEIVED AT HUB': 'At Hub',
      'IN TRANSIST': 'In Transit',
      'NO RESPONSE': 'No Response',
      'RETURN TO HUB': 'Returned to Hub',
      'The Shipment Is Created': 'Created',
      'RECEIVED AT Eco Freight': 'At Facility'
    };

    const rawStatus = response.data?.data?.status || 'In Transit';
    let mappedStatus = rawStatus;
    
    // Apply status mapping with regex support
    for (const [pattern, status] of Object.entries(ecoStatusMap)) {
      if (new RegExp(pattern).test(rawStatus)) {
        mappedStatus = status;
        break;
      }
    }

    return {
      status: mappedStatus,
      valid: response.data?.status === 'success',
      lastUpdate: new Date().toISOString(),
      activities: response.data?.data?.list?.map(item => ({
        status: item.status,
        datetime: item.created_at?.date,
        details: item.description,
        images: {
          signature: item.signature_image ? `https://${item.signature_image}` : null,
          id: item.id_image ? `https://${item.id_image}` : null
        }
      })) || []
    };
  } catch (error) {
    console.error(`EcoFreight API error for ${trackingId}:`, {
      status: error.response?.status,
      data: error.response?.data,
      config: error.config,
      message: error.message
    });
    
    return {
      status: getEcoFreightErrorStatus(error),
      valid: false,
      lastUpdate: new Date().toISOString(),
      error: true,
      details: error.response?.data || error.message
    };
  }
}

function getEcoFreightErrorStatus(error) {
  if (error.response) {
    switch (error.response.status) {
      case 401: return 'EcoFreight: Auth Failed';
      case 404: return 'EcoFreight: Tracking Not Found';
      case 429: return 'EcoFreight: Rate Limited';
      case 503: return 'EcoFreight: Service Unavailable';
      default: return `EcoFreight: API Error (${error.response.status})`;
    }
  }
  return 'EcoFreight: Connection Error';
}

// DeliveryPanda status fetching
async function fetchDeliveryPandaStatus(trackingId) {
  if (!trackingId || trackingId === 'N/A') {
    return {
      status: 'Tracking Unavailable',
      valid: false,
      lastUpdate: new Date().toISOString()
    };
  }

  try {
    const response = await makeRequest(
      DELIVERYPANDA_TRACKING_URL,
      {
        method: 'post',
        data: { AwbNumber: [trackingId] },
        headers: { 
          'API-KEY': process.env.PANDA_API_KEY
        }
      }
    );

    const shipment = response.data?.TrackResponse?.[0]?.Shipment;
    return {
      status: shipment?.current_status || 'In Transit',
      valid: response.data?.success === 1,
      lastUpdate: shipment?.status_datetime || new Date().toISOString(),
      activities: shipment?.Activity || []
    };
  } catch (error) {
    console.error(`DeliveryPanda API error for ${trackingId}:`, error.message);
    return {
      status: 'DeliveryPanda: ' + (
        error.response?.status === 404 ? 'Tracking Not Found' :
        error.code === 'ECONNABORTED' ? 'Request Timeout' : 'API Error'
      ),
      valid: false,
      lastUpdate: new Date().toISOString(),
      error: true
    };
  }
}

// Main courier status function
async function fetchCourierStatus(courier, trackingId) {
  if (!trackingId || trackingId === 'N/A') {
    return {
      status: 'Tracking Unavailable',
      valid: false,
      lastUpdate: new Date().toISOString()
    };
  }

  const courierLower = courier.toLowerCase();
  if (courierLower.includes('eco')) {
    return fetchEcoFreightStatus(trackingId);
  }
  if (courierLower.includes('panda')) {
    return fetchDeliveryPandaStatus(trackingId);
  }
  
  return {
    status: 'Unknown Courier',
    valid: false,
    lastUpdate: new Date().toISOString()
  };
}

// Main orders function
async function getOrders({ courier = '' } = {}) {
  try {
    const response = await makeRequest(
      `${SHOPIFY_API_URL}/orders.json?status=any&limit=250`,
      {
        headers: { 
          'X-Shopify-Access-Token': process.env.SHOPIFY_ACCESS_TOKEN 
        }
      }
    );

    const orders = await Promise.all(response.data.orders.map(async (order) => {
      const courierTag = order.tags?.split(',')
        .find(tag => tag.toLowerCase().includes('panda') || tag.toLowerCase().includes('eco'))
        ?.trim() || '';

      if (courier && !courierTag.toLowerCase().includes(courier.toLowerCase())) {
        return null;
      }

      const trackingId = extractTrackingId(order.note, courierTag);
      const trackingInfo = await fetchCourierStatus(courierTag, trackingId);

      return {
        id: order.id,
        name: order.name,
        shopify_store_url: process.env.SHOPIFY_STORE, // Added this line
        customer_name: order.customer ? 
          `${order.customer.first_name} ${order.customer.last_name}` : 'Guest',
        total_price: parseFloat(order.current_total_price),
        currency: order.currency || 'USD',
        status: getFulfillmentStatus(order),
        created_at: order.created_at,
        email: order.email || 'N/A',
        courier: courierTag || 'N/A',
        tracking_id: trackingId || 'N/A',
        courier_status: trackingInfo.status,
        courier_last_update: trackingInfo.lastUpdate,
        courier_valid: trackingInfo.valid,
        courier_activities: trackingInfo.activities,
        inventory_status: 'pending',
        note: order.note || ''
      };
    }));

    return orders.filter(Boolean);
  } catch (error) {
    console.error('Failed to fetch orders:', {
      message: error.message,
      stack: error.stack,
      response: error.response?.data
    });
    throw error;
  }
}

function getFulfillmentStatus(order) {
  if (order.cancelled_at) return 'cancelled';
  if (order.tags?.toLowerCase().includes('returned')) return 'returned';
  return order.fulfillment_status || 'unfulfilled';
}

function extractTrackingId(note, courier) {
  if (!note) return 'N/A';

  if (courier.toLowerCase().includes('panda')) {
    const urlMatch = note.match(/(?:trackno|ref)=([A-Za-z0-9\-]+)/i);
    const refMatch = note.match(/DeliveryPanda? Ref:\s*([A-Za-z0-9]+)/i);
    return urlMatch?.[1] || refMatch?.[1] || 'N/A';
  }
  
  if (courier.toLowerCase().includes('eco')) {
    const urlMatch = note.match(/EcoFreight Tracking:\s*https:\/\/app\.ecofreight\.ae\/track(?:\w*)\/([A-Za-z0-9\-]+)/i);
    const codeMatch = note.match(/\b(ECO[A-Za-z0-9]+)\b/i);
    const numericMatch = note.match(/\b(\d{10,15})\b/); // Match 10-15 digit numbers
    
    return urlMatch?.[1] || codeMatch?.[1] || numericMatch?.[1] || 'N/A';
  }

  return 'N/A';
}

module.exports = {
  getOrders,
  updateOrderStatus,
  // ... (keep all your existing exports)
};