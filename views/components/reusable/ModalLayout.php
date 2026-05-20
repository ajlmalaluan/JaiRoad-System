<!-- 
    REUSABLE COMPONENT: ModalLayout
    Usage: 
    <?php 
    $modalId = 'myModal';
    $modalTitle = 'Form Title';
    $modalSubtitle = 'Form Description';
    include 'views/components/reusable/ModalLayout.php'; 
    ?>
    <!-- Content goes directly after inclusion and then close the div -->
-->

<div class="modal-overlay" id="<?php echo $modalId ?? 'reusableModal'; ?>" style="display: none;">
    <div class="modal-card">
        <div class="m-head">
            <div class="m-titlebox">
                <div class="m-badge">
                    <?php echo $modalIcon ?? '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>'; ?>
                </div>
                <div>
                    <h2 class="m-title"><?php echo $modalTitle ?? 'New Record'; ?></h2>
                    <p class="m-sub"><?php echo $modalSubtitle ?? 'SUBTITLE FORM'; ?></p>
                </div>
            </div>
            <button type="button" class="m-close" onclick="closeReusableModal('<?php echo $modalId ?? 'reusableModal'; ?>')">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
            </button>
        </div>

        <div class="modal-body-content">
            <!-- PAGE-SPECIFIC FORM CONTENT GOES HERE -->
            <?php // The including file adds content here ?>
            
<style>
/* CSS FOR REUSABLE MODAL LAYOUT */
.modal-overlay {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: rgba(15, 23, 42, 0.4);
    backdrop-filter: blur(8px);
    z-index: 9999;
    display: none;
    justify-content: center;
    align-items: center; /* Generally centered */
    padding: 5vh 20px;
    overflow-y: auto;
}

.modal-overlay.active {
    display: flex;
}

.modal-card {
    background: #ffffff;
    width: 100%;
    max-width: <?php echo $maxWidth ?? '800px'; ?>;
    border-radius: 32px;
    padding: 32px 40px 40px 40px;
    box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.25);
    transform: scale(0.96) translateY(20px);
    transition: all 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
    max-height: 90vh;
    overflow-y: auto;
    position: relative;
    box-sizing: border-box;
}

.modal-overlay.active .modal-card {
    transform: scale(1) translateY(0);
}

.m-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    margin-bottom: 30px;
    padding-bottom: 20px;
    border-bottom: 1.5px solid #f1f5f9;
}

.m-titlebox { display: flex; align-items: center; gap: 15px; }
.m-badge {
    background: #fffbeb;
    color: #92400e;
    padding: 12px;
    border-radius: 12px;
    width: 48px;
    height: 48px;
    display: flex;
    align-items: center;
    justify-content: center;
}

.m-title { font-size: 1.25rem; font-weight: 800; margin: 0; color: #1e293b; letter-spacing: -0.02em; }
.m-sub { font-size: 0.75rem; font-weight: 700; color: #94a3b8; margin: 4px 0 0; text-transform: uppercase; letter-spacing: 0.05em; }

.m-close {
    background: #f8fafc;
    border: none;
    color: #64748b;
    width: 36px;
    height: 36px;
    border-radius: 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: all 0.2s;
}

.m-close:hover { background: #f1f5f9; color: #0f172a; }

/* Scrollbar styling for modal card */
.modal-card::-webkit-scrollbar { width: 6px; }
.modal-card::-webkit-scrollbar-track { background: transparent; }
.modal-card::-webkit-scrollbar-thumb { background: #e2e8f0; border-radius: 10px; }
.modal-card::-webkit-scrollbar-thumb:hover { background: #cbd5e1; }
</style>

<script>
/* JS FOR MODAL LAYOUT */
window.openReusableModal = function(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    modal.style.display = 'flex';
    setTimeout(() => modal.classList.add('active'), 10);
    document.body.style.overflow = 'hidden';
};

window.closeReusableModal = function(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    modal.classList.remove('active');
    setTimeout(() => {
        modal.style.display = 'none';
        document.body.style.overflow = '';
    }, 300);
};

// Close on escape
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        const activeModal = document.querySelector('.modal-overlay.active');
        if (activeModal) closeReusableModal(activeModal.id);
    }
});
</script>
