const fs = require('fs');
const path = require('path');

const STATUS_FILE = path.join(__dirname, 'statusStore.json');

function loadStatuses() {
  try {
    const data = fs.readFileSync(STATUS_FILE, 'utf-8');
    return JSON.parse(data);
  } catch (err) {
    return {};
  }
}

function saveStatuses(statuses) {
  fs.writeFileSync(STATUS_FILE, JSON.stringify(statuses, null, 2));
}

function setStatus(trackingId, status) {
  const statuses = loadStatuses();
  statuses[trackingId.toLowerCase()] = status;
  saveStatuses(statuses);
}

function getStatus(trackingId) {
  const statuses = loadStatuses();
  return statuses[trackingId.toLowerCase()] || null;
}

function getAllStatuses() {
  return loadStatuses();
}

module.exports = { setStatus, getStatus, getAllStatuses };
