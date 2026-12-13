// Evaluate in a fresh desktop app page. A gesture belongs to one physical source page, not a person.
async () => {
    const el = id => document.getElementById(id);
    const check = (ok, label) => { if (!ok) throw Error(label); };
    async function pdf(name, n) {
        const doc = await PDFLib.PDFDocument.create();
        while (n--) doc.addPage([600,840]);
        return new File([await doc.save()], name, {type:'application/pdf'});
    }
    const change = (id, value, type = 'change') => {
        el(id).value = value;
        el(id).dispatchEvent(new Event(type));
    };
    const card = n => document.querySelector('.page-card[data-page="' + n + '"]');
    const thumb = n => card(n).querySelector('canvas');
    const row = n => document.querySelector('.roster-row[data-page="' + n + '"]');
    const click = (node, detail, type = 'click') =>
        node.dispatchEvent(new MouseEvent(type, {detail, bubbles:true, cancelable:true}));
    const twice = (first, second = first) => {
        click(first, 1);
        click(second, 2);
        click(second, 2, 'dblclick');
    };
    check(await processFiles([await pdf('1.pdf',3), await pdf('2.pdf',4)]), 'load');
    change('page-sides-select','duplex');
    state.cropBoxes = Array.from({length:7}, () => ({x:10,y:10,w:180,h:60}));
    state.individualFrames.add(5);
    const boxes = JSON.stringify(state.cropBoxes);
    el('view-pages').click();
    el('roster-open').click();
    change('roster-paste','01\t甲\n02\t乙\n03\t丙\n04\t丁','input');
    el('roster-apply').click();
    change('layout-select','tile_a4');
    el('print-roster').checked = true;

    click(thumb(4), 1);
    check(!el('page-list').hidden && state.pageNum === 4 && !state.excludedPages.size, 'single click selects without editing');
    twice(thumb(4));
    check(!card(4).querySelector('input').checked && !row(4).querySelector('input').checked &&
        row(5).querySelector('input').checked && state.excludedPages.size === 1, 'exclude only second PDF front');
    check(captureOutputSettings().frames.map(f => f.pageNum + ':' + f.rosterNumber).join() ===
        '1:01,2:01,3:02,5:03,6:04,7:04', 'no roster shift at odd boundary');
    el('thumb-crop').click();
    twice(thumb(4));
    check(!state.excludedPages.size && el('output-count').textContent.includes('7 / 7'), 're-include in crop view');
    twice(thumb(4), thumb(5));
    twice(thumb(4), card(5).querySelector('input'));
    check(!state.excludedPages.size, 'a moved second click must not activate a checkbox');
    twice(thumb(4), card(5).querySelector('.page-edit'));
    check(!el('page-list').hidden, 'a moved second click must not open an editor');
    twice(thumb(4), row(4).querySelector('button'));
    twice(row(4).querySelector('button'), row(5).querySelector('button'));
    check(!state.excludedPages.size && state.pageNum === 4, 'moved second click must not retarget or toggle');
    twice(row(5).querySelector('button'));
    check(state.excludedPages.has(5) && state.excludedPages.size === 1, 'roster back only');
    state.exportScope = 'current';
    check(getTargetPageNumbers().join() === '5', 'current page scope independent');
    state.exportScope = 'all';
    change('roster-filter','excluded');
    twice(row(5).querySelector('button'));
    check(!state.excludedPages.size && row(5).hidden, 'filtered row disappears after inclusion');
    change('roster-filter','all');
    card(3).querySelector('input').click();
    check(!row(3).querySelector('input').checked, 'native checkbox');
    row(3).querySelector('input').click();
    check(!state.excludedPages.size, 'native roster checkbox');
    check(JSON.stringify(state.cropBoxes) === boxes && [...state.individualFrames].join() === '5', 'frames intact');
    const edit = [...card(6).querySelectorAll('button')].find(button => button.textContent === '編集');
    check(edit, 'separate edit button');
    edit.click();
    check(el('page-list').hidden && state.pageNum === 6, 'edit the requested page');
    return {passed:true};
}
