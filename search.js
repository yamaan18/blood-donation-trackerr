// Import Supabase
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.32.0";

// Your Supabase credentials (same as in app.js)
const SUPABASE_URL = "https://jodtqpyngttpdrckhfam.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpvZHRxcHluZ3R0cGRyY2toZmFtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTgwMTc2ODIsImV4cCI6MjA3MzU5MzY4Mn0.hYzB2y8aw603DrZik8P2kgIwyICYf0ojgSuZpScPT_g"; 

// Initialize Supabase client
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Get form elements
const searchForm = document.getElementById('searchForm');
const resultsContainer = document.getElementById('resultsContainer');
const donorResults = document.getElementById('donorResults');

// Map variables
let map;
let routingControl;
let requestLocation = null;
let donorMarkers = [];

// Initialize map
function initMap() {
    if (!map) {
        map = L.map('searchMap').setView([28.6139, 77.2090], 11); // Default: Delhi
        
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '© OpenStreetMap contributors',
            maxZoom: 19
        }).addTo(map);
    }
}

// Geocode location to get coordinates
async function geocodeLocation(locationText) {
    try {
        const response = await fetch(
            `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(locationText)}`
        );
        const data = await response.json();
        
        if (data && data.length > 0) {
            return {
                lat: parseFloat(data[0].lat),
                lng: parseFloat(data[0].lon)
            };
        }
        return null;
    } catch (error) {
        console.error('Geocoding error:', error);
        return null;
    }
}

// Calculate distance between two points (Haversine formula)
function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371; // Earth's radius in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = 
        Math.sin(dLat/2) * Math.sin(dLat/2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
        Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    const distance = R * c;
    return distance.toFixed(1); // Return distance in km with 1 decimal
}

// Estimate travel time (assuming average speed of 30 km/h in city)
function estimateTravelTime(distanceKm) {
    const avgSpeed = 30; // km/h
    const timeInMinutes = (distanceKm / avgSpeed) * 60;
    return Math.round(timeInMinutes);
}

// Show route on map
function showRoute(donorLat, donorLng, donorName) {
    if (!requestLocation) {
        alert('Request location not found!');
        return;
    }
    
    // Remove previous routing control if exists
    if (routingControl) {
        map.removeControl(routingControl);
    }
    
    // Create new routing control
    routingControl = L.Routing.control({
        waypoints: [
            L.latLng(donorLat, donorLng),
            L.latLng(requestLocation.lat, requestLocation.lng)
        ],
        routeWhileDragging: false,
        showAlternatives: false,
        lineOptions: {
            styles: [{color: '#d63031', opacity: 0.8, weight: 5}]
        },
        createMarker: function(i, waypoint, n) {
            const marker = L.marker(waypoint.latLng, {
                draggable: false,
                icon: L.icon({
                    iconUrl: i === 0 
                        ? 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-red.png'
                        : 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-blue.png',
                    shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
                    iconSize: [25, 41],
                    iconAnchor: [12, 41],
                    popupAnchor: [1, -34],
                    shadowSize: [41, 41]
                })
            });
            
            if (i === 0) {
                marker.bindPopup(`<b>🩸 Donor: ${donorName}</b>`);
            } else {
                marker.bindPopup('<b>📍 Request Location</b>');
            }
            
            return marker;
        }
    }).addTo(map);
    
    // Fit map to show the route
    routingControl.on('routesfound', function(e) {
        const route = e.routes[0];
        map.fitBounds(route.bounds, { padding: [50, 50] });
    });
}

// Clear all donor markers
function clearDonorMarkers() {
    donorMarkers.forEach(marker => map.removeLayer(marker));
    donorMarkers = [];
}

// Add donor markers to map
function addDonorMarkers(donors) {
    clearDonorMarkers();
    
    donors.forEach(donor => {
        if (donor.latitude && donor.longitude) {
            const marker = L.marker([donor.latitude, donor.longitude], {
                icon: L.icon({
                    iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-red.png',
                    shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
                    iconSize: [25, 41],
                    iconAnchor: [12, 41],
                    popupAnchor: [1, -34],
                    shadowSize: [41, 41]
                })
            }).addTo(map);
            
            marker.bindPopup(`
                <b>🩸 ${donor.name}</b><br>
                Blood Group: ${donor.blood_group}<br>
                Phone: ${donor.phone}<br>
                Distance: ${donor.distance} km
            `);
            
            donorMarkers.push(marker);
        }
    });
}

