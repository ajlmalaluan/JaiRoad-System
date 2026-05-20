import { db, auth } from '../firebase-config.js';
import { 
    collection, 
    addDoc, 
    doc, 
    updateDoc, 
    onSnapshot, 
    query, 
    where, 
    serverTimestamp,
    or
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
        console.log('Authenticated for LGUs:', currentUser.email);
        
        initLGUModule();
    } catch (err) {
        console.error('Auth check failed:', err);
    }
}

checkAuth();

// ── Global State ────────────────────────────────────────────────────────────
window._lguState = {
    allRecords: [],
    currentPage: 1,
    rowsPerPage: 8,
    selectedId: null,
    activeSubscribers: [],
    isAdmin: false
};

const escapeHTML = (str) => {
    if (!str) return '---';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
};

const recordsBody     = document.getElementById('lguTableBody');
const searchInput     = document.getElementById('lguSearch');
const getFormModal    = () => document.getElementById('lguFormModal');
const getDetailsPanel = () => document.getElementById('lguDetailsPanel');

// ── Initialization ──────────────────────────────────────────────────────────
function initLGUModule() {
    window._lguState.isAdmin = (currentProfile?.role === 'admin' || currentProfile?.role === 'administrator');
    setupListeners();
    bindEvents();
    initNotifications(db);
}

// ── Toast ───────────────────────────────────────────────────────────────────
function showToast(message = 'Saved Successfully!') {
    const existing = document.getElementById('lguToast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'lguToast';
    toast.innerHTML = `
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
            <polyline points="22,4 12,14.01 9,11.01"/>
        </svg>
        ${message}`;
    toast.style.cssText = `
        position: fixed; top: 24px; left: 50%;
        transform: translateX(-50%);
        background: #fff; color: #16a34a;
        border: 1.5px solid #bbf7d0; border-radius: 999px;
        padding: 12px 24px; font-size: 13px; font-weight: 700;
        display: flex; align-items: center; gap: 8px;
        box-shadow: 0 4px 24px rgba(0,0,0,0.10);
        z-index: 99999; animation: fadeInDown 0.3s ease;`;

    if (!document.getElementById('toastStyle')) {
        const style = document.createElement('style');
        style.id = 'toastStyle';
        style.textContent = `
            @keyframes fadeInDown {
                from { opacity: 0; transform: translateX(-50%) translateY(-16px); }
                to   { opacity: 1; transform: translateX(-50%) translateY(0); }
            }`;
        document.head.appendChild(style);
    }

    document.body.appendChild(toast);
    setTimeout(() => {
        toast.style.transition = 'opacity 0.4s';
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 400);
    }, 3000);
}

// ── Listeners ────────────────────────────────────────────────────────────────
function setupListeners() {
    onSnapshot(collection(db, 'LGUs'), (snapshot) => {
        window._lguState.allRecords = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        renderTableRows();
    }, (err) => console.error('LGU listener error:', err));
}

function bindEvents() {
    searchInput?.addEventListener('input', () => { window._lguState.currentPage = 1; renderTableRows(); });
    document.getElementById('filterSort')?.addEventListener('change', renderTableRows);
    document.getElementById('refreshBtn')?.addEventListener('click',  resetFilters);
    
    document.getElementById('newLGUBtn')?.addEventListener('click', openNewLGUModal);
    document.getElementById('closeLGUFormBtn')?.addEventListener('click', closeModals);
    document.getElementById('cancelLGUBtn')?.addEventListener('click', closeModals);
    document.getElementById('closeLGUDetailsBtn')?.addEventListener('click', closeModals);
    document.getElementById('editLGUBtn')?.addEventListener('click', () => {
        const id = window._lguState.selectedId;
        closeModals();
        setTimeout(() => editRecord(id), 350);
    });

    document.getElementById('lguForm')?.addEventListener('submit', handleFormSubmit);
}

