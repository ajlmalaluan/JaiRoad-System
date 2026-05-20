// MaintenanceProject.js
// Engineer view with integrated road selection map

import { db, auth } from '../firebase-config.js';
import { 
    collection, 
    addDoc, 
    doc, 
    updateDoc, 
    deleteDoc, 
    onSnapshot, 
    query, 
    orderBy, 
    serverTimestamp, 
    where,
    getDocs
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
        console.log('Authenticated for Maintenance Projects:', currentUser?.email);
        
        initMaintenanceModule();
    } catch (err) {
        console.error('Auth check failed:', err);
    }
}

checkAuth();

// GLOBAL STATE
window._projectState = window._projectState || {
    allProjects: [],
    filteredProjects: [],
    allRoads: [],
    allEngineers: [],
    selectedRoads: [],
    currentPage: 1,
    currentEditId: null,
    selectedEngineerId: null, // New field for relational link
    allLGUs: [], // Store LGU list for ID lookup
    backupRoads: [],
    subUnsubs: []
};

// Helper to get Engineer Display Name
const getEngineerDisplayName = (idOrName) => {
    if (!idOrName) return 'Unassigned';
    if (!window._projectState.allEngineers) return idOrName;
    
    const eng = window._projectState.allEngineers.find(e => 
        e.id === idOrName || 
        e.FullName === idOrName || 
        e.Name === idOrName
    );
    
    if (eng) {
        const fName = eng.firstName || '';
        const lName = eng.lastName || '';
        const fullName = `${fName} ${lName}`.trim();
        return fullName ? `Engr. ${fullName}` : (eng.FullName || eng.Name || eng.username || idOrName);
    }
    return idOrName;
};

let projectMap;
let roadLayers = {};

// ─── Initialization ───────────────────────────────────────────────────────────
function initMaintenanceModule() {
    initFirestoreListener();
    initNotifications(db);
    bindEvents();
    
    // Auto-open logic
    const urlParams = new URLSearchParams(window.location.search);
    const openId = urlParams.get('id');
    if (openId) {
        let opened = false;
        const interval = setInterval(() => {
            const exists = window._projectState.allProjects.find(p => p.id === openId);
            if (exists && !opened) {
                opened = true;
                clearInterval(interval);
                window.openViewModal(openId);
            }
        }, 200);
        setTimeout(() => clearInterval(interval), 6000);
    }
}

// ─── MAP ─────────────────────────────────────────────────────────────────────

const initProjectMap = () => {
    if (projectMap) return;
    const mapDiv = document.getElementById('projectDrawingMap');
    if (!mapDiv) return;

    projectMap = L.map('projectDrawingMap').setView([7.6, 125.7], 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors'
    }).addTo(projectMap);

    fetchRoadsToMap();
};

const fetchRoadsToMap = () => {
    onSnapshot(collection(db, "RoadSections"), (snapshot) => {
        window._projectState.allRoads = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        renderRoadsOnMap();
    });
};

const renderRoadsOnMap = () => {
    if (!projectMap) return;

    Object.values(roadLayers).forEach(layer => projectMap.removeLayer(layer));
    roadLayers = {};

    window._projectState.allRoads.forEach(road => {
        if (!road.geojsonData && !road.geoJSON) return;
        try {
            const geoData = JSON.parse(road.geojsonData || road.geoJSON);
            const isSelected = window._projectState.selectedRoads.some(r => r.id === road.id);

            const layer = L.geoJSON(geoData, {
                style: {
                    color: isSelected ? '#ef4444' : '#78350f',
                    weight: isSelected ? 8 : 4,
                    opacity: isSelected ? 1 : 0.6
                }
            }).addTo(projectMap);

            layer.on('click', () => toggleRoadSelection(road));
            const roadName = road.roadId || road.name || '---';
            layer.bindTooltip(`${roadName} (${road.roadStatus || road.state || road.pavementType || 'N/A'})`, { sticky: true });
            roadLayers[road.id] = layer;
        } catch (e) {
            console.error("Error parsing road geoJSON", e);
        }
    });
};

const toggleRoadSelection = (road) => {
    const index = window._projectState.selectedRoads.findIndex(r => r.id === road.id);
    if (index === -1) {
        window._projectState.selectedRoads.push(road);
    } else {
        window._projectState.selectedRoads.splice(index, 1);
    }
    renderRoadsOnMap();
    renderSelectedRoadsList();
};

// ─── SELECTED ROADS LIST ──────────────────────────────────────────────────────

