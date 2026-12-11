// Run on a fresh app page with synthetic PDFs and an odd file boundary.
async () => {
    const equal = (actual, expected) => {
        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
            throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
        }
    };
    async function makeFile(name, count) {
        const doc = await PDFLib.PDFDocument.create();
        for (let i = 0; i < count; i++) doc.addPage([600, 840]);
        return new File([await doc.save()], name, {type: 'application/pdf'});
    }
    await processFiles([await makeFile('1.pdf', 3), await makeFile('2.pdf', 2)]);
    const mode = document.getElementById('page-sides-select');
    const scope = document.getElementById('frame-scope');
    const widths = () => state.cropBoxes.map(box => box?.w ?? null);
    const setFrame = (page, width, value = 'shared') => {
        state.pageNum = page;
        scope.value = value;
        state.cropBoxes[page - 1] = {x: 25, y: 30, w: width, h: 60};
        commitFrameEdit();
    };
    mode.value = 'duplex';
    mode.dispatchEvent(new Event('change'));
    setFrame(1, 120);
    equal(widths(), [120, null, 120, 120, null]);
    setFrame(2, 140);
    setFrame(2, 160, 'individual');
    setFrame(5, 200);
    equal(widths(), [120, 160, 120, 120, 200]);
    undo();
    equal(widths(), [120, 160, 120, 120, 140]);
    equal([...state.individualFrames], [2]);
    redo();
    equal(widths(), [120, 160, 120, 120, 200]);
    mode.value = 'simplex';
    mode.dispatchEvent(new Event('change'));
    equal(widths(), [120, 160, 120, 120, 200]);
    setFrame(1, 220);
    equal(widths(), [220, 160, 220, 220, 220]);
    return {passed: 7};
}