function renderTableRows() {
    if (!recordsBody) return;

    const searchTerm = searchInput?.value.toLowerCase() || '';
    const filterSort = document.getElementById('filterSort')?.value || 'A-Z';

    let filtered = window._lguState.allRecords.filter(data => {
        const muni  = data.municipalityName || '';
        const mayor = `${data.mayorFirstName || ""} ${data.mayorLastName || ""}`.trim() || data.mayorName || '';
        return `${muni} ${mayor}`.toLowerCase().includes(searchTerm);
    });

    filtered.sort((a, b) => {
        if (filterSort === 'A-Z')    return (a.municipalityName || '').localeCompare(b.municipalityName || '');
        if (filterSort === 'Z-A')    return (b.municipalityName || '').localeCompare(a.municipalityName || '');
        const dateA = a.createdAt?.seconds || 0;
        const dateB = b.createdAt?.seconds || 0;
        if (filterSort === 'Oldest') return dateA - dateB;
        return dateB - dateA;
    });

    const totalPages = Math.ceil(filtered.length / window._lguState.rowsPerPage) || 1;
    const startIndex = (window._lguState.currentPage - 1) * window._lguState.rowsPerPage;
    const items      = filtered.slice(startIndex, startIndex + window._lguState.rowsPerPage);

    recordsBody.innerHTML = '';
    if (items.length === 0) {
        recordsBody.innerHTML = '<div class="records-placeholder">No LGU records found.</div>';
    } else {
        items.forEach(data => {
            const mayorName = data.mayorFirstName ? `${data.mayorFirstName} ${data.mayorLastName}` : (data.mayorName || '---');
            const row = document.createElement('div');
            row.className = 'record-row';
            row.style.gridTemplateColumns = '2fr 2fr 1fr';
            row.innerHTML = `
                <div class="col font-bold">${escapeHTML(data.municipalityName)}</div>
                <div class="col font-medium">${escapeHTML(mayorName)}</div>
                <div class="col actions-col" style="text-align:right;">
                    <button type="button" class="action-btn view-btn" onclick="viewRecord('${data.id}')">
                        <i data-lucide="eye" style="width:20px; height:20px;"></i>
                    </button>
                </div>`;
            recordsBody.appendChild(row);
        });
        if (window.lucide) lucide.createIcons();
    }
    updatePaginationUI(filtered.length, totalPages);
}

function updatePaginationUI(totalItems, totalPages) {
    const note  = document.getElementById('lguRecordCount');
    const start = (window._lguState.currentPage - 1) * window._lguState.rowsPerPage + 1;
    const end   = Math.min(window._lguState.currentPage * window._lguState.rowsPerPage, totalItems);
    if (note) note.textContent = `Showing ${totalItems > 0 ? start : 0}-${end} of ${totalItems} recordings`;

    const paginationContainer = document.getElementById('lguPagination');
    if (!paginationContainer) return;

    paginationContainer.innerHTML = `
        <button class="page-btn" onclick="changePage(${window._lguState.currentPage - 1})" ${window._lguState.currentPage === 1 ? 'disabled' : ''}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m15 18-6-6 6-6"/></svg>
        </button>`;

    for (let i = 1; i <= totalPages; i++) {
        paginationContainer.innerHTML += `
            <button class="page-btn ${i === window._lguState.currentPage ? 'active' : ''}" onclick="changePage(${i})">${i}</button>`;
    }

    paginationContainer.innerHTML += `
        <button class="page-btn" onclick="changePage(${window._lguState.currentPage + 1})" ${window._lguState.currentPage === totalPages ? 'disabled' : ''}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m9 18 6-6-6-6"/></svg>
        </button>`;
}

window.changePage = (page) => {
    const totalPages = Math.ceil(window._lguState.allRecords.length / window._lguState.rowsPerPage);
    if (page < 1 || page > totalPages) return;
    window._lguState.currentPage = page;
    renderTableRows();
};

