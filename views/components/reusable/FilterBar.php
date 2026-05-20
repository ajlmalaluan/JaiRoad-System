<!-- 
    REUSABLE COMPONENT: FilterBar
    Usage: 
    <?php 
    $filters = [
        ['id' => 'filterCategory', 'label' => 'Category', 'options' => ['All', 'Roads', 'Bridges']],
        ['id' => 'filterStatus', 'label' => 'Status', 'options' => ['All', 'Ongoing', 'Done']]
    ];
    include 'views/components/reusable/FilterBar.php'; 
    ?>
-->

<div class="reusable-filter-bar">
    <?php foreach ($filters as $filter): ?>
        <div class="filter-group">
            <label class="filter-label"><?php echo $filter['label']; ?></label>
            <div class="filter-select-wrapper">
                <select class="filter-select" id="<?php echo $filter['id']; ?>" onchange="triggerReusableFilter('<?php echo $filter['id']; ?>')">
                    <?php foreach ($filter['options'] as $option): ?>
                        <option value="<?php echo $option; ?>"><?php echo $option; ?></option>
                    <?php endforeach; ?>
                </select>
                <svg class="select-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="6 9 12 15 18 9"></polyline>
                </svg>
            </div>
        </div>
    <?php endforeach; ?>
</div>

<style>
/* CSS FOR REUSABLE FILTER BAR */
.reusable-filter-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 20px;
}

.filter-group {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.filter-label {
    font-size: 11px;
    font-weight: 800;
    color: #94a3b8;
    text-transform: uppercase;
    letter-spacing: 0.05em;
}

.filter-select-wrapper {
    position: relative;
    width: 200px;
}

.filter-select {
    width: 100%;
    height: 44px;
    padding: 0 40px 0 16px;
    background: #f8fafc;
    border: 1.5px solid #e2e8f0;
    border-radius: 12px;
    font-size: 13px;
    font-weight: 700;
    color: #1e293b;
    appearance: none;
    cursor: pointer;
    transition: all 0.2s;
}

.filter-select:focus {
    background: #ffffff;
    border-color: #78350f;
    outline: none;
    box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);
}

.select-arrow {
    position: absolute;
    right: 14px;
    top: 50%;
    transform: translateY(-50%);
    color: #94a3b8;
    pointer-events: none;
}
</style>

<script>
/* JS FOR REUSABLE FILTER BAR */
window.triggerReusableFilter = function(id) {
    const select = document.getElementById(id);
    if (!select) return;

    const filterEvent = new CustomEvent('reusableFilterChange', {
        detail: { id: id, value: select.value }
    });
    document.dispatchEvent(filterEvent);
};
</script>