const renderSelectedRoadsList = () => {
    const listContainer = document.getElementById('selectedRoadsList');
    const titleEl = document.getElementById('selectedRoadsTitle');
    if (!listContainer || !titleEl) return;

    listContainer.innerHTML = '';
    const selected = window._projectState.selectedRoads;
    titleEl.innerText = `SELECTED ASSETS (${selected.length})`;

    if (selected.length === 0) {
        listContainer.innerHTML = '<p style="font-size: 11px; color: #94a3b8; text-align: center; padding: 15px;">No roads selected yet. Search or click on the map.</p>';
        return;
    }

    selected.forEach(road => {
        const item = document.createElement('div');
        item.style = "background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 10px 14px; position: relative;";
        const roadName = road.roadId || road.name || '---';
        const muni = road.lguId || road.municipality || '---';
        const status = road.roadStatus || road.state || road.pavementType || '---';
        
        item.innerHTML = `
            <div style="font-size: 11px; font-weight: 800; color: #1e293b; margin-bottom: 2px;">${roadName.toUpperCase()}</div>
            <div style="font-size: 10px; font-weight: 600; color: #64748b; display: flex; gap: 8px;">
                <span>${muni}</span>
                <span>•</span>
                <span>${status}</span>
            </div>
            <button class="remove-road-btn" data-id="${road.id}" style="position: absolute; right: 10px; top: 50%; transform: translateY(-50%); background: none; border: none; color: #94a3b8; cursor: pointer; padding: 5px;">
                <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M6 18L18 6M6 6l12 12"></path></svg>
            </button>
        `;
        listContainer.appendChild(item);
    });
};

// ─── SUGGESTIONS ─────────────────────────────────────────────────────────────

const updateEngineerSelection = (eng) => {
    const input = document.getElementById('engSearchInput');
    const container = document.getElementById('selectedEngContainer');
    const nameEl = document.getElementById('selectedEngName');
    const idHidden = document.getElementById('formEngineerId');
    const icon = document.querySelector('#engSearchWrapper > .m-icon.l');

    if (!input || !container || !nameEl || !idHidden) return;

    if (eng) {
        input.classList.add('eng-hidden');
        if (icon) icon.classList.add('eng-hidden');
        container.classList.remove('hidden');
        container.style.display = 'flex';
        
        let displayName = "";
        if (typeof eng === 'string') {
            displayName = getEngineerDisplayName(eng);
            // If it's an ID, getEngineerDisplayName returns the name
            // If it's already a name, it remains a name
            
            // Try to find the ID if eng is a name string or ID
            const found = window._projectState.allEngineers.find(e => {
                const fName = e.firstName || '';
                const lName = e.lastName || '';
                const fullName = `${fName} ${lName}`.trim();
                const engName = fullName ? `Engr. ${fullName}` : (e.FullName || e.Name || "");
                return engName === eng || e.id === eng;
            });
            window._projectState.selectedEngineerId = found ? found.id : null;
        } else {
            const fName = eng.firstName || '';
            const lName = eng.lastName || '';
            const fullName = `${fName} ${lName}`.trim();
            displayName = fullName ? `Engr. ${fullName}` : (eng.FullName || eng.Name || "");
            window._projectState.selectedEngineerId = eng.id;
        }
        
        nameEl.innerText = displayName;
        idHidden.value = window._projectState.selectedEngineerId || (typeof eng === 'string' ? eng : ''); 
    } else {
        window._projectState.selectedEngineerId = null;
        input.classList.remove('eng-hidden');
        if (icon) icon.classList.remove('eng-hidden');
        input.value = '';
        container.classList.add('hidden');
        container.style.display = 'none';
        nameEl.innerText = '';
        idHidden.value = '';
    }
};

const updateRoadSuggestions = (input) => {
    const suggestionsContainer = document.getElementById('roadSearchSuggestions');
    if (!input || !suggestionsContainer) return;

    const queryStr = input.value?.toLowerCase()?.trim() || "";
    
    const matches = queryStr === "" 
        ? window._projectState.allRoads.slice(0, 3) 
        : window._projectState.allRoads.filter(road => (road.roadId || road.name || '').toLowerCase().includes(queryStr)).slice(0, 3);

    if (matches.length > 0) {
        suggestionsContainer.innerHTML = matches.map(road => `
            <div class="suggestion-item" data-id="${road.id}">
                <div class="suggestion-name">${road.roadId || road.name}</div>
                <div class="suggestion-meta">${road.lguId || road.municipality} • ${road.roadStatus || road.state || road.pavementType}</div>
            </div>
        `).join('');
        suggestionsContainer.classList.remove('hidden');
    } else if (queryStr !== "") {
        suggestionsContainer.innerHTML = '<div style="padding: 12px; font-size: 11px; color: #94a3b8; text-align: center;">No roads found</div>';
        suggestionsContainer.classList.remove('hidden');
    } else {
        suggestionsContainer.classList.add('hidden');
    }

    // Update map highlighting
    window._projectState.allRoads.forEach(road => {
        const layer = roadLayers[road.id];
        if (layer) {
            const match = queryStr === "" || (road.roadId || road.name || "").toLowerCase().includes(queryStr);
            const isSelected = window._projectState.selectedRoads.some(r => r.id === road.id);
            layer.setStyle({ opacity: match ? (isSelected ? 1 : 0.6) : 0.1, weight: match ? (isSelected ? 8 : 6) : 2 });
        }
    });
};

