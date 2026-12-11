// Evaluate in a fresh app page with synthetic PDFs.
async () => {
    const check = (actual, expected) => {
        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
            throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
        }
    };
    async function pdf(name, count) {
        const doc = await PDFLib.PDFDocument.create();
        for (let i = 0; i < count; i++) doc.addPage([600, 840]);
        return new File([await doc.save()], name, {type: 'application/pdf'});
    }
    check(await processFiles([await pdf('2.pdf', 4), await pdf('1.pdf', 3)]), true);
    const sides = document.getElementById('page-sides-select');
    sides.value = 'duplex';
    sides.dispatchEvent(new Event('change'));
    check(currentRosterMapping().pagesByPerson, [[1, 2], [3], [4, 5], [6, 7]]);
    document.getElementById('roster-open').click();
    const paste = document.getElementById('roster-paste');
    paste.value = '01\t青木\n02\t井上\n03\t上田\n04\t江口';
    paste.dispatchEvent(new Event('input'));
    document.getElementById('roster-apply').click();
    document.getElementById('print-roster').checked = true;
    document.getElementById('layout-select').value = 'tile_a4';
    state.cropBoxes = Array.from({length: 7}, () => ({x: 10, y: 10, w: 100, h: 40}));
    setPageIncluded(2, false);
    check(captureOutputSettings().frames.map(f => [f.pageNum, f.rosterNumber]), [
        [1, '01'], [3, '02'], [4, '03'], [5, '03'], [6, '04'], [7, '04']
    ]);
    state.exportScope = 'current';
    state.pageNum = 5;
    check(captureOutputSettings().frames.map(f => f.rosterNumber), ['03']);
    for (const value of ['simplex', 'duplex']) {
        sides.value = value;
        sides.dispatchEvent(new Event('change'));
        check(Boolean(captureOutputSettings().rosterWarning), true);
    }
    document.getElementById('print-roster').checked = false;
    check(captureOutputSettings().rosterWarning, '');
    return {passed: true};
}
