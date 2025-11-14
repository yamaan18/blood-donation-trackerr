/**
 * app.js
 * Full frontend logic: supabase client, geocoding, CRUD, map, realtime
 *
 * IMPORTANT: replace SUPABASE_URL and SUPABASE_ANON_KEY below with your project's values.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.32.0";

// ---------- CONFIG: REPLACE THESE ----------
const SUPABASE_URL = "https://jodtqpyngttpdrckhfam.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpvZHRxcHluZ3R0cGRyY2toZmFtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTgwMTc2ODIsImV4cCI6MjA3MzU5MzY4Mn0.hYzB2y8aw603DrZik8P2kgIwyICYf0ojgSuZpScPT_g";
// ------------------------------------------

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

/* ---------------- Helper functions for donation eligibility ---------------- */
function checkDonationEligibility(lastDonationDate) {
  if (!lastDonationDate) return true; // New donors are eligible
  
  const lastDate = new Date(lastDonationDate);
  const today = new Date();
  const daysSinceLastDonation = Math.floor((today - lastDate) / (1000 * 60 * 60 * 24));
  
  // Standard rule: 56 days between donations (8 weeks)
  return daysSinceLastDonation >= 56;
}

function getDaysUntilEligible(lastDonationDate) {
  if (!lastDonationDate) return 0;
  
  const lastDate = new Date(lastDonationDate);
  const today = new Date();
  const daysSinceLastDonation = Math.floor((today - lastDate) / (1000 * 60 * 60 * 24));
  const daysUntilEligible = 56 - daysSinceLastDonation;
  
  return Math.max(0, daysUntilEligible);
}

/* ---------------- Utility helpers ---------------- */

function $(id){ return document.getElementById(id); }

function showMsg(el, msg, isError=false){
  el.textContent = msg;
  el.style.color = isError ? "crimson" : "green";
  setTimeout(()=> { if (el.textContent === msg) el.textContent = ""; }, 6000);
}

// Haversine distance in km between two coords
function distanceKm(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return Infinity;
  const R = 6371;
  const φ1 = lat1 * Math.PI/180;
  const φ2 = lat2 * Math.PI/180;
  const Δφ = (lat2-lat1) * Math.PI/180;
  const Δλ = (lon2-lon1) * Math.PI/180;
  const a = Math.sin(Δφ/2)*Math.sin(Δφ/2) + Math.cos(φ1)*Math.cos(φ2)*Math.sin(Δλ/2)*Math.sin(Δλ/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
}

/* --------------- Geocoding (Nominatim) --------------- */
async function geocodeText(address) {
  if (!address) return null;
  try {
    const q = encodeURIComponent(address);
    const url = `https://nominatim.openstreetmap.org/search?q=${q}&format=json&limit=1`;
    const res = await fetch(url, { headers: { 'Accept-Language': 'en' }});
    const arr = await res.json();
    if (!arr || arr.length === 0) return null;
    const item = arr[0];
    return { lat: parseFloat(item.lat), lon: parseFloat(item.lon), display_name: item.display_name };
  } catch (err) {
    console.error("geocode error", err);
    return null;
  }
}

/* --------------- Map (Leaflet) --------------- */
const map = L.map('map', { 
  center: [28.6139, 77.2090], // Delhi coordinates
  zoom: 10,
  maxBounds: [
    [28.4, 76.8], // Southwest boundary
    [28.9, 77.5]  // Northeast boundary
  ],
  maxBoundsViscosity: 1.0
});
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  attribution: '&copy; OpenStreetMap contributors'
}).addTo(map);

let myLocationMarker = null;
let myCoords = null;

function setMapCenter(lat, lon, label){
  map.setView([lat, lon], 12, { animate: true });
  if (myLocationMarker) myLocationMarker.remove();
  myLocationMarker = L.marker([lat, lon]).addTo(map).bindPopup(label||"You").openPopup();
}

/* ========== MAP LAYERS & TOGGLE ========== */
let donorMarkersLayer = L.layerGroup().addTo(map);
let requestMarkersLayer = L.layerGroup().addTo(map);
let currentMapView = 'both'; // 'donors', 'requests', or 'both'

// Custom marker icons
const donorIcon = L.divIcon({
  className: 'custom-donor-marker',
  html: '<div style="background-color: #10b981; width: 30px; height: 30px; border-radius: 50%; border: 3px solid white; box-shadow: 0 2px 8px rgba(0,0,0,0.3);"></div>',
  iconSize: [30, 30],
  iconAnchor: [15, 15]
});