// Handle form submission
searchForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    
    // Get form values
    const bloodGroup = document.getElementById('bloodGroup').value;
    const location = document.getElementById('location').value;
    
    // Show loading message
    donorResults.innerHTML = '<div style="text-align: center; padding: 20px;">🔍 Searching for donors...</div>';
    resultsContainer.style.display = 'block';
    
    // Initialize map if not already done
    initMap();
    
    try {
        // Geocode the request location
        donorResults.innerHTML = '<div style="text-align: center; padding: 20px;">📍 Finding location coordinates...</div>';
        requestLocation = await geocodeLocation(location);
        
        if (!requestLocation) {
            throw new Error('Could not find location coordinates. Please try a more specific location.');
        }
        
        // Add marker for request location
        if (routingControl) {
            map.removeControl(routingControl);
        }
        clearDonorMarkers();
        
        const requestMarker = L.marker([requestLocation.lat, requestLocation.lng], {
            icon: L.icon({
                iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-blue.png',
                shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
                iconSize: [25, 41],
                iconAnchor: [12, 41],
                popupAnchor: [1, -34],
                shadowSize: [41, 41]
            })
        }).addTo(map);
        requestMarker.bindPopup(`<b>📍 Request Location</b><br>${location}`).openPopup();
        map.setView([requestLocation.lat, requestLocation.lng], 12);
        
        // Search for donors with matching blood group
        donorResults.innerHTML = '<div style="text-align: center; padding: 20px;">🔍 Searching for donors...</div>';
        const { data: donors, error } = await supabase
            .from('donors')
            .select('*')
            .eq('blood_group', bloodGroup)
            .eq('available', true);
        
        if (error) {
            throw error;
        }
        
        // Calculate distances and sort by proximity
        const donorsWithDistance = donors
            .filter(donor => donor.latitude && donor.longitude)
            .map(donor => ({
                ...donor,
                distance: calculateDistance(
                    requestLocation.lat,
                    requestLocation.lng,
                    donor.latitude,
                    donor.longitude
                ),
                travelTime: estimateTravelTime(
                    calculateDistance(
                        requestLocation.lat,
                        requestLocation.lng,
                        donor.latitude,
                        donor.longitude
                    )
                )
            }))
            .sort((a, b) => parseFloat(a.distance) - parseFloat(b.distance));
        
        // Add donor markers to map
        addDonorMarkers(donorsWithDistance);
        
        // Display results
        displayResults(donorsWithDistance, bloodGroup, location);
        
    } catch (error) {
        console.error('Search error:', error);
        donorResults.innerHTML = `
            <div style="color: red; text-align: center; padding: 20px;">
                ❌ Error searching for donors: ${error.message}
            </div>
        `;
    }
});

// Function to display search results
function displayResults(donors, bloodGroup, location) {
    if (donors.length === 0) {
        donorResults.innerHTML = `
            <div class="no-results">
                <h3>😔 No donors found</h3>
                <p>We couldn't find any available ${bloodGroup} donors with location data in our database.</p>
                <p>Try searching for a different blood group or check back later.</p>
            </div>
        `;
        return;
    }
    
    let resultsHTML = `<h3>Found ${donors.length} ${bloodGroup} donor(s) (sorted by distance):</h3>`;
    
    donors.forEach(donor => {
        resultsHTML += `
            <div class="donor-card">
                <h3>🩸 ${donor.name}</h3>
                <div class="donor-info">
                    <div><strong>Blood Group:</strong> ${donor.blood_group}</div>
                    <div><strong>📍 Distance:</strong> <span style="color: #0984e3; font-weight: bold;">${donor.distance} km away</span></div>
                    <div><strong>⏱️ Travel Time:</strong> <span style="color: #00b894; font-weight: bold;">~${donor.travelTime} mins</span></div>
                    <div><strong>Phone:</strong> ${donor.phone}</div>
                    <div><strong>Email:</strong> ${donor.email}</div>
                    <div><strong>Location:</strong> ${donor.location_text || 'Not specified'}</div>
                    <div><strong>Status:</strong> <span style="color: green;">✅ Available</span></div>
                    <div style="margin-top: 10px;">
                        <button onclick="showRoute(${donor.latitude}, ${donor.longitude}, '${donor.name}')" 
                                style="background: #d63031; color: white; border: none; padding: 8px 16px; border-radius: 5px; cursor: pointer; margin-right: 10px;">
                            🗺️ Show Route
                        </button>
                        <a href="tel:${donor.phone}" style="background: #00b894; color: white; text-decoration: none; padding: 8px 16px; border-radius: 5px; display: inline-block;">📞 Call</a>
                        <a href="mailto:${donor.email}" style="background: #0984e3; color: white; text-decoration: none; padding: 8px 16px; border-radius: 5px; display: inline-block; margin-left: 5px;">📧 Email</a>
                    </div>
                </div>
            </div>
        `;
    });
    
    donorResults.innerHTML = resultsHTML;
}

// Make showRoute function global so it can be called from HTML
window.showRoute = showRoute;