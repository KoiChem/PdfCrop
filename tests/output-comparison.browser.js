// Run in a fresh wide desktop browser. Preview arrangements never change the export.
async () => {
    const el = id => document.getElementById(id), p = outputPreview;
    const check = (ok, detail) => { if (!ok) throw new Error(detail); };
    const wait = async predicate => {
        for (let i=0; i<300; i++) {
            if (predicate()) return;
            await new Promise(resolve => setTimeout(resolve, 20));
        }
        throw new Error('Comparison did not settle');
    };
    const settled = () => wait(() => p.plan && p.stage.getAttribute('aria-busy') === 'false');
    const doc = await PDFLib.PDFDocument.create();
    for (let i=0; i<5; i++) {
        const page = doc.addPage([595,842]);
        page.drawRectangle({x:25,y:700,width:60,height:100,color:PDFLib.rgb(i===1?1:0,0,i===1?0:1)});
    }
    check(await processFiles([new File([await doc.save()],'compare.pdf',{type:'application/pdf'})]),'file');
    state.cropBoxes = Array.from({length:5},()=>({x:0,y:0,w:590,h:840}));
    el('btn-preview').click();
    await settled();
    const view = el('preview-display');
    check(view && view.value==='auto' && p.stage.dataset.display==='pair','wide desktop defaults to 2-up');
    const plan = p.plan, boxes = JSON.stringify(state.cropBoxes);
    const config = JSON.stringify([plan.pageCount, plan.pageSize, plan.scope, plan.layout, plan.frames.map(f=>f.pageNum)]);
    const show = async value => { view.value=value; view.dispatchEvent(new Event('change')); await settled(); };
    const secondary = el('preview-secondary-canvas');
    check(secondary.clientWidth >= 290 && secondary.getBoundingClientRect().left > p.canvas.getBoundingClientRect().left,'two readable sheets side by side');
    const rect = secondary.getBoundingClientRect();
    secondary.dispatchEvent(new MouseEvent('click',{clientX:rect.left+rect.width*.5,clientY:rect.top+rect.height*.5}));
    await settled();
    check(p.pageIndex===1 && el('preview-edit-source').textContent.includes('2ページ'), 'select an original on second sheet');
    check(p.canvas.getBoundingClientRect().left > secondary.getBoundingClientRect().left,'updating active sheet must not swap pair order');
    await show('single');
    check(el('preview-secondary').hidden && p.pageIndex===1 && !el('preview-selection').hidden,'single keeps selected original');
    await show('stream');
    check(p.stage.dataset.display==='stream' && el('preview-stream').children.length===5,'all pages in continuous vertical order');
    check(el('preview-primary').closest('[data-output-page]').dataset.outputPage==='1','active output sheet preserved in stream');
    await show('list');
    check(!el('preview-overview').hidden && p.pageIndex===1, 'keep active output page in list');
    await show('pair');
    check(p.plan===plan && p.pageIndex===1 && !el('preview-selection').hidden,'list roundtrip keeps crop selection');
    check(JSON.stringify(state.cropBoxes)===boxes && JSON.stringify([plan.pageCount,plan.pageSize,plan.scope,plan.layout,plan.frames.map(f=>f.pageNum)])===config,
        'display layout does not change crop or saved plan');
    await showOutputPreviewPage(4);
    check(!el('preview-secondary').hidden && el('preview-secondary').dataset.outputPage === '3', 'final odd sheet keeps a comparison');
    const lastLeft = secondary.getBoundingClientRect();
    secondary.dispatchEvent(new MouseEvent('click',{clientX:lastLeft.left+lastLeft.width*.5,clientY:lastLeft.top+lastLeft.height*.5}));
    await settled();
    check(p.pageIndex === 3 && el('preview-secondary').dataset.outputPage === '4', 'clicking the left page keeps the final spread');
    await show('stream');
    check(p.stage.tabIndex === 0, 'vertical preview is keyboard scrollable');
    const slot = el('preview-stream').children[2];
    p.stage.scrollTop = slot.offsetTop - 29;
    await wait(() => slot.querySelector('canvas[data-rendered="true"]'));
    const page = slot.querySelector('canvas'), box = page.getBoundingClientRect();
    page.dispatchEvent(new MouseEvent('click',{clientX:box.left+box.width*.5,clientY:box.top+100}));
    await settled();
    check(p.pageIndex === 2 && el('preview-edit-source').textContent.includes('3ページ'), 'select a lazy continuous sheet');
    check(p.plan === plan && !p.error, 'no new export plan');
    el('preview-close').click();
    return {passed:true};
}