const requestIconNormal = L.divIcon({
  className: 'custom-request-marker',
  html: '<div style="background-color: #3b82f6; width: 30px; height: 30px; border-radius: 50%; border: 3px solid white; box-shadow: 0 2px 8px rgba(0,0,0,0.3);"></div>',
  iconSize: [30, 30],
  iconAnchor: [15, 15]
});

const requestIconUrgent = L.divIcon({
  className: 'custom-request-marker',
  html: '<div style="background-color: #f97316; width: 30px; height: 30px; border-radius: 50%; border: 3px solid white; box-shadow: 0 2px 8px rgba(0,0,0,0.3);"></div>',
  iconSize: [30, 30],
  iconAnchor: [15, 15]
});

const requestIconCritical = L.divIcon({
  className: 'custom-request-marker',
  html: '<div style="background-color: #ef4444; width: 30px; height: 30px; border-radius: 50%; border: 3px solid white; box-shadow: 0 2px 8px rgba(0,0,0,0.3); animation: pulse 1.5s infinite;"></div>',
  iconSize: [30, 30],
  iconAnchor: [15, 15]
});

// Map toggle functionality
function setupMapToggle() {
  const toggleButtons = document.querySelectorAll('.map-toggle');
  
  toggleButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const viewType = btn.getAttribute('data-type');
      currentMapView = viewType;
      
      // Update button styles
      toggleButtons.forEach(b => {
        b.classList.remove('active', 'bg-purple-600', 'text-white', 'border-purple-600');
        b.classList.add('bg-white', 'text-gray-700', 'border-gray-200');
      });
      btn.classList.add('active', 'bg-purple-600', 'text-white', 'border-purple-600');
      btn.classList.remove('bg-white', 'text-gray-700', 'border-gray-200');
      
      // Toggle layers
      if (viewType === 'donors') {
        map.addLayer(donorMarkersLayer);
        map.removeLayer(requestMarkersLayer);
      } else if (viewType === 'requests') {
        map.removeLayer(donorMarkersLayer);
        map.addLayer(requestMarkersLayer);
      } else { // both
        map.addLayer(donorMarkersLayer);
        map.addLayer(requestMarkersLayer);
      }
    });
  });
}

// Add donor marker to map
function addDonorMarker(donor) {
  if (!donor.latitude || !donor.longitude) return;
  
  const popupContent = `
    <div style="min-width: 200px;">
      <h4 style="font-weight: bold; color: #10b981; margin-bottom: 8px;">🩸 ${donor.name}</h4>
      <p style="margin: 4px 0;"><strong>Blood Group:</strong> ${donor.blood_group}</p>
      <p style="margin: 4px 0;"><strong>Phone:</strong> ${donor.phone || 'N/A'}</p>
      <p style="margin: 4px 0;"><strong>Location:</strong> ${donor.location_text || 'N/A'}</p>
      <p style="margin: 4px 0;"><strong>Status:</strong> <span style="color: ${donor.eligible_to_donate ? '#10b981' : '#ef4444'};">${donor.eligible_to_donate ? '✅ Available' : '❌ Not Available'}</span></p>
      ${donor.last_donation_date ? `<p style="margin: 4px 0; font-size: 12px; color: #6b7280;">Last donated: ${new Date(donor.last_donation_date).toLocaleDateString()}</p>` : ''}
    </div>
  `;
  
  const marker = L.marker([donor.latitude, donor.longitude], { icon: donorIcon })
    .bindPopup(popupContent);
  
  donorMarkersLayer.addLayer(marker);
}

