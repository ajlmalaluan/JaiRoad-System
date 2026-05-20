<!-- 
    REUSABLE COMPONENT: RefreshButton
    Usage: <?php include 'views/components/reusable/RefreshButton.php'; ?>
-->

<button 
    type="button" 
    class="reusable-refresh-btn" 
    id="refreshBtn-<?php echo $id ?? 'default'; ?>"
    title="Refresh Data"
>
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 2v6h-6"></path>
        <path d="M3 12a9 9 0 0 1 15-6.7L21 8"></path>
        <path d="M3 22v-6h6"></path>
        <path d="M21 12a9 9 0 0 1-15 6.7L3 16"></path>
    </svg>
</button>

<style>
/* CSS FOR REFRESH BUTTON */
.reusable-refresh-btn {
    width: 44px;
    height: 44px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: #ffffff;
    border: 1.5px solid #e2e8f0;
    border-radius: 12px;
    color: #64748b;
    cursor: pointer;
    transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}

.reusable-refresh-btn:hover {
    background: #f8fafc;
    color: #1e293b;
    border-color: #cbd5e1;
    transform: rotate(30deg);
}

.reusable-refresh-btn:active {
    transform: scale(0.92);
}

.reusable-refresh-btn.spinning svg {
    animation: spin 0.6s linear infinite;
}

@keyframes spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
}
</style>

<script>
/* JS FOR REFRESH BUTTON */
(function() {
    const btnId = "refreshBtn-<?php echo $id ?? 'default'; ?>";
    const btn = document.getElementById(btnId);
    if (!btn) return;

    btn.addEventListener('click', () => {
        // Visual feedback
        btn.classList.add('spinning');
        
        // Trigger page logic
        const refreshEvent = new CustomEvent('reusableRefresh', {
            detail: { id: "<?php echo $id ?? 'default'; ?>" }
        });
        document.dispatchEvent(refreshEvent);

        // Stop spin after short delay (or manual trigger if preferred)
        setTimeout(() => btn.classList.remove('spinning'), 800);
    });
})();
</script>
