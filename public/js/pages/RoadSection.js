import { db, auth } from '../firebase-config.js';
import { 
    collection, 
    addDoc, 
    onSnapshot, 
    doc, 
    updateDoc, 
    serverTimestamp,
    query,
    orderBy
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { initNotifications, logNotification } from './notifications.js';
import { requireLogin } from '../auth-guard.js';

// ── Auth Guard ─────────────────────────────────────────────────────────────
let currentUser = null;
let currentProfile = null;

async function checkAuth() {
    try {
        const { user, profile } = await requireLogin();
        currentUser = user;
        currentProfile = profile;
        console.log('Authenticated for Road Sections:', currentUser.email);
        
        initRoadModule();
    } catch (err) {
        console.error('Auth check failed:', err);
    }
}

checkAuth();

// ── Global State ────────────────────────────────────────────────────────────
window._roadState = window._roadState || {
    allRoads:      [],
    allLGUs:       [], // Store LGUs for ID lookup
    filteredRoads: [],
    currentPage:   1,
    currentRoadId: null
};

const itemsPerPage = 8;
let drawingMap = null;

const getFormOverlay    = () => document.getElementById('roadFormModal');
const getDetailsOverlay = () => document.getElementById('roadDetailsModal');
const getTableBody      = () => document.getElementById('roadsTableBody');

// ─── Initialization ───────────────────────────────────────────────────────────
function initRoadModule() {
    setupListeners();
    bindEvents();
    initNotifications(db);
}

// ─── Event Delegation ─────────────────────────────────────────────────────────
function bindEvents() {
    document.addEventListener('click', (e) => {
        if (e.target.closest('#btnAddNewRoad')) openRoadForm();
        if (e.target.closest('#btnCloseRoadForm, #btnCancelRoadForm, #btnCloseRoadDetails')) closeModals();

        if (e.target.closest('#btnEditRoadFromDetails')) {
            const id   = window._roadState.currentRoadId;
            const road = window._roadState.allRoads.find(r => r.id === id);
            if (road) { closeModals(); setTimeout(() => openRoadForm(road), 350); }
        }

        const startBtn = e.target.closest('#btnSetStart');
        if (startBtn) setMappingMode('start', startBtn);

        const endBtn = e.target.closest('#btnSetEnd');
        if (endBtn) setMappingMode('end', endBtn);

        const fsBtn = e.target.closest('#btnFullscreenMap');
        if (fsBtn) toggleFullscreen(fsBtn.closest('.map-wrapper'));

        const refreshBtn = e.target.closest('#refreshBtn');
        if (refreshBtn) { animateRefresh(refreshBtn); applyFilters(); }

        const viewBtn = e.target.closest('.view-btn');
        if (viewBtn) window.viewRecord(viewBtn.dataset.id);
    });

    ['filterMunicipality', 'filterStateCategory', 'filterPavement', 'filterSort'].forEach(id => {
        document.getElementById(id)?.addEventListener('change', applyFilters);
    });
    document.getElementById('roadSearch')?.addEventListener('input', applyFilters);

    document.getElementById('roadForm')?.addEventListener('submit', handleFormSubmit);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function setMappingMode(mode, btn) {
    window._addingMode = mode;
    const mapEl = document.getElementById('drawingMap');
    if (mapEl) mapEl.style.cursor = 'crosshair';
    const guidance = document.getElementById('missionGuidance');
    const m = (mode || 'start').toUpperCase();
    if (guidance) guidance.innerText = `MISSION: SELECT ROAD ${m} POINT...`;
    document.querySelectorAll('.btn-terminal-action').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
}

function animateRefresh(btn) {
    const icon = btn.querySelector('svg');
    if (icon) {
        const currentRot = (parseInt(btn.dataset.rotation || '0')) + 360;
        btn.dataset.rotation = currentRot;
        icon.style.transition = 'transform 0.6s cubic-bezier(0.4, 0, 0.2, 1)';
        icon.style.transform  = `rotate(${currentRot}deg)`;
    }
}

function toggleFullscreen(wrapper) {
    if (!document.fullscreenElement) {
        wrapper.requestFullscreen()
            .then(() => wrapper.classList.add('roads-map-fullscreen'))
            .catch(err => console.error(err));
    } else {
        document.exitFullscreen();
    }
}

document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) {
        document.querySelectorAll('.map-wrapper').forEach(w => w.classList.remove('roads-map-fullscreen'));
    }
});

