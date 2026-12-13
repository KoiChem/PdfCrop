// Fresh PC browser. UI-only distinctions must not change the save plan.
async () => {
    const el = id => document.getElementById(id);
    const check = (ok, label) => { if (!ok) throw new Error(label); };
    const wait = async predicate => {
        for (let i=0; i<300; i++) {
            if (predicate()) return;
            await new Promise(resolve => setTimeout(resolve, 15));
        }
        throw new Error('UI did not settle: ' + predicate);
    };
    const doc = await PDFLib.PDFDocument.create();
    for (let i=0; i<4; i++) doc.addPage([595,842]);
    const file = new File([await doc.save()], '化学基礎_提出用_'.repeat(8)+'.pdf', {type:'application/pdf'});
    check(await processFiles([file]), 'load');
    const zoom = el('btn-zoom-reset');
    zoom.focus();
    zoom.click();
    const presets = [...el('zoom-menu').querySelectorAll('button')];
    check(presets.length === 5 && presets.includes(document.activeElement), 'zoom options keyboard accessible');
    const key = key => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles:true, cancelable:true}));
    key('ArrowDown');
    check(document.activeElement === presets[1], 'arrow navigation');
    key('Escape');
    check(document.activeElement === zoom && zoom.getAttribute('aria-expanded') === 'false','zoom close restores focus');
    zoom.click();
    presets[1].click();
    check(state.pageScale === 1.5 && document.activeElement === zoom,'select zoom');
    await wait(() => !editorRenderTask);
    const box = {x:20,y:30,w:540,h:760};
    state.cropBoxes = [box, null, box, box];
    saveHistory();
    el('view-pages').click();
    const warning = getComputedStyle(el('crop-guide-text')).color;
    check(getComputedStyle(document.querySelector('[data-page="2"] .page-frame')).color === warning, 'missing-frame warning matches guide');
    const p = outputPreview;
    const settled = () => wait(() => p.dialog.open && p.plan && p.stage.getAttribute('aria-busy') === 'false');
    const open = async () => { el('btn-preview').click(); await settled(); };
    const close = async id => {
        const closed = new Promise(resolve => p.dialog.addEventListener('close',resolve,{once:true}));
        el(id).click();
        await closed;
    };
    await open();
    check(el('preview-current-tab').matches('h2[aria-current]') && el('preview-current-tab').tabIndex < 0, 'current output label is not an action');
    check(getComputedStyle(el('preview-unframed')).color === warning && el('preview-unframed').textContent.includes('1ページ'), 'text and color agree');
    const jpg=getComputedStyle(el('preview-save-jpg')), pdf=getComputedStyle(el('preview-save-pdf'));
    check(jpg.color === pdf.backgroundColor && jpg.backgroundColor !== pdf.backgroundColor, 'one primary save action');
    const labels = ['workspace-layout','preview-display','preview-layout-select','prefix-input'].map(id=>el(id).labels[0].firstChild.textContent);
    check(['画面の配置','プレビュー表示','出力レイアウト','ファイル名の先頭'].every((label,i)=>labels[i].includes(label)), 'screen vs file labels');
    const plan = p.plan;
    el('prefix-input').value = '化学実験の課題'.repeat(8);
    el('prefix-input').dispatchEvent(new Event('input'));
    check(el('preview-filenames').textContent.includes(outputFilename(plan, 'pdf')) && p.dialog.scrollWidth <= p.dialog.clientWidth + 1, 'full generated name fits');
    await setPreviewDisplay('list');
    const first = el('preview-overview').querySelector('button');
    first.focus();
    first.click();
    await settled();
    check(document.activeElement === p.stage, 'overview to sheet focus');
    await close('preview-fix-missing');
    check(state.pageNum === 2 && document.activeElement === el('page-input'), 'editor focus after warning jump');
    await open();
    await close('preview-to-pages');
    check(document.activeElement === el('view-pages'), 'page list focus');
    await open();
    await close('preview-close');
    check(document.activeElement === el('btn-preview'), 'normal preview return focus');
    check(state.cropBoxes[1] === null && state.excludedPages.size === 0, 'view changes preserve source');
    return {passed:true};
}
