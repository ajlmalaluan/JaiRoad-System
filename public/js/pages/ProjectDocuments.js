import { db } from '../firebase-config.js';
import { 
    collection, 
    addDoc, 
    onSnapshot, 
    orderBy, 
    query, 
    serverTimestamp, 
    doc, 
    updateDoc 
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
        console.log('Authenticated for Project Documents:', currentUser.email);
        
        initDocumentsModule();
    } catch (err) {
        console.error('Auth check failed:', err);
    }
}

checkAuth();

// ─── SUPABASE CONFIG ──────────────────────────────────────────────────────────
const SUPABASE_URL      = 'https://objlgzvgzshvtgwokiux.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9iamxnenZnenNodnRnd29raXV4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg3Mzg5MTQsImV4cCI6MjA5NDMxNDkxNH0.im_eJJ4IqCJFEs2u2NjovbcHQChiHly_zS0DoDHAPWo';
const SUPABASE_BUCKET   = 'project_documents';

let _supabaseClient = null;
const getSupabaseClient = () => {
    if (!_supabaseClient) {
        if (typeof supabase === 'undefined') throw new Error('Supabase SDK not loaded.');
        _supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    }
    return _supabaseClient;
};

// ─── STATE ────────────────────────────────────────────────────────────────────
let documents    = [];
let projects     = [];
let currentPage  = 1;
const itemsPerPage = 8;
let isEditing    = false;
let editDocId    = null;
let isUploading  = false;

// ─── ELEMENTS ─────────────────────────────────────────────────────────────────
const recordsContainer = document.getElementById('recordsContainer');
const emptyState       = document.getElementById('emptyState');
const searchInput      = document.getElementById('searchInput');
const typeFilter       = document.getElementById('typeFilter');
const uploadForm       = document.getElementById('uploadForm');
const dropZone         = document.getElementById('dropZone');
const fileInput        = document.getElementById('fileInput');
const fileNameDisplay  = document.getElementById('fileNameDisplay');
const uploadModal      = document.getElementById('uploadModal');
const detailsModal     = document.getElementById('detailsModal');
const successToast     = document.getElementById('successToast');
const loadingOverlay   = document.getElementById('loadingOverlay');
const projectSelect    = document.getElementById('docProject');

// ─── INIT ─────────────────────────────────────────────────────────────────────
function initDocumentsModule() {
    if (window.lucide) lucide.createIcons();
    setupListeners();
    loadProjects();
    listenToDocuments();
    initNotifications(db);
}