function showTopToast(message, type = 'create') {
    let toast = document.getElementById('topActionToast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'topActionToast';
        toast.style.cssText = `position: fixed; top: 24px; left: 50%; transform: translateX(-50%) translateY(-20px); z-index: 99999; color: #fff; padding: 14px 24px; border-radius: 14px; display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 0.9rem; opacity: 0; transition: opacity 0.3s ease, transform 0.3s ease; pointer-events: none; white-space: nowrap;`;
        document.body.appendChild(toast);
    }
    const isDelete = type === 'delete';
    toast.style.background = isDelete ? '#ef4444' : '#22c55e';
    toast.style.boxShadow = isDelete ? '0 8px 24px rgba(239,68,68,0.35)' : '0 8px 24px rgba(34,197,94,0.35)';
    toast.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"> <polyline points="20 6 9 17 4 12"></polyline> </svg>${message}`;
    requestAnimationFrame(() => {
        toast.style.opacity = '1';
        toast.style.transform = 'translateX(-50%) translateY(0)';
    });
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(-50%) translateY(-20px)';
    }, 3500);
}

const mapClickListener = (e) => {
    if (!window._addingMode || window._addingMode === 'none') return;

    if (window._addingMode === 'start') {
        if (window._startMarker) drawingMap.removeLayer(window._startMarker);
        window._startMarker = L.marker(e.latlng, { draggable: true }).addTo(drawingMap);
        window._startMarker.on('dragend', updateRoute);
        document.getElementById('mapStartLat').value = e.latlng.lat;
        document.getElementById('mapStartLng').value = e.latlng.lng;
    } else if (window._addingMode === 'end') {
        if (window._endMarker) drawingMap.removeLayer(window._endMarker);
        window._endMarker = L.marker(e.latlng, { draggable: true }).addTo(drawingMap);
        window._endMarker.on('dragend', updateRoute);
        document.getElementById('mapEndLat').value = e.latlng.lat;
        document.getElementById('mapEndLng').value = e.latlng.lng;
    }

    window._addingMode = 'none';
    document.getElementById('drawingMap').style.cursor = 'grab';
    document.querySelectorAll('.btn-terminal-action').forEach(b => b.classList.remove('active'));
    updateRoute();
};

function updateRoute() {
    const start = window._startMarker;
    const end   = window._endMarker;
    if (!start || !end) return;

    if (window._routingControl) drawingMap.removeControl(window._routingControl);

    window._routingControl = L.Routing.control({
        waypoints:          [start.getLatLng(), end.getLatLng()],
        addWaypoints:       false,
        draggableWaypoints: false,
        lineOptions:        { styles: [{ color: '#78350F', opacity: 0.8, weight: 6 }] },
        show:               false,
        createMarker:       () => null
    }).addTo(drawingMap);

    window._routingControl.on('routesfound', (e) => {
        const route      = e.routes[0];
        const distanceKm = (route.summary.totalDistance / 1000).toFixed(2);
        const geoJSON    = {
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: route.coordinates.map(c => [c.lng, c.lat]) },
            properties: { distance: route.summary.totalDistance, updatedAt: new Date().toISOString() }
        };
        document.getElementById('roadGeoJSON').value           = JSON.stringify(geoJSON);
        document.getElementById('totalDistance').innerText     = `${distanceKm} km`;
        document.getElementById('missionGuidance').innerText   = `TERMINAL: ${distanceKm}KM CAPTURED`;
        document.getElementById('geojsonStatusText').innerText = `Route captured: ${distanceKm} km`;
        document.getElementById('geojsonStatus').classList.add('success');
        const container = document.querySelector('.leaflet-routing-container');
        if (container) container.style.display = 'none';
    });
}

function setupListeners() {
    // 1. Listen to LGUs
    onSnapshot(collection(db, "LGUs"), (snapshot) => {
        const muniDropdowns = [
            document.getElementById('roadMunicipality'),
            document.getElementById('filterMunicipality')
        ];
        
        const lgus = [];
        snapshot.forEach(docSnap => lgus.push({ id: docSnap.id, ...docSnap.data() }));
        window._roadState.allLGUs = lgus;
        lgus.sort((a, b) => (a.municipalityName || "").localeCompare(b.municipalityName || ""));

        muniDropdowns.forEach(dropdown => {
            if (!dropdown) return;
            const currentVal = dropdown.value;
            const isFilter = dropdown.id === 'filterMunicipality';
            
            dropdown.innerHTML = isFilter 
                ? '<option value="All">All Municipalities</option>'
                : '<option value="" disabled selected>Select Municipality...</option>';
            
            lgus.forEach(lgu => {
                const opt = document.createElement('option');
                opt.value = lgu.id; // Use Document ID
                opt.textContent = lgu.municipalityName;
                dropdown.appendChild(opt);
            });
            
            if (currentVal && currentVal !== "") dropdown.value = currentVal;
            else if (isFilter) dropdown.value = "All";
        });
    });

    // 2. Listen to Road Sections
    onSnapshot(collection(db, 'RoadSections'), (snapshot) => {
        window._roadState.allRoads = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        applyFilters();
    }, (err) => {
        console.error('Roads listener error:', err);
        const body = getTableBody();
        if (body) body.innerHTML = `<div class="records-placeholder">No road segments found.</div>`;
    });
}