const updateEngineerSuggestions = (input) => {
    const suggestionsContainer = document.getElementById('engSearchSuggestions');
    if (!input || !suggestionsContainer) return;

    const queryStr = input.value?.toLowerCase()?.trim() || "";
    
    const formatName = (eng) => {
        const fName = eng.firstName || '';
        const lName = eng.lastName || '';
        const fullName = `${fName} ${lName}`.trim();
        return fullName ? `Engr. ${fullName}` : (eng.FullName || eng.Name || "");
    };

    const matches = queryStr === "" 
        ? window._projectState.allEngineers.slice(0, 3) 
        : window._projectState.allEngineers.filter(eng => formatName(eng).toLowerCase().includes(queryStr)).slice(0, 3);

    if (matches.length > 0) {
        suggestionsContainer.innerHTML = matches.map(eng => {
            return `
            <div class="suggestion-item eng-suggestion" data-id="${eng.id}">
                <div class="suggestion-name">${formatName(eng)}</div>
                <div class="suggestion-meta">${eng.position || eng.Position || 'Engineer'} • ${eng.rank || eng.Rank || ''}</div>
            </div>`;
        }).join('');
        suggestionsContainer.classList.remove('hidden');
    } else if (queryStr !== "") {
        suggestionsContainer.innerHTML = '<div style="padding: 12px; font-size: 11px; color: #94a3b8; text-align: center;">No engineers found</div>';
        suggestionsContainer.classList.remove('hidden');
    } else {
        suggestionsContainer.classList.add('hidden');
    }
};

function renderFsMasterList(queryStr = '') {
    const listContainer = document.getElementById('fsRoadMasterList');
    const resultsCount  = document.getElementById('fsResultsCount');
    if (!listContainer || !window._projectState.allRoads) return;

    let filtered = window._projectState.allRoads;
    if (queryStr) {
        filtered = filtered.filter(road =>
            (road.roadId || road.name || "").toLowerCase().includes(queryStr.toLowerCase()) ||
            (road.lguId || road.municipality || "").toLowerCase().includes(queryStr.toLowerCase())
        );
    }

    if (resultsCount) resultsCount.innerText = `SHOWING ${filtered.length} ASSETS`;

    const sorted = [...filtered].sort((a, b) => {
        const aSelected = window._projectState.selectedRoads.some(r => r.id === a.id);
        const bSelected = window._projectState.selectedRoads.some(r => r.id === b.id);
        if (aSelected && !bSelected) return -1;
        if (!aSelected && bSelected) return 1;
        return 0;
    });

    listContainer.innerHTML = sorted.map(road => {
        const isSelected = window._projectState.selectedRoads.some(r => r.id === road.id);
        const name = road.roadId || road.name || '---';
        const muni = road.lguId || road.municipality || '---';
        const pave = road.pavementType || '---';
        return `
            <div class="fs-item ${isSelected ? 'selected' : ''}" data-id="${road.id}">
                <div class="fs-item-content">
                    <div class="suggestion-name">${name}</div>
                    <div class="fs-tags">
                        <span class="tag municipality">${muni}</span>
                        <span class="tag pavement">${pave}</span>
                    </div>
                </div>
                <div class="fs-focus-icon">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M3 7V5a2 2 0 0 1 2-2h2"></path><path d="M17 3h2a2 2 0 0 1 2 2v2"></path><path d="M21 17v2a2 2 0 0 1-2 2h-2"></path><path d="M7 21H5a2 2 0 0 1-2-2v-2"></path></svg>
                </div>
            </div>`;
    }).join('');

    if (sorted.length === 0) {
        listContainer.innerHTML = '<div style="padding: 40px 20px; text-align: center; font-size: 11px; color: #94a3b8; font-weight: 600; text-transform: uppercase; letter-spacing: 0.1em;">No assets match your search</div>';
    }
}

// ─── VIEW ────────────────────────────────────────────────────────────────────

