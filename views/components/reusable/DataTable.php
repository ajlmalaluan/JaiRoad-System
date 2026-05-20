<!-- 
    REUSABLE COMPONENT: DataTable
    Usage: 
    <?php 
    $headers = ['Name', 'Category', 'Status', 'Actions'];
    $tableId = 'myTable';
    include 'views/components/reusable/DataTable.php'; 
    ?>
-->

<div class="reusable-table-container" id="table-<?php echo $tableId ?? 'default'; ?>">
    <div class="table-header-row">
        <?php foreach ($headers as $index => $header): ?>
            <div class="header-col <?php echo $index === count($headers) - 1 ? 'actions-header' : ''; ?>">
                <?php echo $header; ?>
            </div>
        <?php endforeach; ?>
    </div>
    <div class="table-body" id="<?php echo $tableId ?? 'default'; ?>Body">
        <!-- JS will populate rows here -->
        <div class="empty-state">
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
            </svg>
            <p>No records found</p>
        </div>
    </div>
</div>

<style>
/* CSS FOR REUSABLE DATA TABLE */
.reusable-table-container {
    width: 100%;
    background: #ffffff;
    border-radius: 20px;
    border: 1.5px solid #f1f5f9;
    overflow: hidden;
}

.table-header-row {
    display: flex;
    padding: 18px 32px;
    background: #f8fafc;
    border-bottom: 1.5px solid #f1f5f9;
}

.header-col {
    flex: 1;
    font-size: 11px;
    font-weight: 800;
    color: #94a3b8;
    text-transform: uppercase;
    letter-spacing: 0.05em;
}

.actions-header {
    text-align: right;
}

.table-row {
    display: flex;
    align-items: center;
    padding: 20px 32px;
    border-bottom: 1px solid #f1f5f9;
    transition: all 0.2s;
}

.table-row:hover {
    background: #f8fafc;
}

.table-row:last-child {
    border-bottom: none;
}

.row-col {
    flex: 1;
    font-size: 14px;
    color: #1e293b;
    font-weight: 500;
}

.empty-state {
    padding: 60px 20px;
    text-align: center;
    color: #94a3b8;
}

.empty-state svg {
    margin-bottom: 16px;
    opacity: 0.5;
}

.empty-state p {
    font-size: 14px;
    font-weight: 600;
    margin: 0;
}
</style>

<script>
/* JS FOR REUSABLE DATA TABLE */
window.renderReusableTable = function(tableId, data, rowRenderer) {
    const body = document.getElementById(`${tableId}Body`);
    if (!body) return;

    if (!data || data.length === 0) {
        body.innerHTML = `
            <div class="empty-state">
                <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                </svg>
                <p>No records found</p>
            </div>
        `;
        return;
    }

    body.innerHTML = data.map(item => rowRenderer(item)).join('');
};
</script>