// Add request marker to map
function addRequestMarker(request) {
  if (!request.latitude || !request.longitude) return;
  
  let icon = requestIconNormal;
  if (request.urgency === 'urgent') icon = requestIconUrgent;
  if (request.urgency === 'critical') icon = requestIconCritical;
  
  const urgencyColor = request.urgency === 'critical' ? '#ef4444' : 
                       request.urgency === 'urgent' ? '#f97316' : '#3b82f6';
  
  const popupContent = `
    <div style="min-width: 200px;">
      <h4 style="font-weight: bold; color: ${urgencyColor}; margin-bottom: 8px;">🆘 Blood Needed: ${request.blood_group}</h4>
      <p style="margin: 4px 0;"><strong>Patient:</strong> ${request.requester_name || 'N/A'}</p>
      <p style="margin: 4px 0;"><strong>Contact:</strong> ${request.requester_phone || 'N/A'}</p>
      <p style="margin: 4px 0;"><strong>Location:</strong> ${request.location_text || 'N/A'}</p>
      <p style="margin: 4px 0;"><strong>Urgency:</strong> <span style="color: ${urgencyColor}; text-transform: uppercase; font-weight: bold;">${request.urgency || 'normal'}</span></p>
      <p style="margin: 4px 0; font-size: 12px; color: #6b7280;">Posted: ${new Date(request.created_at).toLocaleString()}</p>
    </div>
  `;
  
  const marker = L.marker([request.latitude, request.longitude], { icon })
    .bindPopup(popupContent);
  
  requestMarkersLayer.addLayer(marker);
}

/* --------------- DOM elements --------------- */
const donorForm = $('donorForm');
const donorMessage = $('donorMessage');
const getMyLocationBtn = $('getMyLocation');
const requestForm = $('requestForm');
const requestMessage = $('requestMessage');
const reqUseMyLoc = $('reqUseMyLoc');
const donorList = $('donorList');
const requestList = $('requestList');
const searchBtn = $('searchBtn');
const clearBtn = $('clearBtn');
const searchMessage = $('searchMessage');
const mapInfo = $('mapInfo');
const centerToMy = $('centerToMy');

/* --------------- Core functions --------------- */

async function registerDonor(e) {
  e.preventDefault();
  
  const name = $('donorName').value.trim();
  const email = $('donorEmail').value.trim();
  const phone = $('donorPhone').value.trim();
  const blood = $('donorBlood').value;
  const locationText = $('donorLocation').value.trim();
  const lastDonationDate = $('lastDonationDate').value || null;

  if (!name || !email || !blood) {
    showMsg(donorMessage, "Please fill name, email and blood group", true);
    return;
  }

  const isEligible = checkDonationEligibility(lastDonationDate);
  const daysUntilEligible = getDaysUntilEligible(lastDonationDate);

  showMsg(donorMessage, "Registering donor...");

  let lat=null, lon=null;
  if (locationText) {
    const geo = await geocodeText(locationText);
    if (geo) { lat = geo.lat; lon = geo.lon; }
  }

  const { data, error } = await supabase
    .from('donors')
    .insert([{
      name,
      email,
      phone,
      blood_group: blood,
      location_text: locationText || null,
      latitude: lat,
      longitude: lon,
      available: isEligible,
      last_donation_date: lastDonationDate,
      eligible_to_donate: isEligible,
      days_until_eligible: daysUntilEligible
    }]);
    
  if (error) {
    console.error(error);
    showMsg(donorMessage, "Error: " + error.message, true);
  } else {
    if (isEligible) {
      showMsg(donorMessage, "Donor registered ✅ You are eligible to donate!");
    } else {
      showMsg(donorMessage, `Donor registered ✅ You can donate again in ${daysUntilEligible} days.`);
    }
    donorForm.reset();
    fetchAndRenderDonors();
  }
}

async function createRequest(e) {
  e.preventDefault();
  
  const rname = $('reqName').value.trim();
  const rphone = $('reqPhone').value.trim();
  const rblood = $('reqBlood').value;
  const rloc = $('reqLocation').value.trim();
  const urgency = $('reqUrgency') ? $('reqUrgency').value : 'normal';

  if (!rblood || !rloc) {
    showMsg(requestMessage, "Please provide blood group and location", true);
    return;
  }

  showMsg(requestMessage, "Creating request...");

  const geo = await geocodeText(rloc);
  let lat = null, lon = null;
  if (geo) { lat = geo.lat; lon = geo.lon; }

  const { data, error } = await supabase
    .from('requests')
    .insert([{
      requester_name: rname || null,
      requester_phone: rphone || null,
      blood_group: rblood,
      location_text: rloc,
      latitude: lat,
      longitude: lon,
      urgency: urgency,
      status: 'open'
    }]);

  if (error) {
    console.error(error);
    showMsg(requestMessage, "Error: " + error.message, true);
  } else {
    showMsg(requestMessage, "Request created ✅");
    requestForm.reset();
    fetchAndRenderRequests();
    if (lat && lon) setMapCenter(lat, lon, `Request: ${rblood}`);
    if (data && data[0]) {
      findNearbyDonorsForRequest(data[0]);
    }
  }
}