window.openViewModal = (projOrId) => {
    let proj;
    if (typeof projOrId === 'string') {
        proj = window._projectState.allProjects.find(p => p.id === projOrId);
    } else {
        proj = projOrId;
    }
    if (!proj) return;

    window._projectState.currentEditId = proj.id;
    clearSubListeners();

    const titleEl = document.getElementById('formTitle_view_text');
    const muniEl  = document.getElementById('formMunicipality_view_bold');
    const startEl = document.getElementById('formStart_view_bold');
    const endEl   = document.getElementById('formEnd_view_bold');
    const engEl   = document.getElementById('formEngineer_view_bold');

    const lguId = proj.lguId || proj.municipality || '';
    const targetLgu = window._projectState.allLGUs?.find(l => l.id === lguId || l.municipalityName === lguId);
    const muniName = targetLgu ? targetLgu.municipalityName : lguId;

    if (titleEl) titleEl.innerText = proj.projectTitle || proj.title || '';
    if (muniEl)  muniEl.innerText  = muniName;
    if (startEl) startEl.innerText = proj.startDate    || '';
    if (endEl)   endEl.innerText   = proj.endDate      || '';
    if (engEl)   engEl.innerText   = getEngineerDisplayName(proj.managingEngineerId || proj.engineer);

    const topBadge = document.getElementById('viewStatusBadge');
    if (topBadge) {
        topBadge.className = `status-badge ${getStatusBadge(proj.status)}`;
        topBadge.innerText = (proj.status || "ONGOING").toUpperCase();
    }

    const creatorEl = document.getElementById('metaCreator');
    if (creatorEl) creatorEl.innerText = `Created by: ${proj.createdBy || 'District Engineer'}`;

    let createDate = "TBD";
    if (proj.createdAt) {
        let d = proj.createdAt;
        if (d?.toDate) d = d.toDate(); else if (d) d = new Date(d);
        if (d) createDate = d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    }
    const metaDate = document.getElementById('metaDate');
    if (metaDate) metaDate.innerText = `Uploaded: ${createDate}`;

    const lastEditedSpan = document.getElementById('metaLastEdited');
    if (lastEditedSpan) {
        if (proj.updatedAt) {
            let uD = proj.updatedAt;
            if (uD?.toDate) uD = uD.toDate(); else if (uD) uD = new Date(uD);
            if (uD) lastEditedSpan.innerText = `Edited: ${uD.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
        } else {
            lastEditedSpan.innerText = "Edited: N/A";
        }
    }

    const roadList  = document.getElementById('viewAffectedRoadsList');
    const roadTitle = document.getElementById('viewAffectedRoadsTitle');
    if (roadList && roadTitle) {
        roadList.innerHTML = '';
        const selected = proj.affectedRoads || [];
        roadTitle.innerText = `AFFECTED ASSETS (${selected.length})`;
        if (selected.length === 0) {
            roadList.innerHTML = '<p style="font-size: 11px; color: #94a3b8; text-align: center; padding: 15px;">No roads associated.</p>';
        } else {
            selected.forEach(road => {
                const item = document.createElement('div');
                item.style = "background: #f1f5f9; border: 1px solid #e2e8f0; border-radius: 12px; padding: 10px 14px;";
                const rName = road.roadId || road.name || '---';
                item.innerHTML = `<div style="font-size:11px;font-weight:800;color:#1e293b;">${rName.toUpperCase()}</div><div style="font-size:10px;color:#64748b;">${road.lguId || road.municipality || '---'} • ${road.roadStatus || road.state || road.pavementType || '---'}</div>`;
                roadList.appendChild(item);
            });
        }
    }

    // Details map
    setTimeout(() => {
        if (window._detailsMap) window._detailsMap.remove();
        window._detailsMap = L.map('viewProjectMap', { zoomControl: true, attributionControl: false }).setView([7.6, 125.7], 12);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(window._detailsMap);
        const group = L.featureGroup();
        (proj.affectedRoads || []).forEach(road => {
            const geo = road.geojsonData || road.geoJSON;
            if (geo) {
                try {
                    const l = L.geoJSON(JSON.parse(geo), { style: { color: '#78350F', weight: 6 } }).addTo(window._detailsMap);
                    group.addLayer(l);
                } catch (e) {}
            }
        });
        if (group.getLayers().length > 0) {
            const bounds = group.getBounds();
            window._detailsMap.fitBounds(bounds, { padding: [40, 40], maxZoom: 16 });
            const paddedBounds = bounds.pad(1.0);
            window._detailsMap.setMaxBounds(paddedBounds);
            window._detailsMap.setMinZoom(window._detailsMap.getZoom() - 1);
            window._detailsMap.on('drag', () => window._detailsMap.panInsideBounds(paddedBounds, { animate: false }));
        }
    }, 100);

    fetchAssociatedData(proj.id);

    const overlay = document.getElementById('projectDetailsModal');
    overlay.style.display = 'flex';
    setTimeout(() => {
        overlay.classList.add('active');
        document.body.classList.add('modal-open');
    }, 10);
};

const fetchAssociatedData = (projectId) => {
    const muList = document.getElementById('monthlyUpdatesList');
    if (muList) {
        const q = query(collection(db, "MonthlyUpdates"), where("projectId", "==", projectId));
        const unsub = onSnapshot(q, (snapshot) => {
            muList.innerHTML = '<div class="listtitle">ASSOCIATED MONTHLY UPDATES</div>';
            if (snapshot.empty) {
                muList.innerHTML += '<div class="records-placeholder" style="padding:20px;text-align:center;border:1px dashed #e2e8f0;border-radius:12px;font-size:12px;color:#94a3b8;">No updates.</div>';
            } else {
                const docs = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
                // In-memory sort by createdAt desc
                docs.sort((a, b) => {
                    const tA = a.createdAt?.toDate?.() || 0;
                    const tB = b.createdAt?.toDate?.() || 0;
                    return tB - tA;
                });

                docs.forEach(data => {
                    const item = document.createElement('div');
                    item.className = 'item';
                    item.style = "display:flex; justify-content:space-between; align-items:center; padding:10px; border:1px solid #f1f5f9; border-radius:10px; margin-bottom:8px; cursor:pointer; transition: background-color 0.2s ease;";
                    item.onmouseover = () => { item.style.backgroundColor = "#1e293b1a"; }; // simple darken
                    item.onmouseout = () => { item.style.backgroundColor = "transparent"; };
                    item.onclick = () => { window.location.href = `MonthlyUpdates.php?id=${data.id}`; };
                    
                    const refDate = data.createdAt?.toDate ? data.createdAt.toDate().toLocaleDateString() : (data.updateDate || 'Update');
                    item.innerHTML = `<div><div style="font-size:12px;font-weight:700;">MONTH ${data.updateMonth || 'N/A'}</div><div style="font-size:10px;color:#94a3b8;">${refDate}</div></div>`;
                    muList.appendChild(item);
                });
            }
        });
        window._projectState.subUnsubs.push(unsub);
    }

    const docList = document.getElementById('projectDocumentsList');
    if (docList) {
        const q = query(collection(db, "ProjectDocuments"), where("projectId", "==", projectId));
        const unsub = onSnapshot(q, (snapshot) => {
            docList.innerHTML = '<div class="listtitle">ASSOCIATED PROJECT DOCUMENTS</div>';
            if (snapshot.empty) {
                docList.innerHTML += '<div class="records-placeholder" style="padding:20px;text-align:center;border:1px dashed #e2e8f0;border-radius:12px;font-size:12px;color:#94a3b8;">No documents.</div>';
            } else {
                const docs = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
                docs.sort((a, b) => {
                    const tA = a.uploadedAt?.toDate?.() || 0;
                    const tB = b.uploadedAt?.toDate?.() || 0;
                    return tB - tA;
                });

                docs.forEach(data => {
                    const item = document.createElement('div');
                    item.className = 'item';
                    item.style = "display:flex; justify-content:space-between; align-items:center; padding:10px; border:1px solid #f1f5f9; border-radius:10px; margin-bottom:8px; cursor:pointer; transition: background-color 0.2s ease;";
                    item.onmouseover = () => { item.style.backgroundColor = "#1e293b1a"; };
                    item.onmouseout = () => { item.style.backgroundColor = "transparent"; };
                    item.onclick = () => { window.location.href = `ProjectDocuments.php?id=${data.id}`; };
                    item.innerHTML = `
                        <div>
                            <div style="font-size:12px;font-weight:700;">${data.documentTitle || 'Document'}</div>
                            <div style="font-size:10px;color:#94a3b8;">${data.fileType || 'File'}</div>
                        </div>
                        <a href="${data.fileUrl}" target="_blank" onclick="event.stopPropagation();" style="color: #78350f; font-size: 10px; font-weight: 800; text-decoration: none;">VIEW</a>
                    `;
                    docList.appendChild(item);
                });
            }
        });
        window._projectState.subUnsubs.push(unsub);
    }
};

// ─── FIRESTORE LISTENERS ─────────────────────────────────────────────────────

const initFirestoreListener = () => {
    // 1. LGUs
    onSnapshot(collection(db, "LGUs"), (snapshot) => {
        const muniDropdowns = [
            document.getElementById('formMunicipality'),
            document.getElementById('filterMunicipality')
        ];
        const lgus = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        window._projectState.allLGUs = lgus;
        lgus.sort((a, b) => (a.municipalityName || "").localeCompare(b.municipalityName || ""));

        muniDropdowns.forEach(dropdown => {
            if (!dropdown) return;
            const currentVal = dropdown.value;
            const isFilter = dropdown.id === 'filterMunicipality';
            dropdown.innerHTML = isFilter ? '<option value="All">All Municipalities</option>' : '<option value="" disabled selected>Select Municipality...</option>';
            lgus.forEach(lgu => {
                const opt = document.createElement('option');
                opt.value = lgu.id; // Use Document ID
                opt.textContent = lgu.municipalityName;
                dropdown.appendChild(opt);
            });
            if (currentVal) dropdown.value = currentVal;
        });
    });

    // 2. Fetch Engineers from Engineers collection
    onSnapshot(collection(db, "Engineers"), (snapshot) => {
        window._projectState.allEngineers = [];
        const filterEng = document.getElementById('filterEngineer');
        const currentFilterVal = filterEng ? filterEng.value : 'All';

        if (filterEng) {
            filterEng.innerHTML = '<option value="All">All Assigned Engineers</option>';
        }

        snapshot.forEach(docSnap => {
            const data = docSnap.data();
            const eng = { id: docSnap.id, ...data };
            window._projectState.allEngineers.push(eng);

            if (filterEng) {
                const opt = document.createElement('option');
                const fName = eng.firstName || '';
                const lName = eng.lastName || '';
                const fullName = `${fName} ${lName}`.trim();
                const displayName = fullName ? `Engr. ${fullName}` : (eng.FullName || eng.Name || eng.username || "Engineer");
                opt.value = eng.id;
                opt.textContent = displayName;
                filterEng.appendChild(opt);
            }
        });

        if (filterEng && currentFilterVal) filterEng.value = currentFilterVal;
        applyFilters();
    });

    // 4. Maintenance Projects
    onSnapshot(collection(db, "MaintenanceProjects"), (snapshot) => {
        window._projectState.allProjects = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() }));
        window._projectState.allProjects.sort((a, b) => (b.createdAt?.toDate?.() || 0) - (a.createdAt?.toDate?.() || 0));
        applyFilters();
    });
};

// ─── HELPERS ──────────────────────────────────────────────────────────────────

function clearSubListeners() {
    if (window._projectState.subUnsubs) {
        window._projectState.subUnsubs.forEach(unsub => unsub());
        window._projectState.subUnsubs = [];
    }
}

const getStatusBadge = (status) => {
    const st = (status || "").toLowerCase();
    if (st === 'ongoing')    return 'status-ongoing';
    if (st === 'terminated') return 'status-terminated';
    if (st === 'completed')  return 'status-completed';
    return 'status-ongoing';
};

const formatDateRange = (start, end) => {
    if (!start || !end) return "TBD";
    const d1 = new Date(start);
    const d2 = new Date(end);
    return `${d1.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} - ${d2.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
};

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

// ─── EVENT HANDLERS ──────────────────────────────────────────────────────────

function bindEvents() {
    document.getElementById('filterStatus').onchange       = applyFilters;
    document.getElementById('filterMunicipality').onchange = applyFilters;
    document.getElementById('filterEngineer').onchange     = applyFilters;
    document.getElementById('filterSort').onchange         = applyFilters;
    document.getElementById('tableSearch').oninput         = applyFilters;

    document.getElementById('refreshBtn').onclick = () => {
        const icon = document.querySelector('#refreshBtn svg');
        icon.style.transform = `rotate(${(parseInt(icon.dataset.r || 0) + 360)}deg)`;
        icon.dataset.r = (parseInt(icon.dataset.r || 0) + 360);
        applyFilters();
    };

    document.getElementById('openModalBtn').onclick = () => openFormModal();

    document.getElementById('closeFormModalBtn').onclick = () => {
        const o = document.getElementById('projectFormModal');
        window._projectState.selectedRoads = [...(window._projectState.backupRoads || [])];
        renderRoadsOnMap();
        renderSelectedRoadsList();
        o.classList.remove('active');
        document.body.classList.remove('modal-open');
        setTimeout(() => o.style.display = 'none', 300);
    };

    document.getElementById('cancelFormModalBtn').onclick = () => document.getElementById('closeFormModalBtn').click();

    document.getElementById('closeDetailsModalBtn').onclick = () => {
        const o = document.getElementById('projectDetailsModal');
        o.classList.remove('active');
        document.body.classList.remove('modal-open');
        setTimeout(() => o.style.display = 'none', 300);
    };

    document.getElementById('toggleEditBtn').onclick = () => {
        const proj = window._projectState.allProjects.find(p => p.id === window._projectState.currentEditId);
        document.getElementById('closeDetailsModalBtn').click();
        if (proj) openFormModal(proj);
    };

    document.getElementById('saveProjectBtn').onclick = handleSaveProject;

    document.addEventListener('input', (e) => {
        const roadSearch = e.target.closest('#roadSearchInput');
        if (roadSearch) updateRoadSuggestions(roadSearch);
        const engSearch = e.target.closest('#engSearchInput');
        if (engSearch) updateEngineerSuggestions(engSearch);
        const fsInput = e.target.closest('#fsRoadSearchInput');
        if (fsInput) renderFsMasterList(fsInput.value);
    });

    document.addEventListener('focusin', (e) => {
        const roadSearch = e.target.closest('#roadSearchInput');
        if (roadSearch) updateRoadSuggestions(roadSearch);
        const engSearch = e.target.closest('#engSearchInput');
        if (engSearch) updateEngineerSuggestions(engSearch);
    });

    document.addEventListener('click', (e) => {
        const removeBtn = e.target.closest('.remove-road-btn');
        if (removeBtn) {
            const id = removeBtn.dataset.id;
            const road = window._projectState.selectedRoads.find(r => r.id === id);
            if (road) toggleRoadSelection(road);
        }

        const roadItem = e.target.closest('.suggestion-item:not(.eng-suggestion)');
        if (roadItem) {
            const id = roadItem.dataset.id;
            const road = window._projectState.allRoads.find(r => r.id === id);
            if (road) {
                toggleRoadSelection(road);
                const mainSearchInput = document.getElementById('roadSearchInput');
                if (mainSearchInput) mainSearchInput.value = '';
                document.getElementById('roadSearchSuggestions')?.classList.add('hidden');
                const layer = roadLayers[road.id];
                if (layer && projectMap) projectMap.fitBounds(layer.getBounds(), { padding: [50, 50] });
            }
        }

        const engItem = e.target.closest('.eng-suggestion');
        if (engItem) {
            const id = engItem.dataset.id;
            const eng = window._projectState.allEngineers.find(e => e.id === id);
            if (eng) {
                updateEngineerSelection(eng);
                document.getElementById('engSearchSuggestions').classList.add('hidden');
            }
        }

        if (e.target.closest('#removeEngBtn')) updateEngineerSelection(null);

        if (!e.target.closest('#roadSearchInput') && !e.target.closest('#roadSearchSuggestions')) {
            document.getElementById('roadSearchSuggestions')?.classList.add('hidden');
        }
        if (!e.target.closest('#engSearchInput') && !e.target.closest('#engSearchSuggestions')) {
            document.getElementById('engSearchSuggestions')?.classList.add('hidden');
        }

        const fsBtn = e.target.closest('#btnFullscreenProjectMap');
        if (fsBtn) {
            const container = document.getElementById('projectMapContainer');
            if (!document.fullscreenElement) container.requestFullscreen().catch(() => container.classList.add('fullscreen'));
            else document.exitFullscreen();
        }

        const fsItem = e.target.closest('.fs-item');
        if (fsItem) {
            const id = fsItem.dataset.id;
            const road = window._projectState.allRoads.find(r => r.id === id);
            if (road) {
                toggleRoadSelection(road);
                renderFsMasterList(document.getElementById('fsRoadSearchInput')?.value || '');
                const layer = roadLayers[road.id];
                if (layer && projectMap) projectMap.fitBounds(layer.getBounds(), { padding: [50, 50] });
            }
        }
    });

    document.addEventListener('fullscreenchange', () => {
        const container = document.getElementById('projectMapContainer');
        const fsBtn     = document.getElementById('btnFullscreenProjectMap');
        if (document.fullscreenElement === container) {
            container.classList.add('fullscreen');
            if (fsBtn) fsBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"></path></svg>';
            renderFsMasterList();
        } else {
            container.classList.remove('fullscreen');
            if (fsBtn) fsBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"></path></svg>';
            if (document.getElementById('fsRoadSearchInput')) document.getElementById('fsRoadSearchInput').value = '';
        }
        setTimeout(() => { if (projectMap) projectMap.invalidateSize(); }, 100);
    });
}

function applyFilters() {
    const statusVal = document.getElementById('filterStatus')?.value   || "All";
    const muniFilter = document.getElementById('filterMunicipality')?.value || "All";
    const engVal    = document.getElementById('filterEngineer')?.value || "All";
    const sortVal   = document.getElementById('filterSort')?.value     || "Newest";
    const searchVal = document.getElementById('tableSearch')?.value?.toLowerCase() || "";

    window._projectState.filteredProjects = window._projectState.allProjects.filter(p => {
        const matchStatus = statusVal === "All" || (p.status || "").toLowerCase() === statusVal.toLowerCase();
        
        const lguId = p.lguId || p.municipality || '';
        const targetLgu = window._projectState.allLGUs?.find(l => 
            l.id === lguId || 
            (l.municipalityName && lguId && l.municipalityName.toLowerCase() === lguId.toLowerCase())
        );
        const matchMuni = muniFilter === "All" || lguId === muniFilter || (targetLgu?.municipalityName?.toLowerCase() === muniFilter.toLowerCase());

        const matchEng    = engVal === "All" || 
                           p.managingEngineerId === engVal || 
                           p.managingEngineerDocId === engVal ||
                           (p.engineer || "").includes(engVal);
        const matchSearch = (p.projectTitle || p.title || "").toLowerCase().includes(searchVal);
        return matchStatus && matchMuni && matchEng && matchSearch;
    });

    window._projectState.filteredProjects.sort((a, b) => {
        if (sortVal === "A-Z") return (a.projectTitle || a.title || "").localeCompare(b.projectTitle || b.title || "");
        if (sortVal === "Z-A") return (b.projectTitle || b.title || "").localeCompare(a.projectTitle || a.title || "");
        const dA = a.createdAt?.toDate?.() || 0;
        const dB = b.createdAt?.toDate?.() || 0;
        return sortVal === "Oldest" ? dA - dB : dB - dA;
    });

    window._projectState.currentPage = 1;
    renderTable();
}

function renderTable() {
    const tableBody = document.getElementById('recordsBody');
    if (!tableBody) return;
    tableBody.innerHTML = '';

    const { filteredProjects, currentPage } = window._projectState;
    const itemsPerPage = 10;
    const paginated = filteredProjects.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

    paginated.forEach(proj => {
        const lguId = proj.lguId || proj.municipality || '';
        const targetLgu = window._projectState.allLGUs?.find(l => 
            l.id === lguId || 
            (l.municipalityName && lguId && l.municipalityName.toLowerCase() === lguId.toLowerCase())
        );
        const muniName = targetLgu ? targetLgu.municipalityName : lguId;

        const row = document.createElement('div');
        row.className = 'record-row';
        row.innerHTML = `
            <div class="col">
                <div class="proj-name-main">${proj.projectTitle || proj.title}</div>
                <div class="proj-id-sub">ID: ${proj.id.substring(0, 8)}</div>
            </div>
            <div class="col font-medium">${muniName}</div>
            <div class="col"><span class="status-badge ${getStatusBadge(proj.status)}">${proj.status}</span></div>
            <div class="col">${getEngineerDisplayName(proj.managingEngineerId || proj.engineer)}</div>
            <div class="col">${formatDateRange(proj.startDate, proj.endDate)}</div>
            <div class="col actions-col">
                <button type="button" class="action-btn view-btn" onclick="window.openViewModal('${proj.id}')" title="View Details">
                    <i data-lucide="eye" style="width:20px; height:20px;"></i>
                </button>
            </div>`;
        tableBody.appendChild(row);
    });

    if (window.lucide) lucide.createIcons();
    const start = (currentPage - 1) * itemsPerPage + 1;
    const end   = Math.min(currentPage * itemsPerPage, filteredProjects.length);
    document.getElementById('recordsNote').innerText = filteredProjects.length > 0 ? `SHOWING ${start} - ${end} OF ${filteredProjects.length} PROJECTS` : 'SHOWING 0 OF 0 PROJECTS';
    renderPagination();
}

function renderPagination() {
    const controls = document.getElementById('paginationControls');
    if (!controls) return;
    controls.innerHTML = '';
    const totalPages = Math.ceil(window._projectState.filteredProjects.length / 10);
    if (totalPages <= 1) return;
    for (let i = 1; i <= totalPages; i++) {
        const btn = document.createElement('button');
        btn.className = `page-btn ${i === window._projectState.currentPage ? 'active' : ''}`;
        btn.innerText = i;
        btn.onclick = () => { window._projectState.currentPage = i; renderTable(); };
        controls.appendChild(btn);
    }
}

function openFormModal(proj) {
    window._projectState.currentEditId = proj ? proj.id : null;
    const overlay = document.getElementById('projectFormModal');

    if (proj) {
        document.getElementById('formModalMainTitle').innerText = 'Edit Project';
        document.getElementById('formTitle').value       = proj.projectTitle || proj.title || '';
        document.getElementById('formMunicipality').value = proj.lguId || proj.municipality || '';
        document.getElementById('formStart').value       = proj.startDate    || '';
        document.getElementById('formEnd').value         = proj.endDate      || '';
        updateEngineerSelection(proj.managingEngineerId || proj.engineer || null);
        document.getElementById('formStatus').value      = proj.status       || 'Ongoing';
        window._projectState.selectedRoads = [...(proj.affectedRoads || [])];
    } else {
        document.getElementById('formModalMainTitle').innerText = 'New Project';
        ['formTitle', 'formMunicipality', 'formStart', 'formEnd'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
        updateEngineerSelection(null);
        document.getElementById('formStatus').value = 'Ongoing';
        window._projectState.selectedRoads = [];
    }

    window._projectState.backupRoads = [...(window._projectState.selectedRoads || [])];
    renderSelectedRoadsList();
    overlay.style.display = 'flex';
    setTimeout(() => {
        overlay.classList.add('active');
        document.body.classList.add('modal-open');
        initProjectMap();
        if (projectMap) { 
            projectMap.invalidateSize(); 
            renderRoadsOnMap(); 
            const selected = window._projectState.selectedRoads;
            if (selected.length > 0) {
                const group = L.featureGroup();
                selected.forEach(road => { if (roadLayers[road.id]) group.addLayer(roadLayers[road.id]); });
                if (group.getLayers().length > 0) projectMap.fitBounds(group.getBounds(), { padding: [50, 50], maxZoom: 16 });
            } else projectMap.setView([7.6, 125.7], 12);
            projectMap.setMaxBounds(null);
            projectMap.setMinZoom(1);
        }
    }, 10);
}

async function handleSaveProject() {
    const btn   = document.getElementById('saveProjectBtn');
    const title = document.getElementById('formTitle').value;
    const muni  = document.getElementById('formMunicipality').value;
    if (!title || !muni) return alert("Title and Municipality required.");

    btn.disabled = true;

    const lguId = muni; // Now provided by dropdown (ID)

    const data = {
        projectTitle: title,
        lguId:         lguId,
        startDate:     document.getElementById('formStart').value,
        endDate:       document.getElementById('formEnd').value,
        status:        document.getElementById('formStatus').value,
        managingEngineerId: document.getElementById('formEngineerId').value,
        managingEngineerDocId: window._projectState.selectedEngineerId || null, // Relational link
        affectedRoads: window._projectState.selectedRoads,
        updatedAt:     serverTimestamp(),
        createdBy:     currentProfile?.username || "System"
    };

    try {
        if (window._projectState.currentEditId) {
            await updateDoc(doc(db, "MaintenanceProjects", window._projectState.currentEditId), data);
            await logNotification(db, { type: 'edit', entity: 'project', title: 'Project Updated', message: `"${title}" in ${muni} was updated.` });
        } else {
            data.createdAt = serverTimestamp();
            await addDoc(collection(db, "MaintenanceProjects"), data);
            await logNotification(db, { type: 'create', entity: 'project', title: 'New Project Added', message: `"${title}" in ${muni} was created successfully.` });
        }
        window._projectState.backupRoads = [...window._projectState.selectedRoads];
        const o = document.getElementById('projectFormModal');
        o.classList.remove('active');
        document.body.classList.remove('modal-open');
        setTimeout(() => o.style.display = 'none', 300);
        showTopToast(`Project entry successfully ${window._projectState.currentEditId ? 'updated' : 'created'}`, 'create');
    } catch (e) {
        console.error("Save error:", e);
        showTopToast("Failed to save project", 'delete');
    } finally { btn.disabled = false; }
}