window.viewRecord = (id) => {
    const u = window._lguState.allRecords.find(item => item.id === id);
    if (!u) return;

    window._lguState.activeSubscribers.forEach(unsub => unsub());
    window._lguState.activeSubscribers = [];

    const adminMeta = document.getElementById('lguAdminMeta');
    if (adminMeta) {
        adminMeta.style.display = window._lguState.isAdmin ? 'flex' : 'none';
        document.getElementById('lguDetailCreatedBy').textContent  = `Created by: ${u.createdBy || 'Admin'}`;
        document.getElementById('lguDetailUploadDate').textContent = `Uploaded: ${u.createdAt ? new Date(u.createdAt.toDate()).toLocaleDateString() : 'N/A'}`;
        document.getElementById('lguDetailEditedDate').textContent = u.updatedAt ? `Edited: ${new Date(u.updatedAt.toDate()).toLocaleDateString()}` : '';
    }

    document.getElementById('lguDetailName').textContent     = u.municipalityName || '---';
    const mayorName = u.mayorFirstName ? `${u.mayorFirstName} ${u.mayorLastName}` : (u.mayorName || '---');
    document.getElementById('lguDetailMayor').textContent    = mayorName;
    document.getElementById('lguDetailProvince').textContent = u.province || '---';
    document.getElementById('lguDetailRegion').textContent   = u.region || '---';
    document.getElementById('lguDetailContact').textContent  = u.contactNumber || u.contactNo || '---';

    const engContainer = document.getElementById('associatedEngineers');
    if (engContainer) {
        const qEng     = query(
            collection(db, 'Engineers'), 
            where('lguId', '==', id)
        );
        const unsubEng = onSnapshot(qEng, (snap) => {
            const engineers = snap.docs.map(d => ({id: d.id, ...d.data()}));
            engContainer.innerHTML = engineers.length > 0
                ? engineers.map(e => {
                    const eName = e.firstName ? `${e.firstName} ${e.lastName}` : (e.fullName || '---');
                    return `
                    <div class="item-card">
                        <div style="display:flex; align-items:center; gap:10px;">
                            <div style="width:32px; height:32px; background:#f0fdf4; color:#16a34a; border-radius:10px; display:flex; align-items:center; justify-content:center;">
                                <i data-lucide="shield-check" style="width:16px;"></i>
                            </div>
                            <div>
                                <span style="display:block; font-weight:800; color:#1e293b; font-size:11px;">${escapeHTML(eName)}</span>
                                <span style="font-size:10px; color:#94a3b8; font-weight:700;">${escapeHTML(e.position || 'Engineer')}</span>
                            </div>
                        </div>
                        <span class="badge" style="background:#dcfce7; color:#16a34a;">${escapeHTML(e.rank || '---')}</span>
                    </div>`;
                }).join('')
                : '<p style="text-align:center; color:#94a3b8; font-size:11px; padding:10px; font-style:italic;">No engineers assigned to this area.</p>';
            if (window.lucide) lucide.createIcons();
        });
        window._lguState.activeSubscribers.push(unsubEng);
    }

    const projContainer = document.getElementById('associatedProjects');
    if (projContainer) {
        const qProj     = query(
            collection(db, 'MaintenanceProjects'), 
            where('lguId', '==', id)
        );
        const unsubProj = onSnapshot(qProj, (snap) => {
            const projects = snap.docs.map(d => ({id: d.id, ...d.data()}));
            projContainer.innerHTML = projects.length > 0
                ? projects.map(p => `
                    <div class="item-card">
                        <div>
                            <span style="display:block; font-weight:800; color:#1e293b; font-size:11px;">${escapeHTML(p.projectTitle || p.title)}</span>
                            <span style="font-size:10px; color:#94a3b8; font-weight:700;">MAINTENANCE PROJECT</span>
                        </div>
                        <span class="badge">${escapeHTML(p.status)}</span>
                    </div>`).join('')
                : '<p style="text-align:center; color:#94a3b8; font-size:11px; padding:10px; font-style:italic;">No project records found.</p>';
        });
        window._lguState.activeSubscribers.push(unsubProj);
    }

    const overlay = getDetailsPanel();
    if (overlay) {
        overlay.style.display = 'flex';
        setTimeout(() => overlay.classList.add('active'), 10);
        document.body.classList.add('modal-open');
    }
    window._lguState.selectedId = id;
};