/* Fetch donors (optionally filter) */
async function fetchDonors(filter={}) {
  let q = supabase.from('donors').select('*').order('created_at', { ascending: false });
  if (filter.blood) q = q.eq('blood_group', filter.blood);
  if (filter.available !== undefined) q = q.eq('available', filter.available);
  const { data, error } = await q;
  if (error) { console.error(error); return []; }
  return data || [];
}

/* Fetch requests */
async function fetchRequests() {
  const { data, error } = await supabase.from('requests').select('*').order('created_at', { ascending: false }).limit(20);
  if (error) { console.error(error); return []; }
  return data || [];
}

/* Render donor list */
async function fetchAndRenderDonors(filter={}) {
  donorList.innerHTML = 'Loading donors...';
  const donors = await fetchDonors(filter);
  donorList.innerHTML = '';
  if (!donors || donors.length === 0) {
    donorList.innerHTML = '<div class="text-sm text-gray-600">No donors found.</div>';
    return;
  }

  const searchLoc = $('searchLocation').value.trim();
  let baseLat=null, baseLon=null;
  if (searchLoc) {
    const geo = await geocodeText(searchLoc);
    if (geo) { baseLat = geo.lat; baseLon = geo.lon; }
  } else if (myCoords) {
    baseLat = myCoords.lat; baseLon = myCoords.lon;
  }

  donors.forEach(d => {
    d._distance = baseLat ? distanceKm(baseLat, baseLon, d.latitude, d.longitude) : Infinity;
  });

  donors.sort((a,b) => (a._distance || Infinity) - (b._distance || Infinity));

  // Clear existing markers
  donorMarkersLayer.clearLayers();

  for (const d of donors) {
    const card = document.createElement('div');
    
    const cardClass = d.eligible_to_donate 
      ? 'p-3 border border-green-200 bg-green-50 rounded-lg flex items-start justify-between hover:shadow-md transition-all duration-200'
      : 'p-3 border border-yellow-200 bg-yellow-50 rounded-lg flex items-start justify-between hover:shadow-md transition-all duration-200';
    
    card.className = cardClass;
    
    const eligibilityBadge = d.eligible_to_donate 
      ? '<span class="text-xs bg-green-100 text-green-800 px-2 py-1 rounded-full ml-2">✅ Can Donate</span>'
      : `<span class="text-xs bg-yellow-100 text-yellow-800 px-2 py-1 rounded-full ml-2">⏳ ${d.days_until_eligible || 0} days</span>`;

    const lastDonationInfo = d.last_donation_date 
      ? `<div class="text-xs text-gray-500 mt-1">Last donated: ${new Date(d.last_donation_date).toLocaleDateString()}</div>`
      : '<div class="text-xs text-gray-500 mt-1">New donor</div>';
    
    card.innerHTML = `
      <div class="flex-1">
        <div class="font-semibold text-gray-900">${d.name} ${eligibilityBadge}</div>
        <div class="text-sm text-gray-600">${d.blood_group} • ${d.location_text || '—'}</div>
        <div class="text-sm text-gray-500">${d.phone || ''} ${d.email ? ' • ' + d.email : ''}</div>
        ${lastDonationInfo}
        <div class="text-sm text-gray-500">${isFinite(d._distance) ? d._distance.toFixed(1) + ' km away' : ''}</div>
      </div>
      <div class="flex flex-col gap-2 items-end">
        <button class="contactBtn ${d.eligible_to_donate ? 'bg-green-600' : 'bg-gray-400'} text-white px-3 py-1 rounded text-sm" 
                data-id="${d.id}" ${!d.eligible_to_donate ? 'disabled' : ''}>
          ${d.eligible_to_donate ? 'Contact' : 'Not Available'}
        </button>
        <button class="centerBtn bg-gray-100 px-2 py-1 rounded text-sm" 
                data-lat="${d.latitude}" data-lon="${d.longitude}">View</button>
      </div>
    `;
    donorList.appendChild(card);

    // Add marker using new function
    addDonorMarker(d);
  }
  mapInfo.textContent = `${donors.length} donors shown.`;
}

