// Evaluate in a fresh browser. Confirmations must describe precisely one undo step.
async () => {
    const el = id => document.getElementById(id);
    const check = (ok, label) => { if (!ok) throw new Error(label); };
    const wait = async predicate => {
        for (let n = 0; n < 150; n++) {
            if (predicate()) return;
            await new Promise(resolve => setTimeout(resolve, 10));
        }
        throw new Error('Timed out waiting for frame copy UI');
    };
    const file = async widths => {
        const pdf = await PDFLib.PDFDocument.create();
        widths.forEach(width => pdf.addPage([width, 840]));
        return new File([await pdf.save()], '同名.pdf', {type:'application/pdf'});
    };
    const a = await file([600,600,600]);
    const b = await file([600,600,600,600,100,600,600]);
    check(await processFiles([a,b]), 'load');
    el('source-paper-select').value = 'pdf';
    el('page-sides-select').value = 'duplex';
    el('page-sides-select').dispatchEvent(new Event('change'));
    const box = w => ({x:5,y:10,w,h:30});
    state.cropBoxes = [box(180),null,box(50),box(60),null,null,null,box(70),null,box(180)];
    state.individualFrames = new Set([3,8,10]);
    setPageIncluded(3,false);
    saveHistory();
    const snapshot = () => JSON.stringify([state.cropBoxes,[...state.individualFrames],historyIndex]);
    const before = snapshot();
    const dialog = el('copy-check-dialog'), result = el('copy-result-dialog');
    const start = async button => {
        el(button).focus();
        el(button).click();
        await wait(() => dialog?.open);
        check(!result.open && document.activeElement === el('copy-cancel'), 'safe default');
    };
    await start('btn-copy-all');
    const summary = el('copy-check-summary').textContent;
    for (const count of ['新規 1ページ','上書き 2ページ','個別設定 1ページ','収まらない 1ページ','同じ枠 1ページ']) {
        check(summary.includes(count), summary + ' missing ' + count);
    }
    const targets = [...dialog.querySelectorAll('[data-page]')];
    check(targets.length === 2 && targets[0].dataset.page === '3' && targets[1].dataset.page === '4', 'only affected pages');
    check(targets[0].textContent.includes('個別') && targets[0].textContent.includes('対象外'), 'excluded page still affected');
    check(targets[1].textContent.includes('4ページ') && targets[1].textContent.includes('同名.pdf'), 'global and local location');
    el('copy-cancel').click();
    await wait(() => !dialog.open && document.activeElement === el('btn-copy-all'));
    check(snapshot() === before && !result.open, 'cancel changed data');
    check(!el('btn-box-copy-all'), 'overwrite is available only in the inspector');
    await start('btn-copy-all');
    dialog.querySelector('[data-page="3"]').click();
    await wait(() => state.pageNum === 3);
    check(snapshot() === before && !result.open, 'inspect must not apply');
    state.pageNum = 1;
    await renderAndUI();
    await start('btn-copy-all');
    el('copy-apply').click();
    await wait(() => result.open);
    check(JSON.stringify(state.cropBoxes.map(b => b?.w)) === '[180,null,180,180,null,180,null,70,null,180]', 'wrong update set');
    check(historyIndex === JSON.parse(before)[2]+1 && !state.individualFrames.has(3) &&
        state.individualFrames.has(8) && state.individualFrames.has(10), 'scope or history changed unexpectedly');
    check(state.excludedPages.has(3), 'excluded page re-included');
    result.close();
    undo();
    check(snapshot() === before, 'single undo');
    redo();
    check(state.cropBoxes[2].w === 180 && !state.individualFrames.has(3), 'single redo');
    undo();
    await start('btn-copy-all');
    el('copy-only-empty').click();
    await wait(() => result.open);
    check(state.cropBoxes[5].w === 180 && state.cropBoxes[2].w === 50 && state.individualFrames.has(3), 'switch to empty-only');
    result.close();
    undo();
    await start('btn-copy-all');
    el('source-paper-select').value = 'a4_portrait';
    el('copy-apply').click();
    await wait(() => result.open);
    check(snapshot() === before && el('copy-result-message').textContent.includes('コピーしませんでした'), 'stale plan');
    result.close();
    el('source-paper-select').value = 'pdf';
    await copyBoxToPages(true);
    check(result.open && !dialog.open && state.cropBoxes[5].w === 180 && state.cropBoxes[2].w === 50 &&
        state.individualFrames.has(3), 'empty-only should preserve edits without a prompt');
    result.close();
    await start('btn-copy-all');
    const oldApply = el('copy-apply');
    check(await processFiles([a]), 'replace during confirmation');
    oldApply.click();
    await new Promise(resolve => setTimeout(resolve, 50));
    check(!dialog.open && !result.open && state.numPages === 3 && state.cropBoxes.every(b => b === null) &&
        historyIndex === 0, 'old plan affected a new batch');
    return {passed:true};
}