// ─── LISTENERS ────────────────────────────────────────────────────────────────
const setupListeners = () => {
    document.getElementById('openUploadModalBtn')?.addEventListener('click', () => {
        if (!uploadModal) return;
        isEditing = false;
        editDocId = null;
        if (uploadForm) uploadForm.reset();
        const modalTitle    = uploadModal.querySelector('.m-title');
        const submitBtnText = document.getElementById('submitBtn')?.querySelector('span');
        if (modalTitle)    modalTitle.textContent    = 'UPLOAD PROJECT DOCUMENT';
        if (submitBtnText) submitBtnText.textContent = 'SAVE PROJECT ENTRY';
        resetFileUI();
        uploadModal.style.display = 'flex';
        setTimeout(() => uploadModal.classList.add('active'), 10);
    });

    document.querySelectorAll('.m-close, .btn.cancel, #closeDetailsBtn, #cancelUploadBtn').forEach(btn => {
        btn.addEventListener('click', closeAllModals);
    });

    if (searchInput) searchInput.addEventListener('input', () => { currentPage = 1; renderTable(); });
    if (typeFilter)  typeFilter.addEventListener('change',  () => { currentPage = 1; renderTable(); });

    const refreshBtn = document.getElementById('refreshTableBtn');
    if (refreshBtn) {
        refreshBtn.addEventListener('click', () => {
            const icon = refreshBtn.querySelector('svg');
            if (icon) {
                const r = (parseInt(refreshBtn.dataset.r || '0')) + 360;
                refreshBtn.dataset.r = r;
                icon.style.transition = 'transform 0.6s cubic-bezier(0.4,0,0.2,1)';
                icon.style.transform  = `rotate(${r}deg)`;
            }
            renderTable();
        });
    }

    if (dropZone) {
        dropZone.addEventListener('dragover',  (e) => { e.preventDefault(); dropZone.classList.add('dragover'); });
        dropZone.addEventListener('dragleave', ()  => dropZone.classList.remove('dragover'));
        dropZone.addEventListener('drop', (e) => {
            e.preventDefault();
            dropZone.classList.remove('dragover');
            if (e.dataTransfer.files.length) {
                fileInput.files = e.dataTransfer.files;
                handleFileSelection(e.dataTransfer.files);
            }
        });

        // ── FIX: prevent double file picker open ──────────────────────────────
        dropZone.addEventListener('click', (e) => {
            if (e.target === fileInput) return; // already handled by fileInput
            fileInput.click();
        });
    }

    if (fileInput) {
        // ── FIX: stop click bubbling back up to dropZone ──────────────────────
        fileInput.addEventListener('click', (e) => e.stopPropagation());
        fileInput.addEventListener('change', (e) => handleFileSelection(e.target.files));
    }

    if (uploadForm) uploadForm.addEventListener('submit', handleUpload);
};

const closeAllModals = () => {
    if (uploadModal) {
        uploadModal.classList.remove('active');
        setTimeout(() => uploadModal.style.display = 'none', 300);
    }
    if (detailsModal) {
        detailsModal.classList.remove('active');
        setTimeout(() => detailsModal.style.display = 'none', 300);
    }
    if (uploadForm) uploadForm.reset();
    resetFileUI();
};

// ─── FILE UI ──────────────────────────────────────────────────────────────────
const handleFileSelection = (files) => {
    if (!files.length) { resetFileUI(); return; }
    const fileName = files[0].name;
    if (fileNameDisplay) {
        fileNameDisplay.innerHTML = `<span style="color:#1e293b;">Selected:</span> <span style="color:#78350f;text-decoration:underline;font-weight:800;">${fileName}</span>`;
    }
    const icon = document.querySelector('.upload-icon');
    if (icon) {
        icon.innerHTML = '<i data-lucide="check-circle"></i>';
        icon.style.color           = '#16a34a';
        icon.style.backgroundColor = '#f0fdf4';
        icon.style.borderColor     = '#bbf7d0';
    }
    if (window.lucide) lucide.createIcons();
};

const resetFileUI = () => {
    if (fileNameDisplay) fileNameDisplay.innerHTML = `<span>Click to browse</span> or drag file here`;
    const icon = document.querySelector('.upload-icon');
    if (icon) {
        icon.innerHTML = '<i data-lucide="cloud-upload"></i>';
        icon.style.color           = '#78350f';
        icon.style.backgroundColor = '#ffffff';
        icon.style.borderColor     = 'transparent';
    }
    if (fileInput) { fileInput.value = ''; fileInput.required = !isEditing; }
    if (window.lucide) lucide.createIcons();
};

// ─── FIRESTORE ────────────────────────────────────────────────────────────────
const loadProjects = () => {
    onSnapshot(collection(db, "MaintenanceProjects"), (snapshot) => {
        projects = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        populateProjectSelect();
    });
};

const populateProjectSelect = () => {
    if (!projectSelect) return;
    const currentVal = projectSelect.value;
    projectSelect.innerHTML = '<option value="" disabled selected>Select Project...</option>';
    projects.forEach(p => {
        const opt = document.createElement('option');
        opt.value         = p.id;
        opt.dataset.title = p.projectTitle || p.title;
        opt.textContent   = p.projectTitle || p.title;
        projectSelect.appendChild(opt);
    });
    if (currentVal) projectSelect.value = currentVal;
};