function applyFilters() {
    const muni   = document.getElementById('filterMunicipality')?.value       || 'All';
    const state  = document.getElementById('filterStateCategory')?.value      || 'All';
    const pave   = document.getElementById('filterPavement')?.value           || 'All';
    const sort   = document.getElementById('filterSort')?.value               || 'Newest First';
    const search = document.getElementById('roadSearch')?.value?.toLowerCase() || '';

    window._roadState.filteredRoads = window._roadState.allRoads.filter(r => {
        const roadMuniId = r.lguId || r.municipality || '';
        const roadStatus = r.roadStatus || r.state || r.stateCategory || '';
        const roadPave = r.pavementType || '';
        const roadName = r.roadId || r.name || `${r.startPoint || ''} - ${r.endPoint || ''}`;

        return (muni  === 'All' || roadMuniId === muni)  &&
               (state === 'All' || roadStatus === state) &&
               (pave  === 'All' || roadPave  === pave)  &&
               (roadName).toLowerCase().includes(search);
    });

    window._roadState.filteredRoads.sort((a, b) => {
        const dateA = a.createdAt?.toDate?.() || a.createdAt || 0;
        const dateB = b.createdAt?.toDate?.() || b.createdAt || 0;
        const nameA = a.roadId || a.name || `${a.startPoint} - ${a.endPoint}`;
        const nameB = b.roadId || b.name || `${b.startPoint} - ${b.endPoint}`;
        if (sort === 'A-Z')          return nameA.localeCompare(nameB);
        if (sort === 'Oldest First') return dateA - dateB;
        return dateB - dateA;
    });

    window._roadState.currentPage = 1;
    renderTable();
}

function renderTable() {
    const body = getTableBody();
    if (!body) return;
    body.innerHTML = '';

    const { filteredRoads, currentPage } = window._roadState;
    if (filteredRoads.length === 0) {
        body.innerHTML = `<div class="records-placeholder">No road segments found.</div>`;
        document.getElementById('recordsNote').innerText = 'Showing 0 roads';
        return;
    }

    const start     = (currentPage - 1) * itemsPerPage;
    const paginated = filteredRoads.slice(start, start + itemsPerPage);

    paginated.forEach(road => {
        const row = document.createElement('div');
        row.className = 'record-row';
        row.style.gridTemplateColumns = '2fr 1fr 1fr 1fr 1fr 100px';

        const lguId = road.lguId || road.municipality || '';
        const targetLgu = window._roadState.allLGUs?.find(l => l.id === lguId || l.municipalityName === lguId);
        const muniName = targetLgu ? targetLgu.municipalityName : lguId;

        const stateVal = road.roadStatus || road.state || road.stateCategory || '---';
        const stateColor = (stateVal === 'Good') ? '#059669'
                         : (stateVal === 'Fair') ? '#d97706'
                         : '#dc2626';

        const roadName = road.roadId || road.name || `${road.startPoint || ''} - ${road.endPoint || ''}`;
        row.innerHTML = `
            <div class="col">
                <div class="road-name-main">${roadName}</div>
                <div class="road-id-sub">SEC-${road.id.substring(0, 8).toUpperCase()}</div>
            </div>
            <div class="col" style="font-size:14px; color:#334155;">${muniName}</div>
            <div class="col" style="font-weight:800; color:${stateColor}; font-size:14px;">${stateVal}</div>
            <div class="col" style="font-size:14px; color:#334155;">${road.pavementType || '---'}</div>
            <div class="col">
                <div class="spatial-badge">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                        <polyline points="22,12 18,12 15,21 9,3 6,12 2,12"></polyline>
                    </svg>
                    Captured
                </div>
            </div>
            <div class="col actions-col" style="text-align:right;">
                <button type="button" class="action-btn view-btn" data-id="${road.id}" title="View Details">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                        <circle cx="12" cy="12" r="3"></circle>
                    </svg>
                </button>
            </div>`;
        body.appendChild(row);
    });

    const actualEnd = Math.min(start + itemsPerPage, filteredRoads.length);
    document.getElementById('recordsNote').innerText = `Showing ${start + 1}-${actualEnd} of ${filteredRoads.length} sections`;
}

