// Keep person grouping, navigation and the actual export mapping in agreement.
async () => {
    const el = id => document.getElementById(id);
    const check = (ok, label) => { if (!ok) throw new Error(label); };
    const set = (id, value, type = 'change') => {
        el(id).value = value;
        el(id).dispatchEvent(new Event(type));
    };
    const file = async (name, n) => {
        const pdf = await PDFLib.PDFDocument.create();
        while (n--) pdf.addPage([600,840]);
        return new File([await pdf.save()], name, {type:'application/pdf'});
    };
    const roster = '01\tあ\n02\tい\n03\tう\n04\tえ\n05\tお';
    const useRoster = text => {
        el('roster-open').click();
        set('roster-paste', text, 'input');
        el('roster-apply').click();
    };
    const visible = () => [...el('roster-nav').children].filter(row => !row.hidden);
    const pages = () => visible().map(row => row.dataset.page).join(',');
    const summary = () => el('roster-review-count').textContent;
    check(await processFiles([await file('2.pdf',6),await file('1.pdf',3)]), 'load');
    set('page-sides-select','duplex');
    useRoster(roster);
    const ok = {x:10,y:10,w:40,h:30};
    state.cropBoxes = [ok,null,ok,ok,{...ok,w:0},ok,ok,null,null];
    state.excludedPages = new Set([2,8,9]);
    syncPageTools();
    check(el('roster-filter').value === 'all' && visible().length === 9, 'default all');
    el('layout-select').value = 'tile_a4';
    el('print-roster').checked = true;
    const output = () => JSON.stringify(captureOutputSettings().frames.map(f => [f.pageNum,f.rosterNumber]));
    const before = output();
    set('roster-filter','review');
    check(pages() === '1,2,4,5', 'expected two complete pairs, got ' + pages());
    check(summary().includes('2人') && summary().includes('裏面なし 1人'), 'odd source: '+summary());
    check(visible()[1].textContent.includes('対象外') && visible()[3].textContent.includes('枠未設定'), 'reasons');
    check(output() === before && state.excludedPages.size === 3, 'filter changed output');
    set('roster-search','０３','input');
    check(pages() === '4,5' && summary().includes('1人'), 'search intersects by person');
    visible()[1].querySelector('button').click();
    check(state.pageNum === 5 && el('source-file-select').value === '1', 'jump to second source back');
    state.cropBoxes[4] = ok;
    saveHistory();
    check(!pages() && summary().includes('0人'), 'fixed person disappears');
    set('roster-search','','input');
    check(pages() === '1,2', 'one exclusion remains');
    setPageIncluded(2,true);
    check(pages() === '1,2' && visible()[1].textContent.includes('枠未設定'), 're-included side');
    state.cropBoxes[1] = ok;
    saveHistory();
    check(!pages(), 'odd final front is not missing a frame');
    undo();
    check(pages() === '1,2', 'undo updates filter');
    set('roster-filter','excluded');
    check(pages() === '8,9', 'page filter retained');
    set('roster-filter','missing');
    check(pages() === '2,8,9', 'missing filter retained');
    set('roster-filter','review');
    useRoster(roster + '\n06\tか');
    check(!pages() && !el('roster-panel-warning').hidden && captureOutputSettings().rosterWarning, 'mismatch lock');
    useRoster(roster);
    set('page-sides-select','simplex');
    check(!pages() && !el('roster-panel-warning').hidden, 'mapping lock');
    useRoster(roster+'\n06\tか\n07\tき\n08\tく\n09\tけ');
    check(pages() === '2', 'simplex only included missing page');
    return {passed:true};
}