const listenToDocuments = () => {
    const q = query(collection(db, "ProjectDocuments"), orderBy("uploadedAt", "desc"));
    onSnapshot(q, (snapshot) => {
        documents = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        renderTable();

        const urlParams = new URLSearchParams(window.location.search);
        const openId = urlParams.get('id');
        if (openId && !window._docAutoOpened) {
            const exists = documents.find(d => d.id === openId);
            if (exists) {
                window._docAutoOpened = true;
                window.viewRecord(openId);
            }
        }
    });
};

// ─── SUPABASE UPLOAD ──────────────────────────────────────────────────────────
const uploadToSupabase = async (file, folder = 'ProjectDocuments') => {
    const ext          = file.name.split('.').pop().toLowerCase();
    const timestamp    = Date.now();
    const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const filePath     = `${folder}/${timestamp}_${safeFileName}`;

    const { data, error } = await getSupabaseClient().storage
        .from(SUPABASE_BUCKET)
        .upload(filePath, file, {
            contentType: file.type || 'application/octet-stream',
            upsert: false
        });

    if (error) throw new Error(`Supabase upload failed: ${error.message}`);

    const { data: urlData } = getSupabaseClient().storage
        .from(SUPABASE_BUCKET)
        .getPublicUrl(filePath);

    return { url: urlData.publicUrl, publicId: filePath, format: ext };
};

// ─── TABLE ────────────────────────────────────────────────────────────────────
function renderTable() {
    if (!recordsContainer) return;

    const queryStr     = searchInput ? searchInput.value.toLowerCase() : "";
    const selectedType = typeFilter  ? typeFilter.value : "All";

    const filtered = documents.filter(d => {
        const docTitle = d.documentTitle || d.title || "";
        const matchSearch = docTitle.toLowerCase().includes(queryStr) || (d.projectTitle || "").toLowerCase().includes(queryStr);
        const matchType   = selectedType === 'All' || d.fileType === selectedType;
        return matchSearch && matchType;
    });

    const totalPages = Math.ceil(filtered.length / itemsPerPage);
    const startIndex = (currentPage - 1) * itemsPerPage;
    const paginated  = filtered.slice(startIndex, startIndex + itemsPerPage);

    recordsContainer.innerHTML = '';

    if (paginated.length === 0) {
        if (emptyState) emptyState.style.display = 'flex';
    } else {
        if (emptyState) emptyState.style.display = 'none';
        paginated.forEach(data => {
            const row = document.createElement('div');
            row.className = 'record-row';

            let displayDate = 'N/A';
            if (data.uploadedAt) {
                const d = data.uploadedAt.toDate ? data.uploadedAt.toDate() : new Date(data.uploadedAt);
                displayDate = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
            }

            row.innerHTML = `
                <div class="proj-info">
                    <span class="proj-name-main">${data.projectTitle || 'Unknown'}</span>
                </div>
                <div class="doc-title">${data.documentTitle || data.title || 'Untitled'}</div>
                <div class="doc-type">
                    <span class="badge-type">${data.fileType}</span>
                </div>
                <div class="doc-date">${displayDate}</div>
                <div class="actions-col">
                    <button type="button" class="action-btn view-btn" onclick="window.viewRecord('${data.id}')" title="View Details">
                        <i data-lucide="eye" style="width:20px;height:20px;"></i>
                    </button>
                </div>
            `;
            recordsContainer.appendChild(row);
        });
    }

    const endNum   = Math.min(startIndex + itemsPerPage, filtered.length);
    const startNum = filtered.length === 0 ? 0 : startIndex + 1;
    const showingText = document.getElementById('showingText');
    if (showingText) showingText.innerText = `SHOWING ${startNum}-${endNum} OF ${filtered.length} DOCUMENTS`;

    renderPagination(totalPages);
    if (window.lucide) lucide.createIcons();
}