/* Render recent requests */
async function fetchAndRenderRequests() {
  requestList.innerHTML = 'Loading requests...';
  const reqs = await fetchRequests();
  requestList.innerHTML = '';
  
  // Clear existing markers
  requestMarkersLayer.clearLayers();
  
  if (!reqs || reqs.length === 0) {
    requestList.innerHTML = '<div class="text-sm text-gray-600">No requests.</div>';
    return;
  }
  
  for (const r of reqs) {
    const el = document.createElement('div');
    
    const urgencyColors = {
      'critical': 'border-red-300 bg-red-50',
      'urgent': 'border-orange-300 bg-orange-50',
      'normal': 'border-blue-300 bg-blue-50'
    };
    const colorClass = urgencyColors[r.urgency] || urgencyColors['normal'];
    
    el.className = `p-2 border rounded mb-2 flex justify-between items-start ${colorClass}`;
    el.innerHTML = `
      <div>
        <div class="font-semibold">${r.blood_group} • ${r.location_text}</div>
        <div class="text-sm text-gray-600">${r.requester_name || ''} ${r.requester_phone || ''}</div>
        <div class="text-xs text-gray-500">Urgency: <strong class="uppercase">${r.urgency || 'normal'}</strong></div>
        <div class="text-xs text-gray-500">${new Date(r.created_at).toLocaleString()}</div>
      </div>
      <div class="flex flex-col gap-2">
        <button class="viewReqBtn bg-gray-100 px-2 py-1 rounded" data-lat="${r.latitude}" data-lon="${r.longitude}">Map</button>
      </div>
    `;
    requestList.appendChild(el);
    
    // Add marker using new function
    addRequestMarker(r);
  }
}

/* Find nearby donors for a given request */
async function findNearbyDonorsForRequest(requestRow) {
  if (!requestRow.latitude || !requestRow.longitude) {
    showMsg(requestMessage, "Request saved but location couldn't be geocoded to find nearby donors.", true);
    return;
  }
  
  const allDonors = await fetchDonors({ available: true, blood: requestRow.blood_group });
  const eligibleDonors = allDonors.filter(d => d.eligible_to_donate !== false);
  
  const matches = eligibleDonors.map(d => {
    return { donor: d, dist: distanceKm(requestRow.latitude, requestRow.longitude, d.latitude, d.longitude) };
  }).filter(x => isFinite(x.dist)).sort((a,b) => a.dist - b.dist).slice(0,8);

  if (matches.length === 0) {
    showMsg(requestMessage, "No eligible donors found nearby automatically.", true);
    return;
  }

  showMsg(requestMessage, `Found ${matches.length} eligible donors near request (closest ${matches[0].dist.toFixed(1)} km).`);
  setMapCenter(requestRow.latitude, requestRow.longitude, `Request: ${requestRow.blood_group}`);
  
  donorMarkersLayer.clearLayers();
  matches.forEach(m => {
    if (m.donor.latitude && m.donor.longitude) {
      addDonorMarker(m.donor);
    }
  });

  donorList.innerHTML = '';
  matches.forEach(m => {
    const d = m.donor;
    const card = document.createElement('div');
    card.className = 'p-3 border border-green-200 bg-green-50 rounded-lg flex items-start justify-between';
    card.innerHTML = `
      <div>
        <div class="font-semibold">${d.name} <span class="text-xs bg-green-100 text-green-800 px-2 py-1 rounded-full">✅ Available</span></div>
        <div class="text-sm text-gray-600">${d.blood_group} • ${d.location_text || ''}</div>
        <div class="text-sm text-gray-500">${m.dist.toFixed(1)} km away</div>
      </div>
      <div class="flex flex-col gap-2 items-end">
        <button class="contactBtn bg-green-600 text-white px-3 py-1 rounded" data-id="${d.id}">Contact</button>
        <button class="centerBtn bg-gray-100 px-2 py-1 rounded" data-lat="${d.latitude}" data-lon="${d.longitude}">View</button>
      </div>
    `;
    donorList.appendChild(card);
  });
}

/* ----------------- Realtime subscriptions ----------------- */
function subscribeRealtime() {
  supabase.channel('public:requests')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'requests' }, payload => {
      const r = payload.new;
      const notif = `New request: ${r.blood_group} at ${r.location_text || 'unknown'}`;
      const el = document.createElement('div');
      el.className = 'p-2 border rounded mb-2 bg-yellow-50';
      el.innerHTML = `<div class="font-semibold">${r.blood_group}</div><div class="text-sm">${r.location_text || ''}</div>`;
      requestList.prepend(el);
      showMsg(mapInfo, notif);
    })
    .subscribe();
}