function closeModals() {
    const form    = getFormOverlay();
    const details = getDetailsOverlay();
    if (form)    form.classList.remove('active');
    if (details) details.classList.remove('active');
    document.body.classList.remove('modal-open');
    setTimeout(() => {
        if (form)    form.style.display    = 'none';
        if (details) details.style.display = 'none';
    }, 300);
}

function openRoadForm(road = null) {
    const formOverlay = getFormOverlay();
    if (!formOverlay) return;

    window._roadState.currentRoadId = road ? road.id : null;
    document.getElementById('roadForm').reset();
    document.getElementById('geojsonStatusText').innerText = 'No road geometry captured yet';
    document.getElementById('geojsonStatus').classList.remove('success');
    document.getElementById('roadGeoJSON').value = '';
    document.getElementById('roadFormTitle').innerText = road ? 'EDIT ROAD SECTION' : 'NEW ROAD SECTION RECORD';

    if (road) {
        document.getElementById('startPoint').value       = road.startPoint || '';
        document.getElementById('endPoint').value         = road.endPoint || '';
        document.getElementById('roadMunicipality').value = road.lguId || road.municipality || '';
        document.getElementById('pavementType').value     = road.pavementType || '';
        document.getElementById('stateCategory').value    = road.roadStatus || road.state || road.stateCategory || '';
        document.getElementById('roadGeoJSON').value      = road.geojsonData || road.geoJSON || '';
        document.getElementById('geojsonStatusText').innerText = 'Geometry loaded from database';
        document.getElementById('geojsonStatus').classList.add('success');
    }

    formOverlay.style.display = 'flex';
    setTimeout(() => {
        formOverlay.classList.add('active');
        document.body.classList.add('modal-open');
        initDrawingMap(road);
    }, 10);
}

function initDrawingMap(road) {
    if (!drawingMap) {
        drawingMap = L.map('drawingMap').setView([7.6044, 125.9522], 11);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(drawingMap);
        drawingMap.on('click', mapClickListener);
        drawingMap.on('mousemove', (e) => {
            const latEl = document.getElementById('currentLat');
            const lngEl = document.getElementById('currentLng');
            if (latEl) latEl.innerText = e.latlng.lat.toFixed(6);
            if (lngEl) lngEl.innerText = e.latlng.lng.toFixed(6);
        });
    }

    if (window._startMarker)    drawingMap.removeLayer(window._startMarker);
    if (window._endMarker)      drawingMap.removeLayer(window._endMarker);
    if (window._routingControl) drawingMap.removeControl(window._routingControl);

    window._startMarker    = null;
    window._endMarker      = null;
    window._routingControl = null;
    window._addingMode     = 'none';
    document.getElementById('drawingMap').style.cursor = 'grab';
    const distEl = document.getElementById('totalDistance');
    if (distEl) distEl.innerText = '0.00 km';

    if (road?.geojsonData || road?.geoJSON) {
        try {
            const geo    = JSON.parse(road.geojsonData || road.geoJSON);
            const coords = geo.geometry.coordinates;
            const start  = [coords[0][1], coords[0][0]];
            const end    = [coords[coords.length - 1][1], coords[coords.length - 1][0]];
            window._startMarker = L.marker(start, { draggable: true }).addTo(drawingMap);
            window._endMarker   = L.marker(end,   { draggable: true }).addTo(drawingMap);
            window._startMarker.on('dragend', updateRoute);
            window._endMarker.on('dragend',   updateRoute);
            updateRoute();
            setTimeout(() => {
                drawingMap.invalidateSize();
                drawingMap.fitBounds([start, end], { padding: [50, 50] });
            }, 100);
        } catch (e) { console.error(e); }
    } else {
        setTimeout(() => drawingMap.invalidateSize(), 100);
    }
}