function renderPagination(totalPages) {
    const container = document.getElementById('paginationControls');
    if (!container) return;
    container.innerHTML = '';
    if (totalPages <= 1) return;

    const prevBtn = document.createElement('button');
    prevBtn.className = 'page-btn';
    prevBtn.innerHTML = '<i data-lucide="chevron-left"></i>';
    prevBtn.disabled  = currentPage === 1;
    prevBtn.addEventListener('click', () => { if (currentPage > 1) { currentPage--; renderTable(); } });
    container.appendChild(prevBtn);

    for (let i = 1; i <= totalPages; i++) {
        const btn = document.createElement('button');
        btn.className = `page-btn ${i === currentPage ? 'active' : ''}`;
        btn.innerText = i;
        btn.onclick   = () => { currentPage = i; renderTable(); };
        container.appendChild(btn);
    }

    const nextBtn = document.createElement('button');
    nextBtn.className = 'page-btn';
    nextBtn.innerHTML = '<i data-lucide="chevron-right"></i>';
    nextBtn.disabled  = currentPage === totalPages;
    nextBtn.addEventListener('click', () => { if (currentPage < totalPages) { currentPage++; renderTable(); } });
    container.appendChild(nextBtn);

    if (window.lucide) lucide.createIcons();
}

// ─── VIEW / EDIT ──────────────────────────────────────────────────────────────
window.viewRecord = (id) => openDetailsModal(id);

