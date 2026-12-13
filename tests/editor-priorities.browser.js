// Run in a fresh wide desktop tab. Force the stacked editor to check both arrangements.
async () => {
    const el = id => document.getElementById(id);
    const check = (ok, message) => { if (!ok) throw new Error(message); };
    const set = (id, value, type = 'change') => {
        el(id).value = value;
        el(id).dispatchEvent(new Event(type));
    };
    const visible = () => [...el('roster-nav').children].filter(row => !row.hidden);
    const rect = id => el(id).getBoundingClientRect();
    const settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const wait = async condition => {
        for (let n = 0; n < 60; n++) {
            if (condition()) return;
            await settle();
        }
        throw new Error('Timed out waiting for safe copy or return focus');
    };
    const pdf = await PDFLib.PDFDocument.create();
    for (let i = 0; i < 20; i++) pdf.addPage([595,842]);
    check(await processFiles([new File([await pdf.save()], '答案.pdf', {type:'application/pdf'})]), 'load');
    const safe = el('btn-copy-empty'), full = el('btn-copy-all');
    check(!el('crop-overlay').querySelector('button') && el('range-inspector').contains(full), 'no overwrite control on the paper');
    check(!full.classList.contains('primary-btn') && safe.disabled && full.disabled, 'overwrite is secondary, no copying before a frame');
    set('page-sides-select','duplex');
    set('frame-scope','individual');
    state.cropBoxes[0] = {x:10,y:20,w:180,h:60};
    commitFrameEdit();
    check(!safe.disabled && !full.disabled && safe.offsetTop < full.offsetTop, 'safe copy first');
    safe.focus();
    safe.click();
    await wait(() => el('copy-result-dialog').open);
    check(safe.disabled && state.cropBoxes.filter(Boolean).length === 10, 'only remaining fronts copied');
    el('copy-result-dialog').close();
    await wait(() => document.activeElement === el('copy-heading'));
    undo();
    check(state.cropBoxes.filter(Boolean).length === 1 && !safe.disabled, 'one undo restores safe copy');
    set('frame-scope','shared');
    commitFrameEdit();
    check(safe.disabled && el('frame-copy-status').textContent.includes('9ページ'), '9 front sides already applied, backs not copy targets');
    undo();
    check(!safe.disabled, 'undo keeps empty-only available');
    redo();
    el('view-pages').click();
    el('roster-open').click();
    set('roster-paste', Array.from({length:10}, (_, i) => (i+1)+'\t例示'+String.fromCharCode(65+i)).join('\n'), 'input');
    el('roster-apply').click();
    el('view-editor').click();
    await settle();
    if (innerWidth >= 1280 && innerWidth > innerHeight) {
        check(rect('btn-open').top === rect('btn-undo').top && rect('btn-preview').top === rect('btn-open').top, 'one toolbar row');
    }
    set('workspace-layout','stack');
    await settle();
    check(visible().length === 4 && visible()[0].dataset.page === '1', 'current and adjacent pair');
    check(rect('roster-panel').height < 150 && rect('paper-controls').bottom <= rect('range-inspector').top, 'compact vertically without overlap ' + JSON.stringify([rect('roster-panel'),rect('paper-controls'),rect('range-inspector')]));
    check(Math.abs(rect('source-paper-select').x - rect('page-sides-select').x) < 150, 'source settings kept together');
    el('roster-expand').click();
    check(visible().length === 20, 'full roster reachable');
    set('roster-search','例示G','input');
    check(visible().length === 2, 'search');
    visible()[1].querySelector('button').click();
    check(state.pageNum === 14, 'jump to the correct back');
    set('roster-search','','input');
    el('roster-expand').click();
    check(visible().some(row => row.dataset.page === '14' && row.querySelector('[aria-current]')), 'current remains in compact window');
    set('roster-filter','missing');
    check(visible().every(row => Number(row.dataset.page)%2 === 0), 'compact obeys filters');
    set('roster-filter','all');
    el('view-pages').click();
    check(visible().length === 20 && !rect('roster-expand').width, 'full list mode not compressed');
    set('workspace-layout','auto');
    el('view-editor').click();
    set('page-sides-select','simplex');
    check(!visible().length && !el('roster-panel-warning').hidden, 'mismatch lock preserved');
    return {passed:true};
}