/* ----------------- Event wiring ----------------- */

donorForm.addEventListener('submit', function(e) {
    e.preventDefault();
    registerDonor(e);
    return false;
});

requestForm.addEventListener('submit', function(e) {
    e.preventDefault();
    createRequest(e);
    return false;
});

getMyLocationBtn.addEventListener('click', async () => {
  if (!navigator.geolocation) { showMsg(donorMessage, "Geolocation not supported", true); return; }
  navigator.geolocation.getCurrentPosition(async (pos) => {
    myCoords = { lat: pos.coords.latitude, lon: pos.coords.longitude };
    setMapCenter(myCoords.lat, myCoords.lon, "You");
    const rev = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${myCoords.lat}&lon=${myCoords.lon}`);
    const info = await rev.json();
    $('donorLocation').value = info.display_name || '';
    showMsg(donorMessage, "Location set from device");
  }, (err) => {
    showMsg(donorMessage, "Unable to fetch location: " + err.message, true);
  });
});

reqUseMyLoc.addEventListener('click', () => {
  if (!myCoords) {
    if (!navigator.geolocation) { showMsg(requestMessage, "Geolocation not supported", true); return; }
    navigator.geolocation.getCurrentPosition(async (pos) => {
      myCoords = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      setMapCenter(myCoords.lat, myCoords.lon, "You");
      const rev = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${myCoords.lat}&lon=${myCoords.lon}`);
      const info = await rev.json();
      $('reqLocation').value = info.display_name || '';
      showMsg(requestMessage, "Location set from device");
    }, (err) => showMsg(requestMessage, "Location error: " + err.message, true));
  } else {
    $('reqLocation').value = `${myCoords.lat}, ${myCoords.lon}`;
    showMsg(requestMessage, "Location filled");
  }
});

searchBtn.addEventListener('click', async () => {
  const blood = $('searchBlood').value;
  const loc = $('searchLocation').value.trim();
  searchMessage.textContent = 'Searching...';
  await fetchAndRenderDonors( blood ? {blood: blood} : {} );
  searchMessage.textContent = '';
});

clearBtn.addEventListener('click', () => {
  $('searchBlood').value = '';
  $('searchLocation').value = '';
  fetchAndRenderDonors();
});

mapInfo.textContent = 'Ready';
centerToMy.addEventListener('click', () => {
  if (myCoords) setMapCenter(myCoords.lat, myCoords.lon, "You");
  else showMsg(mapInfo, "My location unknown — use 'Use My Location' first", true);
});

document.addEventListener('click', (ev) => {
  if (ev.target && ev.target.matches('.centerBtn')) {
    const lat = ev.target.dataset.lat;
    const lon = ev.target.dataset.lon;
    if (lat && lon) setMapCenter(lat, lon);
  } else if (ev.target && ev.target.matches('.contactBtn')) {
    const id = ev.target.dataset.id;
    (async () => {
      const { data, error } = await supabase.from('donors').select('*').eq('id', id).single();
      if (error || !data) return alert("Unable to fetch donor details");
      
      const eligibilityText = data.eligible_to_donate 
        ? "✅ Available to donate now"
        : `⏳ Can donate again in ${data.days_until_eligible || 0} days`;
      
      const lastDonationText = data.last_donation_date 
        ? `\nLast donation: ${new Date(data.last_donation_date).toLocaleDateString()}`
        : "\nStatus: New donor";
        
      alert(`Contact ${data.name}\nPhone: ${data.phone || '—'}\nEmail: ${data.email || '—'}\nLocation: ${data.location_text || '—'}${lastDonationText}\n${eligibilityText}`);
    })();
  } else if (ev.target && ev.target.matches('.viewReqBtn')) {
    const lat = ev.target.dataset.lat, lon = ev.target.dataset.lon;
    if (lat && lon) setMapCenter(lat, lon, "Request Here");
  }
});

/* ----------------- Init fetches ----------------- */
let started = false;
async function start() {
  if (started) return;
  started = true;
  setupMapToggle();
  await fetchAndRenderDonors();
  await fetchAndRenderRequests();
  subscribeRealtime();
}

// Initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start);
} else {
  start();
}