const openDetailsModal = (id) => {
    const data = documents.find(d => d.id === id);
    if (!data) return;

    const set = (elId, val) => { const el = document.getElementById(elId); if (el) el.textContent = val; };

    set('viewDocTitle',    data.documentTitle || data.title || 'Untitled');
    set('viewDocProject',  data.projectTitle || 'N/A');
    set('viewFileType',    data.fileType || 'FILE');
    set('viewCreatedBy',   `Created by: ${data.uploadedBy || 'District Engineer'}`);
    set('viewDescription', data.description || 'No description provided.');
    set('viewTitle',       'DOCUMENT DETAILS');

    let displayDate = 'N/A', editDate = 'N/A';
    if (data.uploadedAt) {
        const d = data.uploadedAt.toDate ? data.uploadedAt.toDate() : new Date(data.uploadedAt);
        displayDate = d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    }
    if (data.updatedAt) {
        const d = data.updatedAt.toDate ? data.updatedAt.toDate() : new Date(data.updatedAt);
        editDate = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    }

    set('viewUploadDateMeta', `Uploaded: ${displayDate}`);
    set('viewEditedDate', data.updatedAt ? `Edited: ${editDate}` : '');

    const fileLink = document.getElementById('viewFileLink');
    if (fileLink) {
        fileLink.href   = data.fileUrl || '#';
        fileLink.target = '_blank';
        fileLink.rel    = 'noopener noreferrer';
        const span = fileLink.querySelector('span');
        if (span) span.textContent = data.fileName || 'View Attachment';
        else fileLink.textContent  = data.fileName || 'View Attachment';
    }

    const imageTypes = ['JPG', 'JPEG', 'PNG', 'GIF', 'WEBP', 'SVG'];
    const previewContainer = document.getElementById('viewFilePreview');
    if (previewContainer) {
        const fileTypeUpper = (data.fileType || '').toUpperCase();

        if (imageTypes.includes(fileTypeUpper) && data.fileUrl) {
            previewContainer.innerHTML = `<img src="${data.fileUrl}" alt="${data.documentTitle || data.title}" style="max-width:100%;border-radius:8px;margin-top:12px;" />`;
            previewContainer.style.display = 'block';

        } else if (fileTypeUpper === 'PDF' && data.fileUrl) {
            previewContainer.innerHTML = `
                <div style="margin-top:12px;">
                    <div style="font-weight:700;color:#1e293b;font-size:13px;margin-bottom:8px;">${data.fileName || 'Document.pdf'}</div>
                    <iframe src="${data.fileUrl}" width="100%" height="500px"
                        style="border:1.5px solid #c4a882;border-radius:10px;display:block;" frameborder="0"></iframe>
                    <div style="display:flex;gap:10px;margin-top:10px;flex-wrap:wrap;">
                        <a href="${data.fileUrl}" target="_blank" rel="noopener noreferrer"
                           style="flex:1;min-width:120px;display:inline-flex;align-items:center;justify-content:center;
                                  gap:7px;background:#78350f;color:#fff;padding:10px 18px;border-radius:7px;
                                  font-size:12px;font-weight:800;text-decoration:none;letter-spacing:0.04em;">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
                                <polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
                            </svg>
                            OPEN IN NEW TAB
                        </a>
                        <a href="${data.fileUrl}" download="${data.fileName || 'document.pdf'}"
                           style="flex:1;min-width:120px;display:inline-flex;align-items:center;justify-content:center;
                                  gap:7px;background:#fff;color:#78350f;padding:10px 18px;border-radius:7px;
                                  font-size:12px;font-weight:800;text-decoration:none;border:1.5px solid #c4a882;letter-spacing:0.04em;">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                                <polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
                            </svg>
                            DOWNLOAD
                        </a>
                    </div>
                </div>`;
            previewContainer.style.display = 'block';

        } else if (data.fileUrl) {
            previewContainer.innerHTML = `
                <div style="margin-top:12px;padding:16px;background:#f8f4ef;border:1.5px dashed #c4a882;border-radius:10px;display:flex;align-items:center;gap:12px;">
                    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#78350f" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/>
                        <polyline points="13 2 13 9 20 9"/>
                    </svg>
                    <div style="flex:1;">
                        <div style="font-weight:700;color:#1e293b;font-size:13px;">${data.fileName || 'Document'}</div>
                        <div style="color:#78350f;font-size:12px;margin-top:2px;">${data.fileType || 'FILE'} Document</div>
                    </div>
                    <a href="${data.fileUrl}" target="_blank" rel="noopener noreferrer"
                       style="display:inline-flex;align-items:center;gap:6px;background:#78350f;color:#fff;
                              padding:8px 16px;border-radius:6px;font-size:12px;font-weight:700;text-decoration:none;white-space:nowrap;">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                            <polyline points="7 10 12 15 17 10"/>
                            <line x1="12" y1="15" x2="12" y2="3"/>
                        </svg>
                        Download
                    </a>
                </div>`;
            previewContainer.style.display = 'block';

        } else {
            previewContainer.innerHTML = '';
            previewContainer.style.display = 'none';
        }
    }

    const editBtn = document.getElementById('editDocumentBtn');
    if (editBtn) {
        editBtn.onclick = () => {
            if (detailsModal) { detailsModal.classList.remove('active'); setTimeout(() => detailsModal.style.display = 'none', 300); }
            window.openEditDocument(id);
        };
    }

    if (detailsModal) {
        detailsModal.style.display = 'flex';
        setTimeout(() => detailsModal.classList.add('active'), 10);
        document.body.classList.add('modal-open');
    }
};