window.viewRecord = (id) => {
    const road = window._roadState.allRoads.find(r => r.id === id);
    if (!road) return;
    window._roadState.currentRoadId = id;

    const set = (elId, val) => { const el = document.getElementById(elId); if (el) el.innerText = val; };

    const roadName = road.roadId || road.name || `${road.startPoint || ''} - ${road.endPoint || ''}`;
    const lguId = road.lguId || road.municipality || '';
    const targetLgu = window._roadState.allLGUs?.find(l => l.id === lguId || l.municipalityName === lguId);
    const muniName = targetLgu ? targetLgu.municipalityName : lguId;

    set('viewRoadName_text',     roadName);
    set('viewMunicipality_bold', muniName);
    set('viewKilometer_bold',    road.kilometer ? `${road.kilometer} km` : '0.00 km');
    set('viewPavementType_bold', road.pavementType  || '---');

    const stateBadge = document.getElementById('viewStateBadge');
    if (stateBadge) {
        const cat = road.roadStatus || road.state || road.stateCategory || 'Good';
        stateBadge.innerText = cat.toUpperCase();
        const colors = {
            Good: { bg: '#ecfdf5', text: '#059669' },
            Fair: { bg: '#fffbeb', text: '#d97706' },
            Bad:  { bg: '#fef2f2', text: '#dc2626' }
        };
        const c = colors[cat] || colors.Bad;
        stateBadge.style.backgroundColor = c.bg;
        stateBadge.style.color           = c.text;
    }

    let addDate = '--';
    if (road.createdAt) {
        let d = road.createdAt;
        if (d.toDate) d = d.toDate();
        addDate = new Date(d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    }
    set('viewCreatedAt_meta', `Uploaded: ${addDate}`);
    set('metaCreator',        `Created by: ${road.createdBy || 'District Engineer'}`);

    let editDate = 'N/A';
    if (road.updatedAt) {
        let uD = road.updatedAt;
        if (uD.toDate) uD = uD.toDate();
        editDate = new Date(uD).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    }
    set('metaLastEdited', `Edited: ${editDate}`);

    const overlay = getDetailsOverlay();
    overlay.style.display = 'flex';
    setTimeout(() => {
        overlay.classList.add('active');
        document.body.classList.add('modal-open');
        initPreviewMap(road);
    }, 10);
};

function initPreviewMap(road) {
    setTimeout(() => {
        if (window._detailsMap) window._detailsMap.remove();
        window._detailsMap = L.map('previewMap', { zoomControl: false, attributionControl: false })
            .setView([7.6, 125.7], 12);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(window._detailsMap);

        const group = L.featureGroup();
        if (road.geojsonData || road.geoJSON) {
            try {
                const l = L.geoJSON(JSON.parse(road.geojsonData || road.geoJSON), { style: { color: '#78350F', weight: 6 } })
                    .addTo(window._detailsMap);
                group.addLayer(l);
            } catch (e) { console.error('GeoJSON Parse Error:', e); }
        }

        if (group.getLayers().length > 0) {
            const bounds       = group.getBounds();
            const paddedBounds = bounds.pad(1.5);
            window._detailsMap.fitBounds(bounds, { padding: [30, 30] });
            window._detailsMap.setMaxBounds(paddedBounds);
            window._detailsMap.setMinZoom(window._detailsMap.getBoundsZoom(paddedBounds) - 1);
            window._detailsMap.on('drag', () => {
                window._detailsMap.panInsideBounds(paddedBounds, { animate: false });
            });
        }
    }, 100);
}

async function handleFormSubmit(e) {
    e.preventDefault();
    const btn     = document.getElementById('btnSaveRoad');
    const geoJSON = document.getElementById('roadGeoJSON').value;
    if (!geoJSON) { alert('Please map the road first.'); return; }

    const kilometerText = document.getElementById('totalDistance').innerText;
    const kilometerVal = parseFloat(kilometerText.replace(' km', '')) || 0;
    const lguId = document.getElementById('roadMunicipality').value;

    const data = {
        startPoint:    document.getElementById('startPoint').value,
        endPoint:      document.getElementById('endPoint').value,
        kilometer:     kilometerVal,
        lguId:         lguId,
        pavementType:  document.getElementById('pavementType').value,
        roadStatus:    document.getElementById('stateCategory').value,
        geojsonData:   geoJSON,
        updatedAt:     serverTimestamp(),
        createdBy:     currentProfile?.username || "System"
    };

    // Use combined points as name/roadId for compatibility if needed elsewhere
    data.roadId = `${data.startPoint} - ${data.endPoint}`;

    try {
        btn.disabled = true;
        if (window._roadState.currentRoadId) {
            await updateDoc(doc(db, 'RoadSections', window._roadState.currentRoadId), data);
            await logNotification(db, {
                type:    'edit',
                entity:  'road',
                title:   'Road Section Updated',
                message: `"${data.roadId}" in ${data.lguId} was updated.`
            });
        } else {
            data.createdAt = serverTimestamp();
            await addDoc(collection(db, 'RoadSections'), data);
            await logNotification(db, {
                type:    'create',
                entity:  'road',
                title:   'New Road Section Added',
                message: `"${data.roadId}" in ${data.lguId} was created successfully.`
            });
        }
        closeModals();
        showTopToast('Road Section Saved Successfully!', 'create');
    } catch (err) {
        console.error(err);
        showTopToast('Something went wrong. Please try again.', 'delete');
    } finally {
        btn.disabled = false;
    }
}
