// Reflow must follow the source, not its old output page, filename or local page.
async () => {
    const el = id => document.getElementById(id), p = outputPreview;
    const check = (condition, message) => { if (!condition) throw new Error(message); };
    async function file(count) {
        const doc = await PDFLib.PDFDocument.create();
        for (let i = 0; i < count; i++) doc.addPage([595.28, 841.89]);
        return new File([await doc.save()], 'same.pdf', {type:'application/pdf'});
    }
    async function press(button) {
        (typeof button === 'string' ? el(button) : button).click();
        await wait();
    }
    async function wait() {
        for (let i = 0; i < 300; i++) {
            if (p.dialog.open && p.stage.getAttribute('aria-busy') === 'false') return;
            await new Promise(resolve => setTimeout(resolve, 20));
        }
        throw new Error('Preview did not settle');
    }
    async function close(id) {
        const closed = new Promise(resolve => p.dialog.addEventListener('close', resolve, {once:true}));
        el(id).click();
        await closed;
    }
    const files = [await file(3), await file(4)];
    check(await processFiles(files), 'load');
    const mm = 72 / 25.4;
    const fill = () => { state.cropBoxes = Array.from({length:7}, () => ({x:10,y:10,w:90*mm,h:104*mm})); };
    fill();
    el('source-paper-select').value = 'pdf';
    el('layout-select').value = 'tile_a4';
    el('page-sides-select').value = 'duplex';
    el('page-sides-select').dispatchEvent(new Event('change'));
    state.roster = ['01','02','03','04'].map(n => [n,'テスト']);
    el('print-roster').checked = true;
    setPageIncluded(4, false);
    await press('btn-preview');
    el('preview-display').value = 'list';
    el('preview-display').dispatchEvent(new Event('change'));
    await wait();
    check(!el('preview-overview').hidden && p.plan.pageCount === 2, 'initial overview');
    await press(el('preview-overview').children[1]);
    const select = el('preview-source-select');
    const choose = n => { select.value = n; select.dispatchEvent(new Event('change')); };
    choose(6);
    await close('preview-edit-source');
    check(state.pageNum === 6, 'open source');
    state.cropBoxes[5].w = 100 * mm;
    await press('btn-preview');
    check(p.plan.pageCount === 3 && p.pageIndex === 2 && el('preview-overview').hidden,
        'expected detail on output 3; actual ' + (p.pageIndex + 1));
    check(select.value === '6' && !el('preview-selection').hidden && !el('preview-edit-source').hidden, 'source selection');
    check(p.plan.frames[4].rosterNumber === '04', 'duplex mapping');
    const layout = el('preview-layout-select');
    for (const value of ['single', 'tile_a4_landscape', 'tile_a4']) {
        layout.value = value;
        layout.dispatchEvent(new Event('change'));
    }
    await wait();
    check(select.value === '6' && p.pageIndex === 2, 'rapid settings retain the original selection');
    const rect = p.canvas.getBoundingClientRect();
    const frame = p.plan.frames[5];
    p.canvas.dispatchEvent(new MouseEvent('click', {
        clientX:rect.left + rect.width * (frame.x + frame.drawWidth / 2) / p.plan.pageSize[0],
        clientY:rect.top + rect.height * (frame.y + frame.drawHeight / 2) / p.plan.pageSize[1]
    }));
    check(select.value === '7', 'canvas and dropdown agree');
    await close('preview-edit-source');
    setPageIncluded(1, false);
    await press('btn-preview');
    check(state.pageNum === 7 && el('preview-edit-source').textContent.includes('7ページ') &&
        !el('preview-selection').hidden, 'canvas selection survives changes before it');
    await close('preview-edit-source');
    setPageIncluded(1, true);
    setPageIncluded(7, false);
    await press('btn-preview');
    check(!el('preview-overview').hidden && el('preview-return').textContent.includes('除外'), 'excluded fallback');
    await press(el('preview-overview').children[0]);
    choose(2);
    await close('preview-edit-source');
    state.cropBoxes[1] = null;
    await press('btn-preview');
    check(!el('preview-overview').hidden && el('preview-return').textContent.includes('枠'), 'deleted fallback');
    await press(el('preview-overview').children[0]);
    choose(1);
    await close('preview-edit-source');
    await press('btn-preview');
    await press('btn-scope-current');
    await close('preview-edit-source');
    const previous = state.pdfDoc;
    const alert = window.alert;
    try {
        window.alert = () => {};
        check(!await processFiles([new File(['bad'], 'bad.pdf', {type:'application/pdf'})]), 'invalid replacement');
    } finally { window.alert = alert; }
    await press('btn-preview');
    check(state.pdfDoc === previous && state.exportScope === 'current' && el('preview-overview').hidden, 'failed replacement keeps return');
    await close('preview-edit-source');
    check(await processFiles(files), 'successful replacement');
    fill();
    await press('btn-preview');
    check(state.exportScope === 'all' && p.plan.frames.length === 7 && el('btn-scope-all').getAttribute('aria-pressed') === 'true' &&
        !el('btn-scope-current').classList.contains('active'), 'fresh batch resets scope');
    check(el('preview-display').value === 'auto' && p.pageIndex === 0 && el('preview-return').hidden && el('preview-edit-source').hidden, 'no stale source');
    await close('preview-close');
    return {passed:true};
}