window.openEditDocument = (id) => {
    const data = documents.find(d => d.id === id);
    if (!data) return;

    isEditing = true;
    editDocId = id;

    const docTitle = document.getElementById('docTitle');
    const docProj  = document.getElementById('docProject');
    const docDesc  = document.getElementById('docDescription');
    if (docTitle) docTitle.value = data.documentTitle || data.title || '';
    if (docProj)  docProj.value  = data.projectId   || '';
    if (docDesc)  docDesc.value  = data.description || '';

    if (fileNameDisplay) fileNameDisplay.innerHTML = `<span style="color:#64748b;">Current File:</span> <span style="color:#1e293b;font-weight:700;">${data.fileName || 'document.file'}</span>`;
    if (fileInput) fileInput.required = false;

    const modalTitle    = uploadModal?.querySelector('.m-title');
    const submitBtnText = document.getElementById('submitBtn')?.querySelector('span');
    if (modalTitle)    modalTitle.textContent    = 'EDIT PROJECT DOCUMENT';
    if (submitBtnText) submitBtnText.textContent = 'UPDATE DOCUMENT';

    if (uploadModal) {
        uploadModal.style.display = 'flex';
        setTimeout(() => uploadModal.classList.add('active'), 10);
        document.body.classList.add('modal-open');
    }
};

// ─── UPLOAD / SUBMIT ──────────────────────────────────────────────────────────
const showToast = (message) => {
    if (!successToast) return;
    if (message) successToast.querySelector('span').textContent = message;
    successToast.style.display = 'flex';
    setTimeout(() => successToast.classList.add('active'), 10);
    setTimeout(() => {
        successToast.classList.remove('active');
        setTimeout(() => successToast.style.display = 'none', 500);
    }, 4000);
};

const handleUpload = async (e) => {
    e.preventDefault();
    if (isUploading) return;
    isUploading = true;

    const submitBtn = document.getElementById('submitBtn');
    if (submitBtn) submitBtn.disabled = true;
    if (loadingOverlay) loadingOverlay.style.display = 'flex';

    try {
        const file = fileInput.files[0];
        let fileUrl      = null;
        let supabasePath = null;
        let fileName     = null;
        let ext          = null;

        const projectTitleSelection = projectSelect.options[projectSelect.selectedIndex].dataset.title;

        if (file) {
            ext      = file.name.split('.').pop().toUpperCase();
            fileName = file.name;

            const uploadResult = await uploadToSupabase(file, `ProjectDocuments/${projectTitleSelection}`);
            fileUrl      = uploadResult.url;
            supabasePath = uploadResult.publicId;
        } else if (!isEditing) {
            throw new Error("No file selected");
        }

        const projectId    = projectSelect.value;
        const projectTitle = projectTitleSelection;

        const payload = {
            documentTitle: document.getElementById('docTitle').value,
            projectId,
            projectTitle,
            description:   document.getElementById('docDescription').value,
            updatedAt:     serverTimestamp()
        };

        if (file) {
            payload.fileType     = ext;
            payload.fileName     = fileName;
            payload.fileUrl      = fileUrl;
            payload.supabasePath = supabasePath;
        }

        if (isEditing && editDocId) {
            await updateDoc(doc(db, "ProjectDocuments", editDocId), payload);
            await logNotification(db, {
                type:    'edit',
                entity:  'document',
                title:   'Document Updated',
                message: `"${payload.documentTitle}" for "${projectTitle}" was updated.`
            });
            showToast("Document successfully updated");
        } else {
            payload.uploadedBy = currentProfile?.username || "District Engineer";
            payload.uploadedAt = serverTimestamp();
            await addDoc(collection(db, "ProjectDocuments"), payload);
            await logNotification(db, {
                type:    'create',
                entity:  'document',
                title:   'Document Uploaded',
                message: `"${payload.documentTitle}" was uploaded for "${projectTitle}".`
            });
            showToast("New document successfully saved");
        }

        if (uploadModal) { uploadModal.classList.remove('active'); setTimeout(() => uploadModal.style.display = 'none', 300); }
        uploadForm.reset();
        resetFileUI();
        currentPage = 1;

    } catch (err) {
        console.error("Error:", err);
        alert("Operation failed: " + err.message);
    } finally {
        if (loadingOverlay) loadingOverlay.style.display = 'none';
        if (submitBtn) submitBtn.disabled = false;
        isUploading = false;
        document.body.classList.remove('modal-open');
    }
};

// ─── BOOT ─────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    // init is handled by checkAuth
});
