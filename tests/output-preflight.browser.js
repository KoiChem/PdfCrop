// Evaluate on a fresh app page. Check the scope users see against the save plan.
async () => {
    const el = id => document.getElementById(id);
    const check = (condition, label) => { if (!condition) throw new Error(label); };
    const settled = async () => {
        for (let i = 0; i < 300; i++) {
            if (outputPreview.dialog.open && outputPreview.stage.getAttribute('aria-busy') === 'false') return;
            await new Promise(resolve => setTimeout(resolve, 20));
        }
        throw new Error('Preview did not settle');
    };
    const press = async id => { el(id).click(); await settled(); };
    const close = async id => {
        const closed = new Promise(resolve => outputPreview.dialog.addEventListener('close', resolve, {once:true}));
        el(id).click();
        await closed;
    };
    const doc = await PDFLib.PDFDocument.create();
    for (let i = 0; i < 5; i++) doc.addPage([595, 842]);
    const file = new File([await doc.save()], 'batch.pdf', {type:'application/pdf'});
    check(await processFiles([file]), 'load failed');
    const box = {x:10, y:10, w:220, h:210};
    state.cropBoxes = [box, null, {...box, w:0}, box, null];
    state.pageNum = 4;
    setPageIncluded(4, false);
    setPageIncluded(5, false);
    el('layout-select').value = 'tile_a4';
    await press('btn-preview');
    const summary = () => el('preview-summary').textContent;
    check(summary().includes('対象 3 / 5ページ') && summary().includes('除外 2ページ'), 'batch counts: ' + summary());
    check(summary().includes('1枠 → 出力 1ページ') && summary().includes('A4タイル・縦'), 'layout: ' + summary());
    check(el('preview-unframed').textContent.includes('2ページ') && !el('preview-save-pdf').disabled, 'validity/partial save');
    const confirm = window.confirm;
    let question;
    try {
        window.confirm = text => { question = text; return false; };
        el('preview-save-pdf').click();
        check(question?.includes('2ページ') && outputPreview.dialog.open, 'preserve partial save confirmation');
    } finally { window.confirm = confirm; }
    await press('btn-scope-current');
    check(summary().includes('元の4ページのみ') && summary().includes('一括では除外'), 'excluded single page');
    check(el('preview-unframed').hidden && outputPreview.plan.frames[0].pageNum === 4, 'single target');
    await press('btn-scope-all');
    await close('preview-fix-missing');
    check(state.pageNum === 2 && state.excludedPages.size === 2, 'jump to actual missing original');
    state.cropBoxes[0] = null;
    await press('btn-preview');
    check(!outputPreview.plan && el('preview-save-pdf').disabled && el('preview-save-jpg').disabled, 'all missing');
    check(el('preview-unframed').textContent.includes('3ページ') && summary().includes('0枠'), 'zero-frame summary');
    check(el('preview-edit-source').hidden, 'no stale edit action');
    await close('preview-close');
    for (let i = 1; i <= 3; i++) setPageIncluded(i, false);
    await press('btn-preview');
    check(summary().includes('除外 5ページ') && el('preview-unframed').hidden &&
        el('preview-status').textContent.includes('対象'), 'all excluded, not missing');
    await close('preview-close');
    setPageIncluded(1, true);
    state.cropBoxes[0] = box;
    state.roster = [['01','テスト']];
    el('print-roster').checked = true;
    syncPageTools();
    await press('btn-preview');
    check(el('preview-save-pdf').disabled && el('output-warning').textContent.includes('一致しません'), 'roster block');
    await press('preview-roster');
    check(!el('preview-save-pdf').disabled && el('output-warning').textContent.includes('印字しません'), 'roster opt-out');
    await close('preview-close');
    return {passed:true};
}