window.editRecord = (id) => {
    const u = window._lguState.allRecords.find(item => item.id === id);
    if (!u) return;

    window._lguState.selectedId = id;
    const mayorName = u.mayorFirstName ? `${u.mayorFirstName} ${u.mayorLastName}` : (u.mayorName || '');
    
    document.getElementById('lguFormTitle').textContent   = 'Edit LGU Record';
    document.getElementById('lguFormName').value          = u.municipalityName || '';
    document.getElementById('lguFormMayor').value         = mayorName;
    document.getElementById('lguFormProvince').value      = u.province || '';
    document.getElementById('lguFormRegion').value        = u.region || '';
    document.getElementById('lguFormContact').value       = u.contactNumber || u.contactNo || '';

    const overlay = getFormModal();
    if (overlay) {
        overlay.style.display = 'flex';
        setTimeout(() => overlay.classList.add('active'), 10);
        document.body.classList.add('modal-open');
    }
};

const closeModals = () => {
    const form   = getFormModal();
    const detail = getDetailsPanel();
    if (form)   form.classList.remove('active');
    if (detail) detail.classList.remove('active');
    document.body.classList.remove('modal-open');
    setTimeout(() => {
        if (form)   form.style.display   = 'none';
        if (detail) detail.style.display = 'none';
    }, 300);
};

function openNewLGUModal() {
    window._lguState.selectedId = null;
    document.getElementById('lguFormTitle').textContent = 'New LGU Record';
    document.getElementById('lguForm').reset();
    const overlay = getFormModal();
    if (overlay) {
        overlay.style.display = 'flex';
        setTimeout(() => overlay.classList.add('active'), 10);
        document.body.classList.add('modal-open');
    }
}

function resetFilters() {
    if (searchInput) searchInput.value = '';
    const filterSort = document.getElementById('filterSort');
    if (filterSort) filterSort.value = 'A-Z';

    const refreshBtn = document.getElementById('refreshBtn');
    if (refreshBtn) {
        const btnIcon = refreshBtn.querySelector('svg');
        if (btnIcon) {
            const currentRot = (parseInt(refreshBtn.dataset.rotation || '0')) + 360;
            refreshBtn.dataset.rotation = currentRot;
            btnIcon.style.transition = 'transform 0.6s cubic-bezier(0.4, 0, 0.2, 1)';
            btnIcon.style.transform  = `rotate(${currentRot}deg)`;
        }
    }
    window._lguState.currentPage = 1;
    renderTableRows();
}

async function handleFormSubmit(e) {
    e.preventDefault();
    const btn          = document.getElementById('saveLGUBtn');
    const originalHTML = btn.innerHTML;
    btn.innerHTML = '<span>Saving...</span>';
    btn.disabled  = true;

    const fullName = document.getElementById('lguFormMayor').value;
    const nameParts = fullName.split(' ');
    let mayorFirstName = nameParts[0] || "";
    let mayorLastName = nameParts.length > 1 ? nameParts[nameParts.length - 1] : "";
    let mayorMiddleName = nameParts.length > 2 ? nameParts.slice(1, -1).join(' ') : "";

    const lguData = {
        municipalityName: document.getElementById('lguFormName').value,
        mayorFirstName,
        mayorMiddleName,
        mayorLastName,
        province:     document.getElementById('lguFormProvince').value,
        region:       document.getElementById('lguFormRegion').value,
        contactNumber:  document.getElementById('lguFormContact').value,
        updatedAt:    serverTimestamp(),
        createdBy:    currentProfile?.username || "System"
    };

    try {
        const idToUpdate = window._lguState.selectedId;

        if (idToUpdate) {
            await updateDoc(doc(db, 'LGUs', idToUpdate), lguData);
            await logNotification(db, {
                type:    'edit',
                entity:  'lgu',
                title:   'LGU Record Updated',
                message: `${lguData.municipalityName} LGU record was updated.`
            });
        } else {
            lguData.createdAt = serverTimestamp();
            await addDoc(collection(db, 'LGUs'), lguData);
            await logNotification(db, {
                type:    'create',
                entity:  'lgu',
                title:   'New LGU Record Added',
                message: `${lguData.municipalityName} was added to the LGU records.`
            });
        }

        closeModals();
        showToast('LGU Record Saved Successfully!');
    } catch (err) {
        console.error('Submission Error:', err);
        showToast('Failed to save LGU record.');
    } finally {
        btn.innerHTML = originalHTML;
        btn.disabled  = false;
    }
}
